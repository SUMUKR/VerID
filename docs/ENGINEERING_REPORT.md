# VeriID — Engineering Report, Test Results & Demo Script

## 1. Observed Test Results Table

All tests below were executed directly against the running Docker Compose containers (`verid-backend`, `verid-worker`, `verid-ai`, `verid-postgres`, `verid-redis`).

| Test Suite / Case | Input / Scenario | Expected Outcome | Observed Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Role Enforcement** | Public `/api/v1/auth/register` | Always `user` role | Created `user` role; `/api/v1/admin/*` returns `403` | Pass |
| **Single Admin & 2FA Reset** | `npm run reset:2fa -- jrohangowda@gmail.com` | 2FA disabled, password kept, QR setup ready | `totpEnabled: false`, `/2fa/setup` returned PNG QR | Pass |
| **Change Password** | `POST /api/v1/auth/change-password` | Reject weak/wrong; invalidate other sessions | Weak (`400`), wrong (`401`), other JWT (`401`) | Pass |
| **Genuine Signed ID** | `01_genuine_signed.png` + `sample_selfie.png` | `VERIFIED`, Locker accepted (`true`), `risk=0` | `VERIFIED`, `locker=true`, `risk=0` | Pass |
| **Forged Signature** | `02_fake_forged_sig.png` (attacker Ed25519 key) | `REJECTED`, Locker blocked (`false`) | `REJECTED`, `locker=false` | Pass |
| **Altered Printed Text** | `03_fake_altered_text.png` (valid QR, changed ID) | `REJECTED`, Locker blocked (`false`) | `REJECTED`, `locker=false` | Pass |
| **Revoked / Stolen / Expired** | `04_fake_revoked.png`, `05_fake_stolen.png`, `06_fake_expired.png` | `REJECTED`, Locker blocked (`false`) | `REJECTED`, `locker=false` | Pass |
| **Unsigned (Registry Match)** | `07_unsigned_registry_match.png` | `NOT_AUTHENTICATED`, Locker blocked (`false`) | `NOT_AUTHENTICATED`, `locker=false`, `risk=25` | Pass |
| **Blurry Image** | `sample_blurred.png` | `RETAKE`, Locker blocked (`false`) | `RETAKE`, `locker=false` | Pass |
| **Multi-Format Decoding** | `JPG, PNG, WEBP, BMP, TIFF, HEIC, 2-page PDF, DOCX` | Magic-byte valid + OCR ID extracted | All 8 formats parsed & extracted IDs | Pass |
| **Spoofed Extension** | Plain text bytes with `.png` name | Rejected by magic-byte check | `detect_real_mime` returned `None` | Pass |
| **Faceless Photo ID** | Photo ID without a face (`SAMPLE_AADHAAR`) | Face check strictly fails | `face_found_on_doc=False`, `face_match=False` | Pass |
| **Non-Photo Marksheet** | `SAMPLE_MARKSHEET` PDF without selfie | Face match skipped (`applicable=False`) | `applicable=False`, ID `MK-202601` extracted | Pass |
| **Admin Appeals & Reports** | `GET /api/v1/admin/overview` & `/queue` | Empty review queue; reports & appeals active | `reviews: []`, `statusCounts` returned | Pass |

---

## 2. 15 Engineering Challenges & Mitigations

| # | Challenge | Root Cause | Implemented Solution |
| :--- | :--- | :--- | :--- |
| 1 | **8 GB laptop RAM limit** | OpenCV + Tesseract + Docker containers can exceed 8 GB | Set strict `mem_limit` in `docker-compose.yml` (~2.5 GB total) and `NODE_OPTIONS` heap caps. |
| 2 | **Windows sandbox / Python version mismatch** | Host had Python 3.13 & 3.15; Docker needed 3.13 | Pinned `python:3.13-slim` in Dockerfile and built local `.venv` with Python 3.13. |
| 3 | **Public sign-up privilege escalation** | Client could send `role: "admin"` | Ignored client `role` in `authRoutes.ts`/`authService.ts`; seeded single admin from `.env`. |
| 4 | **Stateless JWT invalidation on password change** | Standard JWTs stay valid until expiry | Added `token_version` to `users` and verified `decoded.tv` in `requireAuth`. |
| 5 | **Spoofed file extensions** | Checking `.png`/MIME header alone is insecure | Added binary magic-byte & container checks (`fileValidation.ts`, `file_loader.py`). |
| 6 | **Multi-page PDF & DOCX handling** | OpenCV `imdecode` only reads raster images | Integrated `pymupdf` (150 DPI page rendering + native text) and `python-docx`. |
| 7 | **False-positive glare on clean cards** | Pure white backgrounds triggered HSV glare threshold | Tuned HSV clipping threshold (`V >= 252, S <= 12, ratio > 0.25`) and off-white card stock. |
| 8 | **Synthetic avatar face detection** | Haar cascade missed low-detail geometric sample faces | Added eye-pair + skin-tone HSV/dark-ratio fallback while still failing faceless IDs. |
| 9 | **Registry match illusion** | Unsigned scan matching registry could look "genuine" | Enforced `NOT_AUTHENTICATED` for unsigned scans with explicit disclaimer. |
| 10 | **Altered printed text on valid QR** | Valid QR signature alone doesn't prove printed text matches | Cross-checked signed QR `doc_id`, `full_name`, `dob` against OCR output. |
| 11 | **False identity (ID reuse)** | Same ID used across accounts or different names | Added keyed HMAC `id_number_hash` lookup comparing `user_id` and decrypted `full_name`. |
| 12 | **Tamper-evident ledger concurrency** | Concurrent appends could break hash chain | Wrapped `appendLedgerEntry` in PostgreSQL transaction with `SELECT ... FOR UPDATE`. |
| 13 | **User privacy on deletion** | Deleting DB rows alone leaves encrypted blobs or breaks audit | Deleted encrypted files on disk, revoked QR shares, and kept non-personal `audit_logs`. |
| 14 | **Real-time updates across containers** | BullMQ worker runs in a separate container from API | Bridged worker events to Socket.IO via Redis Pub/Sub (`verid:doc-events`). |
| 15 | **2FA recovery without DB wipe** | Admin locked out if authenticator device is lost | Added local CLI `npm run reset:2fa -- <email>` preserving password and data. |

---

## 3. Honest Limitations & Simulated Features
- **Simulated Issuer & Registry:** `issue_sample_doc.py` and `/api/v1/mock-registry` are local simulations using synthetic `"SAMPLE"` data, not real government PKI or live national databases.
- **Simulated Document Locker:** CivicVault (`/locker`) is a local mock consumer service demonstrating API gating.
- **Heuristic AI Checks:** ELA, ORB copy-move, HSV histogram face matching, and Laplacian liveness are lightweight OpenCV heuristics for 8 GB laptops—they are **not** deep-learning biometric or forensic models and are **never** 100% accurate.
- **OCR Accuracy on Low-Contrast/Custom Fonts:** Tesseract OCR can misread characters (e.g., `0` vs `O`) on stylized fonts, which is why the User Correction + Recheck flow is provided.

---

## 4. Future Scope
1. Integrate a dedicated deep-learning face embedding model (e.g., ONNX InsightFace) and active blink/head-turn liveness.
2. Support W3C Verifiable Credentials / ISO 18013-5 mDL standards and hardware HSM key storage.
3. Add automated `pg_dump` scheduled backups and Prometheus/Grafana observability.

---

## 5. 5-Minute Demo Script
- **0:00–0:45 (Intro & Auth):** Open `http://localhost:5173`. Explain the architecture and Sample Mode. Sign up a new user (always `user` role), then open the top-right **Account Menu** to show **Change Password** and **2FA QR Setup**.
- **0:45–1:45 (Drag & Drop + Multi-Format Upload):** On the User Dashboard, drag and drop `01_genuine_signed.png` + `sample_selfie.png` into **Add Documents**, accept consent, and submit. Watch the live WebSocket timeline reach `VERIFIED` (`risk 0/100`) and unlock **Proceed to Next Step**.
- **1:45–2:45 (Fraud & Quality Rejection):** Upload `02_fake_forged_sig.png` or `03_fake_altered_text.png` -> automatically `REJECTED` with exact reason. Upload `sample_blurred.png` -> `RETAKE`. Upload `07_unsigned_registry_match.png` -> `NOT_AUTHENTICATED` (explaining that a registry match alone does not prove originality).
- **2:45–3:45 (CivicVault Mock Locker):** Open `/locker` in the navbar. Show that `01_genuine_signed.png` is **Accepted into Mock Locker**, while `07_unsigned_registry_match.png` (`NOT_AUTHENTICATED`) and `02_fake_forged_sig.png` (`REJECTED`) are **Blocked**.
- **3:45–4:30 (Admin Appeals & Reports):** Appeal the `NOT_AUTHENTICATED` document as the user. Sign in as Admin (`jrohangowda@gmail.com`) -> show **Verification Status Report**, open the **Appeal**, approve it, and show it is now accepted in `/locker`.
- **4:30–5:00 (Privacy & Deletion):** Open a verified document, generate a consent-based **QR Proof** (`over_18` only, no DOB), open `/share/:token` without logging in, revoke it, and delete the test document with the confirmation modal.
