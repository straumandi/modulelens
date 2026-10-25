# Resolver support matrix (#8)

Base: origin/main; independent of pending #7 lifecycle and #10 CLI/doctor/report PRs.

Acceptance: exact tool/runtime/mode gates; native edge-case fixtures; importer and
package-instance accuracy without application execution; bounded discovery with
visible skipped/limited evidence; layout/path/platform coverage; real investigations.

Approach: admit TypeScript 5.9.3, Vite 7.3.7 client ESM and exact tested Node
runtimes. Record canonical package.json instance/version evidence so names alone
cannot prove a declarations/runtime pair. Keep virtual/external Vite IDs explicit.
Bound AST discovery and preserve notices through the Rust-generated API contract.

Risk: executable config/plugins remain trusted code, not sandboxed. File-system
races are not contained against a hostile trusted project. Native Windows and
Linux x64 runs are not established by this macOS run. Broader package-manager
layouts need independent evidence. Exact patch gates intentionally refuse upgrades
until the corpus is run; the CI Node pin must match the admitted matrix.

Verification: pnpm check; pnpm check:ui; pnpm check:security; adapter corpus with
Node 22.21.0/24.22.1/26.3.0; packaged smoke where adapter file changes require it.

Local evidence: pnpm check passed; 15 Playwright journeys passed (both themes,
keyboard/mobile/axe plus skipped/limited discovery). Packaged archive build and
six clean-install smoke checks passed, including read-only demo tool execution.
The 16-test native adapter corpus passed under each admitted Node runtime on
macOS arm64. Three real Lens source investigations are recorded without source/
trace. Separate review added regular-file checks for ESM directory URLs and
TypeScript ImportTypeNode discovery. An early UI run started before the production
build and exposed a missing placeholder tabpanel; final ordered checks passed.
Security scanning is blocked at missing actionlint; Linux x64 is pending CI.
