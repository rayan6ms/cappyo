-- Learning D1 database schema (owned by the Rust API Worker).
-- Kept strictly separate from static course content assets and from the Better Auth identity D1 database.

CREATE TABLE IF NOT EXISTS learner_profiles (
  user_id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  lesson_version INTEGER NOT NULL,
  completed_exercise_ids TEXT NOT NULL,
  last_exercise_index INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, course_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_user_course_updated
  ON lesson_progress (user_id, course_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS submission_receipts (
  user_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  exercise_version INTEGER NOT NULL,
  payload_hash TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, submission_id)
);

CREATE INDEX IF NOT EXISTS idx_submission_receipts_created_at
  ON submission_receipts (created_at);

CREATE TABLE IF NOT EXISTS xp_awards (
  user_id TEXT NOT NULL,
  award_key TEXT NOT NULL,
  exercise_id TEXT,
  points INTEGER NOT NULL CHECK (points > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, award_key)
);

CREATE TABLE IF NOT EXISTS account_deletion_jobs (
  user_id TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'learning_cleaned', 'completed')),
  learning_cleaned_at TEXT,
  identity_cleaned_at TEXT,
  requested_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
