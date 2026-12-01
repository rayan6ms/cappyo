use utoipa::OpenApi;

use crate::domain::{ApiErrorResponse, ApiHealthResponse, AuthenticatedUserResponse};

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Cappyo Public API",
        version = "0.1.0",
        description = "Public application API contract served through the Cappyo gateway service binding."
    ),
    paths(crate::router::get_health, crate::router::get_me),
    components(schemas(ApiHealthResponse, AuthenticatedUserResponse, ApiErrorResponse)),
    tags(
        (name = "health", description = "Service and D1 readiness checks"),
        (name = "identity", description = "Signed identity verification boundary")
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
        assert!(!json.contains("/internal/"));
    }
}
