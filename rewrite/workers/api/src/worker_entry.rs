use std::sync::Arc;

use serde::Deserialize;
use tower_service::Service;
use worker::send::{SendFuture, SendWrapper};
use worker::{Context, D1Database, Env, HttpRequest, Result, event};

use crate::router::{LearningStore, StoreError, StoreFuture, build_router};

#[derive(Debug, Deserialize)]
struct TableRow {
    name: String,
}

#[derive(Debug, Deserialize)]
struct CountRow {
    total: i64,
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
                .map_err(|err| StoreError::new(err.to_string()))?;
            let rows: Vec<TableRow> = result
                .results()
                .map_err(|err| StoreError::new(err.to_string()))?;
            Ok(rows.into_iter().map(|row| row.name).collect())
        }))
    }

    fn count_pending_deletion_jobs(&self) -> StoreFuture<'_, i64> {
        Box::pin(SendFuture::new(async move {
            let stmt = self
                .db
                .prepare("SELECT COUNT(*) AS total FROM account_deletion_jobs WHERE status = ?1")
                .bind(&["pending".into()])
                .map_err(|err| StoreError::new(err.to_string()))?;
            let row: Option<CountRow> = stmt
                .first(None)
                .await
                .map_err(|err| StoreError::new(err.to_string()))?;
            Ok(row.map_or(0, |item| item.total))
        }))
    }
}

#[event(fetch)]
async fn fetch(
    req: HttpRequest,
    env: Env,
    _ctx: Context,
) -> Result<http::Response<axum::body::Body>> {
    let db = env.d1("LEARNING_DB")?;
    let mut router = build_router(Arc::new(D1LearningStore::new(db)));
    Ok(router.call(req).await?)
}
