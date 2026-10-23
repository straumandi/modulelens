# Contributing to ModuleLens

Start with the setup commands in [README.md](README.md). This repository is incubating privately; the same contribution process can be used after publication.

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
