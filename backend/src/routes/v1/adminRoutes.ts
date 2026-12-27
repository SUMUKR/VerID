import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { pool, withTransaction } from "../../db/pool.js";
import { appendLedgerEntry } from "../../services/ledgerService.js";
import { recordAudit } from "../../services/auditService.js";
import { getLockerStatus } from "../../services/lockerService.js";

export const adminRouter = Router();

// All admin endpoints strictly require an authenticated 'admin' role.
adminRouter.use(requireAuth, requireRole("admin"));

adminRouter.get("/overview", async (_req, res, next) => {
  try {
    const [appealRes, statusRes, lockerRes] = await Promise.all([
      pool.query(
        "SELECT COUNT(*)::int AS count FROM appeals WHERE status = 'OPEN'"
      ),
      pool.query(
        `SELECT status, COUNT(*)::int AS count
         FROM documents
         GROUP BY status`
      ),
      pool.query("SELECT COUNT(*)::int AS count FROM locker_items"),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const r of statusRes.rows) {
      statusCounts[r.status] = r.count;
    }

    res.json({
      openAppeals: appealRes.rows[0]?.count ?? 0,
      totalDocuments: Object.values(statusCounts).reduce((a, b) => a + b, 0),
      lockerAccepted: lockerRes.rows[0]?.count ?? 0,
      statusCounts,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/queue", async (_req, res, next) => {
  try {
    const [appealsRes, recentAuditRes] = await Promise.all([
      pool.query(
        `SELECT a.id, a.document_id, a.reason, a.status, a.created_at,
                d.doc_type, d.status AS doc_status, d.risk_score, u.email AS user_email
         FROM appeals a
         JOIN documents d ON d.id = a.document_id
         JOIN users u ON u.id = a.user_id
         WHERE a.status = 'OPEN'
         ORDER BY a.created_at ASC
         LIMIT 50`
      ),
      pool.query(
        `SELECT action, resource_type, actor_role, created_at
         FROM audit_logs
         ORDER BY created_at DESC
         LIMIT 15`
      ),
    ]);

    res.json({
      reviews: [],
      appeals: appealsRes.rows,
      recentAudit: recentAuditRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/documents/:id", async (req, res, next) => {
  try {
    const docId = String(req.params.id);
    const [docRes, checksRes, appealsRes] = await Promise.all([
      pool.query(
        `SELECT d.id, d.doc_type, d.status, d.is_signed, d.risk_score, d.id_number_masked,
                d.decision_reason, d.created_at, u.email AS user_email
         FROM documents d
         JOIN users u ON u.id = d.user_id
         WHERE d.id = $1`,
        [docId]
      ),
      pool.query(
        `SELECT stage, status, confidence, details_json, updated_at
         FROM verification_checks
         WHERE document_id = $1
         ORDER BY created_at ASC`,
        [docId]
      ),
      pool.query(
        `SELECT id, reason, status, admin_notes, created_at
         FROM appeals
         WHERE document_id = $1
         ORDER BY created_at DESC`,
        [docId]
      ),
    ]);

    if (!docRes.rowCount) {
      res.status(404).json({ error: "Document not found" });
      return;
    }

    res.json({
      document: docRes.rows[0],
      checks: checksRes.rows,
      appeals: appealsRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/documents/:id/decision", async (req, res, next) => {
  try {
    const docId = String(req.params.id);
    const body = z
      .object({
        decision: z.enum(["APPROVE", "REJECT", "REVOKE"]),
        notes: z.string().min(3).max(500),
      })
      .parse(req.body);

    const updated = await withTransaction(async (client) => {
      const lockRes = await client.query(
        "SELECT id, status, is_signed FROM documents WHERE id = $1 FOR UPDATE",
        [docId]
      );
      if (!lockRes.rowCount) {
        throw Object.assign(new Error("Document not found"), { statusCode: 404 });
      }
      const doc = lockRes.rows[0];

      let nextStatus: string;
      let ledgerEvent: "VERIFIED" | "REVOKED" | "APPEAL_RESOLVED" | null = null;
      if (body.decision === "APPROVE") {
        // Only digitally signed documents can become VERIFIED
        nextStatus = doc.is_signed ? "VERIFIED" : "PASSED_SCREENING";
        ledgerEvent = "APPEAL_RESOLVED";
      } else if (body.decision === "REVOKE") {
        nextStatus = "REJECTED";
        ledgerEvent = "REVOKED";
      } else {
        nextStatus = "REJECTED";
        ledgerEvent = "APPEAL_RESOLVED";
      }

      const isApproved = body.decision === "APPROVE";
      await client.query(
        `UPDATE documents
         SET status = $1,
             admin_approved = $2,
             decision_reason = $3,
             locked_by = $4,
             locked_at = NOW(),
             updated_at = NOW()
         WHERE id = $5`,
        [nextStatus, isApproved, `Admin decision: ${body.notes}`, req.user!.sub, docId]
      );

      await client.query(
        `UPDATE appeals
         SET status = $1,
             reviewed_by = $2,
             admin_notes = $3,
             resolved_at = NOW()
         WHERE document_id = $4 AND status = 'OPEN'`,
        [
          body.decision === "APPROVE" ? "APPROVED" : "REJECTED",
          req.user!.sub,
          body.notes,
          docId,
        ]
      );

      if (ledgerEvent) {
        await appendLedgerEntry(client, {
          documentId: docId,
          eventType: ledgerEvent,
          payload: {
            decision: body.decision,
            adminId: req.user!.sub,
            notes: body.notes,
          },
        });
      }

      return { id: docId, status: nextStatus };
    });

    await recordAudit({
      actorId: req.user!.sub,
      actorRole: "admin",
      action: `ADMIN_${body.decision}`,
      resourceType: "document",
      resourceId: docId,
      ipAddress: req.ip,
      metadata: { notes: body.notes },
    });

    // Sync locker acceptance status after admin decision
    await getLockerStatus(docId).catch(() => undefined);

    res.json(updated);
  } catch (err) {
    next(err);
  }
});
