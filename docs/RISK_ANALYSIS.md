# VeriID — Risk Analysis & Mitigations

| ID | Risk | Likelihood | Impact | Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| R1 | **False positives in tampering detection (ELA/copy-move)** flagging genuine compressed scans | High | Medium | Treat ELA, copy-move, and metadata anomalies strictly as **warning signals** contributing to a `0–100` risk score, routing borderline cases (`30–69`) to Admin review rather than auto-rejecting. |
| R2 | **Check skipped or AI service timeout** leading to false approval | Medium | Critical | Enforce a **fail-closed** decision rule: if any required stage errors or times out after retries, status is `NEEDS_REVIEW` (never `VERIFIED` or `PASSED_SCREENING`). |
| R3 | **8 GB laptop memory exhaustion** from OpenCV + Tesseract + Docker | Medium | High | Set explicit `mem_limit` per container in `docker-compose.yml`, resize oversized images before CV processing, and run single-worker concurrency by default. |
| R4 | **Sensitive PII / ID image exposure** in storage, logs, or API | Low | Critical | Encrypt files and sensitive PII at rest (AES-256-GCM), mask ID numbers in responses/logs, use Argon2id for passwords, and enforce strict RBAC + audit logs. |
| R5 | **Concurrent admin review or ledger race conditions** | Low | High | Wrap ledger appends and admin case resolutions in PostgreSQL transactions with `SELECT ... FOR UPDATE` row locking. |
| R6 | **Slow or flaky network during mobile upload** | High | Medium | Compress images client-side before upload, show upload progress, and implement exponential-backoff retries. |
