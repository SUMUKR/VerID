# VeriID — Software Requirements Specification (SRS)

## 1. Purpose & Scope
**VeriID** is a Digital Identity and Document Verification System that authenticates synthetic/sample documents, detects suspected fraud signals, protects user privacy, and acts as a fraud-screening gateway for a mock document locker (**CivicVault**).

> **Simulation & Ethics Notice:** VeriID uses only synthetic documents and faces marked `"SAMPLE"`. Simulated components (Mock Issuer Registry, CivicVault Mock Locker, Issuer Script, heuristic tampering/face/liveness checks) are explicitly labeled. Fraud detection is probabilistic and **never claimed to be 100% accurate**.

## 2. User Roles (Strictly Two Roles)
1. **User:** Signs up (always `user` role), logs in (with optional TOTP 2FA), changes password (signing out other sessions), uploads 1–5 documents via drag-and-drop or step-by-step wizard, tracks live WebSocket progress, corrects OCR fields, appeals `REJECTED`/`NOT_AUTHENTICATED` results, proceeds to the sample Next Step form when eligible, shares consent-based QR proofs, and deletes their own documents.
2. **Admin:** Seeded via `.env` (`jrohangowda@gmail.com`, single admin enforced). Handles user appeals (`OPEN`) and views verification/audit reports. Automatic screening never waits for Admin.

## 3. Functional Requirements
- **FR-1 (Auth & Sessions):** Argon2id password hashing, JWT with `token_version` invalidation on password change, optional TOTP 2FA, Redis rate limiting, and immutable `audit_logs`.
- **FR-2 (Multi-Format & Magic-Byte Validation):** Accepts 1–5 files per upload (max 10 MB each) in JPG, PNG, WEBP, BMP, TIFF, HEIC, multi-page PDF, and DOCX, validated by magic bytes/headers.
- **FR-3 (Image Quality & OCR):** OpenCV deskew, denoise, blur/glare/crop detection (`RETAKE`), and Tesseract OCR with per-field confidence and user-correction recheck.
- **FR-4 (Document Authentication & Mock Registry):** Ed25519 QR signature verification cross-checked against printed OCR fields (`doc_id`, `full_name`, `dob`) and checked against `/api/v1/mock-registry` (`ACTIVE`, `REVOKED`, `STOLEN`, `EXPIRED`).
- **FR-5 (Fraud & False Identity Detection):** ELA, ORB copy-move, EXIF software metadata warnings, face matching (Photo IDs only; strictly fails if no face is found on the ID), duplicate file hash, reused ID across accounts/different names, and 0–100 risk score.
- **FR-6 (Automatic Decisioning):** Strictly `VERIFIED`, `REJECTED`, `NOT_AUTHENTICATED`, or `RETAKE` (plus `PASSED_SCREENING` only when Admin approves an unsigned appeal).
- **FR-7 (Mock Document Locker & Next Step):** `/api/v1/locker/screen` (secured via `X-Locker-Api-Key`) and `/api/v1/documents/:id/next-step` allow only `VERIFIED` or `admin_approved` (non-rejected) documents.
- **FR-8 (Privacy & Deletion):** AES-256-GCM encryption at rest, masked IDs, consent QR sharing with expiry/revocation and no-login `/share/:token` view, and owner-only document deletion keeping only a non-personal audit record.
