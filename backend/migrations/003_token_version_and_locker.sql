-- 003_token_version_and_locker.sql
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS locker_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
    doc_type VARCHAR(64) NOT NULL,
    holder_name VARCHAR(255),
    id_number_masked VARCHAR(32),
    verification_status VARCHAR(32) NOT NULL,
    risk_score INTEGER,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locker_items_accepted ON locker_items (accepted_at DESC);
