-- 002_admin_approved_and_registry.sql
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS admin_approved BOOLEAN NOT NULL DEFAULT FALSE;
