use schemars::{JsonSchema, Schema, SchemaGenerator, json_schema};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::borrow::Cow;

/// Report format version. Readers must reject any other value instead of guessing a shape.
pub const REPORT_SCHEMA_VERSION: u32 = 1;

/// Serializes as the literal report version and refuses every other version when read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ReportVersion;
impl Serialize for ReportVersion {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u32(REPORT_SCHEMA_VERSION)
    }
}
impl<'de> Deserialize<'de> for ReportVersion {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let version = u32::deserialize(deserializer)?;
        if version == REPORT_SCHEMA_VERSION {
            Ok(Self)
        } else {
            Err(serde::de::Error::custom(format!(
                "unsupported report schema version {version}; this build reads version {REPORT_SCHEMA_VERSION}"
            )))
        }
    }
}
impl JsonSchema for ReportVersion {
    fn inline_schema() -> bool {
        true
    }
    fn schema_name() -> Cow<'static, str> {
        "ReportVersion".into()
    }
    fn json_schema(_: &mut SchemaGenerator) -> Schema {
        json_schema!({ "type": "integer", "const": REPORT_SCHEMA_VERSION })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Context {
    Typescript,
    Vite,
    Node,
}
impl Context {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Typescript => "typescript",
            Self::Vite => "vite",
            Self::Node => "node",
        }
    }
}
/// Resolver outcome. Unsupported (tool missing or out of scope) and failed (adapter error)
/// are distinct from unresolved (the tool ran and found no target).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ResolverStatus {
    Resolved,
    Unresolved,
    Unsupported,
    NotApplicable,
    Failed,
}
impl ResolverStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Resolved => "resolved",
            Self::Unresolved => "unresolved",
            Self::Unsupported => "unsupported",
            Self::NotApplicable => "not_applicable",
            Self::Failed => "failed",
        }
    }
    pub fn unavailable(self) -> bool {
        matches!(self, Self::Unsupported | Self::Failed)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum EvidenceKind {
    Observation,
    Mapping,
    Trace,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Success,
    Warning,
    Info,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    Observed,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum RuleId {
    AliasRuntimeGap,
    RuntimeUnresolved,
    PartialAnalysis,
    UnresolvedContext,
    ExpectedTypeRuntimePair,
    ResolvedContexts,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Evidence {
    #[schemars(length(max = 256))]
    pub label: String,
    #[schemars(length(max = 16384))]
    pub value: String,
    pub kind: EvidenceKind,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Observation {
    pub context: Context,
    #[schemars(length(max = 256))]
    pub version: String,
    pub status: ResolverStatus,
    #[schemars(length(max = 4096))]
    pub target: Option<String>,
    #[schemars(length(max = 1024))]
    pub package_name: Option<String>,
    #[schemars(length(max = 128))]
    pub evidence: Vec<Evidence>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SourceLine {
    #[schemars(range(max = u32::MAX))]
    pub line: u32,
    #[schemars(length(max = 16384))]
    pub text: String,
}
/// Worker output for one import before the explanation engine runs.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Resolution {
    pub project_name: String,
    pub importer: String,
    pub specifier: String,
    pub line: u32,
    pub source: Vec<SourceLine>,
    pub observations: Vec<Observation>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Finding {
    pub rule_id: RuleId,
    pub severity: Severity,
    pub title: String,
    pub description: String,
    pub next_step: String,
    pub confidence: Confidence,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Report {
    pub schema_version: ReportVersion,
    #[schemars(length(max = 128))]
    pub id: String,
    #[schemars(length(max = 1024))]
    pub project_name: String,
    #[schemars(length(max = 4096))]
    pub importer: String,
    #[schemars(length(max = 2048))]
    pub specifier: String,
    #[schemars(range(max = u32::MAX))]
    pub line: u32,
    #[schemars(length(max = 64))]
    pub source: Vec<SourceLine>,
    #[schemars(length(max = 3))]
    pub observations: Vec<Observation>,
    pub finding: Finding,
}

pub fn explain(resolution: Resolution) -> Report {
    let obs = &resolution.observations;
    let node = obs.iter().find(|o| o.context == Context::Node);
    let ts = obs.iter().find(|o| o.context == Context::Typescript);
    let mapped = ts.is_some_and(|o| {
        o.status == ResolverStatus::Resolved
            && o.evidence.iter().any(|e| e.kind == EvidenceKind::Mapping)
    });
    let finding = if node.is_some_and(|o| o.status == ResolverStatus::Unresolved) && mapped {
        Finding { rule_id: RuleId::AliasRuntimeGap, severity: Severity::Warning,title:"The alias stops before the runtime.".into(),description:"TypeScript found a path mapping. Direct Node resolution could not find this import in the selected runtime mode. A compiler path mapping alone does not configure Node.".into(),next_step:"If this code runs directly in Node, use a runtime-supported mapping or a valid emitted import path. If it is browser-only, exclude Node from this comparison.".into(),confidence: Confidence::Observed }
    } else if node.is_some_and(|o| o.status == ResolverStatus::Unresolved)
        && obs.iter().any(|o| o.status == ResolverStatus::Resolved)
    {
        Finding { rule_id: RuleId::RuntimeUnresolved,severity: Severity::Warning,title:"This import has no Node target.".into(),description:"At least one selected tool resolved the import, but direct Node resolution did not. Inspect the native response before changing your configuration.".into(),next_step:"Check the selected ESM/CommonJS mode, the emitted file path, and file extensions. Keep Node selected only if it is a relevant runtime.".into(),confidence: Confidence::Observed }
    } else if obs.iter().any(|o| o.status.unavailable()) {
        Finding {rule_id: RuleId::PartialAnalysis,severity: Severity::Info,title:"Part of the picture is unavailable.".into(),description:"A selected tool is missing, unsupported, or could not complete. The remaining observations are preserved; an adapter failure is not a broken import.".into(),next_step:"Open the unavailable context for its diagnostic, or exclude it from the comparison.".into(),confidence: Confidence::Observed}
    } else if obs.iter().any(|o| o.status == ResolverStatus::Unresolved) {
        Finding {rule_id: RuleId::UnresolvedContext,severity: Severity::Warning,title:"A selected resolver found no target.".into(),description:"The recorded configuration did not resolve this import in every relevant context. The resolver evidence is the starting point for investigation.".into(),next_step:"Inspect the unresolved context and verify the importing file, configuration, and installed dependency.".into(),confidence: Confidence::Observed}
    } else if ts.is_some_and(|o| o.target.as_ref().is_some_and(|p| p.ends_with(".d.ts")))
        && obs
            .iter()
            .filter(|o| o.status == ResolverStatus::Resolved)
            .count()
            > 1
        && ts.is_some_and(|o| o.package_name.is_some())
        && obs
            .iter()
            .filter(|o| o.status == ResolverStatus::Resolved)
            .all(|o| o.package_name.as_ref() == ts.and_then(|o| o.package_name.as_ref()))
    {
        Finding {rule_id: RuleId::ExpectedTypeRuntimePair,severity: Severity::Success,title:"Different files. The same package.".into(),description:"TypeScript selected declarations while the runtime selected JavaScript from the same package. That difference is expected and is not itself an import error.".into(),next_step:"Resolution succeeded. Loading, exported values, and application execution have not been checked.".into(),confidence: Confidence::Observed}
    } else {
        Finding {rule_id: RuleId::ResolvedContexts,severity: Severity::Success,title:"The selected resolvers found a target.".into(),description:"No supported rule found an actionable disagreement in these observations. Resolved files can still have different roles across tools.".into(),next_step:"Use the evidence to inspect each target. Resolution does not prove that the module will load or execute successfully.".into(),confidence: Confidence::Observed}
    };
    Report {
        schema_version: ReportVersion,
        id: uuid::Uuid::new_v4().to_string(),
        project_name: resolution.project_name,
        importer: resolution.importer,
        specifier: resolution.specifier,
        line: resolution.line,
        source: resolution.source,
        observations: resolution.observations,
        finding,
    }
}

pub fn shareable(mut report: Report) -> Report {
    report.source.clear();
    for obs in &mut report.observations {
        obs.evidence.retain(|e| e.kind != EvidenceKind::Trace);
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    fn obs(context: Context, status: ResolverStatus, target: &str, package: &str) -> Observation {
        Observation {
            context,
            version: "test".into(),
            status,
            target: Some(target.into()),
            package_name: Some(package.into()),
            evidence: vec![],
        }
    }
    fn res(observations: Vec<Observation>) -> Resolution {
        Resolution {
            project_name: "fixture".into(),
            importer: "src/main.ts".into(),
            specifier: "kit".into(),
            line: 1,
            source: vec![],
            observations,
        }
    }
    #[test]
    fn declarations_and_runtime_files_are_not_a_mismatch() {
        let r = explain(res(vec![
            obs(
                Context::Typescript,
                ResolverStatus::Resolved,
                "index.d.ts",
                "kit",
            ),
            obs(Context::Node, ResolverStatus::Resolved, "index.mjs", "kit"),
        ]));
        assert_eq!(r.finding.rule_id, RuleId::ExpectedTypeRuntimePair);
    }
    #[test]
    fn missing_package_identity_does_not_prove_a_pair() {
        for missing in [0, 1] {
            let mut observations = vec![
                obs(
                    Context::Typescript,
                    ResolverStatus::Resolved,
                    "index.d.ts",
                    "kit",
                ),
                obs(Context::Node, ResolverStatus::Resolved, "index.mjs", "kit"),
            ];
            observations[missing].package_name = None;
            assert_eq!(
                explain(res(observations)).finding.rule_id,
                RuleId::ResolvedContexts
            );
        }
    }
    #[test]
    fn missing_tool_is_not_a_project_defect() {
        let r = explain(res(vec![
            obs(Context::Vite, ResolverStatus::Unsupported, "", ""),
            obs(Context::Node, ResolverStatus::Resolved, "node:path", ""),
        ]));
        assert_eq!(r.finding.severity, Severity::Info);
    }
    #[test]
    fn irrelevant_node_context_does_not_create_alias_warning() {
        let mut ts = obs(
            Context::Typescript,
            ResolverStatus::Resolved,
            "src/lib.ts",
            "app",
        );
        ts.evidence.push(Evidence {
            label: "Path mapping".into(),
            value: "@/*".into(),
            kind: EvidenceKind::Mapping,
        });
        let r = explain(res(vec![
            ts,
            obs(Context::Vite, ResolverStatus::Resolved, "src/lib.ts", "app"),
        ]));
        assert_eq!(r.finding.severity, Severity::Success);
    }
    fn report_json() -> serde_json::Value {
        serde_json::to_value(explain(res(vec![obs(
            Context::Node,
            ResolverStatus::Resolved,
            "node:path",
            "",
        )])))
        .unwrap()
    }
    #[test]
    fn report_round_trips_with_its_version() {
        let value = report_json();
        assert_eq!(value["schemaVersion"], REPORT_SCHEMA_VERSION);
        assert!(serde_json::from_value::<Report>(value).is_ok());
    }
    #[test]
    fn reader_rejects_other_versions_unknown_fields_and_invalid_enums() {
        let mut version = report_json();
        version["schemaVersion"] = 2.into();
        let error = serde_json::from_value::<Report>(version).unwrap_err();
        assert!(
            error
                .to_string()
                .contains("unsupported report schema version 2")
        );
        let mut unknown = report_json();
        unknown["observations"][0]["mode"] = "esm".into();
        assert!(serde_json::from_value::<Report>(unknown).is_err());
        let mut status = report_json();
        status["observations"][0]["status"] = "maybe".into();
        assert!(serde_json::from_value::<Report>(status).is_err());
        let mut missing = report_json();
        missing["finding"].as_object_mut().unwrap().remove("ruleId");
        assert!(serde_json::from_value::<Report>(missing).is_err());
    }
}
