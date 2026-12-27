# VeriID — Sprint Backlog

## Sprint 1: Design Documents, UI Design & Authentication (Completed)
- [x] Architecture, DB schema, and Agile sprint plan
- [x] Software Engineering Docs (`SRS.md`, `DIAGRAMS.md`, `RISK_ANALYSIS.md`, `QUALITY_REQUIREMENTS.md`, `README.md`)
- [x] Monorepo scaffold + `docker-compose.yml` (8 GB memory limits, health checks)
- [x] PostgreSQL initial migration (`001_init.sql`) with all tables & indexes
- [x] Node.js + TypeScript backend: Argon2id USER-only signup, admin seed script, JWT, TOTP 2FA, rate limiting, audit logging
- [x] React + TypeScript + Tailwind frontend: deep blue theme, Light/Dark mode, Landing page, Auth pages, separate User & Admin dashboards

## Sprint 2: Upload, Image Quality, OCR, Background Queue & Live Status (Completed)
- [x] Step-by-step Upload Wizard (Document + Selfie) with camera capture, client compression, progress bar, and network retry
- [x] AES-256-GCM encrypted file storage service
- [x] Redis + BullMQ background worker + Socket.IO live timeline & notifications
- [x] Python 3.13 FastAPI + OpenCV + Tesseract service: deskew, denoise, blur/glare/crop detection (`RETAKE`), OCR with per-field confidence, format/date validation
- [x] User Dashboard (paginated) + Live Verification Timeline + Field Correction recheck flow

## Sprint 3 (Final): Fraud Detection, Signed Sample, Admin Review & QR Sharing (Completed)
- [x] `scripts/issue_sample_doc.py`: synthetic `"SAMPLE"` ID generator with Ed25519 signature & signed QR code
- [x] Signature/QR verification + tamper-evident hash-chained ledger (`VERIFIED` only for valid signed documents)
- [x] Fraud & anomaly checks: ELA, copy-move, EXIF metadata, face/liveness heuristic, duplicate/reused ID/velocity, 0–100 risk score, warning boxes
- [x] Admin Review & Appeals console with bounding-box overlay and transactional locking
- [x] Consent-based QR sharing (selective claims like `over_18` without DOB, expiry, revocation) + Public no-login QR result page
