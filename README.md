![ModuleLens — Follow the import. Find the disagreement.](assets/banner.svg)

<p align="center"><strong>Explain why an import works in your editor but fails when you run it.</strong><br/>A Rust CLI and local inspector for real TypeScript, Vite, and Node resolver outcomes.</p>

<p align="center"><a href="#getting-started">Get started</a> · <a href="#what-works-today">Current capabilities</a> · <a href="docs/DESIGN.md">Design</a> · <a href="docs/IMPLEMENTATION_PLAN.md">Roadmap</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

> **Preview, not yet released.** The CLI, local API, browser inspector, and project site are implemented, and self-contained archives for macOS arm64 and Linux x64 are built and smoke-tested in CI. No release, npm package or crate has been published yet. The repository remains private during incubation. The owner chooses when to publish the repository, releases and site.

## One import. Three contexts.

```ts
import { formatMoney } from '@/lib/money';
```

| Context         | Actual fixture outcome                             |
| --------------- | -------------------------------------------------- |
| TypeScript      | `src/lib/money.ts` through a path mapping          |
| Vite client     | `src/lib/money.ts` through its alias configuration |
| Direct Node ESM | Unresolved                                         |

**The alias stops before the runtime.** A compiler path mapping does not automatically configure Node. ModuleLens preserves the observations and their evidence, then explains the supported disagreement.

Different targets are not automatically defects: declarations and runtime JavaScript from the same package are an expected case. Exclude Node when investigating browser-only code. Resolution does not prove successful loading or application execution.

## Getting started

### From a release archive

Archives for **macOS on Apple Silicon** and **Linux x64** contain the binary, the browser UI, the resolver adapter and a demo project. They need only a [verified Node runtime](docs/RESOLVER_SUPPORT.md) on `PATH`, which runs your project's own TypeScript and Vite. Verify the checksum before extracting:

```sh
shasum -a 256 -c modulelens-<version>-aarch64-apple-darwin.SHA256SUMS
tar -xzf modulelens-<version>-aarch64-apple-darwin.tar.gz
./modulelens-<version>-aarch64-apple-darwin/bin/modulelens demo
```

Uninstall by deleting the extracted directory. See [releasing](docs/RELEASING.md) for the layout, inventory and verification details.

### From a checkout

Requires **Rust stable**, **Node 22.16+**, and **pnpm**. The exact resolver gates and observed platform/version matrix are in [resolver support](docs/RESOLVER_SUPPORT.md); unsupported versions return capability diagnostics. Source tooling still requires Node 22.16+; resolver runtimes are narrower.

```sh
# From a checkout of this repository
pnpm install
pnpm build:web

# Open the bundled example with actual project tools
cargo run -- demo

# Open your own project; review the trust screen before running tools
cargo run -- open /path/to/your/project
```

The local service opens a session link in your browser. Use `--no-browser` to print the link without opening it. The service binds to `127.0.0.1`; its session credential is not part of exported reports.

Your project's installed TypeScript and Vite are used where applicable. ModuleLens does not automatically install missing dependencies. AST discovery currently requires installed TypeScript; a single-import Node-only CLI query can be used without it.

## Interface preview

Choose an import, compare resolver results, and inspect the evidence in one workspace. Selected observations stay tied to their tool versions and configuration. Both themes share the same keyboard-accessible workflow.

Actual browser captures from the working application:

![Dark violet local inspector with import selection, resolver comparison and evidence](assets/inspector-preview.webp)

[Light cobalt theme](assets/inspector-light.webp) · [Mobile layout](assets/inspector-mobile.webp) · [Project site](assets/site-preview.webp)

## The terminal experience

```sh
cargo run -- explain \
  --project /path/to/project \
  --file src/server.ts \
  --import '@/lib/money' \
  --trust

# Compare only contexts that matter
cargo run -- explain --project fixtures/demo \
  --file src/server.ts --import '@/lib/money' \
  --contexts typescript,vite --trust

# Structured output; source excerpts and full compiler traces are omitted
cargo run -- explain --project fixtures/demo \
  --file src/server.ts --import '@modulelens/example-kit' --trust --json

# Literal import discovery, or CommonJS resolution
cargo run -- scan fixtures/demo --trust
cargo run -- explain --project fixtures/demo --file src/server.ts \
  --import '@modulelens/example-kit' --contexts node --mode cjs --trust

# Check which resolver contexts can run, without trusting or running project code
cargo run -- doctor fixtures/demo
```

The CLI respects `NO_COLOR`, omits ANSI styling when piped, and separates JSON output from human diagnostics. Exit codes: **0** completed without an actionable warning; **1** a supported rule found a warning; **2** invalid input, incomplete tool availability, or operational failure. Usage errors (unknown or duplicate contexts, a `--mode` that contradicts an `.mjs`/`.cjs` importer or applies to no selected context, a missing project or importing file) are reported before the trust gate and before any tool runs.

`--mode` defaults to the importer's extension: `.cjs`/`.cts` are CommonJS, everything else is ES modules. `doctor` locates TypeScript and Vite through module resolution and their `package.json` only, reports Node against the 22.16 minimum, and exits **2** when a context is unavailable.

### Save and reopen reports

```sh
cargo run -- explain --project fixtures/demo --file src/server.ts \
  --import '@/lib/money' --trust --output money.json
cargo run -- report money.json          # or --json
```

`--output` writes the versioned report atomically and refuses to replace an existing file unless you pass `--force`; the destination is checked before any tool runs. Source excerpts and compiler traces are excluded unless you pass `--include-source` / `--include-trace` (these also apply to `--json`).

`report` reopens a saved report offline. It validates the format version, fields and size limits, never runs Node or project tooling, and labels the output **saved report · offline evidence**. Its exit code reflects the saved finding with the same 0/1/2 meanings, so CI can gate on a stored report. In the browser inspector, **Open report** reopens an exported or CLI-saved report the same way, with a banner that separates it from live and recorded results. Node resolution uses the CLI's selected Node executable from `PATH`, without inherited `NODE_OPTIONS`; custom loader/condition support is not implemented.

## What works today

- **Actual resolver APIs:** TypeScript compiler resolution, Vite 7.3.7 client environment, and native Node ESM/CommonJS resolution from the selected importer.
- **Evidence-based explanations:** alias/runtime gaps, unresolved relevant contexts, expected declaration/runtime pairing, and partial analysis.
- **A local browser inspector:** literal-import search, context selection, resolver cards, configuration/trace evidence, source excerpt, copy, reviewed JSON export, and offline reopening of saved reports.
- **Two coordinated themes:** dark violet and light cobalt, an original split-prism identity, and layouts designed for phones, tablets, and desktops.
- **Trust and lifecycle:** explicit project trust, authenticated loopback API, strict Host/Origin checks, bounded worker output/deadlines, and analysis cancellation.
- **Recorded explorer:** 42 fixture reports generated through the Rust engine and real resolvers, covering all nonempty context selections. Recorded examples are visibly labeled and do not inspect visitor files.
- **Project site:** a matching static landing page and interactive recorded inspector, ready to build for GitHub Pages.

Project configuration/plugins can execute code. Worker processes support isolation of failures and cancellation; they are not a security sandbox. ModuleLens does not intentionally load application entrypoints to discover resolution targets, and it does not upload source or make automatic configuration changes.

## Browser and site development

```sh
pnpm dev          # Inspector with recorded fixture data
pnpm dev:site     # Project site at /modulelens/
pnpm build       # Build both static frontends
```

The standalone web preview is a recorded example. Run `cargo run -- open ...` for the live backend. To regenerate examples after a resolver/rule change:

```sh
cargo build
pnpm demo:record
pnpm build
```

The site build is `apps/site/dist`. Its default base is `/modulelens/`; set `PAGES_BASE` when hosting elsewhere. The manual Pages workflow requires an explicit publication choice. A private repository can still produce a publicly accessible Pages site, and private-repository Pages availability depends on the GitHub plan. See [publishing](docs/PUBLISHING.md) before enabling it.

## Architecture

```mermaid
flowchart TD
  CLI["Rust CLI"] --> Engine["Rust explanation engine"]
  Browser["React local inspector"] --> API["Authenticated Axum API"]
  API --> Engine
  Engine --> Worker["Supervised Node adapter"]
  Worker --> TS["Project TypeScript"]
  Worker --> Vite["Project Vite client"]
  Worker --> Node["Native Node ESM / CJS"]
  Engine --> Report["Evidence + explanation + JSON report"]
```

The first slice uses one Rust crate with separate model, worker, server, and CLI modules. Split crates when that separation becomes useful. The frontend shares owned shadcn-style primitives, design tokens, and the same report model across the app and project site. Rust generates the JSON Schemas in `packages/contracts`; the browser uses TypeScript types and validators generated from them.

## Deliberate limits

Build/SSR/test-runner resolution, custom Node loaders/conditions, editor-observed state, computed dynamic imports, comprehensive duplicate-package diagnosis, automatic fixes, watch mode, persistent history, Windows/Intel macOS builds and npm distribution are not implemented. Vite configuration executes after trust; arbitrary plugins may have side effects. Only the declared fixture/version matrix has been verified.

There are existing tools in this area: [AreTheTypesWrong](https://github.com/arethetypeswrong/arethetypeswrong.github.io), TypeScript resolution traces, Node APIs, and Vite inspection. ModuleLens focuses on comparing the developer's application contexts with a short explanation and inspectable evidence.

## Development checks

```sh
cargo fmt --all --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build
pnpm typecheck
pnpm test:adapters
pnpm test:api
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the fixture strategy, [design](docs/DESIGN.md) for the interface decisions, and [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the broader roadmap. Feature coverage and test coverage are separate; browser checks are only claimed after an actual browser run.

## License

[MIT](LICENSE). Copyright © 2026 Andreas Armanious.

## Contributing and engineering

Start with [AGENTS.md](AGENTS.md), the [shared engineering standard](docs/engineering/STANDARD.md), and [tooling decisions](docs/engineering/TOOLING.md). Run `pnpm check`, `pnpm check:ui`, and `pnpm check:security` for the documented PR baseline. Agents submit draft PRs; Andi merges.

---

<p align="center">Made with ♥ by <a href="https://github.com/straumandi"><strong>Andreas Armanious</strong></a><br/><sub>Independent developer tools. Built with care.</sub></p>
