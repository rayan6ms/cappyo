use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

pub const API_SERVICE_NAME: &str = "cappyo-api";
pub const API_VERSION: &str = "v1";
pub const MAX_SYNC_OPERATIONS: usize = 50;
pub const MAX_EXERCISES_PER_LESSON: usize = 50;
pub const MAX_ID_LENGTH: usize = 128;
pub const DELETION_MARKER_RETENTION_SECONDS: i64 = 300;

pub const EXPECTED_LEARNING_TABLES: &[&str] = &[
    "account_deletion_jobs",
    "learner_profiles",
    "lesson_progress",
    "submission_receipts",
    "xp_awards",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApiHealthResponse {
    /// Service availability indicator ("ok" when D1 schema is ready, "degraded" otherwise).
    pub status: String,
    /// Stable service name.
    pub service: String,
    /// API contract version.
    pub api_version: String,
    /// True when all expected learning tables exist in the bound D1 database.
    pub d1_ready: bool,
    /// Expected tables defined by the learning migrations.
    pub expected_tables: Vec<String>,
    /// Tables discovered in the bound D1 database.
    pub present_tables: Vec<String>,
    /// Expected tables missing from the bound D1 database.
    pub missing_tables: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AuthenticatedUserResponse {
    /// Verified learner account ID from the signed identity token (`sub`).
    pub user_id: String,
    /// Session identifier that minted the short-lived API token (`sid`).
    pub session_id: String,
    /// Optional learner email claim.
    pub email: Option<String>,
    /// Optional learner display name claim.
    pub name: Option<String>,
    /// Token issue timestamp (Unix seconds, UTC).
    pub token_issued_at: i64,
    /// Token expiry timestamp (Unix seconds, UTC).
    pub token_expires_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ProgressSource {
    Practice,
    ImportedGuest,
}

impl ProgressSource {
    #[must_use]
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::Practice => "practice",
            Self::ImportedGuest => "imported_guest",
        }
    }

    #[must_use]
    pub fn from_db_str(value: &str) -> Self {
        match value {
            "imported_guest" => Self::ImportedGuest,
            _ => Self::Practice,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LessonProgressItem {
    pub course_id: String,
    pub lesson_id: String,
    pub lesson_version: i64,
    pub completed_exercise_ids: Vec<String>,
    pub last_exercise_index: i64,
    pub revision: i64,
    pub progress_source: ProgressSource,
    /// Distinct from personal completion: only server-verified checkpoints set this true.
    pub verified_completed: bool,
    pub completed_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ResumePosition {
    pub course_id: Option<String>,
    pub lesson_id: Option<String>,
    pub exercise_index: i64,
    pub revision: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProgressSnapshotResponse {
    pub lessons: Vec<LessonProgressItem>,
    pub resume: ResumePosition,
    /// Total verified XP from `xp_awards` (imported guest progress never increments this).
    pub verified_xp_total: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CompletionOperation {
    pub course_id: String,
    pub lesson_id: String,
    pub lesson_version: i64,
    pub completed_exercise_ids: Vec<String>,
    pub last_exercise_index: i64,
    pub total_exercises: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ResumePositionUpdate {
    pub course_id: String,
    pub lesson_id: String,
    pub exercise_index: i64,
    pub expected_revision: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProgressSyncRequest {
    pub operations: Vec<CompletionOperation>,
    pub resume_update: Option<ResumePositionUpdate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProgressSyncResponse {
    pub lessons: Vec<LessonProgressItem>,
    pub resume: ResumePosition,
    pub resume_conflict: bool,
    pub verified_xp_total: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct GuestImportRequest {
    pub lessons: Vec<CompletionOperation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct GuestImportResponse {
    pub imported_count: usize,
    pub lessons: Vec<LessonProgressItem>,
    pub resume: ResumePosition,
    /// Always 0: imported guest practice stays personal and never awards verified XP.
    pub verified_xp_awarded: i64,
    pub verified_xp_total: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointSubmitRequest {
    /// Client-generated idempotency key unique per learner submission.
    pub submission_id: String,
    pub course_id: String,
    pub lesson_id: String,
    pub exercise_id: String,
    pub exercise_version: i64,
    /// Structured learner answer (e.g., option ID). Arbitrary code stays in browser runtimes.
    pub answer: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointSubmitResponse {
    pub submission_id: String,
    pub exercise_id: String,
    pub exercise_version: i64,
    pub passed: bool,
    pub feedback: String,
    pub xp_awarded: i64,
    pub verified_xp_total: i64,
    pub first_award: bool,
    pub replayed: bool,
    pub verified_completed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApiErrorResponse {
    /// Stable machine-readable error code.
    pub code: String,
    /// Safe human-readable error message in pt-BR.
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InternalMaintenanceStatus {
    pub service: String,
    pub internal_only: bool,
    pub pending_deletion_jobs: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InternalAccountDeletionRequest {
    pub user_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountDeletionJobRecord {
    pub user_id: String,
    pub status: String,
    pub learning_cleaned_at: Option<String>,
    pub identity_cleaned_at: Option<String>,
    pub requested_at: String,
    pub updated_at: String,
    pub retain_marker_until: String,
    pub attempts: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingAccountDeletionsResponse {
    pub jobs: Vec<AccountDeletionJobRecord>,
}

#[must_use]
pub fn build_health_response(discovered_tables: &[String]) -> ApiHealthResponse {
    let expected_tables: Vec<String> = EXPECTED_LEARNING_TABLES
        .iter()
        .map(|name| (*name).to_string())
        .collect();

    let mut present_tables: Vec<String> = expected_tables
        .iter()
        .filter(|expected| discovered_tables.iter().any(|found| found == *expected))
        .cloned()
        .collect();
    present_tables.sort();

    let mut missing_tables: Vec<String> = expected_tables
        .iter()
        .filter(|expected| !present_tables.contains(expected))
        .cloned()
        .collect();
    missing_tables.sort();

    let d1_ready = missing_tables.is_empty();
    let status = if d1_ready { "ok" } else { "degraded" }.to_string();

    ApiHealthResponse {
        status,
        service: API_SERVICE_NAME.to_string(),
        api_version: API_VERSION.to_string(),
        d1_ready,
        expected_tables,
        present_tables,
        missing_tables,
    }
}

fn is_valid_identifier(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= MAX_ID_LENGTH && trimmed == value
}

pub fn validate_completion_operations(ops: &[CompletionOperation]) -> Result<(), String> {
    if ops.len() > MAX_SYNC_OPERATIONS {
        return Err(format!(
            "No máximo {MAX_SYNC_OPERATIONS} operações por requisição são permitidas."
        ));
    }

    for op in ops {
        if !is_valid_identifier(&op.course_id) || !is_valid_identifier(&op.lesson_id) {
            return Err("Identificador de curso ou lição inválido.".to_string());
        }
        if op.lesson_version < 1 || op.last_exercise_index < 0 || op.total_exercises < 0 {
            return Err("Versão ou índice de exercício inválido.".to_string());
        }
        if op.completed_exercise_ids.len() > MAX_EXERCISES_PER_LESSON {
            return Err(format!(
                "No máximo {MAX_EXERCISES_PER_LESSON} exercícios concluídos por lição."
            ));
        }
        for exercise_id in &op.completed_exercise_ids {
            if !is_valid_identifier(exercise_id) {
                return Err("Identificador de exercício inválido.".to_string());
            }
        }
    }

    Ok(())
}

pub fn validate_resume_update(update: &ResumePositionUpdate) -> Result<(), String> {
    if !is_valid_identifier(&update.course_id) || !is_valid_identifier(&update.lesson_id) {
        return Err("Posição de retomada com curso ou lição inválidos.".to_string());
    }
    if update.exercise_index < 0 || update.expected_revision < 0 {
        return Err("Revisão ou índice de retomada inválido.".to_string());
    }
    Ok(())
}

/// Monotonically merges an incoming completion operation into existing lesson progress.
/// Older saves can add missing completions and can never remove existing completions,
/// undo `completed_at`, or lower `verified_completed`.
#[must_use]
pub fn merge_lesson_progress(
    existing: Option<&LessonProgressItem>,
    incoming: &CompletionOperation,
    incoming_source: ProgressSource,
    now_iso: &str,
) -> LessonProgressItem {
    let mut merged_ids = BTreeSet::new();
    if let Some(prev) = existing {
        for id in &prev.completed_exercise_ids {
            merged_ids.insert(id.clone());
        }
    }
    for id in &incoming.completed_exercise_ids {
        merged_ids.insert(id.clone());
    }
    let completed_exercise_ids: Vec<String> = merged_ids.into_iter().collect();

    let total_exercises = usize::try_from(incoming.total_exercises).unwrap_or(0);
    let reached_completion = total_exercises > 0 && completed_exercise_ids.len() >= total_exercises;
    let completed_at = existing
        .and_then(|prev| prev.completed_at.clone())
        .or_else(|| reached_completion.then(|| now_iso.to_string()));

    let progress_source = match (existing.map(|prev| prev.progress_source), incoming_source) {
        (Some(ProgressSource::Practice), _) | (_, ProgressSource::Practice) => {
            ProgressSource::Practice
        }
        _ => ProgressSource::ImportedGuest,
    };

    let verified_completed = existing.is_some_and(|prev| prev.verified_completed);
    let lesson_version = existing.map_or(incoming.lesson_version, |prev| {
        prev.lesson_version.max(incoming.lesson_version)
    });
    let last_exercise_index = existing.map_or(incoming.last_exercise_index, |prev| {
        prev.last_exercise_index.max(incoming.last_exercise_index)
    });
    let revision = existing.map_or(1, |prev| prev.revision + 1);

    LessonProgressItem {
        course_id: incoming.course_id.clone(),
        lesson_id: incoming.lesson_id.clone(),
        lesson_version,
        completed_exercise_ids,
        last_exercise_index,
        revision,
        progress_source,
        verified_completed,
        completed_at,
        updated_at: now_iso.to_string(),
    }
}

/// Applies a revision-checked resume update. If the incoming device carries a stale
/// `expected_revision`, returns the current server resume position with `conflict = true`.
#[must_use]
pub fn evaluate_resume_update(
    current: &ResumePosition,
    update: Option<&ResumePositionUpdate>,
) -> (ResumePosition, bool) {
    let Some(req) = update else {
        return (current.clone(), false);
    };

    if req.expected_revision != current.revision {
        return (current.clone(), true);
    }

    (
        ResumePosition {
            course_id: Some(req.course_id.clone()),
            lesson_id: Some(req.lesson_id.clone()),
            exercise_index: req.exercise_index,
            revision: current.revision + 1,
        },
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_is_ok_when_all_expected_tables_exist() {
        let tables: Vec<String> = EXPECTED_LEARNING_TABLES
            .iter()
            .map(|name| (*name).to_string())
            .chain(std::iter::once("d1_migrations".to_string()))
            .collect();

        let health = build_health_response(&tables);
        assert_eq!(health.status, "ok");
        assert!(health.d1_ready);
        assert!(health.missing_tables.is_empty());
        assert_eq!(health.present_tables.len(), EXPECTED_LEARNING_TABLES.len());
    }

    #[test]
    fn health_is_degraded_when_migration_tables_are_missing() {
        let tables = vec!["learner_profiles".to_string()];

        let health = build_health_response(&tables);
        assert_eq!(health.status, "degraded");
        assert!(!health.d1_ready);
        assert_eq!(health.present_tables, vec!["learner_profiles"]);
    }

    #[test]
    fn monotonic_merge_unions_completions_and_never_lowers_verified_or_practice_status() {
        let existing = LessonProgressItem {
            course_id: "javascript".to_string(),
            lesson_id: "js-fundamentos-01".to_string(),
            lesson_version: 1,
            completed_exercise_ids: vec![
                "js-fundamentos-01-choice".to_string(),
                "js-fundamentos-01-writing".to_string(),
            ],
            last_exercise_index: 3,
            revision: 2,
            progress_source: ProgressSource::Practice,
            verified_completed: true,
            completed_at: Some("2026-12-01T10:00:00Z".to_string()),
            updated_at: "2026-12-01T10:00:00Z".to_string(),
        };

        let stale_device_op = CompletionOperation {
            course_id: "javascript".to_string(),
            lesson_id: "js-fundamentos-01".to_string(),
            lesson_version: 1,
            completed_exercise_ids: vec!["js-fundamentos-01-text".to_string()],
            last_exercise_index: 1,
            total_exercises: 4,
        };

        let merged = merge_lesson_progress(
            Some(&existing),
            &stale_device_op,
            ProgressSource::ImportedGuest,
            "2026-12-01T10:05:00Z",
        );

        assert_eq!(
            merged.completed_exercise_ids,
            vec![
                "js-fundamentos-01-choice",
                "js-fundamentos-01-text",
                "js-fundamentos-01-writing",
            ]
        );
        assert!(merged.verified_completed);
        assert_eq!(merged.progress_source, ProgressSource::Practice);
        assert_eq!(merged.completed_at.as_deref(), Some("2026-12-01T10:00:00Z"));
        assert_eq!(merged.last_exercise_index, 3);
        assert_eq!(merged.revision, 3);
    }

    #[test]
    fn resume_update_rejects_stale_revision_and_preserves_newer_server_position() {
        let server_resume = ResumePosition {
            course_id: Some("sql".to_string()),
            lesson_id: Some("sql-intro-01".to_string()),
            exercise_index: 3,
            revision: 4,
        };

        let stale_update = ResumePositionUpdate {
            course_id: "javascript".to_string(),
            lesson_id: "js-fundamentos-01".to_string(),
            exercise_index: 1,
            expected_revision: 2,
        };

        let (kept, conflict) = evaluate_resume_update(&server_resume, Some(&stale_update));
        assert!(conflict);
        assert_eq!(kept, server_resume);

        let fresh_update = ResumePositionUpdate {
            expected_revision: 4,
            ..stale_update
        };
        let (advanced, fresh_conflict) =
            evaluate_resume_update(&server_resume, Some(&fresh_update));
        assert!(!fresh_conflict);
        assert_eq!(advanced.revision, 5);
        assert_eq!(advanced.course_id.as_deref(), Some("javascript"));
        assert_eq!(advanced.exercise_index, 1);
    }
}
