# Contributing to ModuleLens

Thanks for helping. This guide gets you from a fresh clone to a reviewable change. Be kind and specific: see the [code of conduct](CODE_OF_CONDUCT.md). Report security problems privately ([SECURITY.md](SECURITY.md)).

## First setup

1. Install Node 22.16+, pnpm 11 (`corepack enable` works), and Rust through `rustup`. The repository pins the exact toolchain in `rust-toolchain.toml`.
2. `pnpm install --frozen-lockfile`
3. `pnpm build:web`, then `cargo run -- demo` opens the bundled example.
4. `pnpm check` runs the baseline. Run `pnpm exec playwright install chromium` once, then `pnpm check:ui` for browser journeys. UI changes also run `pnpm test:visual` (Docker; see [visual testing](docs/VISUAL_TESTING.md)) and review any baseline diff.
5. Optional: `node tools/install-security.mjs` installs the pinned scanners for `pnpm check:security`. CI always runs them.

If a check fails on a clean clone, that is a bug. Please report it with the command output.

## Useful changes

Bring a small fixture with a confusing import, the actual tool/version/configuration, the command that succeeds or fails, and the expected observed outcome. Separate an unsupported adapter from a broken project. Do not submit credentials or proprietary code.

## Project structure

- `crates/modulelens/src`: Rust CLI, worker supervision, API, and explanation rules.
- `packages/adapters`: real-tool queries; no reimplementation of resolver semantics.
- `packages/contracts`: report types, generated JSON Schema, and recorded example data.
- `packages/ui`: shared inspector, owned component primitives, and light/dark design tokens.
- `apps/web`: local inspector frontend.
- `apps/site`: static project site with the recorded explorer.
- `fixtures`: deliberately small, known resolution cases.
- `tests`: adapter/API/browser tests and lifecycle helpers.

## Before submitting

1. Add or adjust a meaningful fixture for a new resolver behavior.
2. Run the relevant checks in the README. Use actual tool outcomes as ground truth.
3. If report or API payloads change, run `cargo build --locked` and `pnpm contracts:generate`, review the schema diff, and handle new or changed variants in the UI. `pnpm check:contracts` fails while generated files are stale.
4. Regenerate example reports with `cargo build` and `pnpm demo:record` when resolver or explanation behavior changes.
5. Build both frontends and review the themes, keyboard flow, and mobile layout for UI changes.
6. Format Rust with `cargo fmt --all` and supported frontend/docs files with `pnpm format`.

Keep PRs focused on the resulting behavior, the evidence, and validation. A resolution target is not proof that a module loads. Vite plugins execute project code; maintain the trust boundary and never silently auto-install dependencies.

## Speed and resource use

Slow or resource-hungry tests, tools, packages and CI jobs are defects. If you notice one, measure it and fix it in your change or a linked follow-up PR, and record before/after timings. Clean up every container, server and process you start, including on timeout and interrupt. Never trade correctness, coverage or required checks for speed. See [the engineering standard](docs/engineering/STANDARD.md#speed-and-resource-use).
