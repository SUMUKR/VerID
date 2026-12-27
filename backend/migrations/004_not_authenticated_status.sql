-- 004_not_authenticated_status.sql
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_status_check;
ALTER TABLE documents
  ADD CONSTRAINT documents_status_check CHECK (
    status IN (
      'QUEUED',
      'PROCESSING',
      'VERIFIED',
      'PASSED_SCREENING',
      'NEEDS_REVIEW',
      'NOT_AUTHENTICATED',
      'REJECTED',
      'RETAKE'
    )
  );
