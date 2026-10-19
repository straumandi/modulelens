use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub label: String,
    pub value: String,
    pub kind: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub context: String,
    pub version: String,
    pub status: String,
    pub target: Option<String>,
    pub package_name: Option<String>,
    pub evidence: Vec<Evidence>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
pub struct SourceLine {
    pub line: usize,
    pub text: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Resolution {
    pub project_name: String,
    pub importer: String,
    pub specifier: String,
    pub line: usize,
    pub source: Vec<SourceLine>,
    pub observations: Vec<Observation>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub rule_id: String,
    pub severity: String,
    pub title: String,
    pub description: String,
    pub next_step: String,
    pub confidence: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub schema_version: u32,
    pub id: String,
    #[serde(flatten)]
    pub resolution: Resolution,
    pub finding: Finding,
}

pub fn explain(resolution: Resolution) -> Report {
    let obs = &resolution.observations;
    let node = obs.iter().find(|o| o.context == "node");
    let ts = obs.iter().find(|o| o.context == "typescript");
    let mapped = ts
        .is_some_and(|o| o.status == "resolved" && o.evidence.iter().any(|e| e.kind == "mapping"));
    let finding = if node.is_some_and(|o| o.status == "unresolved") && mapped {
        Finding { rule_id:"alias-runtime-gap".into(), severity:"warning".into(),title:"The alias stops before the runtime.".into(),description:"TypeScript found a path mapping. Direct Node resolution could not find this import in the selected runtime mode. A compiler path mapping alone does not configure Node.".into(),next_step:"If this code runs directly in Node, use a runtime-supported mapping or a valid emitted import path. If it is browser-only, exclude Node from this comparison.".into(),confidence:"observed".into() }
    } else if node.is_some_and(|o| o.status == "unresolved")
        && obs.iter().any(|o| o.status == "resolved")
    {
        Finding { rule_id:"runtime-unresolved".into(),severity:"warning".into(),title:"This import has no Node target.".into(),description:"At least one selected tool resolved the import, but direct Node resolution did not. Inspect the native response before changing your configuration.".into(),next_step:"Check the selected ESM/CommonJS mode, the emitted file path, and file extensions. Keep Node selected only if it is a relevant runtime.".into(),confidence:"observed".into() }
    } else if obs
        .iter()
        .any(|o| ["unsupported", "failed"].contains(&o.status.as_str()))
    {
        Finding {rule_id:"partial-analysis".into(),severity:"info".into(),title:"Part of the picture is unavailable.".into(),description:"A selected tool is missing, unsupported, or could not complete. The remaining observations are preserved; an adapter failure is not a broken import.".into(),next_step:"Open the unavailable context for its diagnostic, or exclude it from the comparison.".into(),confidence:"observed".into()}
    } else if obs.iter().any(|o| o.status == "unresolved") {
        Finding {rule_id:"unresolved-context".into(),severity:"warning".into(),title:"A selected resolver found no target.".into(),description:"The recorded configuration did not resolve this import in every relevant context. The resolver evidence is the starting point for investigation.".into(),next_step:"Inspect the unresolved context and verify the importing file, configuration, and installed dependency.".into(),confidence:"observed".into()}
    } else if ts.is_some_and(|o| o.target.as_ref().is_some_and(|p| p.ends_with(".d.ts")))
        && obs.iter().filter(|o| o.status == "resolved").count() > 1
        && ts.is_some_and(|o| o.package_name.is_some())
        && obs
            .iter()
            .filter(|o| o.status == "resolved")
            .all(|o| o.package_name.as_ref() == ts.and_then(|o| o.package_name.as_ref()))
    {
        Finding {rule_id:"expected-type-runtime-pair".into(),severity:"success".into(),title:"Different files. The same package.".into(),description:"TypeScript selected declarations while the runtime selected JavaScript from the same package. That difference is expected and is not itself an import error.".into(),next_step:"Resolution succeeded. Loading, exported values, and application execution have not been checked.".into(),confidence:"observed".into()}
    } else {
        Finding {rule_id:"resolved-contexts".into(),severity:"success".into(),title:"The selected resolvers found a target.".into(),description:"No supported rule found an actionable disagreement in these observations. Resolved files can still have different roles across tools.".into(),next_step:"Use the evidence to inspect each target. Resolution does not prove that the module will load or execute successfully.".into(),confidence:"observed".into()}
    };
    Report {
        schema_version: 1,
        id: uuid::Uuid::new_v4().to_string(),
        resolution,
        finding,
    }
}

pub fn shareable(mut report: Report) -> Report {
    report.resolution.source.clear();
    for obs in &mut report.resolution.observations {
        obs.evidence.retain(|e| e.kind != "trace");
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    fn obs(context: &str, status: &str, target: &str, package: &str) -> Observation {
        Observation {
            context: context.into(),
            version: "test".into(),
            status: status.into(),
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
            obs("typescript", "resolved", "index.d.ts", "kit"),
            obs("node", "resolved", "index.mjs", "kit"),
        ]));
        assert_eq!(r.finding.rule_id, "expected-type-runtime-pair");
    }
    #[test]
    fn missing_package_identity_does_not_prove_a_pair() {
        for missing in [0, 1] {
            let mut observations = vec![
                obs("typescript", "resolved", "index.d.ts", "kit"),
                obs("node", "resolved", "index.mjs", "kit"),
            ];
            observations[missing].package_name = None;
            assert_eq!(
                explain(res(observations)).finding.rule_id,
                "resolved-contexts"
            );
        }
    }
    #[test]
    fn missing_tool_is_not_a_project_defect() {
        let r = explain(res(vec![
            obs("vite", "unsupported", "", ""),
            obs("node", "resolved", "node:path", ""),
        ]));
        assert_eq!(r.finding.severity, "info");
    }
    #[test]
    fn irrelevant_node_context_does_not_create_alias_warning() {
        let mut ts = obs("typescript", "resolved", "src/lib.ts", "app");
        ts.evidence.push(Evidence {
            label: "Path mapping".into(),
            value: "@/*".into(),
            kind: "mapping".into(),
        });
        let r = explain(res(vec![ts, obs("vite", "resolved", "src/lib.ts", "app")]));
        assert_eq!(r.finding.severity, "success");
    }
}
