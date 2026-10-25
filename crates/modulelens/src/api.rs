//! Payloads that cross the local HTTP API, the worker protocol and the recorded example.
//! Their JSON Schema (`modulelens schema --contract api`) is the source for the browser
//! types and runtime validators in packages/contracts.
use crate::model::{NAME_MAX, PATH_MAX, Report, SPECIFIER_MAX, utf16_len};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionInfo {
    #[schemars(length(max = NAME_MAX))]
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
    #[schemars(length(max = IMPORT_ID_MAX))]
    pub id: String,
    #[schemars(length(max = PATH_MAX))]
    pub importer: String,
    #[schemars(length(max = SPECIFIER_MAX))]
    pub specifier: String,
    #[schemars(range(max = u32::MAX))]
    pub line: u32,
}
/// Bounded literal-import discovery. `limited` means the scan stopped at its file budget.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportList {
    #[serde(default)]
    #[schemars(length(max = 64))]
    pub skipped: Vec<SkippedImport>,
    #[serde(default)]
    #[schemars(range(max = u32::MAX))]
    pub skipped_count: u32,
    #[schemars(length(max = IMPORTS_MAX))]
    pub imports: Vec<ImportItem>,
    pub limited: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SkippedImport {
    #[schemars(length(max = PATH_MAX))]
    pub importer: String,
    pub line: u32,
    pub reason: SkipReason,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum SkipReason {
    Computed,
    Unsupported,
    Oversized,
    Syntax,
}
pub const IMPORT_ID_MAX: usize = 8192;
pub const IMPORTS_MAX: usize = 1000;
impl ImportList {
    /// Drops imports the contract cannot carry (for example a 10 000-character literal)
    /// and reports the list as limited instead of failing the whole scan.
    pub fn bounded(mut self) -> Self {
        self.skipped.truncate(64);
        self.skipped
            .retain(|item| utf16_len(&item.importer) <= PATH_MAX);
        let before = self.imports.len();
        self.imports.retain(|i| {
            utf16_len(&i.id) <= IMPORT_ID_MAX
                && utf16_len(&i.importer) <= PATH_MAX
                && utf16_len(&i.specifier) <= SPECIFIER_MAX
        });
        self.imports.truncate(IMPORTS_MAX);
        self.limited |= self.imports.len() != before;
        self
    }
}
/// One analysis in this session. Every state the browser can branch on is a distinct variant.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "status", rename_all = "lowercase", deny_unknown_fields)]
pub enum AnalysisTask {
    Queued {
        #[schemars(length(max = 64))]
        id: String,
    },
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
    #[test]
    fn oversized_imports_are_dropped_and_marked_limited() {
        let item = |specifier: String| ImportItem {
            id: format!("a.ts:1:{specifier}"),
            importer: "a.ts".into(),
            specifier,
            line: 1,
        };
        let list = ImportList {
            skipped: vec![],
            skipped_count: 0,
            imports: vec![item("ok".into()), item("x".repeat(SPECIFIER_MAX + 1))],
            limited: false,
        }
        .bounded();
        assert_eq!(list.imports.len(), 1);
        assert!(list.limited);
        let full = ImportList {
            skipped: vec![],
            skipped_count: 0,
            imports: (0..IMPORTS_MAX + 5).map(|i| item(i.to_string())).collect(),
            limited: false,
        }
        .bounded();
        assert_eq!(full.imports.len(), IMPORTS_MAX);
        assert!(full.limited);
    }
}
