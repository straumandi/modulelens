use anyhow::{Context, Result, bail};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};

pub fn workspace() -> PathBuf {
    std::env::var_os("MODULELENS_ASSETS")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .canonicalize()
        .expect("ModuleLens assets directory must exist")
}

/// Worker protocol envelope. Exactly one of `data` or `error` is present.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Envelope {
    protocol_version: u32,
    data: Option<Value>,
    error: Option<String>,
}

/// Runs one worker operation and validates its data against the expected Rust type.
pub async fn request<T: DeserializeOwned>(root: &Path, request: Value) -> Result<T> {
    serde_json::from_value(run(root, request).await?).context(
        "The resolver returned data outside the worker protocol. Update ModuleLens so the worker and CLI match.",
    )
}

async fn run(root: &Path, mut request: Value) -> Result<Value> {
    request["root"] = json!(root);
    let mut command = Command::new("node");
    command
        .arg(workspace().join("packages/adapters/worker.mjs"))
        .current_dir(root)
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command
        .spawn()
        .context("Node is required. Install a supported Node runtime and try again.")?;
    let mut stdin = child.stdin.take().context("Cannot open worker input")?;
    stdin.write_all(&serde_json::to_vec(&request)?).await?;
    drop(stdin);
    let stdout = child.stdout.take().context("Cannot read worker output")?;
    let stderr = child
        .stderr
        .take()
        .context("Cannot read worker diagnostics")?;
    let read = async move {
        let mut out = Vec::new();
        let mut err = Vec::new();
        let mut stdout = stdout.take(2 * 1024 * 1024 + 1);
        let mut stderr = stderr.take(64 * 1024);
        tokio::try_join!(stdout.read_to_end(&mut out), stderr.read_to_end(&mut err))?;
        Ok::<_, std::io::Error>((out, err))
    };
    let (out, _err) = tokio::time::timeout(Duration::from_secs(25), read)
        .await
        .context("Resolver timed out after 25 seconds; its worker was stopped.")??;
    if out.len() > 2 * 1024 * 1024 {
        bail!("Resolver output exceeded its size limit.");
    }
    let _status = tokio::time::timeout(Duration::from_secs(3), child.wait())
        .await
        .context("Resolver did not exit cleanly.")??;
    let envelope: Envelope = serde_json::from_slice(&out)
        .context("Invalid resolver protocol output. Project tooling may have written to stdout.")?;
    if envelope.protocol_version != 1 {
        bail!(
            "Unsupported resolver protocol version {}.",
            envelope.protocol_version
        );
    }
    if let Some(error) = envelope.error {
        bail!(
            "{}",
            error.replace(&root.to_string_lossy().to_string(), ".")
        );
    }
    let mut data = envelope.data.context("Resolver returned no observations")?;
    fn scrub(v: &mut Value, root: &str) {
        match v {
            Value::String(s) => *s = s.replace(root, "."),
            Value::Array(a) => a.iter_mut().for_each(|v| scrub(v, root)),
            Value::Object(m) => m.values_mut().for_each(|v| scrub(v, root)),
            _ => {}
        }
    }
    scrub(&mut data, &root.to_string_lossy());
    Ok(data)
}
