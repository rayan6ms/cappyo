use utoipa::OpenApi;

use crate::domain::{
    ApiErrorResponse, ApiHealthResponse, AuthenticatedUserResponse, CheckpointSubmitRequest,
    CheckpointSubmitResponse, CompletionOperation, GuestImportRequest, GuestImportResponse,
    LessonProgressItem, ProgressSnapshotResponse, ProgressSource, ProgressSyncRequest,
    ProgressSyncResponse, ResumePosition, ResumePositionUpdate,
};

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Cappyo Public API",
        version = "0.1.0",
        description = "Public application API contract served through the Cappyo gateway service binding."
    ),
    paths(
        crate::router::get_health,
        crate::router::get_me,
        crate::router::get_progress,
        crate::router::sync_progress,
        crate::router::import_guest_progress,
        crate::router::submit_checkpoint
    ),
    components(schemas(
        ApiHealthResponse,
        AuthenticatedUserResponse,
        ProgressSource,
        LessonProgressItem,
        ResumePosition,
        ProgressSnapshotResponse,
        CompletionOperation,
        ResumePositionUpdate,
        ProgressSyncRequest,
        ProgressSyncResponse,
        GuestImportRequest,
        GuestImportResponse,
        CheckpointSubmitRequest,
        CheckpointSubmitResponse,
        ApiErrorResponse
    )),
    tags(
        (name = "health", description = "Service and D1 readiness checks"),
        (name = "identity", description = "Signed identity verification boundary"),
        (name = "progress", description = "Monotonic progress sync and explicit guest import"),
        (name = "checkpoints", description = "Versioned server-verified checkpoints and atomic XP awards")
    )
)]
pub struct ApiDoc;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_openapi_includes_public_routes_and_excludes_internal_routes() {
        let json = ApiDoc::openapi()
            .to_pretty_json()
            .expect("serializable OpenAPI document");
        assert!(json.contains("\"/api/v1/health\""));
        assert!(json.contains("\"/api/v1/me\""));
        assert!(json.contains("\"/api/v1/progress\""));
        assert!(json.contains("\"/api/v1/progress/sync\""));
        assert!(json.contains("\"/api/v1/progress/import-guest\""));
        assert!(json.contains("\"/api/v1/checkpoints/submit\""));
        assert!(!json.contains("/internal/"));
    }
}
