# PR review fixes — 26 October 2026

## Acceptance criteria

Review the current PR diff for introduced correctness and security defects in watch polling, generation binding, and refresh behavior. Reproduce confirmed findings, add focused regression coverage, and push only related fixes to the existing PR branch. Preserve unrelated work and leave owner merge decisions unchanged.

## Approach and risks

Read repository policy, PR context, CI and existing tests; seek a separate review pass. Check evidence and negative cases at I/O boundaries, especially cancellation, containment, bounded work and stale evidence. Keep generated contracts canonical. Avoid speculative rewrites.

## Verification and handoff

Run the documented baseline and browser checks on final code, plus real adapter/engine checks for changed risk areas. Record exact results and any blockers here before pushing. Existing CI was green at review start; this does not establish correctness of subsequent fixes.

## Confirmed findings and fixes

- Configuration FIFOs blocked the watcher, disable request and shutdown. Require regular files, nonblocking/no-follow Unix opens, and byte-limited reads; expose skipped/unreadable entries as partial coverage.
- Traversal counted only relevant fingerprints. Count all examined directory entries so irrelevant files and empty directories cannot evade the budget.
- Coverage changes without fingerprint changes never reached status. Publish partial-coverage transitions independently; regression verifies false→true→false without advancing the generation.
- Initial discovery and watch-response races could permanently lose a generation refresh. Key discovery by generation, cancel superseded reads, release obsolete query cache entries, and depend directly on generation for analysis. Browser regressions delay initial responses through a rename/configuration change.

## Verification result

- `pnpm install --frozen-lockfile`: passed with pnpm 11.25.0.
- `pnpm check`: passed, including Rust 48 tests, generated contracts, actual versioned adapters/resolver matrix, API/trust/watch and CLI checks. The pre-existing explicit benchmark is the one ignored Rust test.
- `pnpm check:ui`: passed, 27 tests, including both delayed-response regressions, watch journeys in both themes, keyboard, mobile and axe. Stale-state screenshots reviewed in both themes.
- `pnpm format:check` and `git diff --check`: passed after documentation updates.
- `pnpm check:security`: blocked locally at `actionlint --version` (ENOENT); subsequent scanners did not run. GitHub must verify the pushed commit.
- Separate review and self-review completed. No schema field changes, so generated outputs are unchanged.

Remaining limits: polling scope exclusions remain documented in COMPATIBILITY.md. Linux validation is delegated to CI. No owner merge or release action was taken.
