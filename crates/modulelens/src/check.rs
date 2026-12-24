//! Checks many imports at once, for the `check` command and the MCP tool `check_imports`.
//! It names problems and gaps only; `explain` gives the evidence for one import.
use crate::{
    mcp,
    model::{self, Context, Mode, Observation, Resolution, ResolverStatus, RuleId},
    privacy::terminal_safe,
    worker,
};
use anyhow::{Context as _, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::Path;

/// Problems in one answer. The rest is counted.
const PROBLEMS_MAX: usize = 50;
/// The worker stops asking after this time and counts what is left. It is shorter than the
/// worker's deadline, so that a partial answer still arrives.
const BUDGET_MS: u32 = 15_000;

/// What the worker returns. Rules are applied here, as for a single import.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Checked {
    checked: u32,
    not_checked: u32,
    problems: Vec<Unresolved>,
    problems_omitted: u32,
    gaps: Vec<Gap>,
    notes: Vec<String>,
    limited: bool,
    skipped_count: u32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Unresolved {
    importer: String,
    specifier: String,
    line: u32,
    mode: Mode,
    observations: Vec<Observation>,
}
impl worker::Bounded for Checked {
    fn bounded(self) -> Result<Self> {
        ensure!(
            self.problems.len() <= PROBLEMS_MAX,
            "The resolver returned more problems than were asked for."
        );
        Ok(self)
    }
}

// An import that at least one selected resolver could not find.
#[derive(Debug, Serialize, JsonSchema)]
#[schemars(transform = mcp::standard_formats)]
pub struct Problem {
    pub file: String,
    pub line: u32,
    pub import: String,
    pub rule: RuleId,
    /// The resolvers that ran and found no target.
    pub unresolved: Vec<Context>,
    /// Give this mode to explain_import as well.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Mode")]
    pub mode: Option<Mode>,
}
// Why imports were not checked completely.
#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(transform = mcp::standard_formats)]
pub struct Gap {
    /// The resolver that gave no answer, if it is about one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Context")]
    pub context: Option<Context>,
    pub imports: u32,
    pub reason: String,
}
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(transform = mcp::standard_formats)]
pub struct ImportCheck {
    /// Imports that every resolver answered, including those with a problem.
    pub checked: u32,
    pub problems: Vec<Problem>,
    /// Narrow `path` to see them.
    pub problems_omitted: u32,
    /// Imports without a complete answer; `gaps` says why.
    pub not_checked: u32,
    pub gaps: Vec<Gap>,
    /// For example a tool version that was not tested.
    pub notes: Vec<String>,
    /// The search stopped at its limit, so more imports can exist.
    pub incomplete: bool,
    /// Computed imports, unreadable syntax and oversized files.
    pub not_analyzed: u32,
}
impl From<Checked> for ImportCheck {
    fn from(found: Checked) -> Self {
        let problems = found
            .problems
            .into_iter()
            .map(|p| {
                let unresolved = p
                    .observations
                    .iter()
                    .filter(|o| o.status == ResolverStatus::Unresolved)
                    .map(|o| o.context)
                    .collect();
                let implied = model::check_mode(&p.importer, None, &[Context::Node]);
                let report = model::explain(Resolution {
                    project_name: String::new(),
                    importer: p.importer,
                    specifier: p.specifier,
                    line: p.line,
                    source: vec![],
                    observations: p.observations,
                });
                Problem {
                    file: mcp::clip(&report.importer),
                    line: report.line,
                    import: mcp::clip(&report.specifier),
                    rule: report.finding.rule_id,
                    unresolved,
                    mode: (implied != Ok(p.mode)).then_some(p.mode),
                }
            })
            .collect();
        let clipped = |text: String| mcp::clip(&text);
        Self {
            checked: found.checked,
            problems,
            problems_omitted: found.problems_omitted,
            not_checked: found.not_checked,
            gaps: found
                .gaps
                .into_iter()
                .map(|g| Gap {
                    reason: clipped(g.reason),
                    ..g
                })
                .collect(),
            notes: found.notes.into_iter().map(clipped).collect(),
            incomplete: found.limited,
            not_analyzed: found.skipped_count,
        }
    }
}
impl ImportCheck {
    /// 0 everything was found, 1 a problem, 2 not everything could be checked. As for one import,
    /// a gap comes first: it can hide a problem.
    pub fn exit_code(&self) -> u8 {
        if self.not_checked > 0 || self.incomplete {
            2
        } else if self.problems.is_empty() {
            0
        } else {
            1
        }
    }
}

/// The worker request for a file or folder in the canonical project folder `root`.
pub fn request(
    root: &Path,
    path: Option<&str>,
    contexts: Option<Vec<Context>>,
    mode: Option<Mode>,
) -> Result<Value> {
    let contexts =
        contexts.unwrap_or_else(|| vec![Context::Typescript, Context::Vite, Context::Node]);
    let path = path.unwrap_or(".");
    model::check_request(path, ".", &contexts).map_err(anyhow::Error::msg)?;
    model::check_mode("", mode, &contexts).map_err(anyhow::Error::msg)?;
    let shown = terminal_safe(path);
    let resolved = root
        .join(path)
        .canonicalize()
        .with_context(|| format!("{shown} could not be opened"))?;
    ensure!(
        resolved.starts_with(root),
        "{shown} is outside the project folder. Only files inside it can be checked."
    );
    // Opening a pipe or device could block.
    ensure!(
        resolved.is_file() || resolved.is_dir(),
        "{shown} is not a regular file or folder."
    );
    Ok(json!({
        "operation": "check",
        "path": path,
        "contexts": contexts,
        "mode": mode.unwrap_or(Mode::Esm),
        "problems": PROBLEMS_MAX,
        "budgetMs": BUDGET_MS,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(problems: u32, not_checked: u32, limited: bool) -> ImportCheck {
        let item = json!({"importer": "a.ts", "specifier": format!("./b\u{202e}{}", "x".repeat(5000)), "line": 3, "mode": "cjs",
            "observations": [{"context": "node", "version": "v24", "status": "unresolved",
                "target": null, "packageName": null, "evidence": []}]});
        let checked: Checked = serde_json::from_value(json!({
            "checked": 5, "notChecked": not_checked, "problemsOmitted": 0, "limited": limited,
            "problems": vec![item; problems as usize], "notes": [], "skippedCount": 0,
            "gaps": [{"context": null, "imports": 1, "reason": "x".repeat(5000)}],
        }))
        .unwrap();
        worker::Bounded::bounded(checked).unwrap().into()
    }
    #[test]
    fn a_gap_is_never_reported_as_a_pass() {
        assert_eq!(found(0, 0, false).exit_code(), 0);
        assert_eq!(found(1, 0, false).exit_code(), 1);
        assert_eq!(found(0, 1, false).exit_code(), 2);
        assert_eq!(found(1, 1, false).exit_code(), 2);
        assert_eq!(found(0, 0, true).exit_code(), 2);
    }
    #[test]
    fn a_problem_names_the_mode_that_explain_needs_and_texts_are_bounded() {
        let check = found(1, 1, false);
        let problem = &check.problems[0];
        assert_eq!(problem.rule, RuleId::UnresolvedContext);
        assert_eq!(problem.unresolved, [Context::Node]);
        assert_eq!(problem.mode, Some(Mode::Cjs));
        assert!(!problem.import.contains('\u{202e}') && problem.import.len() < 1100);
        assert!(check.gaps[0].reason.len() < 1100);
    }
}
