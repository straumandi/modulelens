# Visual runner ownership and timeout review

A failed Docker create must not remove a pre-existing container with a matching name. Use a UUID name and Docker’s container ID file, and only remove that recorded ID. Bound cleanup, validate deadlines, terminate the attached client on a deadline, and return failure even if the client exits zero after timeout. Only successful runs may install updated baselines.

Acceptance: regression tests for failed create, exact-ID cleanup, deadline and invalid configuration; full baseline; real Docker timeout/cleanup and visual comparison without baseline changes.

Verification: frozen pnpm install and full `pnpm check` passed; all six final cleanup regressions and final lint passed. A real Docker run with `VISUAL_TIMEOUT_MINUTES=0.05` exited 1 after 3 seconds and removed its container. The pinned visual comparison passed all 17 views without changing baselines (404 seconds including setup). The final cleanup refinement additionally confirms already-removed IDs via successful empty inventory and fails closed when Docker is unavailable. Remote required checks remain pending.

Native CI reached the browser suite and reproduced the same asynchronous export-focus test race as PR #45. Added an explicit focus-restoration assertion before the next keyboard shortcut, keeping all existing assertions. This changes test synchronization, not product UI or baselines. Final lint and all 31 local browser journeys passed after this assertion was added.
