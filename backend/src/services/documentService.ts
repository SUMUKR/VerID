import { env } from "../config/env.js";
import { pool, withTransaction } from "../db/pool.js";
import { enqueueVerificationJob } from "../queue/verificationQueue.js";
import {
  decryptText,
  encryptText,
  hmacIdNumber,
  maskIdNumber,
  sha256Hex,
} from "../utils/crypto.js";
import { recordAudit } from "./auditService.js";
import { saveEncryptedFile, deleteEncryptedFile } from "./storageService.js";

export async function createDocumentSubmission(params: {
  userId: string;
  docType: string;
  documentBuffer: Buffer;
  selfieBuffer?: Buffer | null;
  ipAddress?: string;
}) {
  const fileSha256 = sha256Hex(params.documentBuffer);
  const fileEncPath = await saveEncryptedFile(params.documentBuffer, "doc");
  const selfieEncPath = params.selfieBuffer
    ? await saveEncryptedFile(params.selfieBuffer, "selfie")
    : "";

  const doc = await withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO documents
        (user_id, doc_type, status, file_enc_path, selfie_enc_path, file_sha256)
       VALUES ($1, $2, 'QUEUED', $3, $4, $5)
       RETURNING id, doc_type, status, created_at`,
      [params.userId, params.docType, fileEncPath, selfieEncPath, fileSha256]
    );
    const created = res.rows[0];

    await client.query(
      `INSERT INTO verification_checks (document_id, stage, status)
       VALUES
         ($1, 'QUALITY', 'PENDING'),
         ($1, 'OCR', 'PENDING'),
         ($1, 'TAMPER', 'PENDING'),
         ($1, 'FACE_LIVENESS', 'PENDING'),
         ($1, 'SIGNATURE', 'PENDING'),
         ($1, 'DATA_ANOMALY', 'PENDING')`,
      [created.id]
    );
    return created;
  });

  await enqueueVerificationJob({
    documentId: doc.id,
    userId: params.userId,
  });

  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "DOCUMENT_UPLOADED",
    resourceType: "document",
    resourceId: doc.id,
    ipAddress: params.ipAddress,
    metadata: { docType: params.docType },
  });

  return doc;
}

export async function listUserDocuments(params: {
  userId: string;
  page: number;
  limit: number;
}) {
  const offset = (params.page - 1) * params.limit;
  const [rowsRes, countRes] = await Promise.all([
    pool.query(
      `SELECT id, doc_type, status, id_number_masked, decision_reason, created_at, updated_at
       FROM documents
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [params.userId, params.limit, offset]
    ),
    pool.query(
      "SELECT COUNT(*)::int AS total FROM documents WHERE user_id = $1",
      [params.userId]
    ),
  ]);

  const total = countRes.rows[0]?.total ?? 0;
  return {
    items: rowsRes.rows,
    page: params.page,
    limit: params.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}

function maskExtractedFields(rawJson: string | null) {
  if (!rawJson) return null;
  const fields = JSON.parse(rawJson) as Record<
    string,
    { value: string; confidence: number; userCorrected?: boolean }
  >;
  if (fields.id_number?.value) {
    fields.id_number = {
      ...fields.id_number,
      value: maskIdNumber(fields.id_number.value),
    };
  }
  return fields;
}

export async function getUserDocumentDetail(
  documentId: string,
  userId: string
) {
  const docRes = await pool.query(
    `SELECT id, doc_type, status, is_signed, admin_approved, risk_score, id_number_masked, extracted_data_enc, decision_reason, created_at, updated_at
     FROM documents
     WHERE id = $1 AND user_id = $2`,
    [documentId, userId]
  );

  if (!docRes.rowCount) {
    throw Object.assign(new Error("Document not found"), { statusCode: 404 });
  }

  const row = docRes.rows[0];
  const [checksRes, correctionsRes, ledgerRes, appealsRes, sharesRes] =
    await Promise.all([
      pool.query(
        `SELECT stage, status, confidence, details_json, attempt_count, duration_ms, updated_at
         FROM verification_checks
         WHERE document_id = $1
         ORDER BY created_at ASC`,
        [documentId]
      ),
      pool.query(
        `SELECT field_name, recheck_status, created_at
         FROM field_corrections
         WHERE document_id = $1
         ORDER BY created_at DESC`,
        [documentId]
      ),
      pool.query(
        `SELECT seq_num, event_type, entry_hash, prev_hash, created_at
         FROM ledger_entries
         WHERE document_id = $1
         ORDER BY seq_num DESC
         LIMIT 5`,
        [documentId]
      ),
      pool.query(
        `SELECT id, reason, status, admin_notes, resolved_at, created_at
         FROM appeals
         WHERE document_id = $1
         ORDER BY created_at DESC`,
        [documentId]
      ),
      pool.query(
        `SELECT id, claims_json, expires_at, revoked_at, created_at
         FROM share_tokens
         WHERE document_id = $1 AND user_id = $2
         ORDER BY created_at DESC`,
        [documentId, userId]
      ),
    ]);

  const extractedFields = row.extracted_data_enc
    ? maskExtractedFields(decryptText(row.extracted_data_enc))
    : null;

  return {
    id: row.id,
    docType: row.doc_type,
    status: row.status,
    isSigned: row.is_signed,
    adminApproved: Boolean(row.admin_approved),
    riskScore: row.risk_score,
    idNumberMasked: row.id_number_masked,
    decisionReason: row.decision_reason,
    extractedFields,
    checks: checksRes.rows.map((c) => ({
      ...c,
      details_json:
        c.stage === "OCR" && c.details_json?.fields
          ? {
              ...c.details_json,
              fields: undefined,
            }
          : c.details_json,
    })),
    corrections: correctionsRes.rows,
    ledger: ledgerRes.rows,
    appeals: appealsRes.rows,
    shares: sharesRes.rows,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function correctDocumentField(params: {
  documentId: string;
  userId: string;
  fieldName: "full_name" | "id_number" | "date_of_birth" | "expiry_date";
  correctedValue: string;
  ipAddress?: string;
}) {
  const docRes = await pool.query(
    `SELECT id, doc_type, extracted_data_enc, status
     FROM documents
     WHERE id = $1 AND user_id = $2`,
    [params.documentId, params.userId]
  );
  if (!docRes.rowCount) {
    throw Object.assign(new Error("Document not found"), { statusCode: 404 });
  }

  const row = docRes.rows[0];
  if (!row.extracted_data_enc) {
    throw Object.assign(
      new Error("No extracted OCR fields available to correct"),
      { statusCode: 400 }
    );
  }

  const fields = JSON.parse(decryptText(row.extracted_data_enc)) as Record<
    string,
    { value: string; confidence: number; userCorrected?: boolean }
  >;

  const originalValue = fields[params.fieldName]?.value ?? "";
  fields[params.fieldName] = {
    value: params.correctedValue.trim(),
    confidence: 100,
    userCorrected: true,
  };

  // Recheck fields via AI service
  const resp = await fetch(`${env.aiServiceUrl}/analyze/recheck-fields`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields, doc_type: row.doc_type }),
  });
  if (!resp.ok) {
    throw new Error("Failed to recheck corrected fields");
  }
  const validation = (await resp.json()) as {
    valid: boolean;
    warnings: string[];
  };

  const idRaw = fields.id_number?.value ?? "";
  const idMasked = idRaw ? maskIdNumber(idRaw) : null;
  const idHash = idRaw ? hmacIdNumber(idRaw) : null;
  const nextStatus = validation.valid ? "PASSED_SCREENING" : "NEEDS_REVIEW";
  const reason = validation.valid
    ? "User-corrected fields rechecked and passed screening. Fraud and signature checks are pending."
    : `Recheck flagged warnings: ${validation.warnings.join("; ")}`;

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO field_corrections
        (document_id, field_name, original_value_enc, corrected_value_enc, recheck_status)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        params.documentId,
        params.fieldName,
        encryptText(originalValue),
        encryptText(params.correctedValue.trim()),
        validation.valid ? "VALID" : "INVALID",
      ]
    );

    await client.query(
      `UPDATE documents
       SET extracted_data_enc = $1,
           id_number_masked = $2,
           id_number_hash = $3,
           status = $4,
           decision_reason = $5,
           updated_at = NOW()
       WHERE id = $6`,
      [
        encryptText(JSON.stringify(fields)),
        idMasked,
        idHash,
        nextStatus,
        reason,
        params.documentId,
      ]
    );
  });

  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "FIELD_CORRECTED_RECHECKED",
    resourceType: "document",
    resourceId: params.documentId,
    ipAddress: params.ipAddress,
    metadata: { fieldName: params.fieldName, valid: validation.valid },
  });

  return getUserDocumentDetail(params.documentId, params.userId);
}

export async function submitAppeal(params: {
  documentId: string;
  userId: string;
  reason: string;
  ipAddress?: string;
}) {
  const docRes = await pool.query(
    "SELECT id, status FROM documents WHERE id = $1 AND user_id = $2",
    [params.documentId, params.userId]
  );
  if (!docRes.rowCount) {
    throw Object.assign(new Error("Document not found"), { statusCode: 404 });
  }
  if (
    docRes.rows[0].status !== "REJECTED" &&
    docRes.rows[0].status !== "NOT_AUTHENTICATED"
  ) {
    throw Object.assign(
      new Error(
        "Appeals can only be submitted for Rejected or Not Authenticated documents"
      ),
      { statusCode: 400 }
    );
  }

  const res = await pool.query(
    `INSERT INTO appeals (document_id, user_id, reason, status)
     VALUES ($1, $2, $3, 'OPEN')
     RETURNING id, status, reason, created_at`,
    [params.documentId, params.userId, params.reason.trim()]
  );

  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "APPEAL_SUBMITTED",
    resourceType: "document",
    resourceId: params.documentId,
    ipAddress: params.ipAddress,
  });

  return res.rows[0];
}

export async function deleteUserDocument(params: {
  documentId: string;
  userId: string;
  ipAddress?: string;
}) {
  const deletedRow = await withTransaction(async (client) => {
    const docRes = await client.query(
      `SELECT id, doc_type, file_enc_path, selfie_enc_path
       FROM documents
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [params.documentId, params.userId]
    );
    if (!docRes.rowCount) {
      throw Object.assign(new Error("Document not found"), { statusCode: 404 });
    }
    const row = docRes.rows[0];

    // Revoke any active QR share tokens, then delete document (cascades checks, appeals, shares)
    await client.query(
      `UPDATE share_tokens SET revoked_at = NOW() WHERE document_id = $1 AND revoked_at IS NULL`,
      [params.documentId]
    );
    await client.query(
      `DELETE FROM documents WHERE id = $1 AND user_id = $2`,
      [params.documentId, params.userId]
    );

    return row as {
      id: string;
      doc_type: string;
      file_enc_path: string;
      selfie_enc_path: string;
    };
  });

  // Remove encrypted binary files from storage
  await Promise.all([
    deleteEncryptedFile(deletedRow.file_enc_path),
    deletedRow.selfie_enc_path
      ? deleteEncryptedFile(deletedRow.selfie_enc_path)
      : Promise.resolve(),
  ]);

  // Keep only a non-personal audit record
  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "DOCUMENT_DELETED",
    resourceType: "document",
    resourceId: params.documentId,
    ipAddress: params.ipAddress,
    metadata: { docType: deletedRow.doc_type },
  });

  return { deleted: true, id: params.documentId };
}

export async function getNextStepEligibility(
  documentId: string,
  userId: string
) {
  const res = await pool.query(
    `SELECT id, doc_type, status, is_signed, admin_approved, id_number_masked, extracted_data_enc, decision_reason
     FROM documents
     WHERE id = $1 AND user_id = $2`,
    [documentId, userId]
  );
  if (!res.rowCount) {
    throw Object.assign(new Error("Document not found"), { statusCode: 404 });
  }
  const row = res.rows[0];
  const allowed =
    row.status === "VERIFIED" ||
    (row.admin_approved === true && row.status !== "REJECTED");

  if (!allowed) {
    throw Object.assign(
      new Error(
        `Access denied: Only Verified or Admin-approved documents can proceed to the next step (current status: ${row.status}).`
      ),
      { statusCode: 403 }
    );
  }

  const fields = row.extracted_data_enc
    ? maskExtractedFields(decryptText(row.extracted_data_enc))
    : null;

  return {
    eligible: true,
    documentId: row.id,
    docType: row.doc_type,
    status: row.status,
    isSigned: row.is_signed,
    adminApproved: Boolean(row.admin_approved),
    idNumberMasked: row.id_number_masked,
    applicantName: fields?.full_name?.value ?? "",
  };
}

export async function submitNextStepApplication(params: {
  documentId: string;
  userId: string;
  purpose: string;
  contactEmail: string;
  ipAddress?: string;
}) {
  const elig = await getNextStepEligibility(params.documentId, params.userId);

  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "NEXT_STEP_APPLICATION_SUBMITTED",
    resourceType: "document",
    resourceId: params.documentId,
    ipAddress: params.ipAddress,
    metadata: {
      purpose: params.purpose,
      docType: elig.docType,
      status: elig.status,
    },
  });

  return {
    submitted: true,
    applicationRef: `APP-${params.documentId.slice(0, 8).toUpperCase()}`,
    documentId: params.documentId,
    status: elig.status,
    submittedAt: new Date().toISOString(),
  };
}
