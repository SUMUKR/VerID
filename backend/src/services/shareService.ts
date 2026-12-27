import crypto from "node:crypto";
import QRCode from "qrcode";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { decryptText, sha256Hex } from "../utils/crypto.js";
import { recordAudit } from "./auditService.js";

export interface ShareClaimsSelection {
  over_18: boolean;
  full_name: boolean;
  doc_type: boolean;
  status: boolean;
}

function isOver18(dobStr: string | undefined): boolean | null {
  if (!dobStr) return null;
  const parsed = new Date(dobStr);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const m = now.getUTCMonth() - parsed.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age--;
  }
  return age >= 18;
}

export async function createShareToken(params: {
  documentId: string;
  userId: string;
  claims: ShareClaimsSelection;
  ttlMinutes: number;
  ipAddress?: string;
}) {
  const docRes = await pool.query(
    `SELECT id, status FROM documents WHERE id = $1 AND user_id = $2`,
    [params.documentId, params.userId]
  );
  if (!docRes.rowCount) {
    throw Object.assign(new Error("Document not found"), { statusCode: 404 });
  }
  const st = docRes.rows[0].status;
  if (st !== "VERIFIED" && st !== "PASSED_SCREENING") {
    throw Object.assign(
      new Error("Only Verified or Passed Screening documents can be shared"),
      { statusCode: 400 }
    );
  }

  const rawToken = crypto.randomBytes(24).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + params.ttlMinutes * 60 * 1000);

  const ins = await pool.query(
    `INSERT INTO share_tokens (document_id, user_id, token_hash, claims_json, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, expires_at, created_at`,
    [
      params.documentId,
      params.userId,
      tokenHash,
      JSON.stringify(params.claims),
      expiresAt,
    ]
  );

  const shareUrl = `${env.corsOrigin}/share/${rawToken}`;
  const qrDataUrl = await QRCode.toDataURL(shareUrl);

  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "SHARE_TOKEN_CREATED",
    resourceType: "document",
    resourceId: params.documentId,
    ipAddress: params.ipAddress,
    metadata: { ttlMinutes: params.ttlMinutes },
  });

  return {
    tokenId: ins.rows[0].id,
    shareUrl,
    qrDataUrl,
    expiresAt: ins.rows[0].expires_at,
    claims: params.claims,
  };
}

export async function revokeShareToken(params: {
  tokenId: string;
  userId: string;
  ipAddress?: string;
}) {
  const res = await pool.query(
    `UPDATE share_tokens
     SET revoked_at = NOW()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING id, document_id, revoked_at`,
    [params.tokenId, params.userId]
  );
  if (!res.rowCount) {
    throw Object.assign(new Error("Share token not found or already revoked"), {
      statusCode: 404,
    });
  }

  await recordAudit({
    actorId: params.userId,
    actorRole: "user",
    action: "SHARE_TOKEN_REVOKED",
    resourceType: "share_token",
    resourceId: params.tokenId,
    ipAddress: params.ipAddress,
  });

  return res.rows[0];
}

export async function resolvePublicShareToken(rawToken: string) {
  const tokenHash = sha256Hex(rawToken);
  const res = await pool.query(
    `SELECT st.id, st.claims_json, st.expires_at, st.revoked_at,
            d.doc_type, d.status, d.is_signed, d.extracted_data_enc, d.updated_at
     FROM share_tokens st
     JOIN documents d ON d.id = st.document_id
     WHERE st.token_hash = $1`,
    [tokenHash]
  );

  if (!res.rowCount) {
    throw Object.assign(new Error("Shared verification link not found"), {
      statusCode: 404,
    });
  }

  const row = res.rows[0];
  if (row.revoked_at) {
    return { valid: false, reason: "This verification share has been revoked." };
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return { valid: false, reason: "This verification share has expired." };
  }

  const sel = row.claims_json as ShareClaimsSelection;
  const fields = row.extracted_data_enc
    ? (JSON.parse(decryptText(row.extracted_data_enc)) as Record<
        string,
        { value: string }
      >)
    : {};

  const disclosedClaims: Record<string, unknown> = {};
  if (sel.status) disclosedClaims.verification_status = row.status;
  if (sel.doc_type) disclosedClaims.document_type = row.doc_type;
  if (sel.full_name) {
    disclosedClaims.full_name = fields.full_name?.value ?? "Unavailable";
  }
  if (sel.over_18) {
    disclosedClaims.over_18 = isOver18(fields.date_of_birth?.value);
  }

  return {
    valid: true,
    isSigned: row.is_signed,
    status: row.status,
    expiresAt: row.expires_at,
    claims: disclosedClaims,
  };
}
