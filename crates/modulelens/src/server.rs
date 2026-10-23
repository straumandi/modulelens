use crate::{
    api::{AnalysisTask, ApiError, ImportList, SessionInfo, TrustGranted},
    model::{Resolution, explain},
    worker,
};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use tokio::sync::{Mutex, Semaphore};
use tokio_util::sync::CancellationToken;
use tower_http::services::ServeDir;

#[derive(Clone)]
pub struct AppState(Arc<Inner>);
struct Inner {
    root: PathBuf,
    token: String,
    host: String,
    trusted: AtomicBool,
    jobs: Mutex<HashMap<String, Job>>,
    workers: Arc<Semaphore>,
}
#[derive(Clone)]
struct Job {
    task: AnalysisTask,
    cancel: CancellationToken,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnalysisRequest {
    importer: String,
    specifier: String,
    contexts: Vec<String>,
    #[serde(default = "default_mode")]
    mode: String,
}
fn default_mode() -> String {
    "esm".into()
}
type Rejection = (StatusCode, Json<ApiError>);
type ApiResult<T> = std::result::Result<Json<T>, Rejection>;
fn error(code: StatusCode, message: impl ToString) -> Rejection {
    (
        code,
        Json(ApiError {
            error: message.to_string(),
        }),
    )
}

pub async fn serve(root: PathBuf, trusted: bool, port: u16, no_browser: bool) -> Result<()> {
    let dist = worker::workspace().join("apps/web/dist");
    anyhow::ensure!(
        dist.join("index.html").exists(),
        "The browser UI is not built. Run `pnpm build:web`, then try again."
    );
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let host = listener.local_addr()?.to_string();
    let token = uuid::Uuid::new_v4().to_string();
    let state = AppState(Arc::new(Inner {
        root,
        token: token.clone(),
        host: host.clone(),
        trusted: AtomicBool::new(trusted),
        jobs: Mutex::new(HashMap::new()),
        workers: Arc::new(Semaphore::new(2)),
    }));
    let api = Router::new()
        .route("/session", get(session))
        .route("/trust", post(trust))
        .route("/imports", get(imports))
        .route("/analyses", post(start))
        .route("/analyses/{id}", get(task).delete(cancel))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .route_layer(middleware::from_fn_with_state(state.clone(), authorize));
    let app = Router::new()
        .nest("/api", api)
        .fallback_service(ServeDir::new(dist))
        .layer(middleware::from_fn(security_headers))
        .with_state(state.clone());
    let url = format!("http://{host}/#session={token}");
    println!(
        "\n  ModuleLens · local session\n\n  Open  {url}\n\n  Project tooling: {}\n  Press Ctrl+C to close the session.\n",
        if trusted {
            "trusted for this session"
        } else {
            "awaiting your trust action"
        }
    );
    if !no_browser {
        open_browser(&url);
    }
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            let _ = tokio::signal::ctrl_c().await;
            for job in state.0.jobs.lock().await.values() {
                job.cancel.cancel();
            }
        })
        .await
        .context("Local service stopped unexpectedly")?;
    Ok(())
}
fn open_browser(url: &str) {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", ""]);
        c
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut command = std::process::Command::new("xdg-open");
    let _ = command
        .arg(url)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}
async fn security_headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_SECURITY_POLICY,HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
async fn authorize(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> std::result::Result<Response, Rejection> {
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok());
    if host != Some(state.0.host.as_str()) {
        return Err(error(StatusCode::FORBIDDEN, "Invalid session host."));
    }
    if let Some(origin) = request.headers().get(header::ORIGIN)
        && origin.to_str().ok() != Some(format!("http://{}", state.0.host).as_str())
    {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Cross-origin requests are not permitted.",
        ));
    }
    let expected = format!("Bearer {}", state.0.token);
    if request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        != Some(expected.as_str())
    {
        return Err(error(
            StatusCode::UNAUTHORIZED,
            "Open the session link printed by the CLI.",
        ));
    }
    Ok(next.run(request).await)
}
async fn session(State(state): State<AppState>) -> Json<SessionInfo> {
    let name = std::fs::read_to_string(state.0.root.join("package.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v["name"].as_str().map(str::to_owned))
        .unwrap_or_else(|| {
            state
                .0
                .root
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string()
        });
    Json(SessionInfo {
        project_name: name,
        trusted: state.0.trusted.load(Ordering::Relaxed),
        version: env!("CARGO_PKG_VERSION").into(),
        preview: true,
    })
}
async fn trust(State(state): State<AppState>) -> Json<TrustGranted> {
    state.0.trusted.store(true, Ordering::Relaxed);
    Json(TrustGranted { trusted: true })
}
fn trusted(state: &AppState) -> std::result::Result<(), Rejection> {
    if !state.0.trusted.load(Ordering::Relaxed) {
        Err(error(
            StatusCode::FORBIDDEN,
            "Trust the selected project before running its installed tools.",
        ))
    } else {
        Ok(())
    }
}
async fn imports(State(state): State<AppState>) -> ApiResult<ImportList> {
    trusted(&state)?;
    let _permit = state
        .0
        .workers
        .acquire()
        .await
        .map_err(|_| error(StatusCode::SERVICE_UNAVAILABLE, "The worker queue closed."))?;
    worker::request(&state.0.root, json!({"operation":"scan"}))
        .await
        .map(Json)
        .map_err(|e| error(StatusCode::UNPROCESSABLE_ENTITY, e))
}
async fn start(
    State(state): State<AppState>,
    Json(request): Json<AnalysisRequest>,
) -> ApiResult<AnalysisTask> {
    trusted(&state)?;
    if request.contexts.is_empty()
        || request.contexts.len() > 3
        || request
            .contexts
            .iter()
            .any(|c| !["typescript", "vite", "node"].contains(&c.as_str()))
        || !["esm", "cjs"].contains(&request.mode.as_str())
        || request.specifier.len() > 2048
        || request.importer.len() > 4096
    {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Choose supported contexts, a runtime mode, and a valid import.",
        ));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let token = CancellationToken::new();
    let mut jobs = state.0.jobs.lock().await;
    if jobs.len() >= 64 {
        jobs.retain(|_, j| matches!(j.task, AnalysisTask::Resolving { .. }));
    }
    if jobs.len() >= 64 {
        return Err(error(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many active analyses.",
        ));
    }
    let accepted = AnalysisTask::Resolving { id: id.clone() };
    jobs.insert(
        id.clone(),
        Job {
            task: accepted.clone(),
            cancel: token.clone(),
        },
    );
    drop(jobs);
    let task_id = id.clone();
    tokio::spawn(async move {
        let work = async {
            let _permit = state.0.workers.acquire().await?;
            let resolution: Resolution=worker::request(&state.0.root,json!({"operation":"explain","importer":request.importer,"specifier":request.specifier,"contexts":request.contexts,"mode":request.mode})).await?;
            Ok::<_, anyhow::Error>(explain(resolution))
        };
        let id = task_id.clone();
        let outcome = tokio::select! {
            _ = token.cancelled() => AnalysisTask::Cancelled { id },
            result = work => match result {
                Ok(report) => AnalysisTask::Completed { id, report: Box::new(report) },
                Err(e) => AnalysisTask::Failed { id, error: e.to_string() },
            },
        };
        if let Some(job) = state.0.jobs.lock().await.get_mut(&task_id)
            && matches!(job.task, AnalysisTask::Resolving { .. })
        {
            job.task = outcome;
        }
    });
    Ok(Json(accepted))
}
async fn task(State(state): State<AppState>, Path(id): Path<String>) -> ApiResult<AnalysisTask> {
    let jobs = state.0.jobs.lock().await;
    let job = jobs
        .get(&id)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "Analysis not found in this session."))?;
    Ok(Json(job.task.clone()))
}
async fn cancel(State(state): State<AppState>, Path(id): Path<String>) -> ApiResult<AnalysisTask> {
    let mut jobs = state.0.jobs.lock().await;
    let job = jobs
        .get_mut(&id)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "Analysis not found."))?;
    if matches!(job.task, AnalysisTask::Resolving { .. }) {
        job.cancel.cancel();
        job.task = AnalysisTask::Cancelled { id };
    }
    Ok(Json(job.task.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_omits_source_and_trace() {
        let report = explain(Resolution {
            project_name: "test".into(),
            importer: "src/test.ts".into(),
            specifier: "x".into(),
            line: 1,
            source: vec![crate::model::SourceLine {
                line: 1,
                text: "private source".into(),
            }],
            observations: vec![],
        });
        assert!(crate::model::shareable(report).source.is_empty());
    }
}
