# Changelog

All notable changes to ModuleLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- Fixed: clients that speak MCP 2026-07-28, for example Google Antigravity, start the MCP server in another folder, and it did not find the project. Without `--project` it now asks these clients too which folder is open. With `--trust` it stays in the folder that you trusted.
- New: a plugin for Google Antigravity with the MCP server and the skill. See [the MCP guide](docs/MCP.md#set-up).

## 0.2.3 - 2026-12-27

Summary: [release notes](docs/release-notes/v0.2.3.md).

- Fixed: a command whose output was not read to the end, for example `modulelens report … --json | head`, printed an error and ended with exit code 101. It now keeps its real exit code. If the output can't be written, for example because the disk is full, it says so and ends with exit code 2.
- Fixed: installed for all projects in VS Code, the MCP server started in the home folder and did not find the project. Without `--project` it now uses the folder that is open in the client, if the client says so. With `--trust` it stays in the folder that you trusted. See [the MCP guide](docs/MCP.md#set-up).
- New: one-click installation for Cursor and VS Code, and an extension for Gemini CLI. The plugin for Claude Code also works as a Cursor plugin.

## 0.2.2 - 2026-12-26

Summary: [release notes](docs/release-notes/v0.2.2.md).

- Fixed: the local session ended with an error if its output was closed while it started, for example by a script that only reads the address.
- The MCP server is listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.straumandi/modulelens`.

## 0.2.1 - 2026-12-26

Summary: [release notes](docs/release-notes/v0.2.1.md).

- New: `@straumandi/modulelens` on npm, for npm, pnpm, Yarn and Bun. Try it with `npx @straumandi/modulelens demo`. It is the same program as in the release archives.
- Linux: the documentation asked for glibc 2.39. The program also works with glibc 2.34 and newer, for example on Ubuntu 22.04 and Debian 12.
- New: a Claude Code plugin sets up the MCP server and the skill together. It starts the program through npm, so you only need Node 22 or newer with npm. See [the MCP guide](docs/MCP.md#claude-code-plugin).

## 0.2.0 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.2.0.md).

- New: `modulelens check` and the MCP tool `check_imports` check all imports in a file or folder in one call and list those that TypeScript, Vite or Node can't find. Imports that could not be checked are counted with the reason, and the command then exits with 2. `modulelens schema --contract check` prints the format.
- When an import only lacks the file extension, the command line, the MCP server and the inspector say "Node needs the file extension", name the file that was found, and say what to write. The rule is still `runtime-unresolved`, so saved reports keep their format.
- Fixed: in a local session the inspector never gave that hint, only in the recorded example.
- An import that only Node can't find has a clearer text. The example in the inspector and on the website was recorded again with Vite 8.3.8 and Node 26.15.1.
- The MCP tool `explain_import` gives a shorter answer: evidence only for resolvers that found no target or gave no answer, the path mapping of a broken alias, and notes that limit the answer. The new option `detail` shows everything as before. `read_report`, the command line and saved reports are unchanged.

## 0.1.3 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.1.3.md).

- New inspector layout. The first line says how many imports have a problem, the list shows every tool's answer and the reason next to each import, and the selected import shows what each tool answered, what decided it and the next step without tabs. On phones the list and the answer take turns. Reports and command-line output are unchanged.
- Fixed: for a project without imports the inspector suggested an `explain` command without `--trust`, which was refused.

## 0.1.2 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.1.2.md).

- Every release of Node 22 (from 22.16.0), 24 and 26 now runs. `doctor` reports a release that was not tested as `unverified`, and every answer names it, as for untested patch releases. Other major versions, older releases and prereleases are still refused.
- The inspector shows code in the system's code font on macOS instead of the browser's fallback.

## 0.1.1 - 2026-12-23

Summary: [release notes](docs/release-notes/v0.1.1.md).

- Other patch releases of a tested TypeScript, Vite or Node minor version now run instead of being refused. `doctor` reports them as `unverified`, and every answer names the version that was not tested. Other minor versions and prereleases are still refused.
- `modulelens mcp` serves tools for coding agents: `check_project` and `read_report`, and with `--trust` also `list_imports` and `explain_import`. See docs/MCP.md.
- `--help` explains every option. When the import text is not in the importing file, `explain` says so instead of showing line 0.
- TypeScript **6.0.3** and **7.1.2** (the native compiler), Vite **8.4.5** and Node **22.24.0**, **24.24.0** and **26.15.1** are admitted after the real resolver corpus passed on each. Projects created today with `npm create vite` can be analysed.
- Fixed: `doctor` called unverified TypeScript and Node versions available although analysis refused them. It now applies the same exact versions.
- Fixed: TypeScript resolution now follows project references. With the layout `npm create vite` generates (a `tsconfig.json` that only references `tsconfig.app.json` and `tsconfig.node.json`), aliases in the referenced project were ignored and imports that `tsc -b` accepts were reported as unresolved. The evidence names the reference that was followed.

## 0.1.0 - 2026-12-22

First public release. Summary: [release notes](docs/release-notes/v0.1.0.md).

- Fixed: while resolving in the Vite context, ModuleLens let Vite open its websocket port (24678) on all network interfaces. Resolution now opens no network port.
- Vite context: Vite **7.3.8**, **8.3.5**, **8.3.6** and **8.3.8** are admitted alongside 7.3.7 after the real resolver corpus passed on each. The bundled demo uses 8.3.8, which contains the fix for the critical Vite dev-server advisory GHSA-p4f5-76q4-ffq7; other Vite versions remain unsupported.
- `serde_json` 1.0.157 fixes three advisories in JSON parsing (RUSTSEC-2026-0649, -0650, -0659).
- Release UI states: a project without literal imports explains discovery and offers the CLI equivalent; empty search offers Clear search; a cancelled analysis offers Re-run. Closing Export or Help returns focus to the button that opened it, and the site reflows at 320 px.
- Pixel-exact visual baselines for 17 app/site views and launch states in a digest-pinned Playwright container (`pnpm test:visual`), and live journeys against the packaged binary (`pnpm test:packaged-ui`), both in CI.
- Watch mode: `modulelens open --trust --watch` or **Watch project** in the inspector refreshes discovered imports and the selected analysis when source, config, package or lockfiles change. Results carry their project generation and stay visibly stale while a refresh runs.
- Inspector accessibility: announced toasts, focus returns to Re-run after cancelling, resolver cards name their target, and a missing selected import is called out instead of silently replaced.
- `explain --output` saves a versioned report atomically and never overwrites without `--force`; `--include-source` and `--include-trace` opt in to private detail.
- `modulelens report` reopens a saved report offline, validated against the contract and labelled as saved evidence. The inspector's **Open report** does the same in the browser.
- `modulelens doctor` reports TypeScript, Vite and Node availability for a project without running project code.
- Actionable exit-2 diagnostics for unknown, empty or duplicate contexts, contradictory `--mode`, and missing projects or importers, checked before any tool runs. Missing tools and Node older than 22.16 explain how to fix them.
- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- Assets are located relative to the installed binary instead of the build machine.
- Read-only projects load their Vite configuration with Vite's native loader and record that as evidence.
