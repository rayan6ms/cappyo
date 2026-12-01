use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::routing::{get, post};
use axum::{Json, Router};

use crate::auth::{AuthVerificationError, VerifiedIdentity, verify_bearer_token};
use crate::checkpoint::{
    CheckpointLookup, compute_submission_payload_hash, first_completion_award_key,
    grade_checkpoint_answer, lookup_checkpoint_rule, validate_checkpoint_submit,
};
use crate::domain::{
    API_SERVICE_NAME, AccountDeletionJobRecord, ApiErrorResponse, ApiHealthResponse,
    AuthenticatedUserResponse, CheckpointSubmitRequest, CheckpointSubmitResponse,
    DELETION_MARKER_RETENTION_SECONDS, GuestImportRequest, GuestImportResponse,
    InternalAccountDeletionRequest, InternalMaintenanceStatus, PendingAccountDeletionsResponse,
    ProgressSnapshotResponse, ProgressSource, ProgressSyncRequest, ProgressSyncResponse,
    build_health_response, validate_completion_operations, validate_resume_update,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreError {
    AccountDeleting,
    SubmissionIdConflict,
    Unavailable(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedReceipt {
    pub payload_hash: String,
    pub response_json: String,
    pub verified_xp_total: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckpointCommitPlan {
    pub submission_id: String,
    pub course_id: String,
    pub lesson_id: String,
    pub lesson_version: i64,
    pub exercise_id: String,
    pub exercise_version: i64,
    pub payload_hash: String,
    pub passed: bool,
    pub feedback: String,
    pub award_key: String,
    pub xp_points: i64,
    pub now_iso: String,
}

impl StoreError {
    #[must_use]
    pub fn unavailable(detail: impl Into<String>) -> Self {
        Self::Unavailable(detail.into())
    }
}

pub type StoreFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T, StoreError>> + Send + 'a>>;

pub trait LearningStore: Send + Sync {
    fn list_learning_tables(&self) -> StoreFuture<'_, Vec<String>>;
    fn count_pending_deletion_jobs(&self) -> StoreFuture<'_, i64>;

    fn get_progress_snapshot(&self, user_id: &str) -> StoreFuture<'_, ProgressSnapshotResponse>;
    fn sync_progress(
        &self,
        user_id: &str,
        request: ProgressSyncRequest,
        source: ProgressSource,
        now_iso: String,
    ) -> StoreFuture<'_, ProgressSyncResponse>;

    fn start_account_deletion(
        &self,
        user_id: &str,
        now_iso: String,
        retain_marker_until_iso: String,
    ) -> StoreFuture<'_, AccountDeletionJobRecord>;
    fn list_pending_account_deletions(
        &self,
        limit: usize,
    ) -> StoreFuture<'_, Vec<AccountDeletionJobRecord>>;
    fn cleanup_learning_data(
        &self,
        user_id: &str,
        now_iso: String,
    ) -> StoreFuture<'_, AccountDeletionJobRecord>;
    fn confirm_identity_cleanup(
        &self,
        user_id: &str,
        now_iso: String,
    ) -> StoreFuture<'_, AccountDeletionJobRecord>;

    fn find_submission_receipt(
        &self,
        user_id: &str,
        submission_id: &str,
    ) -> StoreFuture<'_, Option<RecordedReceipt>>;

    fn commit_checkpoint_submission(
        &self,
        user_id: &str,
        plan: CheckpointCommitPlan,
    ) -> StoreFuture<'_, CheckpointSubmitResponse>;
}

pub trait Clock: Send + Sync {
    fn now_unix_seconds(&self) -> i64;
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<dyn LearningStore>,
    pub clock: Arc<dyn Clock>,
    pub signing_secret: Option<Arc<str>>,
}

fn format_unix_seconds_iso(unix_seconds: i64) -> String {
    // Simple UTC ISO-8601 formatting from Unix timestamp using civil-from-days algorithm.
    let days_since_epoch = unix_seconds.div_euclid(86_400);
    let secs_of_day = unix_seconds.rem_euclid(86_400);
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;
    let second = secs_of_day % 60;

    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(month <= 2);

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

fn map_store_error(err: StoreError) -> (StatusCode, Json<ApiErrorResponse>) {
    match err {
        StoreError::AccountDeleting => (
            StatusCode::GONE,
            Json(ApiErrorResponse {
                code: "account_deleting".to_string(),
                message: "Esta conta está em processo de exclusão e não aceita novas alterações."
                    .to_string(),
            }),
        ),
        StoreError::SubmissionIdConflict => (
            StatusCode::CONFLICT,
            Json(ApiErrorResponse {
                code: "submission_id_conflict".to_string(),
                message:
                    "Este submissionId já foi usado com uma resposta diferente. Gere um novo envio."
                        .to_string(),
            }),
        ),
        StoreError::Unavailable(_) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(ApiErrorResponse {
                code: "learning_db_unavailable".to_string(),
                message: "Serviço de dados de aprendizagem indisponível no momento.".to_string(),
            }),
        ),
    }
}

fn require_verified_identity(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<VerifiedIdentity, (StatusCode, Json<ApiErrorResponse>)> {
    let auth_header = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    let now = state.clock.now_unix_seconds();

    verify_bearer_token(auth_header, state.signing_secret.as_deref(), now).map_err(
        |err| match err {
            AuthVerificationError::MissingToken => (
                StatusCode::UNAUTHORIZED,
                Json(ApiErrorResponse {
                    code: "missing_auth_token".to_string(),
                    message: "Autenticação obrigatória para acessar este recurso.".to_string(),
                }),
            ),
            AuthVerificationError::InvalidToken => (
                StatusCode::UNAUTHORIZED,
                Json(ApiErrorResponse {
                    code: "invalid_auth_token".to_string(),
                    message: "Token de autenticação inválido.".to_string(),
                }),
            ),
            AuthVerificationError::ExpiredToken => (
                StatusCode::UNAUTHORIZED,
                Json(ApiErrorResponse {
                    code: "expired_auth_token".to_string(),
                    message: "Token de autenticação expirado. Renove a sessão para continuar."
                        .to_string(),
                }),
            ),
            AuthVerificationError::AuthNotConfigured => (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(ApiErrorResponse {
                    code: "auth_not_configured".to_string(),
                    message: "Verificação de autenticação indisponível neste ambiente.".to_string(),
                }),
            ),
        },
    )
}

/// Public API health and learning database readiness check.
#[utoipa::path(
    get,
    path = "/api/v1/health",
    tag = "health",
    responses(
        (status = 200, description = "API service and D1 schema readiness", body = ApiHealthResponse),
        (status = 503, description = "Learning database unavailable", body = ApiErrorResponse),
    )
)]
pub async fn get_health(
    State(state): State<AppState>,
) -> Result<Json<ApiHealthResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let tables = state
        .store
        .list_learning_tables()
        .await
        .map_err(map_store_error)?;
    Ok(Json(build_health_response(&tables)))
}

/// Returns the verified learner identity authorized by a short-lived signed API token.
#[utoipa::path(
    get,
    path = "/api/v1/me",
    tag = "identity",
    responses(
        (status = 200, description = "Verified learner identity", body = AuthenticatedUserResponse),
        (status = 401, description = "Missing, invalid, or expired signed API token", body = ApiErrorResponse),
        (status = 503, description = "Token signing verification unavailable", body = ApiErrorResponse),
    )
)]
pub async fn get_me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AuthenticatedUserResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let identity = require_verified_identity(&state, &headers)?;

    Ok(Json(AuthenticatedUserResponse {
        user_id: identity.user_id,
        session_id: identity.session_id,
        email: identity.email,
        name: identity.name,
        token_issued_at: identity.issued_at,
        token_expires_at: identity.expires_at,
    }))
}

/// Returns the signed-in learner's personal progress snapshot, resume position, and verified XP total.
#[utoipa::path(
    get,
    path = "/api/v1/progress",
    tag = "progress",
    responses(
        (status = 200, description = "Signed-in progress snapshot", body = ProgressSnapshotResponse),
        (status = 401, description = "Unauthorized", body = ApiErrorResponse),
        (status = 410, description = "Account is being deleted", body = ApiErrorResponse),
        (status = 503, description = "Learning database unavailable", body = ApiErrorResponse),
    )
)]
pub async fn get_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ProgressSnapshotResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let identity = require_verified_identity(&state, &headers)?;
    let snapshot = state
        .store
        .get_progress_snapshot(&identity.user_id)
        .await
        .map_err(map_store_error)?;
    Ok(Json(snapshot))
}

/// Monotonically merges completion operations across devices and applies a revision-checked resume update.
#[utoipa::path(
    post,
    path = "/api/v1/progress/sync",
    tag = "progress",
    request_body = ProgressSyncRequest,
    responses(
        (status = 200, description = "Merged progress and resume state", body = ProgressSyncResponse),
        (status = 400, description = "Invalid or oversized request", body = ApiErrorResponse),
        (status = 401, description = "Unauthorized", body = ApiErrorResponse),
        (status = 410, description = "Account is being deleted", body = ApiErrorResponse),
        (status = 503, description = "Learning database unavailable", body = ApiErrorResponse),
    )
)]
pub async fn sync_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ProgressSyncRequest>,
) -> Result<Json<ProgressSyncResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let identity = require_verified_identity(&state, &headers)?;
    if let Err(message) = validate_completion_operations(&payload.operations) {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ApiErrorResponse {
                code: "invalid_request".to_string(),
                message,
            }),
        ));
    }
    if let Some(resume_update) = payload.resume_update.as_ref()
        && let Err(message) = validate_resume_update(resume_update)
    {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ApiErrorResponse {
                code: "invalid_request".to_string(),
                message,
            }),
        ));
    }

    let now_iso = format_unix_seconds_iso(state.clock.now_unix_seconds());
    let synced = state
        .store
        .sync_progress(
            &identity.user_id,
            payload,
            ProgressSource::Practice,
            now_iso,
        )
        .await
        .map_err(map_store_error)?;
    Ok(Json(synced))
}

/// Explicitly imports local guest practice progress into the authenticated account without granting verified XP.
#[utoipa::path(
    post,
    path = "/api/v1/progress/import-guest",
    tag = "progress",
    request_body = GuestImportRequest,
    responses(
        (status = 200, description = "Guest progress imported as personal progress", body = GuestImportResponse),
        (status = 400, description = "Invalid or oversized import payload", body = ApiErrorResponse),
        (status = 401, description = "Unauthorized", body = ApiErrorResponse),
        (status = 410, description = "Account is being deleted", body = ApiErrorResponse),
        (status = 503, description = "Learning database unavailable", body = ApiErrorResponse),
    )
)]
pub async fn import_guest_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<GuestImportRequest>,
) -> Result<Json<GuestImportResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let identity = require_verified_identity(&state, &headers)?;
    if let Err(message) = validate_completion_operations(&payload.lessons) {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ApiErrorResponse {
                code: "invalid_request".to_string(),
                message,
            }),
        ));
    }

    let imported_count = payload.lessons.len();
    let now_iso = format_unix_seconds_iso(state.clock.now_unix_seconds());
    let synced = state
        .store
        .sync_progress(
            &identity.user_id,
            ProgressSyncRequest {
                operations: payload.lessons,
                resume_update: None,
            },
            ProgressSource::ImportedGuest,
            now_iso,
        )
        .await
        .map_err(map_store_error)?;

    Ok(Json(GuestImportResponse {
        imported_count,
        lessons: synced.lessons,
        resume: synced.resume,
        verified_xp_awarded: 0,
        verified_xp_total: synced.verified_xp_total,
    }))
}

/// Grades a versioned server-verified checkpoint and atomically records receipt, verified status, and first-completion XP.
#[utoipa::path(
    post,
    path = "/api/v1/checkpoints/submit",
    tag = "checkpoints",
    request_body = CheckpointSubmitRequest,
    responses(
        (status = 200, description = "Checkpoint graded or idempotent receipt replayed", body = CheckpointSubmitResponse),
        (status = 400, description = "Invalid request payload", body = ApiErrorResponse),
        (status = 401, description = "Unauthorized", body = ApiErrorResponse),
        (status = 404, description = "Unknown checkpoint exercise or version", body = ApiErrorResponse),
        (status = 409, description = "Retired exercise version or conflicting submissionId reuse", body = ApiErrorResponse),
        (status = 410, description = "Account is being deleted", body = ApiErrorResponse),
        (status = 503, description = "Learning database unavailable", body = ApiErrorResponse),
    )
)]
pub async fn submit_checkpoint(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CheckpointSubmitRequest>,
) -> Result<Json<CheckpointSubmitResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let identity = require_verified_identity(&state, &headers)?;
    if let Err(message) = validate_checkpoint_submit(&payload) {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ApiErrorResponse {
                code: "invalid_request".to_string(),
                message,
            }),
        ));
    }

    let payload_hash = compute_submission_payload_hash(&payload);

    // Check recorded receipt BEFORE version retirement so an identical retry of a recorded submission
    // still returns its original result even after the exercise version has retired.
    if let Some(existing) = state
        .store
        .find_submission_receipt(&identity.user_id, &payload.submission_id)
        .await
        .map_err(map_store_error)?
    {
        if existing.payload_hash != payload_hash {
            return Err(map_store_error(StoreError::SubmissionIdConflict));
        }
        let mut recorded: CheckpointSubmitResponse = serde_json::from_str(&existing.response_json)
            .map_err(|err| map_store_error(StoreError::unavailable(err.to_string())))?;
        recorded.replayed = true;
        recorded.verified_xp_total = recorded.verified_xp_total.max(existing.verified_xp_total);
        return Ok(Json(recorded));
    }

    let rule = match lookup_checkpoint_rule(
        &payload.course_id,
        &payload.lesson_id,
        &payload.exercise_id,
        payload.exercise_version,
    ) {
        CheckpointLookup::Active(rule) => rule,
        CheckpointLookup::Retired { current_version } => {
            return Err((
                StatusCode::CONFLICT,
                Json(ApiErrorResponse {
                    code: "exercise_version_retired".to_string(),
                    message: format!(
                        "Esta versão do checkpoint foi aposentada. Abra a versão atual (v{current_version}) mantendo seu rascunho local."
                    ),
                }),
            ));
        }
        CheckpointLookup::NotFound => {
            return Err((
                StatusCode::NOT_FOUND,
                Json(ApiErrorResponse {
                    code: "checkpoint_not_found".to_string(),
                    message: "Checkpoint verificado não encontrado.".to_string(),
                }),
            ));
        }
    };

    let (passed, feedback) = grade_checkpoint_answer(&rule, &payload.answer);
    let now_iso = format_unix_seconds_iso(state.clock.now_unix_seconds());
    let plan = CheckpointCommitPlan {
        submission_id: payload.submission_id,
        course_id: rule.course_id.to_string(),
        lesson_id: rule.lesson_id.to_string(),
        lesson_version: rule.lesson_version,
        exercise_id: rule.exercise_id.to_string(),
        exercise_version: rule.exercise_version,
        payload_hash,
        passed,
        feedback,
        award_key: first_completion_award_key(rule.exercise_id),
        xp_points: rule.xp_points,
        now_iso,
    };

    let response = state
        .store
        .commit_checkpoint_submission(&identity.user_id, plan)
        .await
        .map_err(map_store_error)?;
    Ok(Json(response))
}

async fn get_internal_maintenance_status(
    State(state): State<AppState>,
) -> Result<Json<InternalMaintenanceStatus>, (StatusCode, Json<ApiErrorResponse>)> {
    let pending_deletion_jobs = state
        .store
        .count_pending_deletion_jobs()
        .await
        .map_err(map_store_error)?;

    Ok(Json(InternalMaintenanceStatus {
        service: API_SERVICE_NAME.to_string(),
        internal_only: true,
        pending_deletion_jobs,
    }))
}

async fn internal_start_account_deletion(
    State(state): State<AppState>,
    Json(payload): Json<InternalAccountDeletionRequest>,
) -> Result<Json<AccountDeletionJobRecord>, (StatusCode, Json<ApiErrorResponse>)> {
    if payload.user_id.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ApiErrorResponse {
                code: "invalid_request".to_string(),
                message: "Identificador de usuário obrigatório.".to_string(),
            }),
        ));
    }
    let now_sec = state.clock.now_unix_seconds();
    let now_iso = format_unix_seconds_iso(now_sec);
    let retain_until = format_unix_seconds_iso(now_sec + DELETION_MARKER_RETENTION_SECONDS);
    let job = state
        .store
        .start_account_deletion(&payload.user_id, now_iso, retain_until)
        .await
        .map_err(map_store_error)?;
    Ok(Json(job))
}

async fn internal_list_pending_deletions(
    State(state): State<AppState>,
) -> Result<Json<PendingAccountDeletionsResponse>, (StatusCode, Json<ApiErrorResponse>)> {
    let jobs = state
        .store
        .list_pending_account_deletions(10)
        .await
        .map_err(map_store_error)?;
    Ok(Json(PendingAccountDeletionsResponse { jobs }))
}

async fn internal_cleanup_learning(
    State(state): State<AppState>,
    Json(payload): Json<InternalAccountDeletionRequest>,
) -> Result<Json<AccountDeletionJobRecord>, (StatusCode, Json<ApiErrorResponse>)> {
    let now_iso = format_unix_seconds_iso(state.clock.now_unix_seconds());
    let job = state
        .store
        .cleanup_learning_data(&payload.user_id, now_iso)
        .await
        .map_err(map_store_error)?;
    Ok(Json(job))
}

async fn internal_confirm_identity_cleanup(
    State(state): State<AppState>,
    Json(payload): Json<InternalAccountDeletionRequest>,
) -> Result<Json<AccountDeletionJobRecord>, (StatusCode, Json<ApiErrorResponse>)> {
    let now_iso = format_unix_seconds_iso(state.clock.now_unix_seconds());
    let job = state
        .store
        .confirm_identity_cleanup(&payload.user_id, now_iso)
        .await
        .map_err(map_store_error)?;
    Ok(Json(job))
}

async fn handle_not_found() -> (StatusCode, Json<ApiErrorResponse>) {
    (
        StatusCode::NOT_FOUND,
        Json(ApiErrorResponse {
            code: "route_not_found".to_string(),
            message: "Rota da API não encontrada.".to_string(),
        }),
    )
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/v1/health", get(get_health))
        .route("/api/v1/me", get(get_me))
        .route("/api/v1/progress", get(get_progress))
        .route("/api/v1/progress/sync", post(sync_progress))
        .route("/api/v1/progress/import-guest", post(import_guest_progress))
        .route("/api/v1/checkpoints/submit", post(submit_checkpoint))
        .route(
            "/internal/maintenance/status",
            get(get_internal_maintenance_status),
        )
        .route(
            "/internal/account-deletion/start",
            post(internal_start_account_deletion),
        )
        .route(
            "/internal/account-deletion/pending",
            get(internal_list_pending_deletions),
        )
        .route(
            "/internal/account-deletion/cleanup-learning",
            post(internal_cleanup_learning),
        )
        .route(
            "/internal/account-deletion/confirm-identity",
            post(internal_confirm_identity_cleanup),
        )
        .fallback(handle_not_found)
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet, HashMap};
    use std::sync::Mutex;

    use super::*;
    use crate::auth::{API_TOKEN_AUDIENCE, API_TOKEN_ISSUER, sign_test_token};
    use crate::domain::{
        CompletionOperation, EXPECTED_LEARNING_TABLES, LessonProgressItem, ResumePosition,
        ResumePositionUpdate, evaluate_resume_update, merge_lesson_progress,
    };
    use axum::body::Body;
    use http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    const TEST_SECRET: &str = "router-test-signing-secret-with-at-least-32-chars";
    const NOW: i64 = 1_796_120_000;

    #[derive(Default)]
    struct MemoryLearningData {
        tables: Vec<String>,
        fail_tables: bool,
        lessons: HashMap<String, BTreeMap<(String, String), LessonProgressItem>>,
        resumes: HashMap<String, ResumePosition>,
        xp_totals: HashMap<String, i64>,
        awarded_keys: HashMap<String, BTreeSet<String>>,
        receipts: HashMap<(String, String), RecordedReceipt>,
        deletions: HashMap<String, AccountDeletionJobRecord>,
    }

    struct InMemoryStore {
        data: Mutex<MemoryLearningData>,
    }

    impl InMemoryStore {
        fn new(tables: Vec<String>) -> Self {
            Self {
                data: Mutex::new(MemoryLearningData {
                    tables,
                    ..MemoryLearningData::default()
                }),
            }
        }

        fn failing_tables() -> Self {
            Self {
                data: Mutex::new(MemoryLearningData {
                    fail_tables: true,
                    ..MemoryLearningData::default()
                }),
            }
        }
    }

    impl LearningStore for InMemoryStore {
        fn list_learning_tables(&self) -> StoreFuture<'_, Vec<String>> {
            let guard = self.data.lock().expect("lock");
            let res = if guard.fail_tables {
                Err(StoreError::unavailable("internal sqlite error details"))
            } else {
                Ok(guard.tables.clone())
            };
            Box::pin(async move { res })
        }

        fn count_pending_deletion_jobs(&self) -> StoreFuture<'_, i64> {
            let guard = self.data.lock().expect("lock");
            let count = guard
                .deletions
                .values()
                .filter(|job| job.status != "completed")
                .count() as i64;
            Box::pin(async move { Ok(count) })
        }

        fn get_progress_snapshot(
            &self,
            user_id: &str,
        ) -> StoreFuture<'_, ProgressSnapshotResponse> {
            let guard = self.data.lock().expect("lock");
            let res = if guard.deletions.contains_key(user_id) {
                Err(StoreError::AccountDeleting)
            } else {
                let lessons = guard
                    .lessons
                    .get(user_id)
                    .map(|map| map.values().cloned().collect())
                    .unwrap_or_default();
                let resume = guard
                    .resumes
                    .get(user_id)
                    .cloned()
                    .unwrap_or(ResumePosition {
                        course_id: None,
                        lesson_id: None,
                        exercise_index: 0,
                        revision: 0,
                    });
                let verified_xp_total = guard.xp_totals.get(user_id).copied().unwrap_or(0);
                Ok(ProgressSnapshotResponse {
                    lessons,
                    resume,
                    verified_xp_total,
                })
            };
            Box::pin(async move { res })
        }

        fn sync_progress(
            &self,
            user_id: &str,
            request: ProgressSyncRequest,
            source: ProgressSource,
            now_iso: String,
        ) -> StoreFuture<'_, ProgressSyncResponse> {
            let mut guard = self.data.lock().expect("lock");
            let res = if guard.deletions.contains_key(user_id) {
                Err(StoreError::AccountDeleting)
            } else {
                let user_lessons = guard.lessons.entry(user_id.to_string()).or_default();
                for op in &request.operations {
                    let key = (op.course_id.clone(), op.lesson_id.clone());
                    let merged =
                        merge_lesson_progress(user_lessons.get(&key), op, source, &now_iso);
                    user_lessons.insert(key, merged);
                }
                let lessons: Vec<LessonProgressItem> = user_lessons.values().cloned().collect();

                let current_resume =
                    guard
                        .resumes
                        .get(user_id)
                        .cloned()
                        .unwrap_or(ResumePosition {
                            course_id: None,
                            lesson_id: None,
                            exercise_index: 0,
                            revision: 0,
                        });
                let (next_resume, resume_conflict) =
                    evaluate_resume_update(&current_resume, request.resume_update.as_ref());
                guard
                    .resumes
                    .insert(user_id.to_string(), next_resume.clone());
                let verified_xp_total = guard.xp_totals.get(user_id).copied().unwrap_or(0);

                Ok(ProgressSyncResponse {
                    lessons,
                    resume: next_resume,
                    resume_conflict,
                    verified_xp_total,
                })
            };
            Box::pin(async move { res })
        }

        fn start_account_deletion(
            &self,
            user_id: &str,
            now_iso: String,
            retain_marker_until_iso: String,
        ) -> StoreFuture<'_, AccountDeletionJobRecord> {
            let mut guard = self.data.lock().expect("lock");
            let job = guard
                .deletions
                .entry(user_id.to_string())
                .or_insert_with(|| AccountDeletionJobRecord {
                    user_id: user_id.to_string(),
                    status: "pending".to_string(),
                    learning_cleaned_at: None,
                    identity_cleaned_at: None,
                    requested_at: now_iso.clone(),
                    updated_at: now_iso,
                    retain_marker_until: retain_marker_until_iso,
                    attempts: 0,
                })
                .clone();
            Box::pin(async move { Ok(job) })
        }

        fn list_pending_account_deletions(
            &self,
            limit: usize,
        ) -> StoreFuture<'_, Vec<AccountDeletionJobRecord>> {
            let guard = self.data.lock().expect("lock");
            let jobs = guard
                .deletions
                .values()
                .filter(|job| job.status != "completed")
                .take(limit)
                .cloned()
                .collect();
            Box::pin(async move { Ok(jobs) })
        }

        fn cleanup_learning_data(
            &self,
            user_id: &str,
            now_iso: String,
        ) -> StoreFuture<'_, AccountDeletionJobRecord> {
            let mut guard = self.data.lock().expect("lock");
            guard.lessons.remove(user_id);
            guard.resumes.remove(user_id);
            guard.xp_totals.remove(user_id);
            let job = guard
                .deletions
                .entry(user_id.to_string())
                .or_insert_with(|| AccountDeletionJobRecord {
                    user_id: user_id.to_string(),
                    status: "pending".to_string(),
                    learning_cleaned_at: None,
                    identity_cleaned_at: None,
                    requested_at: now_iso.clone(),
                    updated_at: now_iso.clone(),
                    retain_marker_until: now_iso.clone(),
                    attempts: 0,
                });
            job.learning_cleaned_at = Some(now_iso.clone());
            job.updated_at = now_iso;
            job.attempts += 1;
            if job.identity_cleaned_at.is_some() {
                job.status = "completed".to_string();
            } else {
                job.status = "learning_cleaned".to_string();
            }
            let cloned = job.clone();
            Box::pin(async move { Ok(cloned) })
        }

        fn confirm_identity_cleanup(
            &self,
            user_id: &str,
            now_iso: String,
        ) -> StoreFuture<'_, AccountDeletionJobRecord> {
            let mut guard = self.data.lock().expect("lock");
            let job = guard
                .deletions
                .entry(user_id.to_string())
                .or_insert_with(|| AccountDeletionJobRecord {
                    user_id: user_id.to_string(),
                    status: "pending".to_string(),
                    learning_cleaned_at: None,
                    identity_cleaned_at: None,
                    requested_at: now_iso.clone(),
                    updated_at: now_iso.clone(),
                    retain_marker_until: now_iso.clone(),
                    attempts: 0,
                });
            job.identity_cleaned_at = Some(now_iso.clone());
            job.updated_at = now_iso;
            if job.learning_cleaned_at.is_some() {
                job.status = "completed".to_string();
            }
            let cloned = job.clone();
            Box::pin(async move { Ok(cloned) })
        }

        fn find_submission_receipt(
            &self,
            user_id: &str,
            submission_id: &str,
        ) -> StoreFuture<'_, Option<RecordedReceipt>> {
            let guard = self.data.lock().expect("lock");
            let res = if guard.deletions.contains_key(user_id) {
                Err(StoreError::AccountDeleting)
            } else {
                Ok(guard
                    .receipts
                    .get(&(user_id.to_string(), submission_id.to_string()))
                    .cloned())
            };
            Box::pin(async move { res })
        }

        fn commit_checkpoint_submission(
            &self,
            user_id: &str,
            plan: CheckpointCommitPlan,
        ) -> StoreFuture<'_, CheckpointSubmitResponse> {
            let mut guard = self.data.lock().expect("lock");
            let res = if guard.deletions.contains_key(user_id) {
                Err(StoreError::AccountDeleting)
            } else {
                let receipt_key = (user_id.to_string(), plan.submission_id.clone());
                if let Some(existing) = guard.receipts.get(&receipt_key) {
                    if existing.payload_hash != plan.payload_hash {
                        Err(StoreError::SubmissionIdConflict)
                    } else {
                        let mut recorded: CheckpointSubmitResponse =
                            serde_json::from_str(&existing.response_json).expect("valid receipt");
                        recorded.replayed = true;
                        Ok(recorded)
                    }
                } else {
                    let mut xp_awarded = 0;
                    let mut first_award = false;
                    if plan.passed {
                        let awarded_set =
                            guard.awarded_keys.entry(user_id.to_string()).or_default();
                        if awarded_set.insert(plan.award_key.clone()) {
                            xp_awarded = plan.xp_points;
                            first_award = true;
                            *guard.xp_totals.entry(user_id.to_string()).or_insert(0) +=
                                plan.xp_points;
                        }
                        let user_lessons = guard.lessons.entry(user_id.to_string()).or_default();
                        let lesson_key = (plan.course_id.clone(), plan.lesson_id.clone());
                        user_lessons
                            .entry(lesson_key)
                            .and_modify(|item| {
                                item.verified_completed = true;
                                item.updated_at = plan.now_iso.clone();
                            })
                            .or_insert_with(|| LessonProgressItem {
                                course_id: plan.course_id.clone(),
                                lesson_id: plan.lesson_id.clone(),
                                lesson_version: plan.lesson_version,
                                completed_exercise_ids: Vec::new(),
                                last_exercise_index: 0,
                                revision: 1,
                                progress_source: ProgressSource::Practice,
                                verified_completed: true,
                                completed_at: None,
                                updated_at: plan.now_iso.clone(),
                            });
                    }
                    let verified_xp_total = guard.xp_totals.get(user_id).copied().unwrap_or(0);
                    let response = CheckpointSubmitResponse {
                        submission_id: plan.submission_id.clone(),
                        exercise_id: plan.exercise_id.clone(),
                        exercise_version: plan.exercise_version,
                        passed: plan.passed,
                        feedback: plan.feedback.clone(),
                        xp_awarded,
                        verified_xp_total,
                        first_award,
                        replayed: false,
                        verified_completed: plan.passed,
                    };
                    let response_json = serde_json::to_string(&response).expect("json");
                    guard.receipts.insert(
                        receipt_key,
                        RecordedReceipt {
                            payload_hash: plan.payload_hash,
                            response_json,
                            verified_xp_total,
                        },
                    );
                    Ok(response)
                }
            };
            Box::pin(async move { res })
        }
    }

    struct FixedClock(i64);

    impl Clock for FixedClock {
        fn now_unix_seconds(&self) -> i64 {
            self.0
        }
    }

    fn make_token(user_id: &str) -> String {
        sign_test_token(
            r#"{"alg":"HS256","typ":"JWT"}"#,
            &serde_json::json!({
                "iss": API_TOKEN_ISSUER,
                "aud": API_TOKEN_AUDIENCE,
                "sub": user_id,
                "sid": "sess-99",
                "iat": NOW - 10,
                "exp": NOW + 290,
                "email": "learner@example.com",
                "name": "Bia"
            })
            .to_string(),
            TEST_SECRET,
        )
    }

    fn make_state(store: InMemoryStore) -> AppState {
        AppState {
            store: Arc::new(store),
            clock: Arc::new(FixedClock(NOW)),
            signing_secret: Some(Arc::from(TEST_SECRET)),
        }
    }

    #[tokio::test]
    async fn health_endpoint_returns_ok_with_schema_tables() {
        let app = build_router(make_state(InMemoryStore::new(
            EXPECTED_LEARNING_TABLES
                .iter()
                .map(|name| (*name).to_string())
                .collect(),
        )));

        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/health")
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");

        assert_eq!(response.status(), StatusCode::OK);
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body bytes")
            .to_bytes();
        let payload: ApiHealthResponse = serde_json::from_slice(&bytes).expect("valid json");
        assert_eq!(payload.status, "ok");
        assert!(payload.d1_ready);
    }

    #[tokio::test]
    async fn health_endpoint_maps_store_failure_to_safe_503() {
        let app = build_router(make_state(InMemoryStore::failing_tables()));

        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/health")
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");

        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body bytes")
            .to_bytes();
        let payload: ApiErrorResponse = serde_json::from_slice(&bytes).expect("valid error json");
        assert_eq!(payload.code, "learning_db_unavailable");
        assert!(!payload.message.contains("sqlite"));
    }

    #[tokio::test]
    async fn two_device_progress_merge_guest_import_and_deletion_race() {
        let app = build_router(make_state(InMemoryStore::new(Vec::new())));
        let bearer = format!("Bearer {}", make_token("learner-42"));

        // 1. Explicit guest import creates personal progress with 0 verified XP
        let import_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/progress/import-guest")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&GuestImportRequest {
                            lessons: vec![CompletionOperation {
                                course_id: "javascript".to_string(),
                                lesson_id: "js-fundamentos-01".to_string(),
                                lesson_version: 1,
                                completed_exercise_ids: vec![
                                    "js-fundamentos-01-choice".to_string(),
                                ],
                                last_exercise_index: 1,
                                total_exercises: 4,
                            }],
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(import_res.status(), StatusCode::OK);
        let import_body: GuestImportResponse = serde_json::from_slice(
            &import_res
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("valid json");
        assert_eq!(import_body.verified_xp_awarded, 0);
        assert_eq!(import_body.verified_xp_total, 0);
        assert_eq!(
            import_body.lessons[0].progress_source,
            ProgressSource::ImportedGuest
        );
        assert!(!import_body.lessons[0].verified_completed);

        // 2. Device A syncs exercise 2 and advances resume revision 0 -> 1
        let sync_a = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/progress/sync")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&ProgressSyncRequest {
                            operations: vec![CompletionOperation {
                                course_id: "javascript".to_string(),
                                lesson_id: "js-fundamentos-01".to_string(),
                                lesson_version: 1,
                                completed_exercise_ids: vec!["js-fundamentos-01-text".to_string()],
                                last_exercise_index: 2,
                                total_exercises: 4,
                            }],
                            resume_update: Some(ResumePositionUpdate {
                                course_id: "javascript".to_string(),
                                lesson_id: "js-fundamentos-01".to_string(),
                                exercise_index: 2,
                                expected_revision: 0,
                            }),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(sync_a.status(), StatusCode::OK);
        let sync_a_body: ProgressSyncResponse =
            serde_json::from_slice(&sync_a.into_body().collect().await.expect("body").to_bytes())
                .expect("json");
        assert!(!sync_a_body.resume_conflict);
        assert_eq!(sync_a_body.resume.revision, 1);

        // 3. Stale Device B reconnects with revision 0 and exercise 3:
        //    completion merges monotonically, while stale resume conflicts and returns Device A's resume!
        let sync_b = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/progress/sync")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&ProgressSyncRequest {
                            operations: vec![CompletionOperation {
                                course_id: "javascript".to_string(),
                                lesson_id: "js-fundamentos-01".to_string(),
                                lesson_version: 1,
                                completed_exercise_ids: vec!["js-fundamentos-01-code".to_string()],
                                last_exercise_index: 1,
                                total_exercises: 4,
                            }],
                            resume_update: Some(ResumePositionUpdate {
                                course_id: "sql".to_string(),
                                lesson_id: "sql-intro-01".to_string(),
                                exercise_index: 0,
                                expected_revision: 0,
                            }),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(sync_b.status(), StatusCode::OK);
        let sync_b_body: ProgressSyncResponse =
            serde_json::from_slice(&sync_b.into_body().collect().await.expect("body").to_bytes())
                .expect("json");
        assert!(sync_b_body.resume_conflict);
        assert_eq!(sync_b_body.resume.revision, 1);
        assert_eq!(sync_b_body.resume.course_id.as_deref(), Some("javascript"));
        assert_eq!(
            sync_b_body.lessons[0].completed_exercise_ids,
            vec![
                "js-fundamentos-01-choice",
                "js-fundamentos-01-code",
                "js-fundamentos-01-text",
            ]
        );

        // 4. Start account deletion -> racing save is rejected with 410 account_deleting!
        let start_del = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/internal/account-deletion/start")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&InternalAccountDeletionRequest {
                            user_id: "learner-42".to_string(),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(start_del.status(), StatusCode::OK);

        let racing_save = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/progress/sync")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&ProgressSyncRequest {
                            operations: vec![CompletionOperation {
                                course_id: "javascript".to_string(),
                                lesson_id: "js-fundamentos-01".to_string(),
                                lesson_version: 1,
                                completed_exercise_ids: vec![
                                    "js-fundamentos-01-writing".to_string(),
                                ],
                                last_exercise_index: 3,
                                total_exercises: 4,
                            }],
                            resume_update: None,
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(racing_save.status(), StatusCode::GONE);
        let race_err: ApiErrorResponse = serde_json::from_slice(
            &racing_save
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert_eq!(race_err.code, "account_deleting");

        // 5. Idempotent cleanup retry (learning cleanup twice + confirm identity)
        for _ in 0..2 {
            let clean = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/internal/account-deletion/cleanup-learning")
                        .header(header::CONTENT_TYPE, "application/json")
                        .body(Body::from(
                            serde_json::to_vec(&InternalAccountDeletionRequest {
                                user_id: "learner-42".to_string(),
                            })
                            .expect("json"),
                        ))
                        .expect("req"),
                )
                .await
                .expect("resp");
            assert_eq!(clean.status(), StatusCode::OK);
        }

        // Still pending until identity cleanup confirms
        let pending_before = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/internal/account-deletion/pending")
                    .body(Body::empty())
                    .expect("req"),
            )
            .await
            .expect("resp");
        let pending_body: PendingAccountDeletionsResponse = serde_json::from_slice(
            &pending_before
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert_eq!(pending_body.jobs.len(), 1);
        assert_eq!(pending_body.jobs[0].status, "learning_cleaned");

        let confirm = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/internal/account-deletion/confirm-identity")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&InternalAccountDeletionRequest {
                            user_id: "learner-42".to_string(),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(confirm.status(), StatusCode::OK);
        let confirm_body: AccountDeletionJobRecord = serde_json::from_slice(
            &confirm
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert_eq!(confirm_body.status, "completed");
    }

    #[tokio::test]
    async fn checkpoint_submission_verifies_versioning_idempotency_repeat_solves_retirement_and_concurrency()
     {
        let store = InMemoryStore::new(Vec::new());
        // Pre-seed a recorded v1 receipt so we can prove an identical retry still succeeds after v1 retired
        let retired_req = CheckpointSubmitRequest {
            submission_id: "sub-retired-recorded".to_string(),
            course_id: "javascript".to_string(),
            lesson_id: "js-fundamentos-01".to_string(),
            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
            exercise_version: 1,
            answer: "b".to_string(),
        };
        let retired_receipt = CheckpointSubmitResponse {
            submission_id: "sub-retired-recorded".to_string(),
            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
            exercise_version: 1,
            passed: true,
            feedback: "Registro histórico v1".to_string(),
            xp_awarded: 25,
            verified_xp_total: 25,
            first_award: true,
            replayed: false,
            verified_completed: true,
        };
        {
            let mut guard = store.data.lock().expect("lock");
            guard.receipts.insert(
                (
                    "learner-legacy".to_string(),
                    "sub-retired-recorded".to_string(),
                ),
                RecordedReceipt {
                    payload_hash: compute_submission_payload_hash(&retired_req),
                    response_json: serde_json::to_string(&retired_receipt).expect("json"),
                    verified_xp_total: 25,
                },
            );
        }

        let app = build_router(make_state(store));
        let bearer = format!("Bearer {}", make_token("learner-99"));
        let legacy_bearer = format!("Bearer {}", make_token("learner-legacy"));

        // 1. New submission for retired v1 returns 409 exercise_version_retired
        let retired_new = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/checkpoints/submit")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&CheckpointSubmitRequest {
                            submission_id: "sub-new-v1".to_string(),
                            course_id: "javascript".to_string(),
                            lesson_id: "js-fundamentos-01".to_string(),
                            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
                            exercise_version: 1,
                            answer: "b".to_string(),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(retired_new.status(), StatusCode::CONFLICT);
        let retired_err: ApiErrorResponse = serde_json::from_slice(
            &retired_new
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert_eq!(retired_err.code, "exercise_version_retired");

        // 2. Identical retry of an already-recorded v1 submission still returns its original result!
        let retired_retry = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/checkpoints/submit")
                    .header(header::AUTHORIZATION, &legacy_bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(serde_json::to_vec(&retired_req).expect("json")))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(retired_retry.status(), StatusCode::OK);
        let retry_body: CheckpointSubmitResponse = serde_json::from_slice(
            &retired_retry
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert!(retry_body.replayed);
        assert_eq!(retry_body.exercise_version, 1);
        assert_eq!(retry_body.xp_awarded, 25);

        // 3. Wrong answer on v2 returns 200 passed=false, 0 XP
        let wrong_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/checkpoints/submit")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&CheckpointSubmitRequest {
                            submission_id: "sub-wrong-1".to_string(),
                            course_id: "javascript".to_string(),
                            lesson_id: "js-fundamentos-01".to_string(),
                            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
                            exercise_version: 2,
                            answer: "a".to_string(),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(wrong_res.status(), StatusCode::OK);
        let wrong_body: CheckpointSubmitResponse = serde_json::from_slice(
            &wrong_res
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert!(!wrong_body.passed);
        assert_eq!(wrong_body.xp_awarded, 0);
        assert_eq!(wrong_body.verified_xp_total, 0);

        // 4. Reusing sub-wrong-1 with a DIFFERENT answer returns 409 submission_id_conflict
        let conflict_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/checkpoints/submit")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&CheckpointSubmitRequest {
                            submission_id: "sub-wrong-1".to_string(),
                            course_id: "javascript".to_string(),
                            lesson_id: "js-fundamentos-01".to_string(),
                            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
                            exercise_version: 2,
                            answer: "b".to_string(),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        assert_eq!(conflict_res.status(), StatusCode::CONFLICT);
        let conflict_err: ApiErrorResponse = serde_json::from_slice(
            &conflict_res
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert_eq!(conflict_err.code, "submission_id_conflict");

        // 5. Concurrent passing requests with DIFFERENT submissionIds award XP exactly ONCE!
        let req_a = Request::builder()
            .method("POST")
            .uri("/api/v1/checkpoints/submit")
            .header(header::AUTHORIZATION, &bearer)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                serde_json::to_vec(&CheckpointSubmitRequest {
                    submission_id: "sub-pass-a".to_string(),
                    course_id: "javascript".to_string(),
                    lesson_id: "js-fundamentos-01".to_string(),
                    exercise_id: "js-fundamentos-01-checkpoint".to_string(),
                    exercise_version: 2,
                    answer: "b".to_string(),
                })
                .expect("json"),
            ))
            .expect("req");
        let req_b = Request::builder()
            .method("POST")
            .uri("/api/v1/checkpoints/submit")
            .header(header::AUTHORIZATION, &bearer)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                serde_json::to_vec(&CheckpointSubmitRequest {
                    submission_id: "sub-pass-b".to_string(),
                    course_id: "javascript".to_string(),
                    lesson_id: "js-fundamentos-01".to_string(),
                    exercise_id: "js-fundamentos-01-checkpoint".to_string(),
                    exercise_version: 2,
                    answer: "b".to_string(),
                })
                .expect("json"),
            ))
            .expect("req");

        let (res_a, res_b) = tokio::join!(app.clone().oneshot(req_a), app.clone().oneshot(req_b));
        let body_a: CheckpointSubmitResponse = serde_json::from_slice(
            &res_a
                .expect("a")
                .into_body()
                .collect()
                .await
                .expect("a")
                .to_bytes(),
        )
        .expect("json a");
        let body_b: CheckpointSubmitResponse = serde_json::from_slice(
            &res_b
                .expect("b")
                .into_body()
                .collect()
                .await
                .expect("b")
                .to_bytes(),
        )
        .expect("json b");

        assert!(body_a.passed && body_b.passed);
        assert_eq!(body_a.xp_awarded + body_b.xp_awarded, 25);
        assert_eq!(body_a.verified_xp_total, 25);
        assert_eq!(body_b.verified_xp_total, 25);

        // 6. Identical retry of sub-pass-a replays its recorded response without awarding new XP
        let replay_a = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/checkpoints/submit")
                    .header(header::AUTHORIZATION, &bearer)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&CheckpointSubmitRequest {
                            submission_id: "sub-pass-a".to_string(),
                            course_id: "javascript".to_string(),
                            lesson_id: "js-fundamentos-01".to_string(),
                            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
                            exercise_version: 2,
                            answer: "b".to_string(),
                        })
                        .expect("json"),
                    ))
                    .expect("req"),
            )
            .await
            .expect("resp");
        let replay_a_body: CheckpointSubmitResponse = serde_json::from_slice(
            &replay_a
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes(),
        )
        .expect("json");
        assert!(replay_a_body.replayed);
        assert_eq!(replay_a_body.xp_awarded, body_a.xp_awarded);
        assert_eq!(replay_a_body.verified_xp_total, 25);
    }
}
