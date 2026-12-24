use crate::{
    api::{Capabilities, ImportList},
    model::Resolution,
    privacy::Redactor,
};
use anyhow::{Context, Result, bail};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};

/// Worker protocol envelope. Exactly one of `data` or `error` is present.
#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Envelope {
    Success {
        #[serde(rename = "protocolVersion")]
        protocol_version: u32,
        data: Value,
    },
    Failure {
        #[serde(rename = "protocolVersion")]
        protocol_version: u32,
        error: String,
    },
}

/// Worker data that is brought within the contract bounds before anything else uses it.
pub trait Bounded: Sized {
    fn bounded(self) -> Result<Self>;
}
impl Bounded for Resolution {
    fn bounded(self) -> Result<Self> {
        Resolution::bounded(self)
    }
}
impl Bounded for Capabilities {
    fn bounded(self) -> Result<Self> {
        Capabilities::bounded(self)
    }
}
impl Bounded for ImportList {
    fn bounded(self) -> Result<Self> {
        Ok(ImportList::bounded(self))
    }
}

/// Runs one worker operation, redacts its output and validates it against the expected Rust type.
pub async fn request<T: DeserializeOwned + Bounded>(root: &Path, request: Value) -> Result<T> {
    serde_json::from_value::<T>(run(root, request, &tokio_util::sync::CancellationToken::new()).await?)
        .context(
            "The resolver returned data outside the worker protocol. Update ModuleLens so the worker and CLI match.",
        )?
        .bounded()
}

pub async fn request_cancellable<T: DeserializeOwned + Bounded>(
    root: &Path,
    request: Value,
    cancel: &tokio_util::sync::CancellationToken,
) -> Result<T> {
    serde_json::from_value::<T>(run(root, request, cancel).await?)
        .context("The resolver returned data outside the worker protocol.")?
        .bounded()
}

async fn run(
    root: &Path,
    mut request: Value,
    cancel: &tokio_util::sync::CancellationToken,
) -> Result<Value> {
    request["root"] = json!(root);
    let mut command = Command::new("node");
    command
        .arg(crate::assets::Assets::locate()?.worker)
        .current_dir(root)
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let out = supervise(command, serde_json::to_vec(&request)?, DEADLINE, cancel)
        .await
        .map_err(|e| anyhow::anyhow!(Redactor::for_project(root).redact(&e.to_string())))?;
    let envelope: Envelope = serde_json::from_slice(&out)
        .context("Invalid resolver protocol output. Project tooling may have written to stdout.")?;
    let (version, result) = match envelope {
        Envelope::Success {
            protocol_version,
            data,
        } => (protocol_version, Ok(data)),
        Envelope::Failure {
            protocol_version,
            error,
        } => (protocol_version, Err(error)),
    };
    if version != 1 {
        bail!("Unsupported resolver protocol version {version}.");
    }
    let redactor = Redactor::for_project(root);
    let mut data = result.map_err(|error| anyhow::anyhow!(redactor.redact(&error)))?;
    redactor.redact_value(&mut data);
    Ok(data)
}

/// Each worker owns a fresh process group on the supported Unix platforms. Never
/// signal a PID discovered in project output. A detached process can escape this
/// group: trusted project tooling is not a sandbox.
struct ProcessGroup(i32);
impl ProcessGroup {
    fn stop(&mut self) -> Result<()> {
        if self.0 == 0 {
            return Ok(());
        }
        #[cfg(unix)]
        {
            // SAFETY: kill accepts any pid; negative pid addresses our owned group.
            let result = unsafe { libc::kill(-self.0, libc::SIGKILL) };
            if result != 0 {
                let error = std::io::Error::last_os_error();
                if error.raw_os_error() != Some(libc::ESRCH) {
                    return Err(error).context("Cannot terminate resolver process group");
                }
            }
        }
        self.0 = 0;
        Ok(())
    }
}
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}
async fn bounded_read(
    mut pipe: impl tokio::io::AsyncRead + Unpin,
    limit: usize,
) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    (&mut pipe)
        .take((limit + 1) as u64)
        .read_to_end(&mut bytes)
        .await?;
    if bytes.len() > limit {
        bail!("Resolver stream exceeded its size limit ({limit} bytes).");
    }
    Ok(bytes)
}
/// How long project tools may take to answer one request.
const DEADLINE: Duration = Duration::from_secs(25);
async fn supervise(
    mut command: Command,
    input: Vec<u8>,
    deadline: Duration,
    cancel: &tokio_util::sync::CancellationToken,
) -> Result<Vec<u8>> {
    #[cfg(unix)]
    command.process_group(0);
    let mut child = command.spawn().context(
        "Cannot spawn resolver worker. Node is required; check the runtime and executable path.",
    )?;
    let mut group = ProcessGroup(child.id().context("Worker has no process identity")? as i32);
    let mut stdin = child.stdin.take().context("Cannot open worker input")?;
    let stdout = child.stdout.take().context("Cannot read worker output")?;
    let stderr = child
        .stderr
        .take()
        .context("Cannot read worker diagnostics")?;
    let operation = async {
        let write = async {
            stdin.write_all(&input).await?;
            drop(stdin);
            Ok::<_, anyhow::Error>(())
        };
        let (_, out, err) = tokio::try_join!(
            write,
            bounded_read(stdout, 2 * 1024 * 1024),
            bounded_read(stderr, 64 * 1024)
        )?;
        // Check status before interpreting even a valid success envelope.
        let status = child.wait().await?;
        if !status.success() {
            let protocol_error = match serde_json::from_slice::<Envelope>(&out) {
                Ok(Envelope::Failure {
                    protocol_version: 1,
                    error,
                }) => error,
                _ => String::new(),
            };
            let mut diagnostic = crate::privacy::terminal_safe(&format!(
                "{protocol_error} {}",
                String::from_utf8_lossy(&err)
            ));
            model_diagnostic(&mut diagnostic);
            bail!("Resolver worker exited with {status}. {diagnostic}");
        }
        Ok(out)
    };
    let result = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(anyhow::anyhow!("Analysis cancelled.")),
        result = tokio::time::timeout(deadline, operation) => result.unwrap_or_else(|_| Err(anyhow::anyhow!("Resolver timed out after {} seconds.", deadline.as_secs()))),
    };
    // Stop descendants even on successful EOF; cleanup must finish before the
    // caller publishes a terminal state or releases its concurrency permit.
    group.stop()?;
    child.wait().await.context("Cannot reap resolver worker")?;
    result
}
fn model_diagnostic(text: &mut String) {
    crate::model::truncate(text, 2048);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(script: &str) -> Command {
        let mut command = Command::new("node");
        command
            .args(["--input-type=module", "-e", script])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        command
    }
    #[tokio::test]
    async fn real_worker_crash_flood_eof_and_spawn_failure() {
        let token = tokio_util::sync::CancellationToken::new();
        let crash = supervise(
            fixture("process.stderr.write('useful diagnostic'); process.exit(9)"),
            vec![],
            DEADLINE,
            &token,
        )
        .await
        .unwrap_err();
        assert!(crash.to_string().contains("useful diagnostic"));
        for script in [
            "process.stdout.write('x'.repeat(3*1024*1024)); setInterval(()=>{},1000)",
            "process.stderr.write('x'.repeat(128*1024)); setInterval(()=>{},1000)",
        ] {
            let error = tokio::time::timeout(
                Duration::from_secs(5),
                supervise(fixture(script), vec![], DEADLINE, &token),
            )
            .await
            .unwrap()
            .unwrap_err();
            assert!(error.to_string().contains("size limit"));
        }
        assert!(
            supervise(fixture(""), vec![], DEADLINE, &token)
                .await
                .unwrap()
                .is_empty()
        );
        let error = supervise(
            Command::new("/missing/modulelens-node"),
            vec![],
            DEADLINE,
            &token,
        )
        .await
        .unwrap_err();
        assert!(error.to_string().contains("Cannot spawn"));
    }
    #[tokio::test]
    async fn real_worker_cancellation_reaps_owned_descendants() {
        let token = tokio_util::sync::CancellationToken::new();
        let marker =
            std::env::temp_dir().join(format!("modulelens-heartbeat-{}", uuid::Uuid::new_v4()));
        // Cancel only once the descendant has proven that it runs: starting two Node
        // processes takes longer than any fixed delay on a busy machine.
        let (stopper, started) = (token.clone(), marker.clone());
        tokio::spawn(async move {
            while !tokio::fs::read(&started)
                .await
                .is_ok_and(|bytes| bytes.starts_with(b"started"))
            {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            stopper.cancel();
        });
        let marker_json = serde_json::to_string(&marker).unwrap();
        let descendant = format!(
            "require('node:fs').writeFileSync({marker_json},'started'); setInterval(()=>require('node:fs').appendFileSync({marker_json},'x'),20)"
        );
        let script = format!(
            "import {{spawn}} from 'node:child_process'; spawn(process.execPath,['-e',{}],{{stdio:'inherit'}}); setInterval(()=>{{}},1000)",
            serde_json::to_string(&descendant).unwrap()
        );
        let error = tokio::time::timeout(
            Duration::from_secs(20),
            supervise(fixture(&script), vec![], DEADLINE, &token),
        )
        .await
        .unwrap()
        .unwrap_err();
        assert_eq!(error.to_string(), "Analysis cancelled.");
        let after = tokio::fs::read(&marker).await.unwrap();
        assert!(after.starts_with(b"started"));
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!(
            tokio::fs::read(&marker).await.unwrap(),
            after,
            "Descendant must stop before cancellation returns"
        );
        tokio::fs::remove_file(marker).await.unwrap();
    }
    #[tokio::test]
    async fn real_worker_hang_has_deadline() {
        let token = tokio_util::sync::CancellationToken::new();
        let error = tokio::time::timeout(
            Duration::from_secs(20),
            supervise(
                fixture("setInterval(()=>{},1000)"),
                vec![],
                Duration::from_secs(1),
                &token,
            ),
        )
        .await
        .unwrap()
        .unwrap_err();
        assert!(error.to_string().contains("timed out after 1 seconds"));
    }

    #[test]
    fn worker_envelope_requires_exactly_one_outcome() {
        for valid in [
            json!({"protocolVersion": 1, "data": {"imports": [], "limited": false}}),
            json!({"protocolVersion": 1, "error": "Tool unavailable"}),
        ] {
            assert!(serde_json::from_value::<Envelope>(valid).is_ok());
        }
        for invalid in [
            json!({"protocolVersion": 1}),
            json!({"protocolVersion": 1, "data": {}, "error": "ambiguous"}),
            json!({"protocolVersion": 1, "data": {}, "error": null}),
            json!({"protocolVersion": 1, "error": null}),
            json!({"protocolVersion": 1, "data": {}, "extra": true}),
        ] {
            assert!(serde_json::from_value::<Envelope>(invalid).is_err());
        }
    }
}
