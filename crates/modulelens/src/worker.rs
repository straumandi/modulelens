use crate::{api::ImportList, model::Resolution, privacy::Redactor};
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
impl Bounded for ImportList {
    fn bounded(self) -> Result<Self> {
        Ok(ImportList::bounded(self))
    }
}

/// Runs one worker operation, redacts its output and validates it against the expected Rust type.
pub async fn request<T: DeserializeOwned + Bounded>(root: &Path, request: Value) -> Result<T> {
    serde_json::from_value::<T>(run(root, request).await?)
        .context(
            "The resolver returned data outside the worker protocol. Update ModuleLens so the worker and CLI match.",
        )?
        .bounded()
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

#[cfg(test)]
mod tests {
    use super::*;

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
