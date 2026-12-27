import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

let cachedPublicKey: crypto.KeyObject | null = null;

function getIssuerPublicKey(): crypto.KeyObject | null {
  if (cachedPublicKey) return cachedPublicKey;
  const keyPath = path.resolve("keys/issuer_public.pem");
  if (!fs.existsSync(keyPath)) return null;
  const pem = fs.readFileSync(keyPath, "utf8");
  cachedPublicKey = crypto.createPublicKey(pem);
  return cachedPublicKey;
}

function canonicalJson(obj: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) {
    sorted[k] = obj[k];
  }
  return JSON.stringify(sorted);
}

export interface SignatureCheckResult {
  hasSignature: boolean;
  valid: boolean;
  alteredTextMismatch: boolean;
  payload: Record<string, unknown> | null;
  reason: string;
}

export function verifySignedQr(
  qrPayload: Record<string, unknown> | null,
  ocrFields: Record<string, { value: string; confidence: number }>
): SignatureCheckResult {
  if (!qrPayload || !qrPayload.payload || !qrPayload.sig) {
    return {
      hasSignature: false,
      valid: false,
      alteredTextMismatch: false,
      payload: null,
      reason: "No digital signature QR found (unsigned document)",
    };
  }

  const pubKey = getIssuerPublicKey();
  if (!pubKey) {
    return {
      hasSignature: true,
      valid: false,
      alteredTextMismatch: false,
      payload: null,
      reason: "Trusted issuer public key not configured",
    };
  }

  try {
    const payloadObj = qrPayload.payload as Record<string, unknown>;
    const sigBuf = Buffer.from(String(qrPayload.sig), "base64");
    const msgBuf = Buffer.from(canonicalJson(payloadObj), "utf8");
    const verified = crypto.verify(null, msgBuf, pubKey, sigBuf);

    if (!verified) {
      return {
        hasSignature: true,
        valid: false,
        alteredTextMismatch: false,
        payload: payloadObj,
        reason: "Digital signature verification failed (forged or tampered QR)",
      };
    }

    // Cross-check signed payload against OCR-extracted printed text
    const signedId = String(payloadObj.doc_id ?? "").trim().toUpperCase();
    const ocrId = String(ocrFields.id_number?.value ?? "").trim().toUpperCase();
    if (signedId && ocrId && signedId !== ocrId) {
      return {
        hasSignature: true,
        valid: false,
        alteredTextMismatch: true,
        payload: payloadObj,
        reason: `Altered document: Signed QR ID (${signedId}) does not match printed ID (${ocrId})`,
      };
    }

    const signedName = String(payloadObj.full_name ?? "").trim().toUpperCase();
    const ocrName = String(ocrFields.full_name?.value ?? "").trim().toUpperCase();
    if (signedName && ocrName && signedName !== ocrName) {
      return {
        hasSignature: true,
        valid: false,
        alteredTextMismatch: true,
        payload: payloadObj,
        reason: `Altered document: Signed QR name (${signedName}) does not match printed name (${ocrName})`,
      };
    }

    const signedDob = String(payloadObj.dob ?? "").trim();
    const ocrDob = String(ocrFields.date_of_birth?.value ?? "").trim();
    if (signedDob && ocrDob && signedDob !== ocrDob) {
      return {
        hasSignature: true,
        valid: false,
        alteredTextMismatch: true,
        payload: payloadObj,
        reason: `Altered document: Signed QR DOB (${signedDob}) does not match printed DOB (${ocrDob})`,
      };
    }

    return {
      hasSignature: true,
      valid: true,
      alteredTextMismatch: false,
      payload: payloadObj,
      reason: "Valid Ed25519 issuer signature verified and matches printed text",
    };
  } catch {
    return {
      hasSignature: true,
      valid: false,
      alteredTextMismatch: false,
      payload: null,
      reason: "Malformed digital signature payload",
    };
  }
}
