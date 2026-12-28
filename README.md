![ModuleLens — Follow the import. Find the disagreement.](assets/banner.svg)

<p align="center"><strong>Explain why an import works in your editor but fails when you run it.</strong><br/>A Rust CLI and local inspector for real TypeScript, Vite, and Node resolver outcomes.</p>

<p align="center"><a href="#getting-started">Get started</a> · <a href="#what-works-today">Current capabilities</a> · <a href="docs/COMPATIBILITY.md">Compatibility</a> · <a href="SUPPORT.md">Support</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

> **Version 0.2.3.** [Download](https://github.com/straumandi/modulelens/releases/tag/v0.2.3) a self-contained archive for macOS on Apple Silicon or Linux x64. It is also [on npm](https://www.npmjs.com/package/@straumandi/modulelens).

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

### With npm, pnpm, Yarn or Bun

```sh
npx @straumandi/modulelens demo                  # opens the bundled example in your browser
npm install --save-dev @straumandi/modulelens    # or: pnpm add -D, yarn add -D, bun add -d
npx modulelens open .                            # or: pnpm exec, yarn, bunx
```

This needs Node 22 or newer (from 22.16) on **macOS on Apple Silicon** or **Linux x64** (glibc 2.34 or newer, not Alpine). It is the same program as in the release archive, without install scripts. To have `modulelens` on your `PATH` for every project, use `npm install --global @straumandi/modulelens`.

### From a release archive

Archives for **macOS on Apple Silicon** and **Linux x64** (glibc 2.34 or newer) contain the binary, the browser UI, the resolver adapter and a demo project. You need only Node 22 (from 22.16), 24 or 26 on `PATH` ([tested releases](docs/RESOLVER_SUPPORT.md)), which runs your project's own TypeScript and Vite. No Rust, pnpm or checkout is required.

Download, verify and extract:

```sh
# macOS on Apple Silicon. On Linux x64 use modulelens-0.2.3-x86_64-unknown-linux-gnu and sha256sum -c.
name=modulelens-0.2.3-aarch64-apple-darwin
curl -fLO "https://github.com/straumandi/modulelens/releases/download/v0.2.3/$name.{tar.gz,cdx.json,SHA256SUMS}"
shasum -a 256 -c "$name.SHA256SUMS"
tar -xzf "$name.tar.gz"
cd "$name"
```

```sh
# Explore the bundled example in the browser
bin/modulelens demo

# Explain one import from the bundled demo project in the terminal
bin/modulelens explain --project share/modulelens/demo \
  --file src/server.ts --import '@/lib/money' --trust
```

The second command prints TypeScript and Vite resolving `src/lib/money.ts` while direct Node ESM finds no target, followed by **"The alias stops before the runtime."** It exits with code **1**, because a supported rule found a warning. Then point it at your own project: `bin/modulelens open /path/to/project`.

The archives are not signed or notarized by Apple. If you download with a browser instead of `curl`, macOS blocks the program with "Not Opened". After the checksum passes, run `xattr -d com.apple.quarantine modulelens-0.2.3-aarch64-apple-darwin.tar.gz` and extract again.

Uninstall by deleting the extracted directory. See [releasing](docs/RELEASING.md) for the archive layout, inventory and verification details, [compatibility and troubleshooting](docs/COMPATIBILITY.md) for supported versions and common errors, and the [release check record](docs/RELEASE_CHECK.md) for exactly what was verified.

### From a checkout

Requires **Rust** (the version pinned in `rust-toolchain.toml`), **Node 22.16+**, and **pnpm** 11. Source tooling accepts Node 22.16+, but resolver runtimes are narrower: the exact resolver gates and observed platform/version matrix are in [resolver support](docs/RESOLVER_SUPPORT.md), and unsupported versions return capability diagnostics.

```sh
# From a checkout of this repository
pnpm install
pnpm build:web

# Open the bundled example with actual project tools
cargo run -- demo

# Open your own project; review the trust screen before running tools
cargo run -- open /path/to/your/project

# Or trust it up front and refresh automatically when files change
cargo run -- open /path/to/your/project --trust --watch
```

The local service opens a session link in your browser. Use `--no-browser` to print the link without opening it. The service binds to `127.0.0.1`; its session credential is not part of exported reports.

Your project's installed TypeScript and Vite are used where applicable. ModuleLens does not automatically install missing dependencies. AST discovery currently requires installed TypeScript; a single-import Node-only CLI query can be used without it.

## Use with AI agents

**As a Claude Code plugin.** This sets up the MCP server and the skill below for all your projects. It gets the program from npm, so you only need Node 22 or newer with npm. It starts the server without `--trust`, so the agent can check the project and read saved reports, but not run its configuration. [Turn that on per project](docs/MCP.md#claude-code-plugin). In Claude Code:

```text
/plugin marketplace add straumandi/modulelens
/plugin install modulelens@modulelens
```

**In other editors and agents.** Install the server for [Cursor](https://cursor.com/install-mcp?name=modulelens&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzdHJhdW1hbmRpL21vZHVsZWxlbnMiLCJtY3AiXX0%3D) or [VS Code](https://vscode.dev/redirect/mcp/install?name=modulelens&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40straumandi%2Fmodulelens%22%2C%22mcp%22%5D%7D) with one click, or as a Gemini CLI extension with `gemini extensions install https://github.com/straumandi/modulelens`. It is also in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.straumandi/modulelens`. The server works on the folder that is open in the editor. It is the server without `--trust`: it checks the project and reads saved reports.

[![modulelens on Glama](https://glama.ai/mcp/servers/straumandi/modulelens/badges/score.svg)](https://glama.ai/mcp/servers/straumandi/modulelens) The server is also listed on [Glama](https://glama.ai/mcp/servers/straumandi/modulelens).

[![ModuleLens MCP server](https://mcprush.com/badge/modulelens-mcp/card.svg)](https://mcprush.com/to/modulelens-mcp?ref=badge)

**As MCP tools** (since 0.1.1). `modulelens mcp` lets an agent ask where an import resolves and why TypeScript, Vite and Node disagree. Register it from the project folder:

```sh
claude mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust    # Claude Code
codex mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust     # Codex
```

`--trust` lets the agent run your project's TypeScript and Vite configuration, which can execute code. Without it, the agent can only check the installed tools and read saved reports. Other clients and the exact limits are in [the MCP guide](docs/MCP.md).

**As commands.** The commands take no interactive input, `--json` prints a versioned report on stdout and diagnostics go to stderr. `modulelens schema` prints its JSON Schema.

**As a skill.** [`skills/modulelens/SKILL.md`](https://github.com/straumandi/modulelens/blob/main/skills/modulelens/SKILL.md) tells an agent which command to run, how to read the result and what it must not conclude. Copy the folder into your agent's skills directory (for Claude Code, `.claude/skills/`), or use the third-party [`skills`](https://github.com/vercel-labs/skills) installer, which also supports Codex, Cursor and others:

```sh
npx skills add straumandi/modulelens
```

The skill does not install the program itself. `explain`, `check`, `scan` and `open` load your project's TypeScript and Vite configuration, which can execute code. They need `--trust`; let the agent use it only in projects you trust. `doctor` and `report` run no project code.

## Interface preview

The first line says which imports have a problem. Choose one to see what TypeScript, Vite and Node answered, which setting decided it, and what to do next. Every answer keeps its tool version and configuration.

Actual browser captures from the working application:

![ModuleLens inspector: Node can't find 3 of 6 imports, with the reason for each import and the answers of all three tools](assets/inspector-preview.webp)

[Light cobalt theme](assets/inspector-light.webp) · [Mobile layout](assets/inspector-mobile.webp) · [Project site](assets/site-preview.webp)

## The terminal experience

`modulelens` below is `npx modulelens` if you installed it in the project, or the extracted `bin/modulelens`, and `share/modulelens/demo` is the demo project in the archive. In a checkout, use `cargo run --` and `fixtures/demo`.

```sh
modulelens explain \
  --project /path/to/project \
  --file src/server.ts \
  --import '@/lib/money' \
  --trust

# Compare only contexts that matter
modulelens explain --project share/modulelens/demo \
  --file src/server.ts --import '@/lib/money' \
  --contexts typescript,vite --trust

# Structured output; source excerpts and full compiler traces are omitted
modulelens explain --project share/modulelens/demo \
  --file src/server.ts --import '@modulelens/example-kit' --trust --json

# All imports of a folder at once, for example after moving files
modulelens check src --project share/modulelens/demo --contexts typescript,vite --trust

# Literal import discovery, or CommonJS resolution
modulelens scan share/modulelens/demo --trust
modulelens explain --project share/modulelens/demo --file src/server.ts \
  --import '@modulelens/example-kit' --contexts node --mode cjs --trust

# Check which resolver contexts can run, without trusting or running project code
modulelens doctor share/modulelens/demo
```

| Command                                  | What it does                                                                                       | Runs project tooling |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------- |
| `demo`                                   | Opens the bundled example with its installed TypeScript and Vite                                   | Bundled demo only    |
| `open [project]`                         | Starts the local inspector (`--watch` refreshes on project changes)                                | After you trust it   |
| `explain --file … --import …`            | Explains one import (`--contexts`, `--mode esm\|cjs`, `--json`, `--output`)                        | With `--trust`       |
| `check [path]`                           | Lists the imports in a file or folder that a tool can't find (`--project`, `--contexts`, `--json`) | With `--trust`       |
| `scan [project]`                         | Lists literal imports (bounded)                                                                    | With `--trust`       |
| `doctor [project]`                       | Reports which resolver contexts can run                                                            | No                   |
| `report <file>`                          | Reopens a saved report offline                                                                     | No                   |
| `schema [--contract report\|check\|api]` | Prints the JSON Schema of the report, the `check` output or API                                    | No                   |

| Exit code | Meaning                                                             |
| --------- | ------------------------------------------------------------------- |
| 0         | Completed without an actionable warning                             |
| 1         | A supported rule found a warning                                    |
| 2         | Invalid input, incomplete tool availability, or operational failure |

The CLI respects `NO_COLOR`, omits ANSI styling when piped, and keeps JSON on stdout and diagnostics on stderr. Usage errors (unknown or duplicate contexts, a `--mode` that contradicts an `.mjs`/`.cjs` importer or applies to no selected context, a missing project or importing file) are reported before the trust gate and before any tool runs.

`--mode` defaults to the importer's extension: `.cjs`/`.cts` are CommonJS, everything else is ES modules. `doctor` locates TypeScript and Vite through module resolution and their `package.json` only, reports Node against the 22.16 minimum, and exits **2** when a context is unavailable.

### Save and reopen reports

```sh
modulelens explain --project share/modulelens/demo --file src/server.ts \
  --import '@/lib/money' --trust --output money.json
modulelens report money.json          # or --json
```

`--output` writes the versioned report atomically and refuses to replace an existing file unless you pass `--force`; the destination is checked before any tool runs. Source excerpts and compiler traces are excluded unless you pass `--include-source` / `--include-trace` (these also apply to `--json`).

`report` reopens a saved report offline. It validates the format version, fields and size limits, never runs Node or project tooling, and labels the output **saved report · offline evidence**. Its exit code reflects the saved finding with the same 0/1/2 meanings, so CI can gate on a stored report. In the browser inspector, **Open report** reopens an exported or CLI-saved report the same way, with a banner that separates it from live and recorded results. Node resolution uses the CLI's selected Node executable from `PATH`, without inherited `NODE_OPTIONS`. Custom loaders and conditions are not supported.

## What works today

- **Actual resolver APIs:** TypeScript 5.9.3, 6.0.3 and 7.1.2 compiler resolution, Vite 7.3.7, 7.3.8, 8.3.5, 8.3.6, 8.3.8 and 8.4.5 client environment, and native Node ESM/CommonJS resolution from the selected importer.
- **Evidence-based explanations:** alias/runtime gaps, unresolved relevant contexts, expected declaration/runtime pairing, and partial analysis.
- **A local browser inspector:** the result in one sentence, search and a problem filter, the choice of tools to ask, each tool's answer with its configuration and trace, source excerpt, copy, reviewed JSON export, and offline reopening of saved reports.
- **Two coordinated themes:** dark violet and light cobalt, an original split-prism identity, and layouts designed for phones, tablets, and desktops.
- **Watch mode:** `open --trust --watch` or **Watch project** refreshes imports and the selected analysis after source, config, package or lockfile changes; older results stay labelled stale until the new project generation is observed. See [what is watched](docs/COMPATIBILITY.md#watch-mode).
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

The site build is `apps/site/dist`. Its default base is `/modulelens/`; set `PAGES_BASE` when hosting elsewhere. The manual Pages workflow requires an explicit publication choice. See [publishing](docs/PUBLISHING.md).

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

## Not implemented

These are planned or out of scope; none of them are claimed today. Build/SSR/test-runner resolution, custom Node loaders/conditions, editor-observed state, computed dynamic imports, comprehensive duplicate-package diagnosis, automatic fixes, persistent history, Windows/Intel macOS builds and npm distribution are not implemented. Vite configuration executes after trust; arbitrary plugins may have side effects. Only the declared fixture/version matrix has been verified.

There are existing tools in this area: [AreTheTypesWrong](https://github.com/arethetypeswrong/arethetypeswrong.github.io), TypeScript resolution traces, Node APIs, and Vite inspection. ModuleLens focuses on comparing the developer's application contexts with a short explanation and inspectable evidence.

## Development checks

```sh
pnpm check        # policy, format, lint, types, Rust, contracts, adapters, API, docs links
pnpm exec playwright install chromium
pnpm check:ui     # browser journeys in both themes, with axe
pnpm test:visual  # pixel baselines in the pinned Playwright container (needs Docker)
pnpm check:security   # needs: node tools/install-security.mjs
pnpm package && pnpm smoke:package   # build and verify a release archive for this host
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for onboarding and the fixture strategy, [design](docs/DESIGN.md) for the interface decisions, and [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the broader roadmap. Feature coverage and test coverage are separate; browser checks are only claimed after an actual browser run.

## Support, security and conduct

[SUPPORT.md](SUPPORT.md) explains where to ask and what to include. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Participation follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE). Copyright © 2026 Andreas Armanious. Bundled third-party material is listed in [third-party notices](docs/THIRD_PARTY_NOTICES.md). Release archives also include a CycloneDX inventory of their dependencies.

## Contributing and engineering

Start with [AGENTS.md](AGENTS.md), the [shared engineering standard](docs/engineering/STANDARD.md), and [tooling decisions](docs/engineering/TOOLING.md). Run `pnpm check`, `pnpm check:ui`, and `pnpm check:security` for the documented PR baseline. Agents submit draft PRs; Andi merges.

---

<p align="center">Made with ♥ by <a href="https://github.com/straumandi"><strong>Andreas Armanious</strong></a><br/><sub>Independent developer tools. Built with care.</sub></p>
