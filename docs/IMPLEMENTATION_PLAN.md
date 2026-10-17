# ModuleLens implementation plan

Status: the initial source preview is implemented. This document retains the broader target architecture; see [STATUS.md](STATUS.md) for implemented capabilities and remaining work.

## 1. Product contract

ModuleLens explains how the same import resolves in the execution contexts that matter to a project. A useful answer includes the importer, literal specifier, tool and version, relevant mode/conditions/configuration, observed outcome, and inspectable evidence.

The first complete application consists of a CLI, a local browser interface, a local Rust backend, Node resolver adapters, portable reports, and distribution packages. It needs no hosted account or cloud service.

**First successful journey:** open ModuleLens from a project, select an import, see the relevant contexts compared, understand one evidenced explanation, and export a report without changing the application's source.

## 2. Choices made with the project owner

| Decision              | Selected direction        | Consequence                                                                             |
| --------------------- | ------------------------- | --------------------------------------------------------------------------------------- |
| Application shape     | Rust + local browser UI   | A Rust process serves the app and manages analysis; users open their normal browser     |
| Interface             | Focused devtool           | Import list, resolution comparison, and evidence panel take priority over a large graph |
| Repository visibility | Private during incubation | The owner decides when useful functionality is ready to make public                     |

These choices were selected explicitly during planning. The following stack details are recommendations to validate during bootstrap, rather than claims of installed dependencies.

## 3. Technology decisions and tradeoffs

### Rust for the application core

Use Rust for the CLI, project/session lifecycle, worker supervision, cancellation, evidence normalization, comparison rules, and report storage. Start a Cargo workspace with small crates for the domain model, engine, adapters/process host, API, and CLI.

Recommended libraries: `clap` for commands, Tokio for asynchronous process/IO management, Axum for the loopback HTTP service, `serde`/`serde_json` for protocol data, `tracing` for structured diagnostics, and `schemars` for generating JSON Schema. Verify current versions and compatibility, then commit Cargo.lock.

**Why it fits:** the same core can serve terminal, browser, and CI use; explicit process/resource ownership is useful for long-running scans and cancellation. This is an architectural and maintainability choice. Resolution and filesystem IO are likely more important than language speed, so do not promise performance gains without measurement.

**Cost:** Rust plus TypeScript means two build toolchains, cross-language schemas, and native release packaging. A TypeScript-only backend would be simpler initially. The owner's Rust preference makes the hybrid a reasonable choice, provided the first milestone validates the boundary before substantial UI work.

### Node and TypeScript for resolver adapters

TypeScript and Vite expose JavaScript APIs and execute JavaScript tooling. Use Node workers to invoke the project's installed supported tool versions rather than implementing approximations in Rust.

- TypeScript worker: identify the applicable configuration and use supported compiler APIs with the recorded import/require resolution mode. Enable bounded trace capture when supported.
- Node CJS worker: use `createRequire(importer).resolve(specifier)` under the selected runtime, cwd, flags, and conditions.
- Node ESM worker: use native ESM resolution from the actual importer URL. `import.meta.resolve` has version-specific parent-context limitations; spike the documented parent-URL/flag path and gate supported versions. Never silently resolve relative to ModuleLens's own worker file.
- Vite worker: load the project's configuration only after the project is trusted, select the client development environment, then query its actual plugin resolver. Isolate the version-dependent bridge behind the adapter.

Resolution alone does not prove successful loading or execution. Native ESM resolution can return file URLs whose files do not exist; report existence checks separately. Type checking, exports availability, loading, and application execution are distinct capabilities.

### React + TypeScript + Vite for the frontend

Use a client-rendered React application. The product is an interactive local inspector with no SEO or server-rendering requirement. Vite produces static assets embedded in or shipped with the Rust release; the Rust server serves them in production. The project being analyzed has its own Vite version, independent of the version used to build this UI.

Use Tailwind CSS and shadcn/ui for owned components and accessible primitives. Use TanStack Query for API task/report state and ordinary component state for selection, filters, and panel tabs. Use a small router only when shareable local routes and history need it. Avoid introducing Redux or another global store until a real state problem requires one.

A full code editor is unnecessary initially: use an escaped, read-only source excerpt and line references. Add syntax highlighting or editor integration only after the core inspection flow is usable.

### Local backend and persistence

The backend is necessary because browser JavaScript cannot directly use the project's installed resolvers and arbitrary local project files. It runs locally with the CLI and provides project-scoped analysis operations. No remote backend, Supabase, account system, or PostgreSQL is needed.

Use immutable, versioned JSON report directories in the OS application-data location. Write atomically, retain a bounded history, and support explicit deletion. Avoid modifying the analyzed repository by default. SQLite can be evaluated later if history searches become slow or complex.

### Distribution

Propose an npm package that launches a platform-specific prebuilt Rust binary and its bundled UI/adapter code. Use platform packages or another verified package distribution design; do not download and execute arbitrary binaries from an unsigned URL at runtime. Provide direct binary archives as a second route.

Consumers need a supported Node runtime because the project resolvers require it. Rust is required to build from source, not to use a prebuilt release. Test macOS arm64, Linux x64, and Windows x64/WSL first; expand only with an explicit compatibility matrix. Confirm package-name availability before publishing.

## 4. Architecture and responsibilities

```mermaid
flowchart TD
  CLI["CLI commands"] --> Engine["Rust engine"]
  UI["React UI"] --> HTTP["Axum local API + progress"]
  HTTP --> Engine
  Engine --> Host["Worker supervisor"]
  Host --> TS["TypeScript adapter"]
  Host --> Vite["Vite client adapter"]
  Host --> Node["Node ESM / CJS adapter"]
  Engine --> Rules["Evidence-based finding rules"]
  Rules --> Store["Versioned local report store"]
  Store --> HTTP
  Store --> CLI
```

Keep the comparison engine independent of HTTP and React. Adapters produce normalized observations; rules interpret them. The UI displays evidence and explanations without independently deciding whether a mismatch is a defect.

### Proposed repository structure

| Path                 | Responsibility                                                |
| -------------------- | ------------------------------------------------------------- |
| `crates/model`       | Report types, identifiers, schema generation                  |
| `crates/engine`      | Context selection, comparison rules, report assembly          |
| `crates/worker-host` | Subprocess protocol, deadlines, cancellation, compatibility   |
| `crates/server`      | Local HTTP API, progress, asset serving, session security     |
| `crates/cli`         | `open`, `explain`, `scan`, report commands                    |
| `packages/adapters`  | Node worker host and real-tool adapter implementations        |
| `packages/contracts` | Generated schema/types and cross-language validation          |
| `apps/web`           | React UI and component tests                                  |
| `fixtures`           | Small projects with known resolution behavior                 |
| `packaging`          | npm launcher, native packages, release verification           |
| `docs`               | Product, design, compatibility, and contributor documentation |

Use a pnpm workspace alongside Cargo. Pin tool versions during bootstrap; avoid extra monorepo orchestration until build times justify it.

## 5. Observation and explanation model

An `AnalysisRequest` contains the project identity, importer, specifier, selected contexts, target mode, and explicit execution settings. A `ContextObservation` contains:

- Adapter identity/version, project tool version, selected Node binary/version, cwd, and relevant flags.
- Resolved configuration identity, environment/mode/conditions, and tool-supported effective options.
- Outcome: resolved, unresolved, unsupported, not applicable, failed, cancelled, or incomplete.
- Resolved target kind: file, built-in, virtual module, external reference, or other declared adapter kind.
- Package identity/version, logical path, real path where meaningful, and filesystem-existence evidence.
- Bounded trace entries, evidence references, warnings, and a reproducibility fingerprint.

A `Finding` contains a stable rule ID, severity, plain-language title, applicable contexts, supporting observation/evidence IDs, confidence category, suggested next investigation, and explicit limitations. Suggested fixes are guidance; version one does not edit configuration.

Use evidence categories such as `observed`, `inferred`, and `unknown`, not invented numeric confidence percentages. A raw tool failure is not automatically a project defect.

### Initial rule set

| Rule                                         | Required evidence                                     | Important exception                                      |
| -------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------- |
| Alias available in only one relevant context | Matching mapping and actual resolution outcomes       | Node may be intentionally irrelevant to browser code     |
| Missing ESM extension                        | Selected ESM context and native failure/path evidence | CJS and bundlers can have different rules                |
| Package subpath unavailable                  | Export map and actual selected-tool outcome           | Custom conditions and mode can select different branches |
| Unexpected package instance                  | Package identity and realpath evidence                | Multiple versions can be intentional                     |
| Different export branch                      | Recorded context and actual resolved target           | Browser/node or import/require branches can be correct   |
| Missing or incompatible tool                 | Version discovery and explicit failure                | Report as unavailable analysis, not a broken import      |

Map type/runtime results at the package and export-entry level where evidence permits. Do not compare raw target-path strings and call every difference an error.

## 6. Worker protocol

Use versioned JSON messages over supervised stdio to start. Include `protocolVersion`, `requestId`, operation, payload, and a response kind such as `progress`, `result`, or `error`. Add request deadlines and cancellation, with process termination as a fallback.

Worker stdout is reserved for protocol frames; route normal diagnostics to bounded stderr. Project code that writes directly to stdout may violate the protocol: fail the operation with a clear protocol error rather than interpreting arbitrary text as results. If this proves common, move to a dedicated channel during the feasibility milestone.

Validate messages at both boundaries. Cap message size, trace entries, subprocess output, and concurrent workers. Treat schema mismatch and unsupported protocol versions explicitly. Generate TypeScript types from the versioned schema and run representative payloads through Rust and JavaScript validators.

Workers are separate processes for reliability, cancellation, and version isolation. They are not a security sandbox.

## 7. Local API and lifecycle

Proposed endpoints, subject to implementation review:

| Operation        | Route                          | Behavior                                                   |
| ---------------- | ------------------------------ | ---------------------------------------------------------- |
| Session metadata | `GET /api/session`             | Selected root, available tools, capabilities, trust state  |
| Start analysis   | `POST /api/analyses`           | Validate input and return a task ID                        |
| Task state       | `GET /api/analyses/:id`        | Progress summary or terminal state                         |
| Progress stream  | `GET /api/analyses/:id/events` | Server-sent events with bounded replay                     |
| Cancel           | `DELETE /api/analyses/:id`     | Cancel only that task and clean up workers                 |
| Report           | `GET /api/reports/:id`         | Return normalized evidence and findings                    |
| Source excerpt   | `GET /api/evidence/:id`        | Return a bounded excerpt through an authorized evidence ID |
| Project trust    | `POST /api/project/trust`      | Acknowledge executable tool/config access for this session |

Use fetch-based event streaming if a bearer token is required; native EventSource cannot freely set authorization headers. An alternative is a scoped session cookie with appropriate CSRF defenses. Avoid credentials in exported reports and ordinary URLs.

Bind to `127.0.0.1` on an allocated port, validate Host and Origin, and require a random session credential. Establish the browser session through a bootstrap fragment that the app immediately removes, or another reviewed local bootstrap flow. Reject remote origins and cross-site mutation requests. Localhost access alone is not authorization.

The server has a fixed project root established by the CLI. Evidence IDs map to approved files; requests cannot provide arbitrary host paths. Canonicalize carefully, handle symlinks, and explicitly allow only approved dependency/config roots when a workspace layout requires reads beyond the project root. Do not expose a whole-machine file browser.

Task states are queued, discovering, awaiting trust, resolving, comparing, completed, failed, or cancelled. Unsupported contexts may coexist with a useful partial report. Keep the last successful report while a new analysis runs, and label it stale until replacement completes.

## 8. UI/UX design

### Information architecture

Primary routes: current project overview, selected import analysis, saved local reports, and settings/compatibility. The primary screen focuses on one import; a large dependency graph is a later optional view.

At desktop widths, use three coordinated areas:

1. **Left:** searchable imports/findings grouped by importer, with plain-language status filters.
2. **Center:** selected source/specifier, relevant context controls, outcome comparison, and main explanation.
3. **Right or lower detail panel:** evidence, configuration references, bounded source excerpt, and raw observations.

At narrower widths, keep list and detail as separate views. Preserve selection and filters in local navigation. Do not squeeze three unreadable columns onto a small screen.

### First-run flow

```mermaid
flowchart TD
  Launch["Open from a project directory"] --> Discover["Show detected tools and contexts"]
  Discover --> Inspect["Inspect configuration and choose an import"]
  Inspect --> Trust{"Executable project configuration needed?"}
  Trust -->|Yes| Choice["Explain access and request project trust"]
  Choice -->|Accepted| Run["Resolve selected contexts"]
  Choice -->|Declined| Limited["Keep inspection; mark contexts unavailable"]
  Trust -->|No| Run
  Run --> Result["Show explanation and evidence"]
  Limited --> Result
```

No onboarding account, tutorial carousel, blank dashboard, or mandatory full-project scan. Include a bundled demonstration fixture so a developer without a ready project can understand the tool immediately.

The product must be honest about trust. Loading installed compiler/tool packages and executable Vite configuration can run code. Keep metadata-only inspection available; require a clear user action before execution where trust has not already been established through the CLI. Do not imply that “read-only analysis” guarantees zero side effects from plugins.

### Main interaction

- Select or paste an importer and import string.
- Show detected contexts and allow excluding irrelevant ones.
- Lead with one sentence: what happened, which contexts differ, and whether the difference needs attention.
- Show a compact comparison table before the trace.
- Open a finding to reveal the relevant configuration and observed outcomes.
- Provide copy-summary, export-report, re-run, and open-config-location actions.
- Treat opening an external editor as an explicit action with validated arguments; never construct an arbitrary shell command from report text.

### Visual system

Use a restrained palette, neutral surfaces, clear borders, and one primary accent. Provide light/dark/system themes. Use a readable system sans-serif for explanation text and a system monospace stack for paths, imports, conditions, and code. Avoid external font/CDN dependencies in the local UI.

Use semantic design tokens for surface, text, border, focus, accent, success, warning, error, and unknown. Status always has a textual label or icon in addition to color. Distinguish “expected difference” from “actionable failure” visually without making unknown results appear successful.

Begin with familiar components: resizable panels, a search input, a results table, tabs, disclosure controls, tooltips, badges, progress, and a command dialog. Keep source excerpts selectable. Truncate long paths visually but expose/copy the full path.

### Required UI states

| State               | Required experience                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------- |
| No project/tools    | Explain what is missing and offer the demo fixture                                       |
| Awaiting trust      | Name the tools/configuration to be executed and allow continuing with limited inspection |
| Running             | Show current stage, completed contexts, and a working cancel action                      |
| No finding          | Show the observations and explain that no supported rule found an issue                  |
| Expected difference | Explain why different targets may be valid                                               |
| Partial support     | Preserve useful results and identify unsupported contexts                                |
| Worker failure      | Show the failed stage, bounded diagnostics, and retry guidance                           |
| Stale report        | Preserve it with its timestamp/configuration identity and a re-run action                |
| Export              | Preview included paths/snippets and redaction before writing the report                  |

### Accessibility and interaction quality

Target WCAG 2.2 AA behavior: keyboard-operable controls, visible focus, sufficient contrast, semantic tables, announced progress, reduced motion support, and usable zoom. Restore focus after dialogs and keep screen-reader navigation predictable. A dependency graph, if added later, must have a tabular equivalent.

Test one complete keyboard-only investigation and compare screenshots in both themes. UI polish is complete when the developer can locate the explanation and its proof without navigating raw traces first.

## 9. Privacy, trust, and correctness boundaries

- No uploads, telemetry, or external API calls by default.
- No automatically installing missing project dependencies.
- No executing application entrypoints to determine their imports.
- No blanket promise that Vite config/plugins have no side effects.
- No automatic config fixes in the first release.
- No inference that an unresolved Node import breaks a browser-only application.
- No claim to observe editor state without an editor integration.
- No computed dynamic-import completeness claim; mark unsupported expressions.

Exports default to relative paths and omit source content. Provide explicit options and a preview for snippets or sensitive configuration. Sanitize HTML, terminal control sequences, and log output. Handle symlink escapes and reject report-provided executable URLs or commands.

Keep caches conservative. Include relevant tool versions, lock/config identities, runtime flags, mode, conditions, and known inputs. Unknown plugin dependencies may prevent safe reuse; allow adapters to mark observations non-cacheable and expose “re-run without cache.”

## 10. Implementation sequence and acceptance gates

Effort depends on adapter compatibility and packaging results. Milestones are ordered by uncertainty; avoid committing to a release date before the resolver spike.

| Milestone                 | Deliverable                                                          | Acceptance gate                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| M0: Native resolver proof | Minimal fixtures and TS, Node ESM/CJS, Vite client adapters          | Results match each real tool for the same importer; expected declaration/runtime differences do not become errors                              |
| M1: Bootstrap             | Cargo/pnpm workspaces, schemas, test commands, CI, bundled demo      | A fresh checkout builds with documented prerequisites; protocol contracts validate in both languages                                           |
| M2: CLI vertical slice    | One-import explanation, real evidence, JSON report, cancellation     | A known alias mismatch is explained; irrelevant Node comparison can be excluded; no source changes                                             |
| M3: Local backend         | API, sessions, worker lifecycle, local storage, static UI serving    | Cross-origin access rejected; cancellation cleans workers; malformed requests cannot read arbitrary files                                      |
| M4: Full inspection UI    | Search/list, comparison, evidence, all key states, themes and export | A user completes the first successful journey with mouse and keyboard; real backend data throughout                                            |
| M5: Project scan/watch    | Literal import discovery, filters, conservative invalidation         | Changed configuration invalidates relevant observations; unsupported imports are visible; stale data is labeled                                |
| M6: Packaging beta        | npm launcher, native archives, checksums and compatibility docs      | Clean supported machines launch the bundled UI without Rust installed; no silent dependency installation                                       |
| M7: Release readiness     | Examples, contributor guide, verified regression corpus              | At least several real project investigations have been reproduced, explained correctly, and documented; publication remains the owner's choice |

M0 is the technical go/no-go gate. If native ESM importer context or Vite-version compatibility cannot be implemented accurately, narrow the declared support rather than ship an approximation labeled as observation.

### First implementation batch

1. Bootstrap workspaces and a tiny shared observation schema.
2. Add a fixture where TypeScript and Vite resolve an alias but direct Node execution does not.
3. Add a fixture where TypeScript selects declarations and Node selects corresponding JavaScript; this must not be an error.
4. Prove importer-correct Node ESM and CJS resolution without loading the target.
5. Query Vite's actual client resolver in a trusted fixture and always close its resources.
6. Pass those observations through Rust and print one evidenced explanation.

This batch intentionally precedes a polished UI: it establishes that the information the UI will present is trustworthy.

## 11. Validation strategy

Use small, meaningful fixtures rather than snapshots of the implementation. Each fixture documents the actual tool commands and expected behavior.

Required corpus: alias disagreement; normal declarations/runtime correspondence; conditional exports; exports-blocked subpath; missing ESM extension; CJS resolution; browser-only dependency; symlink/workspace package; duplicate package instance; virtual/external Vite result; absent dependency; unsupported version; plugin/config failure; worker timeout; malformed protocol; special-character paths; Windows path behavior; cancellation; and sensitive export redaction.

Use Rust unit tests for classification and normalization; Node integration tests for actual tool resolution; protocol contract tests across languages; and Playwright for browser-to-backend user journeys. Compare selected adapter results with actual native CLI/tool behavior, not only with mocks.

Check packaging independently on clean environments. Keep a documented supported-version matrix and regression fixtures for each accepted adapter version. Use format/lint/type checks and focused CI; benchmark only when scan scale introduces a measured problem.

## 12. Release criteria and later choices

The first complete release requires dependable declared contexts, a usable UI, local reports, cancellation, explicit failure states, installation documentation, and a clear compatibility matrix. Graph exploration, accounts, cloud sharing, and universal framework support are not required.

Keep the repository private during incubation. Reaching a milestone does not authorize a visibility change; the owner chooses when there is enough useful functionality to publish.

Choices to revisit with the owner after the first working slice:

- Whether Vitest or Vite SSR/build resolution should be the next adapter.
- Whether an editor extension is more useful than a Tauri desktop wrapper.
- Whether reports/history justify SQLite.
- Whether source excerpts need a richer editor component.
- Which additional operating systems and runtime versions to support.

## 13. Primary references

- [TypeScript module reference](https://www.typescriptlang.org/docs/handbook/modules/reference.html)
- [TypeScript Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API)
- [Node ESM](https://nodejs.org/api/esm.html)
- [Node CommonJS](https://nodejs.org/api/modules.html)
- [Vite JavaScript API](https://vite.dev/guide/api-javascript.html)
- [Vite environments and plugin containers](https://vite.dev/guide/api-environment-instances)
- [Axum](https://docs.rs/axum/latest/axum/)
- [React application guidance](https://react.dev/learn/creating-a-react-app)
- [shadcn/ui with Vite](https://ui.shadcn.com/docs/installation/vite)
- [AreTheTypesWrong](https://github.com/arethetypeswrong/arethetypeswrong.github.io)
