# Release-quality UI states, keyboard flows and visual regression (#11)

Acceptance: keep the visual direction; cover no data/tools, loading, partial/unsupported,
failure, cancellation, stale, long identifiers, empty search and export with a next action;
verify themes, keyboard-only use, focus restoration/announcements, reduced motion, zoom and
mobile, plus a documented manual pass; deterministic visual baselines in a pinned
environment; test the real backend and the packaged application.

Approach: no redesign. New next actions for a project without literal imports (sidebar and
workspace, with the equivalent CLI command), empty search (Clear search) and a cancelled
analysis without an earlier result (Re-run). Dialog focus returns to the opening button
(shared `Modal`). The creator credit wraps at 320 px. Visual baselines run in the
digest-pinned amd64 Playwright image with software rendering, locally and in the required
CI `check` job, against production builds with fixed API data and a fixed clock
(docs/VISUAL_TESTING.md). The live journeys (`@live`) also run against the packaged binary
(`pnpm test:packaged-ui`) in CI.

Not decomposed: `Inspector.tsx` stays one component; this change did not need a new feature
boundary, and splitting it without one would be an unrelated rewrite.

Risks: emulated local runs are slow (about four minutes). Screen-reader and forced-colours
passes were not performed (docs/ACCESSIBILITY.md).

Verification: `pnpm check`; `pnpm check:ui`; `pnpm test:visual` (twice with identical
results); `pnpm package && pnpm test:packaged-ui`.
