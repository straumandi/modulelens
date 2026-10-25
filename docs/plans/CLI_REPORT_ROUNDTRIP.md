# CLI diagnostics and report round trip (#10)

## Acceptance criteria → approach

| Criterion                                      | Approach                                                                                                                                                                                                                                                                                                                                                                                                                           | Evidence                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Actionable validation, 0/1/2 preserved         | `contexts()` names the bad entry; `model::check_request` (shared with the API) rejects empty/duplicate contexts; `model::check_mode` rejects `--mode` that contradicts `.mjs/.mts/.cjs/.cts` or applies to no selected context and defaults from the extension; missing project/importer and bad `--output` fail before the trust gate and before any tool runs. Missing TypeScript/Vite and Node < 22.16 return fix instructions. | `tests/cli.test.mjs`, model unit tests                                                 |
| stdout machine-readable, diagnostics on stderr | Errors and the save confirmation go to stderr; `--json` stdout is the report only. Piped output has no ANSI. Terminal text passes through `terminal_safe`; worker output is redacted as before.                                                                                                                                                                                                                                    | `tests/cli.test.mjs`, existing `tests/trust.test.mjs`                                  |
| Save/reopen without a checkout or re-execution | `explain --output` (atomic temp+link, no overwrite without `--force`); `modulelens report <file>` reads with a 16 MiB cap, the versioned strict `Report` type and `Report::check_bounds`, and never spawns the worker. The browser **Open report** uses `parseReport` (now also rejecting duplicate contexts). Both label the result as saved/offline.                                                                             | CLI test with an empty `PATH`; Playwright journey; packaged smoke with an empty `PATH` |
| Privacy defaults                               | `model::Sharing` keeps source/trace opt-in for `--json` and `--output`, matching the browser export. Saved reports keep tool versions, mode evidence, observations and the finding.                                                                                                                                                                                                                                                | Unit and CLI tests                                                                     |
| Packaged installation                          | `tools/smoke-package.mjs` runs `doctor`, save, offline reopen and error exits from the extracted archive.                                                                                                                                                                                                                                                                                                                          | `pnpm package && pnpm smoke:package`                                                   |

## Decisions

- **`doctor` runs without `--trust`.** The worker's `capabilities` operation locates tools with `require.resolve` and reads their `package.json`; it does not import project modules or load Vite config. A test places a side-effecting `vite.config.mjs` and asserts it never ran.
- **Exit code of `report` follows the saved finding.** One meaning for 0/1/2 across live and saved reports; an unreadable report is 2.
- **No report schema change.** Mode is already recorded as observation evidence, and tool versions are per observation. Adding a saved-at or origin field would need a format version bump; a later change can make it if needed.
- **No new dependencies.** Atomic no-clobber writes use `hard_link` from a temporary file, failing clearly on filesystems without hard links rather than exposing a partial destination.

## Risks and limits

- Interrupting `explain` relies on the existing `kill_on_drop` worker cleanup; there is no dedicated SIGINT test here (lifecycle work is #7).
- Node older than 22.16 is detected by the worker after Node starts; a runtime too old to parse the worker module fails with the existing protocol error instead.
- Platform evidence is macOS arm64 locally; Linux x64 relies on CI.

## Review follow-up — 25 October 2026

Acceptance: opening offline evidence must not start/poll project work or require
trust in an unrelated live project. Suspend live imports/start/poll and the trust
screen while saved; cancel known jobs and late POST results using an epoch. Tests
hold imports and analysis responses across file-open and open while untrusted.
Doctor now refuses unidentifiable package versions. Atomic no-clobber save no
longer falls back to writing partial JSON directly on unsupported filesystems;
it fails with guidance. Existing privacy/strict import/overwrite tests remain.

Verification: run pnpm check, pnpm check:ui and packaging/smoke against this branch;
security remains a separate actual scanner result. No #7 lifecycle branch merged.
