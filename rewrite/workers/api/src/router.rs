use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};

use crate::domain::{
    API_SERVICE_NAME, ApiErrorResponse, ApiHealthResponse, InternalMaintenanceStatus,
    build_health_response,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoreError {
    pub detail: String,
}

impl StoreError {
    #[must_use]
    pub fn new(detail: impl Into<String>) -> Self {
        Self {
            detail: detail.into(),
        }
    }
}

pub type StoreFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T, StoreError>> + Send + 'a>>;

pub trait LearningStore: Send + Sync {
    fn list_learning_tables(&self) -> StoreFuture<'_, Vec<String>>;
    fn count_pending_deletion_jobs(&self) -> StoreFuture<'_, i64>;
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<dyn LearningStore>,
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
    let tables = state.store.list_learning_tables().await.map_err(|_| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(ApiErrorResponse {
                code: "learning_db_unavailable".to_string(),
                message: "Serviço de dados de aprendizagem indisponível no momento.".to_string(),
            }),
        )
    })?;

    Ok(Json(build_health_response(&tables)))
}

async fn get_internal_maintenance_status(
    State(state): State<AppState>,
) -> Result<Json<InternalMaintenanceStatus>, (StatusCode, Json<ApiErrorResponse>)> {
    let pending_deletion_jobs = state
        .store
        .count_pending_deletion_jobs()
        .await
        .map_err(|_| {
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(ApiErrorResponse {
                    code: "learning_db_unavailable".to_string(),
                    message: "Serviço de dados de aprendizagem indisponível no momento."
                        .to_string(),
                }),
            )
        })?;

    Ok(Json(InternalMaintenanceStatus {
        service: API_SERVICE_NAME.to_string(),
        internal_only: true,
        pending_deletion_jobs,
    }))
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

pub fn build_router(store: Arc<dyn LearningStore>) -> Router {
    let state = AppState { store };

    Router::new()
        .route("/api/v1/health", get(get_health))
        .route(
            "/internal/maintenance/status",
            get(get_internal_maintenance_status),
        )
        .fallback(handle_not_found)
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::EXPECTED_LEARNING_TABLES;
    use axum::body::Body;
    use http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    struct FakeStore {
        tables: Result<Vec<String>, StoreError>,
        pending_jobs: Result<i64, StoreError>,
    }

    impl LearningStore for FakeStore {
        fn list_learning_tables(&self) -> StoreFuture<'_, Vec<String>> {
            let result = self.tables.clone();
            Box::pin(async move { result })
        }

        fn count_pending_deletion_jobs(&self) -> StoreFuture<'_, i64> {
            let result = self.pending_jobs.clone();
            Box::pin(async move { result })
        }
    }

    #[tokio::test]
    async fn health_endpoint_returns_ok_with_schema_tables() {
        let store = Arc::new(FakeStore {
            tables: Ok(EXPECTED_LEARNING_TABLES
                .iter()
                .map(|name| (*name).to_string())
                .collect()),
            pending_jobs: Ok(0),
        });
        let app = build_router(store);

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
        assert!(payload.missing_tables.is_empty());
    }

    #[tokio::test]
    async fn health_endpoint_maps_store_failure_to_safe_503() {
        let store = Arc::new(FakeStore {
            tables: Err(StoreError::new("internal sqlite error details")),
            pending_jobs: Ok(0),
        });
        let app = build_router(store);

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
    async fn internal_route_is_available_to_internal_binding_and_unknown_routes_return_404() {
        let store = Arc::new(FakeStore {
            tables: Ok(Vec::new()),
            pending_jobs: Ok(2),
        });
        let app = build_router(store);

        let internal_response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/internal/maintenance/status")
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");

        assert_eq!(internal_response.status(), StatusCode::OK);
        let bytes = internal_response
            .into_body()
            .collect()
            .await
            .expect("body bytes")
            .to_bytes();
        let status: InternalMaintenanceStatus =
            serde_json::from_slice(&bytes).expect("valid internal json");
        assert!(status.internal_only);
        assert_eq!(status.pending_deletion_jobs, 2);

        let missing_response = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/does-not-exist")
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");
        assert_eq!(missing_response.status(), StatusCode::NOT_FOUND);
    }
}
