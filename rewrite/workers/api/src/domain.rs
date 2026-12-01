use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

pub const API_SERVICE_NAME: &str = "cappyo-api";
pub const API_VERSION: &str = "v1";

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
        assert_eq!(
            health.missing_tables,
            vec![
                "account_deletion_jobs",
                "lesson_progress",
                "submission_receipts",
                "xp_awards",
            ]
        );
    }
}
