import crypto from "node:crypto";
import { Request, Response, NextFunction, Router } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { requireAuth } from "../../middleware/auth.js";
import {
  getLockerStatus,
  listLockerItems,
  screenForLocker,
} from "../../services/lockerService.js";
import {
  ALLOWED_DOC_TYPES,
  detectRealFileMime,
  isImageMime,
  PHOTO_ID_TYPES,
} from "../../utils/fileValidation.js";

export const lockerRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 2 },
});

function requireLockerApiKey(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const provided = req.headers["x-locker-api-key"];
  if (typeof provided !== "string") {
    res.status(401).json({ error: "Missing X-Locker-Api-Key header" });
    return;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(env.lockerApiKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Invalid locker API key" });
    return;
  }
  next();
}

async function resolveLockerServiceUserId(): Promise<string> {
  const res = await pool.query(
    "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role='user' THEN 0 ELSE 1 END, created_at ASC LIMIT 1"
  );
  if (!res.rowCount) {
    throw Object.assign(new Error("No active user account available"), {
      statusCode: 500,
    });
  }
  return res.rows[0].id;
}

async function handleLockerScreen(
  req: Request,
  res: Response,
  actorUserId: string
) {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const docFile = files?.document?.[0];
  const selfieFile = files?.selfie?.[0];

  if (!docFile) {
    res.status(400).json({ error: "Document file is required" });
    return;
  }

  const body = z
    .object({ docType: z.string().min(2).max(64).default("SAMPLE_NATIONAL_ID") })
    .parse(req.body);

  if (!ALLOWED_DOC_TYPES.has(body.docType)) {
    res.status(400).json({ error: "Unsupported document type" });
    return;
  }

  if (!detectRealFileMime(docFile.buffer)) {
    res.status(400).json({ error: "Invalid or unsupported document file content" });
    return;
  }

  if (PHOTO_ID_TYPES.has(body.docType) && !selfieFile) {
    res
      .status(400)
      .json({ error: "Selfie image is required for photo ID screening" });
    return;
  }
  if (selfieFile && !isImageMime(detectRealFileMime(selfieFile.buffer))) {
    res.status(400).json({ error: "Invalid selfie image file content" });
    return;
  }

  const result = await screenForLocker({
    actorUserId,
    docType: body.docType,
    documentBuffer: docFile.buffer,
    selfieBuffer: selfieFile?.buffer ?? null,
    ipAddress: req.ip,
  });

  res.status(200).json(result);
}

// External Mock Document Locker API (secured by X-Locker-Api-Key)
lockerRouter.post(
  "/screen",
  requireLockerApiKey,
  upload.fields([
    { name: "document", maxCount: 1 },
    { name: "selfie", maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      const userId = await resolveLockerServiceUserId();
      await handleLockerScreen(req, res, userId);
    } catch (err) {
      next(err);
    }
  }
);

lockerRouter.get("/status/:documentId", requireLockerApiKey, async (req, res, next) => {
  try {
    const result = await getLockerStatus(String(req.params.documentId));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

lockerRouter.get("/items", requireLockerApiKey, async (_req, res, next) => {
  try {
    const items = await listLockerItems();
    res.json({ simulated: true, items });
  } catch (err) {
    next(err);
  }
});

// In-app Demo Locker endpoints (authenticated user/admin)
lockerRouter.post(
  "/demo/screen",
  requireAuth,
  upload.fields([
    { name: "document", maxCount: 1 },
    { name: "selfie", maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      await handleLockerScreen(req, res, req.user!.sub);
    } catch (err) {
      next(err);
    }
  }
);

lockerRouter.get("/demo/items", requireAuth, async (_req, res, next) => {
  try {
    const items = await listLockerItems();
    res.json({ simulated: true, items });
  } catch (err) {
    next(err);
  }
});
