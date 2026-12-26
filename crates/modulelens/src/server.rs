use crate::{
    api::{
        AnalysisTask, ApiError, ImportList, SessionInfo, TrustGranted, WatchRequest, WatchStatus,
    },
    model::{self, Context as ResolverContext, Mode, NAME_MAX, Resolution, explain},
    watch::{Timing, Watch},
    worker,
};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State, rejection::JsonRejection},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::Write,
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
    watch: Arc<Watch>,
}
#[derive(Clone)]
struct Job {
    task: AnalysisTask,
    cancel: CancellationToken,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AnalysisRequest {
    importer: String,
    specifier: String,
    contexts: Vec<ResolverContext>,
    #[serde(default)]
    mode: Mode,
}
/// Request bodies above this size are rejected before parsing.
const BODY_LIMIT: usize = 16 * 1024;
/// Retained analyses per session; finished ones are evicted first.
const JOBS_MAX: usize = 64;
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

pub struct Options {
    pub trusted: bool,
    pub watch: bool,
    pub port: u16,
    pub no_browser: bool,
}
pub async fn serve(root: PathBuf, options: Options) -> Result<()> {
    let Options {
        trusted,
        watch,
        port,
        no_browser,
    } = options;
    let assets = crate::assets::Assets::locate()?;
    let dist = assets.web_ui()?.to_path_buf();
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let host = listener.local_addr()?.to_string();
    let token = uuid::Uuid::new_v4().to_string();
    let state = AppState(Arc::new(Inner {
        watch: Watch::new(root.clone(), Timing::default()),
        root,
        token: token.clone(),
        host: host.clone(),
        trusted: AtomicBool::new(trusted),
        jobs: Mutex::new(HashMap::new()),
        workers: Arc::new(Semaphore::new(2)),
    }));
    if watch {
        state.0.watch.enable().await;
    }
    let api = Router::new()
        .route("/session", get(session))
        .route("/trust", post(trust))
        .route("/imports", get(imports))
        .route("/analyses", post(start))
        .route("/analyses/{id}", get(task).delete(cancel))
        .route("/watch", get(watch_status).post(set_watch))
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .route_layer(middleware::from_fn_with_state(state.clone(), authorize));
    let app = Router::new()
        .nest("/api", api)
        .fallback_service(ServeDir::new(dist))
        .layer(middleware::from_fn(security_headers))
        .with_state(state.clone());
    let url = format!("http://{host}/#session={token}");
    // Unlike println!, this does not end the session if nobody reads the message.
    let _ = writeln!(
        std::io::stdout(),
        "\n  ModuleLens · local session\n\n  Open  {url}\n\n  Project tooling: {}\n  Watch mode:      {}\n  Press Ctrl+C to close the session.\n",
        if trusted {
            "trusted for this session"
        } else {
            "awaiting your trust action"
        },
        if watch {
            "on · source, config, package and lockfile changes re-run trusted tools"
        } else {
            "off · turn it on in the inspector or pass --watch"
        }
    );
    if !no_browser {
        open_browser(&url);
    }
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            let _ = tokio::signal::ctrl_c().await;
            state.0.watch.disable().await;
            for job in state.0.jobs.lock().await.values() {
                job.cancel.cancel();
            }
            // Keep the runtime alive until analysis supervisors have reaped their workers.
            loop {
                if state.0.jobs.lock().await.values().all(|job| {
                    !matches!(
                        job.task,
                        AnalysisTask::Queued { .. } | AnalysisTask::Resolving { .. }
                    )
                }) {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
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
    headers.insert(
        "cross-origin-opener-policy",
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    response
}
/// Compares credentials without exiting at the first differing byte.
fn same_secret(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |diff, (a, b)| diff | (a ^ b))
            == 0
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
    let cross_origin = request
        .headers()
        .get(header::ORIGIN)
        .is_some_and(|origin| origin.as_bytes() != format!("http://{}", state.0.host).as_bytes());
    // Fetch Metadata: browsers label requests started by another site, even when Origin is absent.
    let cross_site = request
        .headers()
        .get("sec-fetch-site")
        .is_some_and(|site| site != "same-origin" && site != "none");
    if cross_origin || cross_site {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Cross-origin requests are not permitted.",
        ));
    }
    let expected = format!("Bearer {}", state.0.token);
    let given = request
        .headers()
        .get(header::AUTHORIZATION)
        .map_or(&[][..], |v| v.as_bytes());
    if !same_secret(given, expected.as_bytes()) {
        return Err(error(
            StatusCode::UNAUTHORIZED,
            "Open the session link printed by the CLI.",
        ));
    }
    Ok(next.run(request).await)
}
// Session metadata is read before trust, so even package.json must have a byte budget.
const PACKAGE_METADATA_MAX: usize = 64 * 1024;
async fn project_name(root: &std::path::Path) -> String {
    use tokio::io::AsyncReadExt;
    let name = async {
        let path = root.join("package.json");
        if !tokio::fs::metadata(&path).await.ok()?.is_file() {
            return None;
        }
        let file = tokio::fs::File::open(path).await.ok()?;
        let mut bytes = Vec::new();
        file.take((PACKAGE_METADATA_MAX + 1) as u64)
            .read_to_end(&mut bytes)
            .await
            .ok()?;
        if bytes.len() > PACKAGE_METADATA_MAX {
            return None;
        }
        serde_json::from_slice::<Value>(&bytes).ok()?["name"]
            .as_str()
            .map(str::to_owned)
    }
    .await;
    let mut name = name.unwrap_or_else(|| {
        root.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    });
    model::truncate(&mut name, NAME_MAX);
    crate::privacy::terminal_safe(&name)
}
async fn session(State(state): State<AppState>) -> Json<SessionInfo> {
    let name = project_name(&state.0.root).await;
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
    let _permit = state.0.workers.try_acquire().map_err(|_| {
        error(
            StatusCode::TOO_MANY_REQUESTS,
            "Workers are busy; retry import discovery shortly.",
        )
    })?;
    let generation = state.0.watch.generation();
    worker::request::<ImportList>(&state.0.root, json!({"operation":"scan"}))
        .await
        .map(|list| Json(ImportList { generation, ..list }))
        .map_err(|e| error(StatusCode::UNPROCESSABLE_ENTITY, e))
}
async fn watch_status(State(state): State<AppState>) -> Json<WatchStatus> {
    Json(state.0.watch.status())
}
/// Watching only reads file metadata, but every refresh it triggers re-runs trusted tooling.
async fn set_watch(
    State(state): State<AppState>,
    request: std::result::Result<Json<WatchRequest>, JsonRejection>,
) -> ApiResult<WatchStatus> {
    let Json(request) = request.map_err(rejected)?;
    if request.enabled {
        trusted(&state)?;
        Ok(Json(state.0.watch.enable().await))
    } else {
        Ok(Json(state.0.watch.disable().await))
    }
}
/// Maps body rejections to the API error contract instead of axum's plain-text bodies.
fn rejected(rejection: JsonRejection) -> Rejection {
    let status = rejection.status();
    let message = match status {
        StatusCode::PAYLOAD_TOO_LARGE => format!(
            "The request body exceeds the {} KiB limit.",
            BODY_LIMIT / 1024
        ),
        StatusCode::UNSUPPORTED_MEDIA_TYPE => "Send the request as application/json.".to_owned(),
        _ => {
            let mut detail = crate::privacy::terminal_safe(&rejection.body_text());
            model::truncate(&mut detail, 512);
            format!("The request is malformed. {detail}")
        }
    };
    error(status, message)
}
async fn start(
    State(state): State<AppState>,
    request: std::result::Result<Json<AnalysisRequest>, JsonRejection>,
) -> ApiResult<AnalysisTask> {
    let Json(request) = request.map_err(rejected)?;
    trusted(&state)?;
    model::check_request(&request.importer, &request.specifier, &request.contexts)
        .map_err(|message| error(StatusCode::BAD_REQUEST, message))?;
    let id = uuid::Uuid::new_v4().to_string();
    let token = CancellationToken::new();
    let mut jobs = state.0.jobs.lock().await;
    if jobs.len() >= JOBS_MAX {
        jobs.retain(|_, j| {
            matches!(
                j.task,
                AnalysisTask::Queued { .. } | AnalysisTask::Resolving { .. }
            )
        });
    }
    if jobs.len() >= JOBS_MAX {
        return Err(error(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many active analyses.",
        ));
    }
    let accepted = AnalysisTask::Queued { id: id.clone() };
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
        let id = task_id.clone();
        let permit = tokio::select! {
            biased;
            _ = token.cancelled() => None,
            permit = state.0.workers.acquire() => permit.ok(),
        };
        let outcome = if let Some(_permit) = permit {
            if let Some(job) = state.0.jobs.lock().await.get_mut(&task_id) {
                job.task = AnalysisTask::Resolving { id: id.clone() };
            }
            let generation = state.0.watch.generation();
            let result: Result<Resolution> = worker::request_cancellable(&state.0.root,json!({"operation":"explain","importer":request.importer,"specifier":request.specifier,"contexts":request.contexts,"mode":request.mode}), &token).await;
            match result {
                Ok(_) if token.is_cancelled() => AnalysisTask::Cancelled { id },
                Ok(resolution) => AnalysisTask::Completed {
                    id,
                    generation,
                    report: Box::new(explain(resolution)),
                },
                Err(e) if token.is_cancelled() && e.to_string() == "Analysis cancelled." => {
                    AnalysisTask::Cancelled { id }
                }
                Err(e) => {
                    let mut message = e.to_string();
                    model::truncate(&mut message, 4096);
                    AnalysisTask::Failed { id, error: message }
                }
            }
        } else {
            AnalysisTask::Cancelled { id }
        };
        if let Some(job) = state.0.jobs.lock().await.get_mut(&task_id)
            && matches!(
                job.task,
                AnalysisTask::Queued { .. } | AnalysisTask::Resolving { .. }
            )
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
    if matches!(
        job.task,
        AnalysisTask::Queued { .. } | AnalysisTask::Resolving { .. }
    ) {
        job.cancel.cancel();
    }
    Ok(Json(job.task.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn queued_admission_is_bounded_and_cancellation_releases_jobs() {
        let state = AppState(Arc::new(Inner {
            root: PathBuf::from("."),
            token: "test".into(),
            host: "127.0.0.1:1".into(),
            trusted: AtomicBool::new(true),
            jobs: Mutex::new(HashMap::new()),
            workers: Arc::new(Semaphore::new(0)),
            watch: Watch::new(PathBuf::from("."), Timing::default()),
        }));
        for _ in 0..JOBS_MAX {
            let accepted = start(
                State(state.clone()),
                Ok(Json(AnalysisRequest {
                    importer: "src/test.ts".into(),
                    specifier: "x".into(),
                    contexts: vec![ResolverContext::Node],
                    mode: Mode::Esm,
                })),
            )
            .await
            .unwrap();
            assert!(matches!(accepted.0, AnalysisTask::Queued { .. }));
        }
        let rejected = start(
            State(state.clone()),
            Ok(Json(AnalysisRequest {
                importer: "src/test.ts".into(),
                specifier: "x".into(),
                contexts: vec![ResolverContext::Node],
                mode: Mode::Esm,
            })),
        )
        .await
        .unwrap_err();
        assert_eq!(rejected.0, StatusCode::TOO_MANY_REQUESTS);
        for job in state.0.jobs.lock().await.values() {
            job.cancel.cancel();
        }
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            loop {
                if state
                    .0
                    .jobs
                    .lock()
                    .await
                    .values()
                    .all(|j| matches!(j.task, AnalysisTask::Cancelled { .. }))
                {
                    break;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
    }
    #[test]
    fn credentials_compare_whole_values() {
        assert!(same_secret(b"Bearer abc", b"Bearer abc"));
        assert!(!same_secret(b"Bearer abd", b"Bearer abc"));
        assert!(!same_secret(b"Bearer ab", b"Bearer abc"));
        assert!(!same_secret(b"", b"Bearer abc"));
    }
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
        assert!(
            crate::model::shareable(report, Default::default())
                .source
                .is_empty()
        );
    }
}
