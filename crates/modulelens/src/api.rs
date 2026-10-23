//! Payloads that cross the local HTTP API, the worker protocol and the recorded example.
//! Their JSON Schema (`modulelens schema --contract api`) is the source for the browser
//! types and runtime validators in packages/contracts.
use crate::model::Report;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionInfo {
    #[schemars(length(max = 1024))]
    pub project_name: String,
    pub trusted: bool,
    #[schemars(length(max = 64))]
    pub version: String,
    pub preview: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TrustGranted {
    pub trusted: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ImportItem {
    #[schemars(length(max = 8192))]
    pub id: String,
    #[schemars(length(max = 4096))]
    pub importer: String,
    #[schemars(length(max = 2048))]
    pub specifier: String,
    #[schemars(range(max = u32::MAX))]
    pub line: u32,
}
/// Bounded literal-import discovery. `limited` means the scan stopped at its file budget.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ImportList {
    #[schemars(length(max = 1000))]
    pub imports: Vec<ImportItem>,
    pub limited: bool,
}
/// One analysis in this session. Every state the browser can branch on is a distinct variant.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "status", rename_all = "lowercase", deny_unknown_fields)]
pub enum AnalysisTask {
    Resolving {
        #[schemars(length(max = 64))]
        id: String,
    },
    Completed {
        #[schemars(length(max = 64))]
        id: String,
        report: Box<Report>,
    },
    Failed {
        #[schemars(length(max = 64))]
        id: String,
        #[schemars(length(max = 4096))]
        error: String,
    },
    Cancelled {
        #[schemars(length(max = 64))]
        id: String,
    },
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ApiError {
    #[schemars(length(max = 4096))]
    pub error: String,
}
/// Results recorded from the bundled fixture for the site and the offline inspector.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordedExamples {
    #[schemars(length(max = 1024))]
    pub provenance: String,
    #[schemars(length(max = 64))]
    pub recorded_at: String,
    #[schemars(length(max = 1000))]
    pub imports: Vec<ImportItem>,
    #[schemars(length(max = 1000))]
    pub reports: Vec<Report>,
}
/// Schema root that names every API payload so generators emit each one.
#[allow(dead_code)]
#[derive(JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApiContract {
    pub session: SessionInfo,
    pub trust: TrustGranted,
    pub imports: ImportList,
    pub analysis: AnalysisTask,
    pub error: ApiError,
    pub recorded_examples: RecordedExamples,
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn analysis_states_are_tagged_and_strict() {
        let value = serde_json::to_value(AnalysisTask::Cancelled { id: "a".into() }).unwrap();
        assert_eq!(value, serde_json::json!({"status":"cancelled","id":"a"}));
        let unknown = serde_json::json!({"status":"paused","id":"a"});
        assert!(serde_json::from_value::<AnalysisTask>(unknown).is_err());
        let extra = serde_json::json!({"status":"resolving","id":"a","report":null});
        assert!(serde_json::from_value::<AnalysisTask>(extra).is_err());
    }
    #[test]
    fn scan_output_rejects_unexpected_fields() {
        let ok = serde_json::json!({"imports":[{"id":"a","importer":"a.ts","specifier":"b","line":1}],"limited":false});
        assert!(serde_json::from_value::<ImportList>(ok).is_ok());
        let extra = serde_json::json!({"imports":[],"limited":false,"files":3});
        assert!(serde_json::from_value::<ImportList>(extra).is_err());
    }
}
