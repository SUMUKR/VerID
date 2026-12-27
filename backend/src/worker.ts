import { Worker, Job } from "bullmq";
import { env } from "./config/env.js";
import { pool, withTransaction } from "./db/pool.js";
import { redis } from "./db/redis.js";
import {
  VERIFICATION_QUEUE_NAME,
  VerificationJobData,
} from "./queue/verificationQueue.js";
import { EVENT_CHANNEL } from "./realtime/socket.js";
import { appendLedgerEntry } from "./services/ledgerService.js";
import { checkMockRegistry } from "./services/mockRegistryService.js";
import { verifySignedQr } from "./services/signatureService.js";
import { readEncryptedFile } from "./services/storageService.js";
import {
  decryptText,
  encryptText,
  hmacIdNumber,
  maskIdNumber,
} from "./utils/crypto.js";
import { logger } from "./utils/logger.js";

async function publishEvent(
  userId: string,
  documentId: string,
  type: string,
  payload: Record<string, unknown>
) {
  await redis.publish(
    EVENT_CHANNEL,
    JSON.stringify({ userId, documentId, type, payload })
  );
}

async function upsertStage(
  documentId: string,
  stage: string,
  status: string,
  confidence: number | null,
  details: Record<string, unknown>,
  attempts: number,
  durationMs: number | null
) {
  await pool.query(
    `INSERT INTO verification_checks
      (document_id, stage, status, confidence, details_json, attempt_count, duration_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (document_id, stage) DO UPDATE SET
       status = EXCLUDED.status,
       confidence = EXCLUDED.confidence,
       details_json = EXCLUDED.details_json,
       attempt_count = EXCLUDED.attempt_count,
       duration_ms = EXCLUDED.duration_ms,
       updated_at = NOW()`,
    [
      documentId,
      stage,
      status,
      confidence,
      JSON.stringify(details),
      attempts,
      durationMs,
    ]
  );
}

async function postToAi<T>(endpoint: string, form: FormData): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const resp = await fetch(`${env.aiServiceUrl}${endpoint}`, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`AI service ${endpoint} returned HTTP ${resp.status}`);
    }
    return (await resp.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function processVerification(job: Job<VerificationJobData>) {
  const { documentId, userId } = job.data;
  const attempt = job.attemptsMade + 1;

  const docRes = await pool.query(
    "SELECT id, doc_type, file_enc_path, selfie_enc_path, file_sha256 FROM documents WHERE id = $1 AND user_id = $2",
    [documentId, userId]
  );
  if (!docRes.rowCount) {
    logger.warn("Document not found for job", { documentId });
    return;
  }

  const docRow = docRes.rows[0];

  await pool.query(
    "UPDATE documents SET status = 'PROCESSING', updated_at = NOW() WHERE id = $1",
    [documentId]
  );
  await upsertStage(documentId, "QUALITY", "RUNNING", null, {}, attempt, null);
  await publishEvent(userId, documentId, "STAGE_UPDATE", {
    status: "PROCESSING",
    stage: "QUALITY",
  });

  const t0 = Date.now();
  const docBuffer = await readEncryptedFile(docRow.file_enc_path);
  const selfieBuffer = docRow.selfie_enc_path
    ? await readEncryptedFile(docRow.selfie_enc_path)
    : null;

  // 1. Quality & OCR
  const qForm = new FormData();
  qForm.append(
    "document",
    new Blob([new Uint8Array(docBuffer)], { type: "application/octet-stream" }),
    "document.bin"
  );
  qForm.append("doc_type", docRow.doc_type);

  const qOcr = await postToAi<{
    quality: {
      passed: boolean;
      blur_score: number;
      retake_reasons: string[];
    };
    ocr: {
      overall_confidence: number;
      fields: Record<string, { value: string; confidence: number }>;
    } | null;
    validation: { valid: boolean; warnings: string[] };
  }>("/analyze/quality-ocr", qForm);

  await upsertStage(
    documentId,
    "QUALITY",
    qOcr.quality.passed ? "PASSED" : "FAILED",
    qOcr.quality.blur_score,
    qOcr.quality,
    attempt,
    Date.now() - t0
  );

  if (!qOcr.quality.passed) {
    const reason = qOcr.quality.retake_reasons.join("; ");
    await pool.query(
      `UPDATE documents SET status = 'RETAKE', decision_reason = $1, updated_at = NOW() WHERE id = $2`,
      [reason, documentId]
    );
    await publishEvent(userId, documentId, "COMPLETED", {
      status: "RETAKE",
      decisionReason: reason,
    });
    return;
  }

  const ocr = qOcr.ocr!;
  await upsertStage(
    documentId,
    "OCR",
    qOcr.validation.valid ? "PASSED" : "WARNING",
    ocr.overall_confidence,
    { fields: ocr.fields, validation: qOcr.validation },
    attempt,
    Date.now() - t0
  );

  // 2. Fraud, Tamper, Face Match & QR Decode
  await publishEvent(userId, documentId, "STAGE_UPDATE", {
    status: "PROCESSING",
    stage: "TAMPER",
  });
  const fForm = new FormData();
  fForm.append(
    "document",
    new Blob([new Uint8Array(docBuffer)], { type: "application/octet-stream" }),
    "document.bin"
  );
  if (selfieBuffer) {
    fForm.append(
      "selfie",
      new Blob([new Uint8Array(selfieBuffer)], { type: "application/octet-stream" }),
      "selfie.bin"
    );
  }
  fForm.append("doc_type", docRow.doc_type);

  const fraudAi = await postToAi<{
    tamper: {
      ela_mean: number;
      copy_move_matches: number;
      metadata_warnings: string[];
      boxes: Array<{ x: number; y: number; w: number; h: number; label: string }>;
      note: string;
    };
    face_liveness: {
      applicable: boolean;
      face_found_on_doc: boolean | null;
      face_similarity: number | null;
      face_match: boolean;
      liveness_passed: boolean;
      heuristic_note: string;
    };
    qr_payload: Record<string, unknown> | null;
    ai_risk_points: number;
    reasons: string[];
  }>("/analyze/fraud-face", fForm);

  await upsertStage(
    documentId,
    "TAMPER",
    fraudAi.tamper.boxes.length > 0 ? "WARNING" : "PASSED",
    null,
    fraudAi.tamper,
    attempt,
    Date.now() - t0
  );

  await upsertStage(
    documentId,
    "FACE_LIVENESS",
    !fraudAi.face_liveness.applicable
      ? "PASSED"
      : fraudAi.face_liveness.face_found_on_doc &&
          fraudAi.face_liveness.face_match &&
          fraudAi.face_liveness.liveness_passed
        ? "PASSED"
        : "WARNING",
    fraudAi.face_liveness.face_similarity !== null
      ? fraudAi.face_liveness.face_similarity * 100
      : null,
    fraudAi.face_liveness,
    attempt,
    Date.now() - t0
  );

  // 3. Digital Signature Verification
  const sigRes = verifySignedQr(fraudAi.qr_payload, ocr.fields);
  const sigStageStatus = sigRes.valid
    ? "PASSED"
    : sigRes.hasSignature
      ? "FAILED"
      : "WARNING";
  await upsertStage(
    documentId,
    "SIGNATURE",
    sigStageStatus,
    null,
    { ...sigRes },
    attempt,
    Date.now() - t0
  );

  // 4. Data Anomaly & Mock Issuer Registry Checks
  const idNumberRaw = ocr.fields.id_number?.value ?? "";
  const fullNameRaw = ocr.fields.full_name?.value ?? "";
  const dobRaw = ocr.fields.date_of_birth?.value ?? "";
  const idMasked = idNumberRaw ? maskIdNumber(idNumberRaw) : null;
  const idHash = idNumberRaw ? hmacIdNumber(idNumberRaw) : null;
  const extractedEnc = encryptText(JSON.stringify(ocr.fields));

  const registryCheck = checkMockRegistry({
    docId: idNumberRaw,
    fullName: fullNameRaw,
    dob: dobRaw,
  });

  const anomalyReasons: string[] = [];
  let anomalyPoints = 0;

  const [dupFileRes, velocityRes, reusedIdRes] = await Promise.all([
    pool.query(
      "SELECT COUNT(*)::int AS cnt FROM documents WHERE file_sha256 = $1 AND id <> $2",
      [docRow.file_sha256, documentId]
    ),
    pool.query(
      "SELECT COUNT(*)::int AS cnt FROM documents WHERE user_id = $1 AND created_at > NOW() - INTERVAL '10 minutes'",
      [userId]
    ),
    idHash
      ? pool.query(
          "SELECT user_id, extracted_data_enc FROM documents WHERE id_number_hash = $1 AND id <> $2 LIMIT 20",
          [idHash, documentId]
        )
      : Promise.resolve({
          rows: [] as Array<{
            user_id: string;
            extracted_data_enc: string | null;
          }>,
        }),
  ]);

  const isDuplicateDoc = (dupFileRes.rows[0]?.cnt ?? 0) > 0;
  const reusedRows = reusedIdRes.rows;
  const isReusedAcrossAccounts = reusedRows.some((r) => r.user_id !== userId);
  const isReusedByDifferentPerson = reusedRows.some((r) => {
    if (!r.extracted_data_enc || !fullNameRaw) return false;
    try {
      const prev = JSON.parse(decryptText(r.extracted_data_enc)) as Record<
        string,
        { value?: string }
      >;
      const prevName = (prev.full_name?.value ?? "").trim().toUpperCase();
      return (
        prevName.length > 0 && prevName !== fullNameRaw.trim().toUpperCase()
      );
    } catch {
      return false;
    }
  });
  const isReusedId = isReusedAcrossAccounts || isReusedByDifferentPerson;

  if (isDuplicateDoc) {
    anomalyPoints += 30;
    anomalyReasons.push("Duplicate document image already submitted");
  }
  if (isReusedAcrossAccounts) {
    anomalyPoints += 40;
    anomalyReasons.push(
      "False identity signal: ID number is used by another account"
    );
  }
  if (isReusedByDifferentPerson) {
    anomalyPoints += 45;
    anomalyReasons.push(
      "False identity signal: Same ID number used with a different person's name"
    );
  }
  if ((velocityRes.rows[0]?.cnt ?? 0) > 5) {
    anomalyPoints += 15;
    anomalyReasons.push("Unusual upload frequency detected");
  }
  if (!qOcr.validation.valid) {
    anomalyPoints += 25;
    anomalyReasons.push(...qOcr.validation.warnings);
  }

  const isRegistryBlocked =
    registryCheck.status === "REVOKED" ||
    registryCheck.status === "STOLEN" ||
    registryCheck.status === "EXPIRED";

  if (isRegistryBlocked) {
    anomalyPoints += 50;
    anomalyReasons.push(...registryCheck.reasons);
  } else if (registryCheck.found && !registryCheck.detailsMatched) {
    anomalyPoints += 35;
    anomalyReasons.push(...registryCheck.reasons);
  }

  await upsertStage(
    documentId,
    "DATA_ANOMALY",
    anomalyPoints > 0 ? "WARNING" : "PASSED",
    null,
    {
      anomalyPoints,
      reasons: anomalyReasons,
      mockRegistry: {
        simulated: true,
        found: registryCheck.found,
        status: registryCheck.status,
        detailsMatched: registryCheck.detailsMatched,
      },
    },
    attempt,
    Date.now() - t0
  );

  const riskScore = Math.min(100, fraudAi.ai_risk_points + anomalyPoints);
  const allReasons = [...fraudAi.reasons, ...anomalyReasons];

  // 5. Final Fail-Closed Automatic Decision Engine (no document waits for admin)
  let finalStatus: "VERIFIED" | "NOT_AUTHENTICATED" | "REJECTED";
  let decisionReason: string;

  if (sigRes.hasSignature && !sigRes.valid) {
    // Forged signature or altered printed text vs signed QR
    finalStatus = "REJECTED";
    decisionReason = sigRes.reason;
    allReasons.unshift(sigRes.reason);
  } else if (isRegistryBlocked) {
    // Revoked, stolen, or expired in Mock Issuer Registry
    finalStatus = "REJECTED";
    decisionReason = `Blocked: ${registryCheck.reasons.join("; ")}`;
  } else if (isReusedId || isDuplicateDoc) {
    // Reused or duplicate documents are blocked
    finalStatus = "REJECTED";
    decisionReason = `Blocked: ${anomalyReasons.join("; ")}`;
  } else if (registryCheck.found && !registryCheck.detailsMatched) {
    // False identity: name or DOB does not match mock registry
    finalStatus = "REJECTED";
    decisionReason = `False identity detected: ${registryCheck.reasons.join("; ")}`;
  } else if (
    fraudAi.face_liveness.applicable &&
    (!fraudAi.face_liveness.face_found_on_doc || !fraudAi.face_liveness.face_match)
  ) {
    // Face does not match ID or no face found on photo ID
    finalStatus = "REJECTED";
    decisionReason = `False identity detected: ${fraudAi.reasons.join("; ") || "Face does not match ID document"}`;
  } else if (riskScore >= 70) {
    finalStatus = "REJECTED";
    decisionReason = `Blocked (risk ${riskScore}/100): ${allReasons.join("; ")}`;
  } else if (!sigRes.valid) {
    // Unsigned or uncertain: Not Authenticated (not accepted by locker)
    finalStatus = "NOT_AUTHENTICATED";
    const regNote =
      registryCheck.found && registryCheck.status === "ACTIVE"
        ? " Mock registry record matched, but a registry match alone does not prove the file is original."
        : "";
    decisionReason = `Not Authenticated: No valid digital signature.${regNote}${
      allReasons.length ? ` Additional signals: ${allReasons.join("; ")}` : ""
    }`;
  } else if (riskScore >= 30 || !qOcr.validation.valid) {
    // Uncertain / warning signs: Not Authenticated
    finalStatus = "NOT_AUTHENTICATED";
    decisionReason = `Not Authenticated (uncertain, risk ${riskScore}/100): ${allReasons.join("; ")}`;
  } else {
    // Valid digital signature + printed text match + no fraud signs + not blocked in registry
    finalStatus = "VERIFIED";
    decisionReason =
      "Authentic: Valid Ed25519 signature, printed text matches signed data, and no fraud signs detected.";
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE documents
       SET status = $1,
           is_signed = $2,
           id_number_hash = $3,
           id_number_masked = $4,
           extracted_data_enc = $5,
           risk_score = $6,
           decision_reason = $7,
           updated_at = NOW()
       WHERE id = $8`,
      [
        finalStatus,
        sigRes.valid,
        idHash,
        idMasked,
        extractedEnc,
        riskScore,
        decisionReason,
        documentId,
      ]
    );

    if (finalStatus === "VERIFIED") {
      await appendLedgerEntry(client, {
        documentId,
        eventType: "VERIFIED",
        payload: {
          fileSha256: docRow.file_sha256,
          riskScore,
          issuer: sigRes.payload?.issuer ?? "VeriID-Sample-Authority",
        },
      });
    }
  });

  await publishEvent(userId, documentId, "COMPLETED", {
    status: finalStatus,
    riskScore,
    decisionReason,
  });
}

const worker = new Worker<VerificationJobData>(
  VERIFICATION_QUEUE_NAME,
  processVerification,
  {
    connection: { url: env.redisUrl },
    concurrency: 2,
  }
);

worker.on("failed", async (job, err) => {
  if (!job) return;
  logger.error("Verification job failed", {
    jobId: job.id,
    documentId: job.data.documentId,
    attemptsMade: job.attemptsMade,
    error: err.message,
  });

  if (job.attemptsMade >= (job.opts.attempts ?? 3)) {
    await upsertStage(
      job.data.documentId,
      "QUALITY",
      "ERROR",
      null,
      { error: err.message },
      job.attemptsMade,
      null
    );
    await pool.query(
      `UPDATE documents
       SET status = 'NOT_AUTHENTICATED',
           decision_reason = 'Automated screening encountered an error after retries. Document not authenticated.',
           updated_at = NOW()
       WHERE id = $1`,
      [job.data.documentId]
    );
    await publishEvent(job.data.userId, job.data.documentId, "COMPLETED", {
      status: "NOT_AUTHENTICATED",
      decisionReason: "Automated screening failed after retries.",
    });
  }
});

logger.info("VeriID background verification worker started");
