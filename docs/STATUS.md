# Implementation status

The first source-checkout preview is implemented on `feat/local-inspector-preview`. This is a reviewable application slice, not a packaged release. The repository remains private and Pages publication remains manual.

## Implemented

- Rust CLI, explanation rules, JSON reports/schema, and an authenticated loopback Axum service.
- Real project TypeScript, Vite 7 client, and native Node ESM/CommonJS resolver adapters. Target modules are not executed to find their paths.
- Trust-gated import discovery and analysis, worker deadlines/output limits, cancellation, Host/Origin validation, and session authorization.
- [Threat model](engineering/THREAT_MODEL.md) with adversarial API/CLI tests, Fetch Metadata checks, Rust-side contract bounds, redaction of secret environment values and home paths, terminal sanitizing, and an export preview of the exact JSON shared.
- React/TypeScript inspector with searchable imports, selected contexts, resolver evidence, source excerpts, keyboard navigation, and reviewed export with source/trace excluded by default.
- Light cobalt and dark violet themes, responsive layouts, shared components, and a matching static project site with a visibly recorded explorer.
- Six example imports and 42 recorded scope combinations generated through the real adapters and Rust engine.
- Source setup documentation, contribution guidance, CI checks, and a manual-only Pages workflow.
- CLI `doctor`, `explain --output` and offline `report` reopening; the inspector reopens saved reports as visibly offline evidence.
- Release archives for macOS arm64 and Linux x64 (binary, UI, adapter, demo with installed tools, CycloneDX inventory, checksums), a packaged smoke test in CI, and an owner-triggered draft-release workflow. See [releasing](RELEASING.md).

## Verified locally

- Rust unit tests, real-adapter tests, API/trust integration tests, and CLI acceptance tests for option validation, saved-report round trips and `doctor` (`pnpm check`).
- Six Playwright checks covering recorded interactions/export, both themes, mobile, a live trust-gated session, and the project site. Automated axe checks passed on the inspected app themes and site; this is not a comprehensive accessibility certification.
- Rust formatting and clippy, TypeScript checks, frontend formatting, and both production builds.
- Fixture matrix: Linux x64, Node 24.19, TypeScript 5.9, Vite 7. Browser checks used local Chromium 131 in separate invocations because the environment could not install the standard current Playwright browser. CI is configured for Playwright-managed Chromium; its outcome is separate from local checks.

## Next milestones

1. Review the actual UI and select the default theme. Both nongreen themes remain available until that choice is settled.
2. Validate additional real projects, platform/version combinations, package manager layouts, and resolver edge cases.
3. Improve request lifecycle behavior under rapid scope/import changes and broaden failure/cancellation coverage.
4. Reserve the package names and decide on npm launcher distribution before offering one-command installation.
5. Add watch mode, persistent history, and additional adapters only after the initial investigation flow is reliable.
6. Publish the repository and project site when the owner decides the preview is ready.

See [the target implementation plan](IMPLEMENTATION_PLAN.md) for the broader architecture and [publishing](PUBLISHING.md) for Pages setup. Build, SSR, test-runner, custom-loader, and editor-state resolution remain outside this preview.
