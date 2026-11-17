# Vite 8.3.6 dependency review

Acceptance: the real installed Vite 8.3.6 fixture resolves aliases and conditional exports, preserves virtual/external IDs and failures, and never executes application entrypoints. Unknown versions and CJS remain unsupported. CLI, trust, API and containment checks must still pass.

The dependency PR changes the demo tool as well as frontend tooling but omitted the exact adapter admission. Run the unchanged real-tool corpus before adding 8.3.6. Keep previous supported versions and recorded evidence; add negative coverage for the next unverified patch. Verification is recorded below before push.

The cleanup protocol double now uses the test runner's exact Node executable.
Its env-based shebang selected a different PATH runtime (Node 26 while the runner
used Node 22), and under concurrent builds the 600 ms deadline expired before
it wrote its container ID. All cleanup/deadline assertions and budgets remain.

Verification: frozen install and full `pnpm check` passed locally on macOS arm64 /
Node 22.21.0. The final cleanup-test change passed `pnpm check:policy` and format
checks. Required fresh Linux CI (browser/visual, security, and engine when
applicable) remains pending. No snapshots were rewritten.

---

# Dependency PR review - 15 November 2026

Acceptance: oxlint 1.91.0 is exercised with the existing rule configuration and exact-version policy; all required gates remain enforced.

The dependency bump omitted its reviewed version in `.engineering/policy.json`, so CI stopped before running the new tool. Update the pin after running the repository checks. Shared-file hashes, lint rules and check requirements stay intact. The main risk is a changed diagnostic or formatting behavior. Verification and remaining CI evidence are recorded below before push.

The cleanup protocol double now uses the test runner's exact Node executable.
Its env-based shebang selected a different PATH runtime (Node 26 while the runner
used Node 22), and under concurrent builds the 600 ms deadline expired before
it wrote its container ID. All cleanup/deadline assertions and budgets remain.

Oxlint 1.91 also reports mutable variables captured by async effect callbacks.
Keep the analysis lifetime in one effect-local object; late starts, cancellation,
polling and disposal still share the same state and ordering. No lint rules were
disabled. The existing browser regressions cover late starts, superseded work,
cancellation errors, saved reports and watch refresh.

Verification: frozen install and full `pnpm check` passed on macOS arm64 / Node
22.21.0. `CI=1 pnpm check:ui` passed all 32 journeys (both themes, keyboard/mobile,
axe, cancellation and stale-results tests). Formatting and policy checks passed.
Fresh Linux browser/visual and security checks remain pending at push time.
