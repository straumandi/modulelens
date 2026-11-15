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
