# VeriID — Quality Requirements Traceability Matrix

| Quality Requirement | How the Design Meets It |
| :--- | :--- |
| **Fast responses, pagination & caching** | Cursor/limit-offset pagination on `/api/v1/documents` and `/api/v1/admin/queue`; Redis caching for dashboard summaries and public QR tokens. |
| **Scalable, stateless services + workers** | Node.js API holds no in-memory session state (JWT + Redis); BullMQ workers and FastAPI AI service scale horizontally. |
| **Slow network resilience** | Client-side Canvas image compression, XHR/fetch upload progress tracking, and automatic retry with backoff. |
| **Consistent data & safe concurrency** | PostgreSQL ACID transactions with `SELECT ... FOR UPDATE` on `ledger_entries` and `documents.locked_by` during admin review. |
| **Versioned REST API + Mock Gov Registry** | All endpoints prefixed `/api/v1/`; simulated registry exposed at `/api/v1/mock-registry/verify` with clear `[SIMULATED]` labels. |
| **Health checks, auto-restart, backups, timeouts & recovery** | `/health` endpoints on API and AI service, Docker `restart: unless-stopped`, BullMQ job timeouts + exponential retry + failed-job recovery, and `scripts/backup_db.sh`. |
| **Real-time status updates** | Socket.IO / WebSockets room per `documentId` and `userId`, backed by persisted `verification_checks` rows so users can leave and return. |
| **Indexed DB queries & 8 GB laptop footprint** | Targeted B-tree indexes on `user_id`, `status`, `file_sha256`, `id_number_hash`, and `audit_logs`; Docker Compose total memory limits ~4 GB. |
| **Clean modular code, logs, migrations & README** | Layered `routes -> controllers -> services -> repositories`, structured JSON logging (PII-masked), sequential SQL migrations, and root `README.md`. |
