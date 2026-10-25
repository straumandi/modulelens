# Analysis lifecycle (#7)

Acceptance: request identity and stale refresh; bounded admission/retention;
nonzero/protocol/flood/hang/spawn failures; owned process-group cleanup and reaping;
queued/resolving/completed/failed/cancelled; matching previous result with observation time.

Approach: keep selection identity and manual configuration revision in the inspector,
cancel superseded requests even when POST returns late, gate all result publication,
and retain one matching success. Supervise Node with concurrent bounded streams and
a single deadline/cancellation boundary; cleanup before terminal publication. Bound
analysis retention at 64 and active workers at two; reject busy import scans.

Risks: trusted tooling can escape a Unix process group by deliberately detaching;
this is not a sandbox. Windows descendant containment is not implemented. File
changes require Re-run (watch mode is separate). Real Linux x64 verification cannot
be claimed from this macOS arm64 host. Keep draft pending owner review and CI.

Verification commands: pnpm check; pnpm check:ui; pnpm check:security.

Final local evidence (macOS arm64): `pnpm check` passed, including real adapter/API
integrations and Node crash/flood/hang/cancellation tests. `pnpm check:ui` passed
16 journeys, including late POST cancellation, matching stale refresh and persistent
DELETE failure. Both themes/mobile/keyboard/axe checks passed. A preceding overlapping
browser run lost its reused Vite server (ERR_CONNECTION_REFUSED); the final isolated
run starts and owns both servers and passed. `pnpm check:security` is blocked at
missing actionlint (ENOENT); subsequent scanners did not run. Linux x64 is not run.
Separate review addressed disappearing cancellation errors and weak cleanup assertions.
