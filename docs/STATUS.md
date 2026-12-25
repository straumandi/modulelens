# Implementation status

The application, release packaging and generated contracts are on `main`. This describes version 0.2.0. The program is on npm as `@straumandi/modulelens`, for npm, pnpm, Yarn and Bun. There is no crate, and Pages publication is a manual owner step. The exact verified environment is in the [release check record](RELEASE_CHECK.md).

## Implemented

- Rust CLI, explanation rules, JSON reports/schema, and an authenticated loopback Axum service.
- Real project TypeScript (5.9.3, 6.0.3 and 7.1.2), Vite client (7.3.7, 7.3.8, 8.3.5, 8.3.6, 8.3.8 and 8.4.5), and native Node ESM/CommonJS resolver adapters. Target modules are not executed to find their paths.
- Trust-gated import discovery and analysis, worker deadlines/output limits, cancellation, Host/Origin validation, and session authorization.
- [Threat model](engineering/THREAT_MODEL.md) with adversarial API/CLI tests, Fetch Metadata checks, Rust-side contract bounds, redaction of secret environment values and home paths, terminal sanitizing, and an export preview of the exact JSON shared.
- React/TypeScript inspector with the result in one sentence, a list of imports with every tool's answer and the reason, one page per import with the evidence, source excerpts, search, a problem filter, keyboard navigation, and reviewed export with source/trace excluded by default.
- Light cobalt and dark violet themes, responsive layouts, shared components, and a matching static project site with a visibly recorded explorer.
- Six example imports and 42 recorded scope combinations generated through the real adapters and Rust engine.
- Source setup documentation, contribution guidance, CI checks, and a manual-only Pages workflow.
- CLI `doctor`, `check` for all imports of a file or folder, `explain --output` and offline `report` reopening; the inspector reopens saved reports as visibly offline evidence.
- Watch mode (`open --watch` or **Watch project**): bounded polling of source, config, package and lockfiles, debounced project generations, stale-to-current labelling and visible watcher failures.
- Release archives for macOS arm64 and Linux x64 (binary, UI, adapter, demo with installed tools, CycloneDX inventory, checksums), a packaged smoke test in CI, and an owner-triggered draft-release workflow. See [releasing](RELEASING.md).

## Verified locally

- `pnpm check` (Rust unit tests, real-adapter tests including the native resolver corpus, API and trust integration tests, CLI acceptance tests for option validation, saved-report round trips and `doctor`, generated-contract checks) and `pnpm check:ui` pass in CI on `ubuntu-24.04` and locally on macOS arm64.
- Visual baselines (`pnpm test:visual`, [visual testing](VISUAL_TESTING.md)) in a pinned container, all browser journeys against the packaged binary in CI, and a manual [accessibility record](ACCESSIBILITY.md).
- Playwright journeys cover recorded interactions and export, both themes, mobile, a live trust-gated session, saved-report reopening, watch-mode stale-to-current refreshes, and the project site. Automated axe checks passed on the inspected app themes and site; this is not a comprehensive accessibility certification.
- Rust formatting and clippy, TypeScript checks, frontend formatting, and both production builds.
- Fixture matrix in every `pnpm check`: TypeScript 5.9.3 with Vite 8.3.8, 6.0.3 with 7.3.8, and 7.1.2 with 8.4.5. Earlier runs covered TypeScript 5.9.3 with Vite 7.3.7, 7.3.8, 8.3.5, 8.3.6 and 8.3.8, on Linux x64 (CI, Node 24) and macOS arm64 (local; Vite 7.3.8, 8.3.5 and 8.3.8 on Node 22.21 and 26.3, 8.3.6 on Node 22.21). See [resolver support](RESOLVER_SUPPORT.md#vite-versions). See [compatibility](COMPATIBILITY.md).

## Next milestones

1. Review the actual UI and select the default theme. Both nongreen themes remain available until that choice is settled.
2. Validate additional real projects, platform/version combinations, package manager layouts, and resolver edge cases.
3. Reserve the package names and decide on npm launcher distribution before offering one-command installation.
4. Add persistent history and additional adapters only after the initial investigation flow is reliable.
5. Publish the repository, release and project site when the owner decides the preview is ready, following the [release readiness record and owner sequence](RELEASE_READINESS.md) (#13).

See [the target implementation plan](IMPLEMENTATION_PLAN.md) for the broader architecture and [publishing](PUBLISHING.md) for Pages setup. Build, SSR, test-runner, custom-loader, and editor-state resolution remain outside this preview.
