use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Deserialize;
use tower_service::Service;
use worker::send::{SendFuture, SendWrapper};
use worker::wasm_bindgen::JsValue;
use worker::{Context, D1Database, Date, Env, HttpRequest, Result, event};

fn opt_str_to_d1(value: Option<&str>) -> JsValue {
    match value {
        Some(v) => JsValue::from_str(v),
        None => JsValue::NULL,
    }
}

use crate::domain::{
    AccountDeletionJobRecord, LessonProgressItem, ProgressSnapshotResponse, ProgressSource,
    ProgressSyncRequest, ProgressSyncResponse, ResumePosition, evaluate_resume_update,
    merge_lesson_progress,
};
use crate::router::{AppState, Clock, LearningStore, StoreError, StoreFuture, build_router};

#[derive(Debug, Deserialize)]
struct TableRow {
    name: String,
}

#[derive(Debug, Deserialize)]
struct CountRow {
    total: i64,
}

#[derive(Debug, Deserialize)]
struct ProfileResumeRow {
    deleting_at: Option<String>,
    resume_course_id: Option<String>,
    resume_lesson_id: Option<String>,
    resume_exercise_index: i64,
    resume_revision: i64,
}

#[derive(Debug, Deserialize)]
struct LessonProgressRow {
    course_id: String,
    lesson_id: String,
    lesson_version: i64,
    completed_exercise_ids: String,
    last_exercise_index: i64,
    revision: i64,
    progress_source: String,
    verified_completed: i64,
    completed_at: Option<String>,
    updated_at: String,
}

#[derive(Debug, Deserialize)]
struct XpTotalRow {
    total: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct DeletionJobRow {
    user_id: String,
    status: String,
    learning_cleaned_at: Option<String>,
    identity_cleaned_at: Option<String>,
    requested_at: String,
    updated_at: String,
    retain_marker_until: String,
    attempts: i64,
}

impl From<DeletionJobRow> for AccountDeletionJobRecord {
    fn from(row: DeletionJobRow) -> Self {
        Self {
            user_id: row.user_id,
            status: row.status,
            learning_cleaned_at: row.learning_cleaned_at,
            identity_cleaned_at: row.identity_cleaned_at,
            requested_at: row.requested_at,
            updated_at: row.updated_at,
            retain_marker_until: row.retain_marker_until,
            attempts: row.attempts,
        }
    }
}

fn row_to_lesson_progress(row: LessonProgressRow) -> LessonProgressItem {
    let completed_exercise_ids: Vec<String> =
        serde_json::from_str(&row.completed_exercise_ids).unwrap_or_default();
    LessonProgressItem {
        course_id: row.course_id,
        lesson_id: row.lesson_id,
        lesson_version: row.lesson_version,
        completed_exercise_ids,
        last_exercise_index: row.last_exercise_index,
        revision: row.revision,
        progress_source: ProgressSource::from_db_str(&row.progress_source),
        verified_completed: row.verified_completed != 0,
        completed_at: row.completed_at,
        updated_at: row.updated_at,
    }
}

struct D1LearningStore {
    db: SendWrapper<D1Database>,
}

impl D1LearningStore {
    fn new(db: D1Database) -> Self {
        Self {
            db: SendWrapper::new(db),
        }
    }

    async fn read_snapshot_unchecked(
        &self,
        user_id: &str,
    ) -> std::result::Result<(bool, ProgressSnapshotResponse), StoreError> {
        let profile_stmt = self
            .db
            .prepare(
                "SELECT deleting_at, resume_course_id, resume_lesson_id, resume_exercise_index, resume_revision \
                 FROM learner_profiles WHERE user_id = ?1",
            )
            .bind(&[user_id.into()])
            .map_err(|err| StoreError::unavailable(err.to_string()))?;

        let deletion_stmt = self
            .db
            .prepare("SELECT COUNT(*) AS total FROM account_deletion_jobs WHERE user_id = ?1")
            .bind(&[user_id.into()])
            .map_err(|err| StoreError::unavailable(err.to_string()))?;

        let lessons_stmt = self
            .db
            .prepare(
                "SELECT course_id, lesson_id, lesson_version, completed_exercise_ids, last_exercise_index, \
                 revision, progress_source, verified_completed, completed_at, updated_at \
                 FROM lesson_progress WHERE user_id = ?1 ORDER BY course_id, lesson_id",
            )
            .bind(&[user_id.into()])
            .map_err(|err| StoreError::unavailable(err.to_string()))?;

        let xp_stmt = self
            .db
            .prepare("SELECT COALESCE(SUM(points), 0) AS total FROM xp_awards WHERE user_id = ?1")
            .bind(&[user_id.into()])
            .map_err(|err| StoreError::unavailable(err.to_string()))?;

        let results = self
            .db
            .batch(vec![profile_stmt, deletion_stmt, lessons_stmt, xp_stmt])
            .await
            .map_err(|err| StoreError::unavailable(err.to_string()))?;

        let profile: Option<ProfileResumeRow> = results
            .first()
            .ok_or_else(|| StoreError::unavailable("missing profile batch result"))?
            .results::<ProfileResumeRow>()
            .map_err(|err| StoreError::unavailable(err.to_string()))?
            .into_iter()
            .next();

        let deletion_count: i64 = results
            .get(1)
            .ok_or_else(|| StoreError::unavailable("missing deletion batch result"))?
            .results::<CountRow>()
            .map_err(|err| StoreError::unavailable(err.to_string()))?
            .into_iter()
            .next()
            .map_or(0, |row| row.total);

        let is_deleting =
            deletion_count > 0 || profile.as_ref().is_some_and(|p| p.deleting_at.is_some());

        let lesson_rows: Vec<LessonProgressRow> = results
            .get(2)
            .ok_or_else(|| StoreError::unavailable("missing lessons batch result"))?
            .results()
            .map_err(|err| StoreError::unavailable(err.to_string()))?;

        let verified_xp_total: i64 = results
            .get(3)
            .ok_or_else(|| StoreError::unavailable("missing xp batch result"))?
            .results::<XpTotalRow>()
            .map_err(|err| StoreError::unavailable(err.to_string()))?
            .into_iter()
            .next()
            .and_then(|row| row.total)
            .unwrap_or(0);

        let resume = profile.map_or(
            ResumePosition {
                course_id: None,
                lesson_id: None,
                exercise_index: 0,
                revision: 0,
            },
            |p| ResumePosition {
                course_id: p.resume_course_id,
                lesson_id: p.resume_lesson_id,
                exercise_index: p.resume_exercise_index,
                revision: p.resume_revision,
            },
        );

        let lessons = lesson_rows
            .into_iter()
            .map(row_to_lesson_progress)
            .collect();

        Ok((
            is_deleting,
            ProgressSnapshotResponse {
                lessons,
                resume,
                verified_xp_total,
            },
        ))
    }

    async fn read_deletion_job(
        &self,
        user_id: &str,
    ) -> std::result::Result<AccountDeletionJobRecord, StoreError> {
        let stmt = self
            .db
            .prepare(
                "SELECT user_id, status, learning_cleaned_at, identity_cleaned_at, requested_at, \
                 updated_at, retain_marker_until, attempts \
                 FROM account_deletion_jobs WHERE user_id = ?1",
            )
            .bind(&[user_id.into()])
            .map_err(|err| StoreError::unavailable(err.to_string()))?;
        let row: Option<DeletionJobRow> = stmt
            .first(None)
            .await
            .map_err(|err| StoreError::unavailable(err.to_string()))?;
        row.map(Into::into)
            .ok_or_else(|| StoreError::unavailable("account deletion job not found"))
    }
}

impl LearningStore for D1LearningStore {
    fn list_learning_tables(&self) -> StoreFuture<'_, Vec<String>> {
        Box::pin(SendFuture::new(async move {
            let stmt = self
                .db
                .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
            let result = stmt
                .all()
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let rows: Vec<TableRow> = result
                .results()
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            Ok(rows.into_iter().map(|row| row.name).collect())
        }))
    }

    fn count_pending_deletion_jobs(&self) -> StoreFuture<'_, i64> {
        Box::pin(SendFuture::new(async move {
            let stmt = self
                .db
                .prepare("SELECT COUNT(*) AS total FROM account_deletion_jobs WHERE status != ?1")
                .bind(&["completed".into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let row: Option<CountRow> = stmt
                .first(None)
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            Ok(row.map_or(0, |item| item.total))
        }))
    }

    fn get_progress_snapshot(&self, user_id: &str) -> StoreFuture<'_, ProgressSnapshotResponse> {
        let user_id = user_id.to_string();
        Box::pin(SendFuture::new(async move {
            let (is_deleting, snapshot) = self.read_snapshot_unchecked(&user_id).await?;
            if is_deleting {
                return Err(StoreError::AccountDeleting);
            }
            Ok(snapshot)
        }))
    }

    fn sync_progress(
        &self,
        user_id: &str,
        request: ProgressSyncRequest,
        source: ProgressSource,
        now_iso: String,
    ) -> StoreFuture<'_, ProgressSyncResponse> {
        let user_id = user_id.to_string();
        Box::pin(SendFuture::new(async move {
            let (is_deleting, snapshot) = self.read_snapshot_unchecked(&user_id).await?;
            if is_deleting {
                return Err(StoreError::AccountDeleting);
            }

            let mut by_lesson: BTreeMap<(String, String), LessonProgressItem> = snapshot
                .lessons
                .into_iter()
                .map(|item| ((item.course_id.clone(), item.lesson_id.clone()), item))
                .collect();

            let mut statements = Vec::new();

            // Ensure profile row exists ONLY when account is not deleting (atomic deletion-race guard)
            let ensure_profile = self
                .db
                .prepare(
                    "INSERT OR IGNORE INTO learner_profiles (user_id, created_at, updated_at) \
                     SELECT ?1, ?2, ?2 \
                     WHERE NOT EXISTS (SELECT 1 FROM account_deletion_jobs WHERE user_id = ?1)",
                )
                .bind(&[user_id.clone().into(), now_iso.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            statements.push(ensure_profile);

            for op in &request.operations {
                let key = (op.course_id.clone(), op.lesson_id.clone());
                let merged = merge_lesson_progress(by_lesson.get(&key), op, source, &now_iso);
                let completed_json = serde_json::to_string(&merged.completed_exercise_ids)
                    .map_err(|err| StoreError::unavailable(err.to_string()))?;

                let upsert_stmt = self
                    .db
                    .prepare(
                        "INSERT INTO lesson_progress \
                         (user_id, course_id, lesson_id, lesson_version, completed_exercise_ids, \
                          last_exercise_index, revision, progress_source, verified_completed, completed_at, updated_at) \
                         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11 \
                         WHERE NOT EXISTS (SELECT 1 FROM learner_profiles WHERE user_id = ?1 AND deleting_at IS NOT NULL) \
                           AND NOT EXISTS (SELECT 1 FROM account_deletion_jobs WHERE user_id = ?1) \
                         ON CONFLICT(user_id, course_id, lesson_id) DO UPDATE SET \
                           lesson_version = MAX(lesson_progress.lesson_version, excluded.lesson_version), \
                           completed_exercise_ids = excluded.completed_exercise_ids, \
                           last_exercise_index = MAX(lesson_progress.last_exercise_index, excluded.last_exercise_index), \
                           revision = lesson_progress.revision + 1, \
                           progress_source = CASE \
                             WHEN lesson_progress.progress_source = 'practice' OR excluded.progress_source = 'practice' \
                             THEN 'practice' ELSE 'imported_guest' END, \
                           verified_completed = MAX(lesson_progress.verified_completed, excluded.verified_completed), \
                           completed_at = COALESCE(lesson_progress.completed_at, excluded.completed_at), \
                           updated_at = excluded.updated_at \
                         WHERE NOT EXISTS (SELECT 1 FROM learner_profiles WHERE user_id = ?1 AND deleting_at IS NOT NULL) \
                           AND NOT EXISTS (SELECT 1 FROM account_deletion_jobs WHERE user_id = ?1)",
                    )
                    .bind(&[
                        user_id.clone().into(),
                        merged.course_id.clone().into(),
                        merged.lesson_id.clone().into(),
                        (merged.lesson_version as f64).into(),
                        completed_json.into(),
                        (merged.last_exercise_index as f64).into(),
                        (merged.revision as f64).into(),
                        merged.progress_source.as_db_str().into(),
                        (if merged.verified_completed { 1.0 } else { 0.0 }).into(),
                        opt_str_to_d1(merged.completed_at.as_deref()),
                        merged.updated_at.clone().into(),
                    ])
                    .map_err(|err| StoreError::unavailable(err.to_string()))?;
                statements.push(upsert_stmt);
                by_lesson.insert(key, merged);
            }

            let (next_resume, resume_conflict) =
                evaluate_resume_update(&snapshot.resume, request.resume_update.as_ref());

            if let Some(resume_req) = request.resume_update.as_ref()
                && !resume_conflict
            {
                let resume_stmt = self
                    .db
                    .prepare(
                        "UPDATE learner_profiles \
                         SET resume_course_id = ?2, resume_lesson_id = ?3, \
                             resume_exercise_index = ?4, resume_revision = resume_revision + 1, \
                             updated_at = ?5 \
                         WHERE user_id = ?1 AND resume_revision = ?6 AND deleting_at IS NULL \
                           AND NOT EXISTS (SELECT 1 FROM account_deletion_jobs WHERE user_id = ?1)",
                    )
                    .bind(&[
                        user_id.clone().into(),
                        resume_req.course_id.clone().into(),
                        resume_req.lesson_id.clone().into(),
                        (resume_req.exercise_index as f64).into(),
                        now_iso.clone().into(),
                        (resume_req.expected_revision as f64).into(),
                    ])
                    .map_err(|err| StoreError::unavailable(err.to_string()))?;
                statements.push(resume_stmt);
            }

            // Re-check deletion marker atomically in the exact same D1 batch
            let guard_check = self
                .db
                .prepare("SELECT COUNT(*) AS total FROM account_deletion_jobs WHERE user_id = ?1")
                .bind(&[user_id.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            statements.push(guard_check);

            let batch_results = self
                .db
                .batch(statements)
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            let deletion_in_batch = batch_results
                .last()
                .ok_or_else(|| StoreError::unavailable("missing deletion guard result"))?
                .results::<CountRow>()
                .map_err(|err| StoreError::unavailable(err.to_string()))?
                .into_iter()
                .next()
                .map_or(0, |row| row.total);

            if deletion_in_batch > 0 {
                return Err(StoreError::AccountDeleting);
            }

            let (post_deleting, post_snapshot) = self.read_snapshot_unchecked(&user_id).await?;
            if post_deleting {
                return Err(StoreError::AccountDeleting);
            }

            Ok(ProgressSyncResponse {
                lessons: post_snapshot.lessons,
                resume: if resume_conflict {
                    post_snapshot.resume
                } else {
                    next_resume
                },
                resume_conflict,
                verified_xp_total: post_snapshot.verified_xp_total,
            })
        }))
    }

    fn start_account_deletion(
        &self,
        user_id: &str,
        now_iso: String,
        retain_marker_until_iso: String,
    ) -> StoreFuture<'_, AccountDeletionJobRecord> {
        let user_id = user_id.to_string();
        Box::pin(SendFuture::new(async move {
            // Single atomic D1 batch writes both the profile deletion marker and cleanup job
            let mark_profile = self
                .db
                .prepare(
                    "INSERT INTO learner_profiles (user_id, deleting_at, created_at, updated_at) \
                     VALUES (?1, ?2, ?2, ?2) \
                     ON CONFLICT(user_id) DO UPDATE SET \
                       deleting_at = COALESCE(learner_profiles.deleting_at, excluded.deleting_at), \
                       updated_at = excluded.updated_at",
                )
                .bind(&[user_id.clone().into(), now_iso.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            let create_job = self
                .db
                .prepare(
                    "INSERT OR IGNORE INTO account_deletion_jobs \
                     (user_id, status, requested_at, updated_at, retain_marker_until, attempts) \
                     VALUES (?1, 'pending', ?2, ?2, ?3, 0)",
                )
                .bind(&[
                    user_id.clone().into(),
                    now_iso.clone().into(),
                    retain_marker_until_iso.into(),
                ])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            self.db
                .batch(vec![mark_profile, create_job])
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            self.read_deletion_job(&user_id).await
        }))
    }

    fn list_pending_account_deletions(
        &self,
        limit: usize,
    ) -> StoreFuture<'_, Vec<AccountDeletionJobRecord>> {
        Box::pin(SendFuture::new(async move {
            let stmt = self
                .db
                .prepare(
                    "SELECT user_id, status, learning_cleaned_at, identity_cleaned_at, requested_at, \
                     updated_at, retain_marker_until, attempts \
                     FROM account_deletion_jobs WHERE status != 'completed' \
                     ORDER BY updated_at ASC LIMIT ?1",
                )
                .bind(&[(limit as f64).into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let result = stmt
                .all()
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let rows: Vec<DeletionJobRow> = result
                .results()
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            Ok(rows.into_iter().map(Into::into).collect())
        }))
    }

    fn cleanup_learning_data(
        &self,
        user_id: &str,
        now_iso: String,
    ) -> StoreFuture<'_, AccountDeletionJobRecord> {
        let user_id = user_id.to_string();
        Box::pin(SendFuture::new(async move {
            let del_progress = self
                .db
                .prepare("DELETE FROM lesson_progress WHERE user_id = ?1")
                .bind(&[user_id.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let del_receipts = self
                .db
                .prepare("DELETE FROM submission_receipts WHERE user_id = ?1")
                .bind(&[user_id.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let del_xp = self
                .db
                .prepare("DELETE FROM xp_awards WHERE user_id = ?1")
                .bind(&[user_id.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            // Keep minimal deletion marker row on learner_profiles until retain_marker_until
            let scrub_profile = self
                .db
                .prepare(
                    "UPDATE learner_profiles \
                     SET display_name = NULL, resume_course_id = NULL, resume_lesson_id = NULL, \
                         resume_exercise_index = 0, updated_at = ?2 \
                     WHERE user_id = ?1",
                )
                .bind(&[user_id.clone().into(), now_iso.clone().into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;
            let update_job = self
                .db
                .prepare(
                    "UPDATE account_deletion_jobs \
                     SET learning_cleaned_at = COALESCE(learning_cleaned_at, ?2), \
                         status = CASE WHEN identity_cleaned_at IS NOT NULL THEN 'completed' ELSE 'learning_cleaned' END, \
                         attempts = attempts + 1, updated_at = ?2 \
                     WHERE user_id = ?1",
                )
                .bind(&[user_id.clone().into(), now_iso.into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            self.db
                .batch(vec![
                    del_progress,
                    del_receipts,
                    del_xp,
                    scrub_profile,
                    update_job,
                ])
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            self.read_deletion_job(&user_id).await
        }))
    }

    fn confirm_identity_cleanup(
        &self,
        user_id: &str,
        now_iso: String,
    ) -> StoreFuture<'_, AccountDeletionJobRecord> {
        let user_id = user_id.to_string();
        Box::pin(SendFuture::new(async move {
            let update_job = self
                .db
                .prepare(
                    "UPDATE account_deletion_jobs \
                     SET identity_cleaned_at = COALESCE(identity_cleaned_at, ?2), \
                         status = CASE WHEN learning_cleaned_at IS NOT NULL THEN 'completed' ELSE status END, \
                         updated_at = ?2 \
                     WHERE user_id = ?1",
                )
                .bind(&[user_id.clone().into(), now_iso.into()])
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            self.db
                .batch(vec![update_job])
                .await
                .map_err(|err| StoreError::unavailable(err.to_string()))?;

            self.read_deletion_job(&user_id).await
        }))
    }
}

struct WorkerClock;

impl Clock for WorkerClock {
    fn now_unix_seconds(&self) -> i64 {
        (Date::now().as_millis() / 1000) as i64
    }
}

#[event(fetch)]
async fn fetch(
    req: HttpRequest,
    env: Env,
    _ctx: Context,
) -> Result<http::Response<axum::body::Body>> {
    let db = env.d1("LEARNING_DB")?;
    let signing_secret = env
        .secret("API_TOKEN_SIGNING_SECRET")
        .or_else(|_| env.var("API_TOKEN_SIGNING_SECRET"))
        .ok()
        .map(|secret| Arc::<str>::from(secret.to_string()));
    let state = AppState {
        store: Arc::new(D1LearningStore::new(db)),
        clock: Arc::new(WorkerClock),
        signing_secret,
    };
    let mut router = build_router(state);
    Ok(router.call(req).await?)
}
