use utoipa::OpenApi;

use crate::domain::{ApiErrorResponse, ApiHealthResponse};

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Cappyo Public API",
        version = "0.1.0",
        description = "Public application API contract served through the Cappyo gateway service binding."
    ),
    paths(crate::router::get_health),
    components(schemas(ApiHealthResponse, ApiErrorResponse)),
    tags(
        (name = "health", description = "Service and D1 readiness checks")
    )
)]
pub struct ApiDoc;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_openapi_includes_public_health_and_excludes_internal_routes() {
        let json = ApiDoc::openapi()
            .to_pretty_json()
            .expect("serializable OpenAPI document");
        assert!(json.contains("\"/api/v1/health\""));
        assert!(!json.contains("/internal/"));
    }
}
