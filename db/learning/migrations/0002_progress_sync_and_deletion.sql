-- Monotonic monotonic personal progress vs verified status,
-- separate revision-checked resume position, and account deletion lifecycle markers.

ALTER TABLE learner_profiles ADD COLUMN deleting_at TEXT;
ALTER TABLE learner_profiles ADD COLUMN resume_course_id TEXT;
ALTER TABLE learner_profiles ADD COLUMN resume_lesson_id TEXT;
ALTER TABLE learner_profiles ADD COLUMN resume_exercise_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learner_profiles ADD COLUMN resume_revision INTEGER NOT NULL DEFAULT 0;

ALTER TABLE lesson_progress ADD COLUMN progress_source TEXT NOT NULL DEFAULT 'practice'
  CHECK (progress_source IN ('practice', 'imported_guest'));
ALTER TABLE lesson_progress ADD COLUMN verified_completed INTEGER NOT NULL DEFAULT 0
  CHECK (verified_completed IN (0, 1));

ALTER TABLE account_deletion_jobs ADD COLUMN retain_marker_until TEXT NOT NULL DEFAULT '';
ALTER TABLE account_deletion_jobs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE account_deletion_jobs ADD COLUMN last_error TEXT;

CREATE INDEX IF NOT EXISTS idx_account_deletion_jobs_status_updated
  ON account_deletion_jobs (status, updated_at);
