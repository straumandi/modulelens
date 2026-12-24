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

/// Contract bounds, measured in UTF-16 code units like the browser validators.
/// Rust enforces them on worker data before a report exists (`Resolution::bounded`).
pub const LABEL_MAX: usize = 256;
pub const TEXT_MAX: usize = 16384;
pub const VERSION_MAX: usize = 256;
pub const PATH_MAX: usize = 4096;
pub const SPECIFIER_MAX: usize = 2048;
pub const NAME_MAX: usize = 1024;
pub const EVIDENCE_MAX: usize = 128;
pub const SOURCE_LINES_MAX: usize = 64;
pub const OBSERVATIONS_MAX: usize = 3;
const TRUNCATED: &str = "… [truncated]";

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Evidence {
    #[schemars(length(max = LABEL_MAX))]
    pub label: String,
    #[schemars(length(max = TEXT_MAX))]
    pub value: String,
    pub kind: EvidenceKind,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Observation {
    pub context: Context,
    #[schemars(length(max = VERSION_MAX))]
    pub version: String,
    pub status: ResolverStatus,
    #[schemars(length(max = PATH_MAX))]
    pub target: Option<String>,
    #[schemars(length(max = NAME_MAX))]
    pub package_name: Option<String>,
    #[schemars(length(max = EVIDENCE_MAX))]
    pub evidence: Vec<Evidence>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SourceLine {
    #[schemars(range(max = u32::MAX))]
    pub line: u32,
    #[schemars(length(max = TEXT_MAX))]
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
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Esm,
    Cjs,
}
/// Validates one analysis request identically for the CLI and the local API.
pub fn check_request(
    importer: &str,
    specifier: &str,
    contexts: &[Context],
) -> Result<(), &'static str> {
    if contexts.is_empty()
        || contexts.len() > OBSERVATIONS_MAX
        || contexts
            .iter()
            .enumerate()
            .any(|(i, c)| contexts[..i].contains(c))
    {
        return Err("Choose one to three different contexts from typescript, vite and node.");
    }
    if importer.is_empty()
        || utf16_len(importer) > PATH_MAX
        || crate::privacy::has_control(importer)
    {
        return Err("Choose an importing file path inside the project without control characters.");
    }
    if specifier.is_empty()
        || utf16_len(specifier) > SPECIFIER_MAX
        || crate::privacy::has_control(specifier)
    {
        return Err(
            "Choose an import specifier of at most 2048 characters without control characters.",
        );
    }
    Ok(())
}

/// Chooses the resolution mode for one CLI request. An explicit mode that contradicts the
/// importer's extension, or that no selected context uses, is rejected instead of ignored.
pub fn check_mode(
    importer: &str,
    mode: Option<Mode>,
    contexts: &[Context],
) -> Result<Mode, &'static str> {
    let extension = importer.rsplit_once('.').map_or("", |(_, e)| e);
    let fixed = match extension {
        "mjs" | "mts" => Some(Mode::Esm),
        "cjs" | "cts" => Some(Mode::Cjs),
        _ => None,
    };
    match (mode, fixed) {
        (Some(Mode::Cjs), Some(Mode::Esm)) => {
            return Err(
                "--mode cjs conflicts with an .mjs or .mts importer. Node always loads those files as ES modules; remove --mode.",
            );
        }
        (Some(Mode::Esm), Some(Mode::Cjs)) => {
            return Err(
                "--mode esm conflicts with a .cjs or .cts importer. Node always loads those files as CommonJS; remove --mode.",
            );
        }
        _ => {}
    }
    if mode.is_some()
        && !contexts
            .iter()
            .any(|c| matches!(c, Context::Typescript | Context::Node))
    {
        return Err(
            "--mode applies to TypeScript and Node resolution only. Vite client resolution has no CommonJS mode; remove --mode or add a context.",
        );
    }
    Ok(mode.or(fixed).unwrap_or_default())
}

/// UTF-16 length, the unit the generated browser validators measure.
pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}
/// Shortens diagnostic text to `max` UTF-16 units and marks the cut.
pub fn truncate(text: &mut String, max: usize) {
    if utf16_len(text) <= max {
        return;
    }
    let budget = max - utf16_len(TRUNCATED);
    let mut used = 0;
    let end = text
        .char_indices()
        .find(|(_, c)| {
            used += c.len_utf16();
            used > budget
        })
        .map_or(text.len(), |(i, _)| i);
    text.truncate(end);
    text.push_str(TRUNCATED);
}
fn within(field: &str, value: &str, max: usize) -> anyhow::Result<()> {
    anyhow::ensure!(
        utf16_len(value) <= max,
        "The resolver returned a {field} longer than {max} characters; it was not shortened because it identifies the result."
    );
    Ok(())
}
impl Resolution {
    /// Applies the report contract bounds at the worker boundary. Diagnostic text is
    /// truncated visibly; identifying fields (paths, specifier, package) are rejected instead.
    pub fn bounded(mut self) -> anyhow::Result<Self> {
        within("importer path", &self.importer, PATH_MAX)?;
        within("import specifier", &self.specifier, SPECIFIER_MAX)?;
        anyhow::ensure!(
            self.observations.len() <= OBSERVATIONS_MAX,
            "The resolver returned more observations than selected contexts."
        );
        truncate(&mut self.project_name, NAME_MAX);
        self.source.truncate(SOURCE_LINES_MAX);
        for line in &mut self.source {
            truncate(&mut line.text, TEXT_MAX);
        }
        for o in &mut self.observations {
            if let Some(target) = &o.target {
                within("target path", target, PATH_MAX)?;
            }
            if let Some(name) = &o.package_name {
                within("package name", name, NAME_MAX)?;
            }
            truncate(&mut o.version, VERSION_MAX);
            if o.evidence.len() > EVIDENCE_MAX {
                let omitted = o.evidence.len() - (EVIDENCE_MAX - 1);
                o.evidence.truncate(EVIDENCE_MAX - 1);
                o.evidence.push(Evidence {
                    label: "Evidence limit".into(),
                    value: format!("{omitted} further evidence items were omitted."),
                    kind: EvidenceKind::Observation,
                });
            }
            for e in &mut o.evidence {
                truncate(&mut e.label, LABEL_MAX);
                truncate(&mut e.value, TEXT_MAX);
            }
        }
        Ok(self)
    }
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
    #[schemars(length(max = REPORT_ID_MAX))]
    pub id: String,
    #[schemars(length(max = NAME_MAX))]
    pub project_name: String,
    #[schemars(length(max = PATH_MAX))]
    pub importer: String,
    #[schemars(length(max = SPECIFIER_MAX))]
    pub specifier: String,
    #[schemars(range(max = u32::MAX))]
    pub line: u32,
    #[schemars(length(max = SOURCE_LINES_MAX))]
    pub source: Vec<SourceLine>,
    #[schemars(length(max = OBSERVATIONS_MAX))]
    pub observations: Vec<Observation>,
    pub finding: Finding,
}

/// Label of the worker's note about a tool version that was not tested with ModuleLens.
pub const UNVERIFIED_LABEL: &str = "Unverified version";
/// Label of the worker's note about a project reference that TypeScript's answer leaves out.
pub const UNREAD_REFERENCE_LABEL: &str = "Unchecked project reference";

/// What the worker writes when Node computed a path that is not a file.
const NO_FILE_LABEL: &str = "File existence";
const NO_FILE_PREFIX: &str = "Missing or non-file target: ";

fn evidence_value<'a>(o: &'a Observation, label: &str) -> Option<&'a str> {
    let entry = o.evidence.iter().find(|e| e.label == label)?;
    Some(&entry.value)
}
/// The extension, when the target is exactly `path` with one added.
fn added_extension<'a>(o: &'a Observation, path: &str) -> Option<&'a str> {
    let extension = o.target.as_deref()?.strip_prefix(path)?;
    let one_name = extension.starts_with('.') && !extension.contains('/');
    (one_name && extension.len() > 1).then_some(extension)
}
/// Names the missing file extension, but only when the evidence shows it: the import is relative,
/// Node's ES module resolver computed its path and found no file there, and another tool found
/// exactly that path with an extension added.
fn missing_extension(r: &Resolution) -> Option<Finding> {
    let node = r.observations.iter().find(|o| o.context == Context::Node)?;
    if node.status != ResolverStatus::Unresolved
        || evidence_value(node, "Runtime mode")? != "ES modules"
        || !["./", "../"].iter().any(|p| r.specifier.starts_with(p))
    {
        return None;
    }
    let path = evidence_value(node, NO_FILE_LABEL)?.strip_prefix(NO_FILE_PREFIX)?;
    // A query or an encoded character makes the text differ from the path, so adding the
    // extension to the text could give a wrong import.
    if path.rsplit('/').next() != r.specifier.rsplit('/').next() {
        return None;
    }
    let is_source = |extension: &str| {
        [".ts", ".tsx", ".mts", ".cts", ".jsx"]
            .iter()
            .any(|source| extension.ends_with(source))
    };
    let found: Vec<_> = r
        .observations
        .iter()
        .filter(|o| o.status == ResolverStatus::Resolved)
        .filter_map(|o| Some((o.context, added_extension(o, path)?)))
        .collect();
    // Declarations can sit beside the JavaScript file that Node needs.
    let (_, extension) = *found
        .iter()
        .find(|(_, extension)| !is_source(extension))
        .or(found.first())?;
    let tools: Vec<_> = found
        .iter()
        .filter(|(_, e)| *e == extension)
        .map(|(context, _)| match context {
            Context::Typescript => "TypeScript",
            Context::Vite => "Vite",
            Context::Node => "Node",
        })
        .collect();
    let name = if is_source(extension) {
        "Write the full file name in the import. Which extension is right depends on how the project is built: a compiled file often has another one, such as .js, so do not simply copy the name of the source file.".into()
    } else {
        format!(
            "Write \"{}{extension}\" in the import, the full file name.",
            r.specifier
        )
    };
    Some(Finding {
        rule_id: RuleId::RuntimeUnresolved,
        severity: Severity::Warning,
        title: "Node needs the file extension.".into(),
        description: format!(
            "The import leaves out the file extension. Node wants the full file name in ES modules, and there is no file {path}. {} found {path}{extension}.",
            tools.join(" and ")
        ),
        next_step: format!(
            "{name} If this code only runs in the browser, leave Node out of this comparison."
        ),
        confidence: Confidence::Observed,
    })
}

pub fn explain(resolution: Resolution) -> Report {
    let obs = &resolution.observations;
    let node = obs.iter().find(|o| o.context == Context::Node);
    let ts = obs.iter().find(|o| o.context == Context::Typescript);
    let mapped = ts.is_some_and(|o| {
        o.status == ResolverStatus::Resolved
            && o.evidence.iter().any(|e| e.kind == EvidenceKind::Mapping)
    });
    fn package_id(o: &Observation) -> Option<&str> {
        o.evidence
            .iter()
            .find(|e| e.label == "Package identity" && !e.value.is_empty())
            .map(|e| e.value.as_str())
    }
    let same_instance = ts.and_then(package_id).is_some_and(|identity| {
        obs.iter()
            .filter(|o| o.status == ResolverStatus::Resolved)
            .all(|o| package_id(o) == Some(identity))
    });
    let finding = if let Some(finding) = missing_extension(&resolution) {
        finding
    } else if node.is_some_and(|o| o.status == ResolverStatus::Unresolved) && mapped {
        Finding { rule_id: RuleId::AliasRuntimeGap, severity: Severity::Warning,title:"The alias stops before the runtime.".into(),description:"TypeScript found a path mapping. Direct Node resolution could not find this import in the selected runtime mode. A compiler path mapping alone does not configure Node.".into(),next_step:"If this code runs directly in Node, use a runtime-supported mapping or a valid emitted import path. If it is browser-only, exclude Node from this comparison.".into(),confidence: Confidence::Observed }
    } else if node.is_some_and(|o| o.status == ResolverStatus::Unresolved)
        && obs.iter().any(|o| o.status == ResolverStatus::Resolved)
    {
        Finding { rule_id: RuleId::RuntimeUnresolved,severity: Severity::Warning,title:"Node can't find this import.".into(),description:"At least one other tool found it. Every tool has its own rules for finding a file, so read Node's answer before you change your configuration.".into(),next_step:"Check the file name, whether this file uses ES modules or CommonJS, and, if the code is built first, the built file. If this code only runs in the browser, leave Node out of this comparison.".into(),confidence: Confidence::Observed }
    } else if obs.iter().any(|o| o.status.unavailable()) {
        Finding {rule_id: RuleId::PartialAnalysis,severity: Severity::Info,title:"Part of the picture is unavailable.".into(),description:"A selected tool is missing, unsupported, or could not complete. The remaining observations are preserved; an adapter failure is not a broken import.".into(),next_step:"Open the unavailable context for its diagnostic, or exclude it from the comparison.".into(),confidence: Confidence::Observed}
    } else if obs.iter().any(|o| o.status == ResolverStatus::Unresolved) {
        Finding {rule_id: RuleId::UnresolvedContext,severity: Severity::Warning,title:"A selected resolver found no target.".into(),description:"The recorded configuration did not resolve this import in every relevant context. The resolver evidence is the starting point for investigation.".into(),next_step:"Inspect the unresolved context and verify the importing file, configuration, and installed dependency.".into(),confidence: Confidence::Observed}
    } else if same_instance
        && ts.is_some_and(|o| {
            o.target.as_ref().is_some_and(|p| {
                [".d.ts", ".d.mts", ".d.cts"]
                    .iter()
                    .any(|suffix| p.ends_with(suffix))
            })
        })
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

/// What a shared report keeps. Source excerpts and compiler traces are opt-in.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sharing {
    pub source: bool,
    pub trace: bool,
}
pub fn shareable(mut report: Report, sharing: Sharing) -> Report {
    if !sharing.source {
        report.source.clear();
    }
    if !sharing.trace {
        for obs in &mut report.observations {
            obs.evidence.retain(|e| e.kind != EvidenceKind::Trace);
        }
    }
    report
}

/// CLI exit code for a report: 0 no actionable warning, 1 a rule found a warning,
/// 2 a selected tool was unavailable. Live and saved reports use the same meaning.
pub fn exit_code(report: &Report) -> u8 {
    if report.observations.iter().any(|o| o.status.unavailable()) {
        2
    } else if report.finding.severity == Severity::Warning {
        1
    } else {
        0
    }
}

/// Upper bound for a report id, as in the schema.
pub const REPORT_ID_MAX: usize = 128;
impl Report {
    /// Checks a report from outside this process (a saved file) against the contract bounds.
    /// Unlike `Resolution::bounded` nothing is shortened: saved evidence is shown as recorded
    /// or rejected.
    pub fn check_bounds(&self) -> anyhow::Result<()> {
        let fits = |field: &str, value: &str, max: usize| {
            anyhow::ensure!(
                utf16_len(value) <= max,
                "Its {field} is longer than the {max} characters a report may contain."
            );
            Ok(())
        };
        fits("id", &self.id, REPORT_ID_MAX)?;
        fits("project name", &self.project_name, NAME_MAX)?;
        fits("importer path", &self.importer, PATH_MAX)?;
        fits("import specifier", &self.specifier, SPECIFIER_MAX)?;
        anyhow::ensure!(
            self.source.len() <= SOURCE_LINES_MAX,
            "Its source excerpt has more than {SOURCE_LINES_MAX} lines."
        );
        for line in &self.source {
            fits("source line", &line.text, TEXT_MAX)?;
        }
        anyhow::ensure!(
            self.observations.len() <= OBSERVATIONS_MAX,
            "It has more than {OBSERVATIONS_MAX} observations."
        );
        for (i, o) in self.observations.iter().enumerate() {
            anyhow::ensure!(
                !self.observations[..i]
                    .iter()
                    .any(|p| p.context == o.context),
                "It contains the {} context twice.",
                o.context.as_str()
            );
            fits("tool version", &o.version, VERSION_MAX)?;
            if let Some(target) = &o.target {
                fits("target path", target, PATH_MAX)?;
            }
            if let Some(name) = &o.package_name {
                fits("package name", name, NAME_MAX)?;
            }
            anyhow::ensure!(
                o.evidence.len() <= EVIDENCE_MAX,
                "An observation has more than {EVIDENCE_MAX} evidence items."
            );
            for e in &o.evidence {
                fits("evidence label", &e.label, LABEL_MAX)?;
                fits("evidence value", &e.value, TEXT_MAX)?;
            }
        }
        Ok(())
    }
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
            evidence: vec![Evidence {
                label: "Package identity".into(),
                value: format!("node_modules/{package}/package.json @ 1.0.0"),
                kind: EvidenceKind::Observation,
            }],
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
    fn duplicate_package_names_do_not_prove_the_same_instance() {
        let mut a = obs(
            Context::Typescript,
            ResolverStatus::Resolved,
            "a/index.d.ts",
            "kit",
        );
        let b = obs(
            Context::Node,
            ResolverStatus::Resolved,
            "b/index.mjs",
            "kit",
        );
        a.evidence[0].value = "a/package.json @ 1.0.0".into();
        assert_eq!(
            explain(res(vec![a, b])).finding.rule_id,
            RuleId::ResolvedContexts
        );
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
    /// `./lib/money` from `src/main.ts`, asked in ES module mode: Node found no `src/lib/money`.
    fn extensionless(found: &[(Context, &str)]) -> Resolution {
        let mut node = obs(Context::Node, ResolverStatus::Unresolved, "", "");
        node.target = None;
        node.evidence = [
            ("Runtime mode", "ES modules".to_owned()),
            (NO_FILE_LABEL, format!("{NO_FILE_PREFIX}src/lib/money")),
        ]
        .map(|(label, value)| Evidence {
            label: label.into(),
            value,
            kind: EvidenceKind::Observation,
        })
        .into();
        let mut all: Vec<_> = found
            .iter()
            .map(|(context, target)| obs(*context, ResolverStatus::Resolved, target, "app"))
            .collect();
        all.push(node);
        let mut r = res(all);
        r.specifier = "./lib/money".into();
        r
    }
    #[test]
    fn a_missing_extension_is_named_with_the_file_that_was_found() {
        use Context::*;
        let finding = |found: &[_]| explain(extensionless(found)).finding;
        let js = finding(&[(Vite, "src/lib/money.js")]);
        assert_eq!(js.rule_id, RuleId::RuntimeUnresolved);
        assert_eq!(js.title, "Node needs the file extension.");
        assert!(js.description.contains("Vite found src/lib/money.js."));
        assert!(
            js.next_step.contains("\"./lib/money.js\""),
            "{}",
            js.next_step
        );

        let ts = finding(&[(Typescript, "src/lib/money.ts"), (Vite, "src/lib/money.ts")]);
        assert!(
            ts.description
                .contains("TypeScript and Vite found src/lib/money.ts.")
        );
        assert!(!ts.next_step.contains("money.ts"), "{}", ts.next_step);
        assert!(ts.next_step.contains("depends on how the project is built"));

        // The JavaScript file beside its declarations is the one that Node needs.
        let pair = finding(&[
            (Typescript, "src/lib/money.d.ts"),
            (Vite, "src/lib/money.js"),
        ]);
        assert!(pair.description.contains("Vite found src/lib/money.js."));
        assert!(pair.next_step.contains("\"./lib/money.js\""));
    }
    #[test]
    fn a_missing_extension_is_not_guessed() {
        use Context::*;
        let ts = [(Typescript, "src/lib/money.ts")];
        let silent = |r: Resolution| {
            let title = explain(r).finding.title;
            assert_ne!(title, "Node needs the file extension.");
        };
        // No other tool, a folder with an index file, another file, and a longer folder name.
        silent(extensionless(&[]));
        silent(extensionless(&[(Typescript, "src/lib/money/index.ts")]));
        silent(extensionless(&[(Typescript, "src/lib/moneys.ts")]));
        silent(extensionless(&[(Typescript, "src/lib/money.old/index.ts")]));
        let edited = |edit: fn(&mut Resolution)| {
            let mut r = extensionless(&ts);
            edit(&mut r);
            silent(r);
        };
        edited(|r| r.observations[1].evidence[0].value = "CommonJS".into());
        edited(|r| r.observations[1].evidence.truncate(1));
        edited(|r| r.observations[0].status = ResolverStatus::Failed);
        // An alias, a package and `imports` in package.json need another fix.
        edited(|r| r.specifier = "@/lib/money".into());
        edited(|r| r.specifier = "app/lib/money".into());
        edited(|r| r.specifier = "#lib/money".into());
        // The text is not the path, so an extension at its end could be wrong.
        edited(|r| r.specifier = "./lib/money?raw".into());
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
    fn evidence(value: String) -> Evidence {
        Evidence {
            label: "Compiler trace".into(),
            value,
            kind: EvidenceKind::Trace,
        }
    }
    fn assert_within_contract(r: &Resolution) {
        assert!(utf16_len(&r.project_name) <= NAME_MAX);
        assert!(r.source.len() <= SOURCE_LINES_MAX);
        assert!(r.source.iter().all(|l| utf16_len(&l.text) <= TEXT_MAX));
        for o in &r.observations {
            assert!(utf16_len(&o.version) <= VERSION_MAX);
            assert!(o.evidence.len() <= EVIDENCE_MAX);
            assert!(
                o.evidence
                    .iter()
                    .all(|e| utf16_len(&e.label) <= LABEL_MAX && utf16_len(&e.value) <= TEXT_MAX)
            );
        }
    }
    #[test]
    fn oversized_diagnostics_are_truncated_visibly() {
        let mut o = obs(Context::Typescript, ResolverStatus::Resolved, "a.ts", "a");
        o.evidence = (0..300).map(|i| evidence(format!("{i}"))).collect();
        o.evidence[0] = evidence("𝒳".repeat(TEXT_MAX));
        let mut r = res(vec![o]);
        r.source = (0..100)
            .map(|line| SourceLine {
                line,
                text: "x".repeat(TEXT_MAX + 1),
            })
            .collect();
        let r = r.bounded().unwrap();
        assert_within_contract(&r);
        let evidence = &r.observations[0].evidence;
        assert!(evidence[0].value.ends_with(TRUNCATED));
        assert_eq!(evidence.last().unwrap().label, "Evidence limit");
        assert!(evidence.last().unwrap().value.starts_with("173 further"));
    }
    #[test]
    fn oversized_identifying_fields_are_rejected() {
        let long = obs(
            Context::Node,
            ResolverStatus::Resolved,
            &"a".repeat(PATH_MAX + 1),
            "a",
        );
        let error = res(vec![long]).bounded().unwrap_err().to_string();
        assert!(error.contains("target path longer than 4096"), "{error}");
        let mut specifier = res(vec![]);
        specifier.specifier = "x".repeat(SPECIFIER_MAX + 1);
        assert!(specifier.bounded().is_err());
        let four = (0..4)
            .map(|_| obs(Context::Node, ResolverStatus::Resolved, "a", "a"))
            .collect();
        assert!(res(four).bounded().is_err());
    }
    #[test]
    fn schema_uses_the_enforced_bounds() {
        let schema = serde_json::to_value(schemars::schema_for!(Report)).unwrap();
        let evidence = &schema["$defs"]["Evidence"]["properties"];
        assert_eq!(evidence["value"]["maxLength"], TEXT_MAX);
        assert_eq!(evidence["label"]["maxLength"], LABEL_MAX);
        assert_eq!(schema["properties"]["source"]["maxItems"], SOURCE_LINES_MAX);
    }
    proptest::proptest! {
        #[test]
        fn bounded_output_always_fits_the_contract(
            texts in proptest::collection::vec(".{0,40}", 0..200),
            repeat in 0usize..1200,
        ) {
            let mut o = obs(Context::Vite, ResolverStatus::Resolved, "a.ts", "a");
            o.version = texts.concat().repeat(repeat.min(20));
            o.evidence = texts.iter().map(|t| evidence(t.repeat(repeat))).collect();
            let mut r = res(vec![o]);
            r.project_name = texts.concat();
            let r = r.bounded().unwrap();
            assert_within_contract(&r);
        }
    }
    #[test]
    fn saved_reports_outside_the_bounds_are_rejected_not_shortened() {
        let report: Report = serde_json::from_value(report_json()).unwrap();
        assert!(report.check_bounds().is_ok());
        let mut long = report.clone();
        long.observations[0].evidence = vec![evidence("x".repeat(TEXT_MAX + 1))];
        let error = long.check_bounds().unwrap_err().to_string();
        assert!(
            error.contains("evidence value is longer than the 16384"),
            "{error}"
        );
        let mut many = report.clone();
        many.source = (0..=SOURCE_LINES_MAX as u32)
            .map(|line| SourceLine {
                line,
                text: String::new(),
            })
            .collect();
        assert!(many.check_bounds().is_err());
        let mut twice = report.clone();
        twice.observations.push(twice.observations[0].clone());
        let error = twice.check_bounds().unwrap_err().to_string();
        assert!(error.contains("node context twice"), "{error}");
        let mut id = report;
        id.id = "x".repeat(REPORT_ID_MAX + 1);
        assert!(id.check_bounds().is_err());
    }
    #[test]
    fn sharing_keeps_source_and_trace_only_on_request() {
        let mut o = obs(Context::Typescript, ResolverStatus::Resolved, "a.ts", "a");
        o.evidence = vec![evidence("trace".into())];
        let mut r = res(vec![o]);
        r.source = vec![SourceLine {
            line: 1,
            text: "secret".into(),
        }];
        let report = explain(r);
        let hidden = shareable(report.clone(), Sharing::default());
        assert!(hidden.source.is_empty() && hidden.observations[0].evidence.is_empty());
        let shown = shareable(
            report,
            Sharing {
                source: true,
                trace: true,
            },
        );
        assert_eq!(shown.source.len(), 1);
        assert_eq!(shown.observations[0].evidence.len(), 1);
    }
    #[test]
    fn exit_codes_follow_the_documented_meanings() {
        let ok = explain(res(vec![obs(
            Context::Node,
            ResolverStatus::Resolved,
            "a.js",
            "a",
        )]));
        assert_eq!(exit_code(&ok), 0);
        let warning = explain(res(vec![
            obs(Context::Vite, ResolverStatus::Resolved, "a.js", "a"),
            obs(Context::Node, ResolverStatus::Unresolved, "", ""),
        ]));
        assert_eq!(exit_code(&warning), 1);
        let unavailable = explain(res(vec![obs(
            Context::Vite,
            ResolverStatus::Unsupported,
            "",
            "",
        )]));
        assert_eq!(exit_code(&unavailable), 2);
    }
    #[test]
    fn mode_conflicts_are_rejected_and_extensions_choose_the_default() {
        use Context::*;
        assert_eq!(check_mode("a.ts", None, &[Node]), Ok(Mode::Esm));
        assert_eq!(check_mode("a.cts", None, &[Node]), Ok(Mode::Cjs));
        assert_eq!(check_mode("a.ts", Some(Mode::Cjs), &[Node]), Ok(Mode::Cjs));
        assert_eq!(
            check_mode("a.mjs", Some(Mode::Esm), &[Typescript]),
            Ok(Mode::Esm)
        );
        assert!(check_mode("a.mjs", Some(Mode::Cjs), &[Node]).is_err());
        assert!(check_mode("a.cjs", Some(Mode::Esm), &[Node]).is_err());
        assert!(check_mode("a.ts", Some(Mode::Cjs), &[Vite]).is_err());
        assert_eq!(check_mode("a.ts", None, &[Vite]), Ok(Mode::Esm));
    }
    #[test]
    fn requests_are_validated_once_for_cli_and_api() {
        use Context::*;
        assert!(check_request("src/a.ts", "@/x", &[Typescript, Vite, Node]).is_ok());
        assert!(check_request("src/a.ts", "@/x", &[]).is_err());
        assert!(check_request("src/a.ts", "@/x", &[Node, Node]).is_err());
        assert!(check_request("", "@/x", &[Node]).is_err());
        assert!(check_request("src/a.ts", "", &[Node]).is_err());
        assert!(check_request("src/a.ts", "x\u{0}y", &[Node]).is_err());
        assert!(check_request("src/\u{202E}a.ts", "x", &[Node]).is_err());
        assert!(check_request("src/a.ts", &"x".repeat(SPECIFIER_MAX + 1), &[Node]).is_err());
    }
}
