# Release check record

Before each release, the owner or an agent records the exact environment the release was checked in, so a user can compare it with their own. Add a new section per release candidate and keep older ones. A check that was not run is recorded as **not run**, never as passed.

## How to produce a record

```sh
pnpm install --frozen-lockfile
pnpm check                 # baseline: policy, format, lint, types, Rust, contracts, adapters, API
pnpm check:ui              # Playwright journeys, both themes, axe
pnpm check:security        # needs the pinned scanners: node tools/install-security.mjs
pnpm package && pnpm smoke:package
```

Then record the versions printed by `rustc --version`, `node --version`, `pnpm --version`, `npx playwright --version`, the demo fixture's `typescript` and `vite` versions, the OS and architecture, and the CI run URLs for the same commit.

## Template

| Item                            | Value                     |
| ------------------------------- | ------------------------- |
| Commit / tag                    |                           |
| Platform(s) checked locally     |                           |
| Rust / Node / pnpm / Playwright |                           |
| Demo fixture TypeScript / Vite  |                           |
| `pnpm check`                    | passed / failed / not run |
| `pnpm check:ui`                 | passed / failed / not run |
| `pnpm check:security`           | passed / failed / not run |
| Package smoke (each platform)   | passed / failed / not run |
| CI run URLs                     |                           |
| Known limitations               |                           |

## Pre-release record: `main` at `b4b7ee1` (25 October 2026)

No release has been published. This record documents the current state for the first release candidate.

| Item                            | Value                                                                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commit                          | `b4b7ee1` (merge of #29, release packaging)                                                                                                                                                                                                                   |
| Local platform                  | macOS 27.0, arm64                                                                                                                                                                                                                                             |
| Rust / Node / pnpm / Playwright | rustc 1.99.1 (pinned by `rust-toolchain.toml`) / Node 22.21.0 / pnpm 11.25.0 / Playwright 1.64.1 (Chromium)                                                                                                                                                   |
| Demo fixture TypeScript / Vite  | 5.9.3 / 7.3.7                                                                                                                                                                                                                                                 |
| `pnpm check`                    | passed in CI ([Engineering quality run](https://github.com/straumandi/modulelens/actions/runs/39958985752): `check`, `security`, `quality-gate` all succeeded, ubuntu-24.04, Node 24)                                                                         |
| `pnpm check:ui`                 | passed in the same CI run (part of `check`)                                                                                                                                                                                                                   |
| `pnpm check:security`           | passed in CI (`security` job). Not run locally: pinned scanners not installed.                                                                                                                                                                                |
| Package smoke                   | macOS arm64: **passed locally** (6 checks: checksum and layout, version/help/schema, real TypeScript/Vite/Node workflow on the bundled demo, packaged UI and authenticated session, read-only install, clean uninstall). Linux x64: runs in CI's `check` job. |
| Known limitations               | Archives are not code-signed or notarized. No published release, npm package or crate. Private vulnerability reporting must be enabled before publication (see SECURITY.md).                                                                                  |
