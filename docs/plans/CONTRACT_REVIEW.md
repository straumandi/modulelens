# Contract PR review follow-up

## Acceptance and approach

Review the issue #4 diff against its actual PR base and fix demonstrated boundary failures. Preserve generated contracts and the rebuildlens stack. Add regressions for each behavior fix, run the baseline and UI suites, then update the existing draft PR.

## Findings

- Response caps checked string length only after buffering the full body. Read bytes incrementally, cancel at the transport budget, and classify malformed JSON as a contract error.
- Analysis polling retried validation failures every 350 ms despite retry:false. Polling now stops on query errors until the user reruns.
- Generated validators accepted line numbers above u32::MAX. Canonical Rust schema annotations now carry the upper bound for reports, excerpts and imports.
- Worker envelopes accepted both data and error (including null error). Strict success/failure variants now reject ambiguous envelopes.

## Verification

Passed `pnpm check`: 10 Rust tests, 29 contract/response tests, 7 real adapter tests and the API integration. Passed `pnpm check:ui`: 14 journeys (including resolving → invalid completion, stopped polling, and enabled manual rerun).

Passed `pnpm audit --audit-level high` in all three repos. Full local `pnpm check:security` is blocked by missing pinned scanner binaries (`actionlint` is not installed); the shared installer supports Linux x64 only. GitHub CI must confirm the security gate for the pushed revisions.
