use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::routing::get;
use axum::{Json, Router};

use crate::auth::{AuthVerificationError, verify_bearer_token};
use crate::domain::{
    API_SERVICE_NAME, ApiErrorResponse, ApiHealthResponse, AuthenticatedUserResponse,
    InternalMaintenanceStatus, build_health_response,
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

pub trait Clock: Send + Sync {
    fn now_unix_seconds(&self) -> i64;
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<dyn LearningStore>,
    pub clock: Arc<dyn Clock>,
    pub signing_secret: Option<Arc<str>>,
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
    let auth_header = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    let now = state.clock.now_unix_seconds();

    let identity =
        verify_bearer_token(auth_header, state.signing_secret.as_deref(), now).map_err(|err| {
            match err {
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
                        message: "Verificação de autenticação indisponível neste ambiente."
                            .to_string(),
                    }),
                ),
            }
        })?;

    Ok(Json(AuthenticatedUserResponse {
        user_id: identity.user_id,
        session_id: identity.session_id,
        email: identity.email,
        name: identity.name,
        token_issued_at: identity.issued_at,
        token_expires_at: identity.expires_at,
    }))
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

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/v1/health", get(get_health))
        .route("/api/v1/me", get(get_me))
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
    use crate::auth::{API_TOKEN_AUDIENCE, API_TOKEN_ISSUER, sign_test_token};
    use crate::domain::EXPECTED_LEARNING_TABLES;
    use axum::body::Body;
    use http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    const TEST_SECRET: &str = "router-test-signing-secret-with-at-least-32-chars";
    const NOW: i64 = 1_796_120_000;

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

    struct FixedClock(i64);

    impl Clock for FixedClock {
        fn now_unix_seconds(&self) -> i64 {
            self.0
        }
    }

    fn make_state(store: FakeStore, now: i64) -> AppState {
        AppState {
            store: Arc::new(store),
            clock: Arc::new(FixedClock(now)),
            signing_secret: Some(Arc::from(TEST_SECRET)),
        }
    }

    #[tokio::test]
    async fn health_endpoint_returns_ok_with_schema_tables() {
        let app = build_router(make_state(
            FakeStore {
                tables: Ok(EXPECTED_LEARNING_TABLES
                    .iter()
                    .map(|name| (*name).to_string())
                    .collect()),
                pending_jobs: Ok(0),
            },
            NOW,
        ));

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
        let app = build_router(make_state(
            FakeStore {
                tables: Err(StoreError::new("internal sqlite error details")),
                pending_jobs: Ok(0),
            },
            NOW,
        ));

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
    async fn me_endpoint_authorizes_valid_signed_token_and_denies_missing_invalid_or_expired() {
        let app = build_router(make_state(
            FakeStore {
                tables: Ok(Vec::new()),
                pending_jobs: Ok(0),
            },
            NOW,
        ));

        let valid_jwt = sign_test_token(
            r#"{"alg":"HS256","typ":"JWT"}"#,
            &serde_json::json!({
                "iss": API_TOKEN_ISSUER,
                "aud": API_TOKEN_AUDIENCE,
                "sub": "learner-42",
                "sid": "sess-99",
                "iat": NOW - 10,
                "exp": NOW + 290,
                "email": "learner42@example.com",
                "name": "Bia"
            })
            .to_string(),
            TEST_SECRET,
        );

        let allowed = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/me")
                    .header(header::AUTHORIZATION, format!("Bearer {valid_jwt}"))
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");
        assert_eq!(allowed.status(), StatusCode::OK);
        let body = allowed
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        let me: AuthenticatedUserResponse = serde_json::from_slice(&body).expect("valid json");
        assert_eq!(me.user_id, "learner-42");
        assert_eq!(me.session_id, "sess-99");
        assert_eq!(me.email.as_deref(), Some("learner42@example.com"));

        // Spoofed header without signed Bearer token must be denied
        let missing = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/me")
                    .header("x-cappyo-verified-user", "learner-42")
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");
        assert_eq!(missing.status(), StatusCode::UNAUTHORIZED);
        let missing_body = missing
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        let missing_err: ApiErrorResponse =
            serde_json::from_slice(&missing_body).expect("valid error");
        assert_eq!(missing_err.code, "missing_auth_token");

        // Expired token must be denied with expired_auth_token
        let expired_jwt = sign_test_token(
            r#"{"alg":"HS256","typ":"JWT"}"#,
            &serde_json::json!({
                "iss": API_TOKEN_ISSUER,
                "aud": API_TOKEN_AUDIENCE,
                "sub": "learner-42",
                "sid": "sess-99",
                "iat": NOW - 301,
                "exp": NOW - 1
            })
            .to_string(),
            TEST_SECRET,
        );
        let expired = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/me")
                    .header(header::AUTHORIZATION, format!("Bearer {expired_jwt}"))
                    .body(Body::empty())
                    .expect("valid request"),
            )
            .await
            .expect("router response");
        assert_eq!(expired.status(), StatusCode::UNAUTHORIZED);
        let expired_body = expired
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        let expired_err: ApiErrorResponse =
            serde_json::from_slice(&expired_body).expect("valid error");
        assert_eq!(expired_err.code, "expired_auth_token");
    }

    #[tokio::test]
    async fn internal_route_is_available_to_internal_binding_and_unknown_routes_return_404() {
        let app = build_router(make_state(
            FakeStore {
                tables: Ok(Vec::new()),
                pending_jobs: Ok(2),
            },
            NOW,
        ));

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
