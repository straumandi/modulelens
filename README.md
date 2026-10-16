# ModuleLens

**Explain why an import works in your editor but fails when you run it.**

ModuleLens is a proposed open-source local developer tool that compares how a project's TypeScript configuration, bundler, and runtime resolve the same import. It shows the actual outcomes, the relevant configuration, and the evidence behind an explanation.

> **Status: planning.** This repository currently contains the product definition and implementation plan. There is no installable application yet. Commands and output below illustrate the intended experience.

**Publication plan:** incubate in a private repository. The owner will decide when useful functionality is ready for a public open-source release.

## The problem

An import can type-check yet fail in Node, resolve differently in a browser build, or select an unexpected package entry. The explanation is often spread across `tsconfig.json`, `package.json` exports, bundler aliases, workspace symlinks, execution flags, and tool versions.

ModuleLens should answer one question clearly: **“What does each relevant tool resolve this import to, and what explains the difference?”**

## Intended experience

```sh
# Proposed interface — not implemented
modulelens explain --file src/server.ts --import '@/utils'
modulelens open .
modulelens scan . --format json
```

The CLI uses the current repository as the project boundary. `open` starts a local service and opens the bundled browser UI. No hosted account, project upload, or desktop application is required.

Illustrative result:

| Context | Observed outcome | Explanation |
| --- | --- | --- |
| TypeScript project | Resolves to `src/utils.ts` | A configured path mapping matched |
| Vite client | Resolves to `src/utils.ts` | Its alias configuration matched |
| Node ESM, selected importer | Cannot resolve `@/utils` | That execution context has no equivalent mapping |

The Node comparison is relevant only when that import is expected to run directly in Node. Browser-only imports must not be reported as broken simply because Node cannot load them.

## Product decisions

- **Application shape:** Rust CLI/local backend with a React browser UI.
- **Visual direction:** focused developer tool with an import list, comparison view, and evidence panel; light and dark themes.
- **Adapter approach:** use the project's installed TypeScript, Vite, and selected Node runtime where supported. Record exact versions and invocation context.
- **Persistence:** local JSON report bundles first. No hosted backend or database required for the initial release.
- **Distribution:** target an npm launcher with platform-specific Rust binaries and prebuilt UI; validate packaging before promising an `npx` install path.

See [the full implementation plan](docs/IMPLEMENTATION_PLAN.md) for architecture, technology decisions, UI/UX, interfaces, milestones, acceptance criteria, and open choices.

## Initial scope

Support a documented version matrix for TypeScript projects, Vite client development resolution, and Node ESM/CommonJS resolution. Handle npm and pnpm layouts through actual installed tools. Begin with an importer and literal specifier; add project-wide scanning once individual results are dependable.

Planned findings include:

- Path mappings that exist in one execution context only.
- Different package export branches or resolution conditions.
- Missing ESM extensions and non-exported package subpaths.
- Workspace/symlink differences and unexpected duplicate package instances.
- Missing configuration, unsupported tool versions, and incomplete evidence.

Type declarations and runtime JavaScript normally resolve to different files. A `.d.ts` path versus a `.js` path is not itself a bug. Rules must distinguish expected type/runtime correspondence from an actionable mismatch.

## Proposed architecture

```mermaid
flowchart TD
  CLI["Rust CLI"] --> Core["Rust orchestration + comparison engine"]
  UI["React browser UI"] --> API["Local Axum API"]
  API --> Core
  Core --> Workers["Node adapter workers via versioned JSON messages"]
  Workers --> TS["Project TypeScript resolver"]
  Workers --> Vite["Project Vite environment"]
  Workers --> Node["Selected Node ESM / CJS resolver"]
  Core --> Reports["Local versioned report bundles"]
```

Rust supervises processes, enforces timeouts, normalizes evidence, generates reports, and serves the local application. Node workers call JavaScript tooling directly. Reimplementing TypeScript and Vite resolution in Rust would create another resolver whose behavior could diverge from the tools being diagnosed.

The TypeScript view describes resolution under the recorded project/compiler configuration. It does not claim to observe a running editor's language server. A future editor extension can add that separate context.

## Technology direction

| Layer | Proposed technology | Reason |
| --- | --- | --- |
| CLI | Rust + `clap` | Clear commands, portable core, structured exit codes |
| Local service | Rust + Tokio + Axum | Process supervision, typed handlers, cancellation and progress streaming |
| Evidence model | `serde` + versioned JSON Schema | Stable contract across Rust, Node, UI, and exported reports |
| Resolver adapters | TypeScript on Node | Invoke the actual compiler, bundler, and runtime APIs |
| Frontend | React + TypeScript + Vite | Good fit for a local, interactive inspection application |
| Components | Tailwind CSS + shadcn/ui | Accessible primitives with full control of the evidence-heavy layout |
| Data and interaction | TanStack Query + small local React state | Remote task state, cancellation, invalidation, and simple selection state |
| Tests | Rust tests + Node fixture tests + Playwright | Verify explanations against actual resolver outcomes and test complete user journeys |

Exact versions will be pinned during bootstrap after verifying compatibility. SSR, authentication, a cloud API, billing, and a hosted database are outside the initial product.

## Trust and correctness

Resolving an import is different from executing or successfully loading the target module. Label these outcomes separately. Never import application modules merely to discover their path.

Vite configuration and plugins execute JavaScript. The tool must explain this and require an explicit project-trust action before loading them. A worker process enables cancellation and isolation of failures; it is not a security sandbox. File inspection and exported-report viewing should remain available when executable configuration is not trusted.

The local service is bound to loopback and scoped to the selected project. Use a session token, strict Host/Origin validation, path containment checks, bounded messages, and escaped logs. Export previews must let the user review paths and source snippets before sharing. No telemetry or automatic upload by default.

## Roadmap

1. **Resolver feasibility:** use fixture projects to prove native TypeScript, Node ESM/CJS, and Vite client resolution. Verify importer context and distinguish expected type/runtime differences.
2. **CLI vertical slice:** explain one import, capture evidence, classify one actionable mismatch, and export JSON.
3. **Complete local UI:** import search/list, side-by-side outcomes, explanation and evidence tabs, accessible navigation, cancellation, and useful failure states.
4. **Project scanning and watch mode:** parse literal imports, cache by relevant configuration/tool identity, invalidate changed results, and filter findings by severity and applicability.
5. **Release hardening:** package native binaries and UI, verify clean-machine installation, test supported platforms, and publish a precise compatibility matrix.
6. **Later integrations:** Vite build/SSR, Vitest, editor-observed resolution, webpack, additional runtimes, and CI policies only after the initial contexts are accurate.

Each stage has acceptance criteria and dependencies in [IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). A complete first application should be focused and reliable across its declared contexts, rather than claim universal support.

## Existing tools and differentiation

[AreTheTypesWrong](https://github.com/arethetypeswrong/arethetypeswrong.github.io) checks npm package typing and module interoperability. TypeScript tracing, Node resolution APIs, and Vite inspection already expose useful evidence. ModuleLens's intended value is combining actual application-context outcomes into a short explanation and navigable report.

Relevant primary references:

- [TypeScript module reference](https://www.typescriptlang.org/docs/handbook/modules/reference.html)
- [TypeScript Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API)
- [Node ESM resolution](https://nodejs.org/api/esm.html)
- [Node CommonJS resolution](https://nodejs.org/api/modules.html)
- [Vite JavaScript API](https://vite.dev/guide/api-javascript.html)
- [Vite environments](https://vite.dev/guide/api-environment-instances)

## Non-goals for the first release

- A replacement compiler, bundler, package manager, or editor.
- Automatically rewriting configurations to make every context agree.
- Treating every path difference as a defect.
- Resolving arbitrary computed dynamic imports without runtime evidence.
- Loading untrusted project code in a guaranteed secure sandbox.
- Requiring AI, a hosted account, or source uploads.

## Contributing

Start with a minimal fixture that demonstrates a confusing import and its expected behavior. Record tool versions, importer, mode, package-manager layout, and the actual command that succeeds or fails. Remove credentials and proprietary source before sharing reports.

## License

MIT. See [LICENSE](LICENSE).
