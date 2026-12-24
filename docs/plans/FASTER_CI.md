# Faster CI

Acceptance: a pull request gets the same guarantees in clearly less time, no check runs twice, and `quality-gate` still rejects every failed, skipped or missing job.

## What ran twice

- The live browser journeys: first with the debug program, then again with the packaged one. All journeys now run once, with the packaged program that users get. `pnpm check:ui` still runs them locally without packaging.
- Setup steps, copied into every job. They are one local action, `.github/actions/setup`.
- After a merge, CI ran in full on main when a lockfile changed, only to fill caches. `warm-caches.yml` now only builds.

## What changed

- `check`, `browser`, `visual` and `security` run at the same time.
- Jobs of a few seconds (`quality-gate`) use GitHub-hosted runners, which start in 2 seconds. Sengi needed 9 to 82 seconds.
- Journeys run with two workers on production builds instead of the development servers.
- The program and its Rust tests compile in one step.
- Integration tests: 4 files at a time.
- Debug information in development builds is reduced to line numbers. Backtraces stay useful, and there is less to build and cache.
- Journeys take review screenshots only when a folder for them is set. The pixel baselines in `tests/visual` compare images; these screenshots were never compared.
- `zizmor` checks all of `.github`, no longer only the workflows. It asked for a wait before dependency updates, so Dependabot now waits 7 days. Security updates do not wait.

## Tests

No assertion was dropped.

- The saved-report and watch journeys run once and audit both themes with axe. Before, each whole journey ran twice.
- The worker deadline is a parameter. Its test hangs a real worker for 1 second instead of 25; users keep the 25 seconds.
- `test:adapters`, `test:api` and `test:cli` are one command, `test:integration`, with the same files.

## Measured

Sengi runners with 2 CPUs, 24 December 2026, with warm caches.

| Job        | Before          | After |
| ---------- | --------------- | ----- |
| `check`    | 425 s (one job) | 101 s |
| `browser`  | in `check`      | 148 s |
| `visual`   | in `check`      | 50 s  |
| `security` | 33 s            | 24 s  |
| Whole run  | 453 s           | 173 s |

With empty caches, the slowest job took 183 s.

All jobs together: 335 s of machine time, before 465 s.

The first runs after the merge showed a mistake: `warm-caches.yml` built the release program without the compiler flags of `pnpm package`, so a new pull request restored that cache and still compiled everything (93 s). The cache job now runs `pnpm package`, and the cache has a new name because a saved one is never overwritten.

## Risks

- Two workers could make a journey flaky. All journeys were repeated four times without a failure, and `failOnFlakyTests` stays on.
- The gate's rules changed. Its tests cover each job with a failed, cancelled, skipped and missing result. In the first run of this branch a failed `security` job also made the real gate fail.
- `zizmor` prefers `$/` for the local action, but actionlint 1.7.12 cannot read it (rhysd/actionlint#711). The lines carry an explained exception until it can.
