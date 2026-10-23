# Trust, input-boundary and export-privacy hardening

Issue #5. Branch `fix/trust-boundary-hardening` from `main`.

## Acceptance criteria

- A concise threat model covers local sessions, executable project tooling, imported evidence, filesystem access, browser bootstrap and exports: [THREAT_MODEL.md](../engineering/THREAT_MODEL.md).
- Regression tests cover missing/invalid/same-length credentials, foreign Host/Origin/`Sec-Fetch-Site`, malformed, wrong-type, oversized and unknown-field bodies, duplicate contexts, control and bidirectional characters, terminal injection through resolved paths, and an unavailable Node runtime. Every rejection is a contract-shaped JSON error.
- Rust enforces the contract bounds on worker data (the follow-up recorded in GENERATED_CONTRACTS.md). Bounds are shared constants used by the schema annotations and the enforcement code.
- Session credentials never appear in responses; secret-named environment values, the project root and the home directory are redacted from all worker output, including compiler traces.
- The export dialog previews the exact JSON that will be saved; source and traces stay off by default.
- No new execution endpoint; trust remains explicit and session-scoped.
- Property tests protect the sanitizer, redaction and bounds invariants.

## Approach

`privacy.rs` holds the redactor and terminal sanitizer. `Resolution::bounded` and `ImportList::bounded` run inside `worker::request` through a `Bounded` trait, so no caller can use unbounded worker data. `check_request` validates CLI and API analysis requests the same way. The API maps axum's body rejections to `ApiError`.

## Verification

- `cargo test` — redaction, boundary-aware path replacement, terminal sanitizing, bounds truncation/rejection, schema-bound agreement, shared request validation, constant-time comparison; proptest invariants for sanitizer, redaction and bounds.
- `pnpm test:adapters` — symlinked importer and NUL importer rejected; discovery does not follow symlinks.
- `pnpm test:api` — the existing API journey plus `tests/trust.test.mjs` against the real binary and resolvers.
- `pnpm check:ui` — export preview equals the downloaded file, source/trace toggles, axe on the open dialog in both themes.

## Findings fixed

- Full live reports carried absolute home-directory paths in TypeScript traces for packages outside the project root (for example workspace packages). These are now `~/…`.
- Malformed, oversized or wrong-type request bodies returned axum plain text, which the browser reported as "not JSON".
- A `package.json` name or a discovered import longer than the contract limit would make the browser reject the whole session or scan.
- The CLI printed finding text without sanitizing; bidirectional overrides passed the control-character filter.

## Remaining

Worker stream draining and descendant cleanup (#7), report reopen (#10) and watch-mode inputs (#9) must extend the threat model when they land.

## Tool decision: proptest

proptest is added as a Rust dev-dependency for the sanitizer, redaction and bounds invariants: it generates strings and shrinks a failure to a minimal input. quickcheck has weaker string strategies and shrinking; cargo-fuzz needs nightly and a separate harness and is worth it once an exposed binary parser exists; bolero unifies both but adds more machinery than these pure functions need. It does not ship in the binary. TOOLING.md is a shared, hash-checked standard, so this record stays here until a coordinated standard update adds the row in all three repositories.
