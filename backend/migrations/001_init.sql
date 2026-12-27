-- VeriID Initial Schema Migration (001_init.sql)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users (strictly two roles: user, admin)
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    totp_secret_enc TEXT,
    totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    consent_given_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_active_email ON users (email) WHERE deleted_at IS NULL;

-- 2. Documents
CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    doc_type VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'QUEUED' CHECK (
        status IN ('QUEUED', 'PROCESSING', 'VERIFIED', 'PASSED_SCREENING', 'NEEDS_REVIEW', 'REJECTED', 'RETAKE')
    ),
    is_signed BOOLEAN NOT NULL DEFAULT FALSE,
    file_enc_path TEXT NOT NULL,
    selfie_enc_path TEXT NOT NULL,
    file_sha256 CHAR(64) NOT NULL,
    id_number_hash CHAR(64),
    id_number_masked VARCHAR(32),
    extracted_data_enc TEXT,
    risk_score INTEGER CHECK (risk_score >= 0 AND risk_score <= 100),
    decision_reason TEXT,
    locked_by UUID REFERENCES users(id),
    locked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_user_created ON documents (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_status_created ON documents (status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents (file_sha256);
CREATE INDEX IF NOT EXISTS idx_documents_id_hash ON documents (id_number_hash) WHERE id_number_hash IS NOT NULL;

-- 3. Verification Checks (per stage)
CREATE TABLE IF NOT EXISTS verification_checks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    stage VARCHAR(32) NOT NULL CHECK (
        stage IN ('QUALITY', 'OCR', 'SIGNATURE', 'TAMPER', 'FACE_LIVENESS', 'DATA_ANOMALY')
    ),
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (
        status IN ('PENDING', 'RUNNING', 'PASSED', 'WARNING', 'FAILED', 'ERROR')
    ),
    confidence REAL,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, stage)
);

CREATE INDEX IF NOT EXISTS idx_checks_doc_stage ON verification_checks (document_id, stage);

-- 4. Field Corrections (user-edited OCR fields flagged for recheck)
CREATE TABLE IF NOT EXISTS field_corrections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    field_name VARCHAR(64) NOT NULL,
    original_value_enc TEXT,
    corrected_value_enc TEXT NOT NULL,
    recheck_status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (recheck_status IN ('PENDING', 'VALID', 'INVALID')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corrections_doc ON field_corrections (document_id);

-- 5. Tamper-Evident Hash-Chained Ledger
CREATE TABLE IF NOT EXISTS ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seq_num BIGSERIAL UNIQUE NOT NULL,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    event_type VARCHAR(32) NOT NULL CHECK (event_type IN ('VERIFIED', 'REVOKED', 'APPEAL_RESOLVED')),
    payload_hash CHAR(64) NOT NULL,
    prev_hash CHAR(64) NOT NULL,
    entry_hash CHAR(64) UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_doc ON ledger_entries (document_id, seq_num DESC);

-- 6. Appeals
CREATE TABLE IF NOT EXISTS appeals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES users(id),
    admin_notes TEXT,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals (status, created_at ASC);

-- 7. Consent-Based QR Share Tokens
CREATE TABLE IF NOT EXISTS share_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash CHAR(64) UNIQUE NOT NULL,
    claims_json JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_share_tokens_doc ON share_tokens (document_id, revoked_at);

-- 8. Immutable Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(16),
    action VARCHAR(64) NOT NULL,
    resource_type VARCHAR(64) NOT NULL,
    resource_id UUID,
    ip_address VARCHAR(64),
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_logs (resource_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs (actor_id, created_at DESC);
