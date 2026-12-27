import { pool } from "../db/pool.js";
import { decryptText } from "../utils/crypto.js";
import { createDocumentSubmission } from "./documentService.js";
import { recordAudit } from "./auditService.js";

export interface LockerScreenResult {
  documentId: string;
  status: string;
  acceptedIntoLocker: boolean;
  riskScore: number | null;
  reasons: string[];
  isSigned: boolean;
  adminApproved: boolean;
  idNumberMasked: string | null;
  message: string;
}

/**
 * Submits a document (+ optional selfie) through VeriID's background verification
 * pipeline and returns the screening result for the Mock Document Locker.
 */
export async function screenForLocker(params: {
  actorUserId: string;
  docType: string;
  documentBuffer: Buffer;
  selfieBuffer?: Buffer | null;
  ipAddress?: string;
}): Promise<LockerScreenResult> {
  const created = await createDocumentSubmission({
    userId: params.actorUserId,
    docType: params.docType,
    documentBuffer: params.documentBuffer,
    selfieBuffer: params.selfieBuffer ?? null,
    ipAddress: params.ipAddress,
  });

  // Poll up to 25 seconds for background worker completion
  let row: Record<string, unknown> | null = null;
  for (let i = 0; i < 50; i++) {
    const res = await pool.query(
      `SELECT id, doc_type, status, is_signed, admin_approved, risk_score,
              id_number_masked, extracted_data_enc, decision_reason
       FROM documents
       WHERE id = $1`,
      [created.id]
    );
    const candidate = res.rows[0];
    if (
      candidate &&
      candidate.status !== "QUEUED" &&
      candidate.status !== "PROCESSING"
    ) {
      row = candidate;
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  if (!row) {
    return {
      documentId: created.id,
      status: "PROCESSING",
      acceptedIntoLocker: false,
      riskScore: null,
      reasons: ["Screening still in progress; check status later."],
      isSigned: false,
      adminApproved: false,
      idNumberMasked: null,
      message: "Document is still being screened.",
    };
  }

  return buildLockerResponse(row, true);
}

export async function getLockerStatus(documentId: string): Promise<LockerScreenResult> {
  const res = await pool.query(
    `SELECT id, doc_type, status, is_signed, admin_approved, risk_score,
            id_number_masked, extracted_data_enc, decision_reason
     FROM documents
     WHERE id = $1`,
    [documentId]
  );
  if (!res.rowCount) {
    throw Object.assign(new Error("Document not found"), { statusCode: 404 });
  }
  return buildLockerResponse(res.rows[0], true);
}

async function buildLockerResponse(
  row: Record<string, unknown>,
  syncDb: boolean
): Promise<LockerScreenResult> {
  const docId = String(row.id);
  const status = String(row.status);
  const isSigned = Boolean(row.is_signed);
  const adminApproved = Boolean(row.admin_approved);
  const riskScore =
    row.risk_score !== null && row.risk_score !== undefined
      ? Number(row.risk_score)
      : null;

  const accepted =
    status === "VERIFIED" || (adminApproved && status !== "REJECTED");

  const checksRes = await pool.query(
    `SELECT details_json FROM verification_checks WHERE document_id = $1`,
    [docId]
  );
  const reasons: string[] = [];
  if (row.decision_reason) reasons.push(String(row.decision_reason));
  for (const c of checksRes.rows) {
    const det = c.details_json as { reasons?: string[] } | null;
    if (Array.isArray(det?.reasons)) {
      for (const r of det.reasons) {
        if (!reasons.includes(r)) reasons.push(r);
      }
    }
  }

  if (syncDb && accepted) {
    let holderName: string | null = null;
    if (row.extracted_data_enc) {
      try {
        const parsed = JSON.parse(
          decryptText(String(row.extracted_data_enc))
        ) as Record<string, { value?: string }>;
        holderName = parsed.full_name?.value ?? null;
      } catch {
        holderName = null;
      }
    }
    await pool.query(
      `INSERT INTO locker_items
        (document_id, doc_type, holder_name, id_number_masked, verification_status, risk_score)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (document_id) DO UPDATE SET
         verification_status = EXCLUDED.verification_status,
         risk_score = EXCLUDED.risk_score`,
      [
        docId,
        String(row.doc_type),
        holderName,
        (row.id_number_masked as string | null) ?? null,
        status,
        riskScore,
      ]
    );
  } else if (syncDb && !accepted) {
    await pool.query("DELETE FROM locker_items WHERE document_id = $1", [
      docId,
    ]);
  }

  await recordAudit({
    actorRole: "locker_service",
    action: accepted ? "LOCKER_ACCEPTED" : "LOCKER_REJECTED_OR_HELD",
    resourceType: "document",
    resourceId: docId,
    metadata: { status, riskScore },
  });

  return {
    documentId: docId,
    status,
    acceptedIntoLocker: accepted,
    riskScore,
    reasons,
    isSigned,
    adminApproved,
    idNumberMasked: (row.id_number_masked as string | null) ?? null,
    message: accepted
      ? "Accepted into Mock Document Locker (Verified or Admin-Approved)."
      : "Not accepted into locker: only Verified or Admin-approved documents are allowed.",
  };
}

export async function listLockerItems() {
  const res = await pool.query(
    `SELECT l.id, l.document_id, l.doc_type, l.holder_name, l.id_number_masked,
            l.verification_status, l.risk_score, l.accepted_at
     FROM locker_items l
     JOIN documents d ON d.id = l.document_id
     WHERE d.status = 'VERIFIED' OR (d.admin_approved = TRUE AND d.status <> 'REJECTED')
     ORDER BY l.accepted_at DESC
     LIMIT 50`
  );
  return res.rows;
}
