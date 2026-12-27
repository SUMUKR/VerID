import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import {
  correctDocumentField,
  createDocumentSubmission,
  deleteUserDocument,
  getNextStepEligibility,
  getUserDocumentDetail,
  listUserDocuments,
  submitAppeal,
  submitNextStepApplication,
} from "../../services/documentService.js";
import { createShareToken } from "../../services/shareService.js";
import {
  ALLOWED_DOC_TYPES,
  detectRealFileMime,
  isImageMime,
  PHOTO_ID_TYPES,
} from "../../utils/fileValidation.js";

export const documentRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB per file
    files: 6, // up to 5 documents + 1 selfie
  },
});

documentRouter.use(requireAuth, requireRole("user"));

documentRouter.post(
  "/",
  upload.fields([
    { name: "documents", maxCount: 5 },
    { name: "document", maxCount: 1 },
    { name: "selfie", maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      const files = req.files as
        | Record<string, Express.Multer.File[]>
        | undefined;
      const docFiles = [
        ...(files?.documents ?? []),
        ...(files?.document ?? []),
      ];
      const selfieFile = files?.selfie?.[0];

      if (docFiles.length === 0) {
        res
          .status(400)
          .json({ error: "At least 1 document file is required (max 5)" });
        return;
      }
      if (docFiles.length > 5) {
        res
          .status(400)
          .json({ error: "You can upload up to 5 document files at once" });
        return;
      }

      const body = z
        .object({
          docType: z.string().min(2).max(64),
          consentAccepted: z.enum(["true"]),
        })
        .parse(req.body);

      if (!ALLOWED_DOC_TYPES.has(body.docType)) {
        res.status(400).json({ error: "Unsupported document type" });
        return;
      }

      // Validate real magic bytes for every uploaded document
      for (const f of docFiles) {
        const realMime = detectRealFileMime(f.buffer);
        if (!realMime) {
          res.status(400).json({
            error: `Invalid or unsupported file content for "${f.originalname}". Accepted: JPG, PNG, WEBP, BMP, TIFF, HEIC, PDF, DOCX.`,
          });
          return;
        }
      }

      const isPhotoId = PHOTO_ID_TYPES.has(body.docType);
      if (isPhotoId && !selfieFile) {
        res
          .status(400)
          .json({ error: "A selfie image is required for photo ID documents" });
        return;
      }
      if (selfieFile) {
        const selfieMime = detectRealFileMime(selfieFile.buffer);
        if (!isImageMime(selfieMime)) {
          res.status(400).json({
            error:
              "Invalid selfie file content. Selfie must be a valid image (JPG, PNG, WEBP, BMP, TIFF, HEIC).",
          });
          return;
        }
      }

      const createdDocs = await Promise.all(
        docFiles.map((f) =>
          createDocumentSubmission({
            userId: req.user!.sub,
            docType: body.docType,
            documentBuffer: f.buffer,
            selfieBuffer: selfieFile?.buffer ?? null,
            ipAddress: req.ip,
          })
        )
      );

      res.status(202).json({
        document: createdDocs[0],
        documents: createdDocs,
      });
    } catch (err) {
      next(err);
    }
  }
);

documentRouter.get("/", async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 10)));
    const data = await listUserDocuments({
      userId: req.user!.sub,
      page,
      limit,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

documentRouter.get("/:id", async (req, res, next) => {
  try {
    const detail = await getUserDocumentDetail(
      String(req.params.id),
      req.user!.sub
    );
    res.json({ document: detail });
  } catch (err) {
    next(err);
  }
});

documentRouter.patch("/:id/fields", async (req, res, next) => {
  try {
    const body = z
      .object({
        fieldName: z.enum([
          "full_name",
          "id_number",
          "date_of_birth",
          "expiry_date",
        ]),
        correctedValue: z.string().min(1).max(120),
      })
      .parse(req.body);

    const updated = await correctDocumentField({
      documentId: String(req.params.id),
      userId: req.user!.sub,
      fieldName: body.fieldName,
      correctedValue: body.correctedValue,
      ipAddress: req.ip,
    });
    res.json({ document: updated });
  } catch (err) {
    next(err);
  }
});

documentRouter.post("/:id/appeal", async (req, res, next) => {
  try {
    const { reason } = z
      .object({ reason: z.string().min(5).max(500) })
      .parse(req.body);
    const appeal = await submitAppeal({
      documentId: String(req.params.id),
      userId: req.user!.sub,
      reason,
      ipAddress: req.ip,
    });
    res.status(201).json({ appeal });
  } catch (err) {
    next(err);
  }
});

documentRouter.post("/:id/share", async (req, res, next) => {
  try {
    const body = z
      .object({
        ttlMinutes: z.number().int().min(5).max(1440).default(60),
        claims: z.object({
          over_18: z.boolean().default(true),
          full_name: z.boolean().default(false),
          doc_type: z.boolean().default(true),
          status: z.boolean().default(true),
        }),
      })
      .parse(req.body);

    const share = await createShareToken({
      documentId: String(req.params.id),
      userId: req.user!.sub,
      claims: body.claims,
      ttlMinutes: body.ttlMinutes,
      ipAddress: req.ip,
    });
    res.status(201).json(share);
  } catch (err) {
    next(err);
  }
});

documentRouter.delete("/:id", async (req, res, next) => {
  try {
    const result = await deleteUserDocument({
      documentId: String(req.params.id),
      userId: req.user!.sub,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

documentRouter.get("/:id/next-step", async (req, res, next) => {
  try {
    const data = await getNextStepEligibility(
      String(req.params.id),
      req.user!.sub
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
});

documentRouter.post("/:id/next-step", async (req, res, next) => {
  try {
    const body = z
      .object({
        purpose: z.string().min(3).max(200),
        contactEmail: z.string().email(),
        declarationAccepted: z.literal(true),
      })
      .parse(req.body);

    const receipt = await submitNextStepApplication({
      documentId: String(req.params.id),
      userId: req.user!.sub,
      purpose: body.purpose,
      contactEmail: body.contactEmail,
      ipAddress: req.ip,
    });
    res.status(201).json(receipt);
  } catch (err) {
    next(err);
  }
});
