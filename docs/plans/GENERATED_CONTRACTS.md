# Generated contracts at every boundary

Issue #4. Branch `feat/generated-contracts` from `main`.

## Acceptance criteria

- Rust is the only handwritten contract. `modulelens schema --contract report|api` emits JSON Schema 2020-12; `pnpm contracts:generate` writes the schemas, TypeScript types and standalone validators; `pnpm check:contracts` fails on any stale file.
- Resolver context/status, evidence kind, finding rule/severity/confidence and analysis state are closed enums. Analysis state is a tagged union: `resolving`, `completed` (with report), `failed` (with error), `cancelled`. Unsupported/failed resolver outcomes stay distinct from unresolved.
- Reports carry `schemaVersion: 1` as a constant. Rust and the browser reject other versions with a message naming both versions.
- Every contract object is closed (`additionalProperties: false`) with bounded strings and arrays.
- The browser validates `/session`, `/trust`, `/imports`, `/analyses` responses, API error bodies and the bundled recorded example before use. Responses over 4 MiB or that are not JSON fail with an actionable error. `parseReport` is ready for #10's reopen flow; there is no report import UI yet.
- Rust validates the worker envelope and its data with `deny_unknown_fields` types. The worker no longer emits fields Rust used to drop silently (`mode`, `config`, `external`); runtime mode and config remain visible as evidence.

## Approach

schemars → json-schema-to-typescript (types) + Ajv standalone (validators). See TOOLING.md for the comparison. Validators are generated ESM with no runtime imports, so the inspector's `script-src 'self'` CSP holds. The generator adds an Ajv `discriminator` to serde-tagged `oneOf`s so errors name the failing field.

## Verification

- `cargo test` — enum/version/unknown-field serde tests and tagged-state tests.
- `pnpm test:contracts` — recorded example and real CLI `explain`/`scan` output validate; negative fixtures for version, missing/unknown fields, invalid enums, Infinity (`1e400`), fractional/negative/string numbers, oversized strings/arrays and malformed nesting; analysis union exhaustiveness; report schema equals the API schema's report.
- `pnpm test:api` — every real response from the authenticated server, including errors and cancellation, satisfies its generated validator.
- Browser journey: a live session given a completed analysis with report format 2, then an unknown field, shows the contract error and renders no observations.

## Risks and limits

- Contract bounds are now enforced in the browser only. A resolver that produces, for example, a 20 000-character evidence value yields a visible contract error instead of a rendered report. Bounds are generous. Rust-side bound enforcement is follow-up work with #5.
- `unicode: false` uses an Ajv option marked deprecated; the generator prints Ajv's deprecation notice.
- json-schema-to-typescript marks `Option` fields as optional (`target?: string | null`). Rust always serializes them.
