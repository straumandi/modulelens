# Release check record

Before each release, the owner or an agent records the exact environment the release was checked in, so a user can compare it with their own. Add a new section per release candidate and keep older ones. A check that was not run is recorded as **not run**, never as passed.

## How to produce a record

```sh
pnpm install --frozen-lockfile
pnpm check                 # baseline: policy, format, lint, types, Rust, contracts, adapters, API
pnpm check:ui              # Playwright journeys, both themes, axe
pnpm check:security        # needs the pinned scanners: node tools/install-security.mjs
pnpm package && pnpm smoke:package
```

Then record the versions printed by `rustc --version`, `node --version`, `pnpm --version`, `npx playwright --version`, the demo fixture's `typescript` and `vite` versions, the OS and architecture, and the CI run URLs for the same commit.

## Template

| Item                            | Value                     |
| ------------------------------- | ------------------------- |
| Commit / tag                    |                           |
| Platform(s) checked locally     |                           |
| Rust / Node / pnpm / Playwright |                           |
| Demo fixture TypeScript / Vite  |                           |
| `pnpm check`                    | passed / failed / not run |
| `pnpm check:ui`                 | passed / failed / not run |
| `pnpm check:security`           | passed / failed / not run |
| Package smoke (each platform)   | passed / failed / not run |
| CI run URLs                     |                           |
| Known limitations               |                           |

## 0.2.3 release candidate (27 December 2026)

Checked at `da3616d`; only this record and the date in the changelog were changed afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run.

| Item                          | Result                                                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Environment                   | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                     |
| `pnpm check`                  | passed                                                                                                                                   |
| `pnpm check:ui`               | passed, 41 journeys                                                                                                                      |
| `pnpm test:visual`            | 18 views unchanged                                                                                                                       |
| Clean package and smoke       | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                                                         |
| `pnpm smoke:npm`              | passed with the macOS package from this archive                                                                                          |
| VS Code 1.151.1               | tested with RebuildLens, which uses the same code to find the folder; here covered by `tests/mcp-folder.test.mjs`                        |
| Gemini CLI 0.74.1             | extension installed, connected and skill found, with the published 0.2.2                                                                 |
| Cursor editor                 | **not tested**; it is not installed on this computer                                                                                     |
| Claude plugin directory check | `claude plugin validate ./skills --profile directory --strict` reports nothing                                                           |
| MCP Registry                  | `npm/server.json` accepted by `mcp-publisher validate`; not published yet                                                                |
| `pnpm test:packaged-ui`       | passed, 41 journeys                                                                                                                      |
| Compatibility                 | the report of the demo import differs from the one of the published 0.2.2 archive only in its random `id`, and 0.2.3 opens the older one |
| `pnpm audit`                  | passed at level high                                                                                                                     |
| `pnpm check:security`         | not run locally; see the PR's `security` job                                                                                             |
| Linux x64 archive             | not run locally; see the PR's CI                                                                                                         |

Known limitations: archives are not signed or notarized.

## 0.2.2 release candidate (26 December 2026)

Checked at `73040e2`; only this record was added afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run.

| Item                    | Result                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                              |
| `pnpm check`            | passed                                                                                                                                            |
| `pnpm check:ui`         | passed, 41 journeys                                                                                                                               |
| `pnpm test:visual`      | 18 views unchanged                                                                                                                                |
| Clean package and smoke | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                                                                  |
| `pnpm smoke:npm`        | passed with the macOS package from this archive                                                                                                   |
| Closed output           | the published 0.2.1 can end the local session; the new test fails on the old code and passes on the new                                           |
| MCP Registry            | `npm/server.json` accepted by `mcp-publisher validate`; not published yet                                                                         |
| `pnpm test:packaged-ui` | passed, 41 journeys                                                                                                                               |
| Compatibility           | the report of the demo import in 0.2.2 differs from the one of the published 0.2.1 archive only in its random `id`, and 0.2.2 opens the older one |
| `pnpm audit`            | passed at level high                                                                                                                              |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                      |
| Linux x64 archive       | not run locally; see the PR's CI                                                                                                                  |

Known limitations: archives are not signed or notarized.

## 0.2.1 release candidate (26 December 2026)

Checked at `1df0761`; only this record and a fix in the npm smoke test were added
afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run.

| Item                    | Result                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                                         |
| `pnpm check`            | passed                                                                                                                                                       |
| `pnpm check:ui`         | passed, 41 journeys                                                                                                                                          |
| `pnpm test:visual`      | 18 views unchanged                                                                                                                                           |
| Clean package and smoke | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                                                                             |
| `pnpm smoke:npm`        | passed with the macOS package from this archive                                                                                                              |
| npm, version 0.2.0      | the nine published Lens packages are identical to the tested files; `npx @straumandi/modulelens` runs on macOS arm64 and in `node:24-bookworm` for Linux x64 |
| `pnpm test:packaged-ui` | passed, 41 journeys                                                                                                                                          |
| Compatibility           | the report of the demo import in 0.2.1 differs from the one of the published 0.2.0 archive only in its random `id`, and 0.2.1 opens the older one            |
| `pnpm audit`            | passed at level high                                                                                                                                         |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                                 |
| Linux x64 archive       | not run locally; see the PR's CI                                                                                                                             |

Known limitations: archives are not signed or notarized.

## 0.2.0 release candidate (24 December 2026)

Checked at `4ef3f13`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run.

| Item                    | Result                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                        |
| `pnpm check`            | passed                                                                                                      |
| `pnpm check:ui`         | passed, 43 journeys                                                                                         |
| `pnpm test:visual`      | 16 views unchanged; the two site images changed only in the version of the download commands, both reviewed |
| Clean package and smoke | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                            |
| `pnpm test:packaged-ui` | passed, 3 journeys                                                                                          |
| Compatibility           | reports written by the published 0.1.0, 0.1.1, 0.1.2 and 0.1.3 archives open in 0.2.0                       |
| `pnpm audit`            | passed at level high                                                                                        |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                |
| Linux x64               | not run locally; see the PR's CI                                                                            |

Known limitations: archives are not signed or notarized.

## 0.1.3 release candidate (24 December 2026)

Checked at `d50653f`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run.

| Item                    | Result                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                        |
| `pnpm check`            | passed                                                                                                      |
| `pnpm check:ui`         | passed, 43 journeys                                                                                         |
| `pnpm test:visual`      | 16 views unchanged; the two site images changed only in the version of the download commands, both reviewed |
| Clean package and smoke | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                            |
| `pnpm test:packaged-ui` | passed, 3 journeys                                                                                          |
| Compatibility           | reports written by the published 0.1.0, 0.1.1 and 0.1.2 archives open in 0.1.3                              |
| `pnpm audit`            | passed at level high                                                                                        |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                |
| Linux x64               | not run locally; see the PR's CI                                                                            |

Known limitations: archives are not signed or notarized.

## 0.1.2 release candidate (24 December 2026)

Checked at `ff7e6ff`, the release PR's main commit; only this record and the two site images were
added afterwards. The tagged commit's own evidence is its _Release archives (manual)_ run.

| Item                    | Result                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0                                                        |
| `pnpm check`            | passed                                                                                                      |
| `pnpm check:ui`         | passed, 35 journeys                                                                                         |
| `pnpm test:visual`      | 15 views unchanged; the two site images changed only in the version of the download commands, both reviewed |
| Clean package and smoke | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                            |
| `pnpm test:packaged-ui` | passed, 3 journeys                                                                                          |
| Report compatibility    | reports written by the published 0.1.0 and 0.1.1 archives open in 0.1.2                                     |
| `pnpm audit`            | passed at level high                                                                                        |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                |
| Linux x64               | not run locally; see the PR's CI                                                                            |

Known limitations: archives are not signed or notarized.

## 0.1.1 release candidate (23 December 2026)

Checked at `2c6e4de`, the release PR's main commit; only this record was added afterwards. The
tagged commit's own evidence is its _Release archives (manual)_ run.

| Item                                   | Result                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Environment                            | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0                                                                |
| `pnpm check`                           | passed                                                                                                              |
| `pnpm check:ui`                        | passed, 33 journeys                                                                                                 |
| `pnpm test:visual`                     | 15 views unchanged; the two site images changed only in the download link, both reviewed                            |
| Clean package and smoke                | passed, 9 checks, `sourceDirty: false`, 159 inventory components                                                    |
| `pnpm test:packaged-ui`                | passed, 3 journeys                                                                                                  |
| Packaged program on a new Vite project | `npm create vite` (react-ts: TypeScript 7.1.2, Vite 8.4.5): `doctor` and `explain` answered for all three resolvers |
| Report compatibility                   | a report written by the published 0.1.0 archive opens in 0.1.1                                                      |
| `pnpm audit`                           | passed at level high                                                                                                |
| `pnpm check:security`                  | not run locally; see the PR's `security` job                                                                        |
| Linux x64                              | not run locally; see the PR's CI                                                                                    |

Known limitations: archives are not signed or notarized.

## 0.1.0 release candidate (22 December 2026)

Checked at `426fbc5`, the release PR's main commit; only this record was added afterwards. The
tagged commit's own evidence is its _Release archives (manual)_ run. This record does not
approve publication.

| Item                        | Result                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Environment                 | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0                                                |
| `pnpm check`                | passed                                                                                              |
| `pnpm check:ui`             | passed, 32 journeys                                                                                 |
| `pnpm test:visual`          | baselines updated; only the two site images changed, both reviewed                                  |
| Clean package and smoke     | passed, 8 checks, `sourceDirty: false`, 137 inventory components                                    |
| `pnpm test:packaged-ui`     | passed, 3 journeys                                                                                  |
| `pnpm audit`                | passed at level high                                                                                |
| Secret scan of full history | passed, Gitleaks 8.30.1, 160 commits on all refs before this PR                                     |
| `pnpm check:security`       | not run locally; see the PR's `security` job                                                        |
| Linux x64                   | not run locally; see the PR's CI                                                                    |
| macOS Gatekeeper            | browser-downloaded archives are blocked until the documented `xattr` step; `curl` downloads are not |
| Private security reporting  | **not verified**; possible only after the repository is public                                      |
| Publication                 | **Not performed**                                                                                   |

Known limitations: archives are not signed or notarized. Node 24.22.1 and 26.3.0 were not used for this run; CI uses 24.22.1.

## Pre-release record: `main` at `b4b7ee1` (25 October 2026)

No release has been published. This record documents the current state for the first release candidate.

| Item                            | Value                                                                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commit                          | `b4b7ee1` (merge of #29, release packaging)                                                                                                                                                                                                                   |
| Local platform                  | macOS 27.0, arm64                                                                                                                                                                                                                                             |
| Rust / Node / pnpm / Playwright | rustc 1.99.1 (pinned by `rust-toolchain.toml`) / Node 22.21.0 / pnpm 11.25.0 / Playwright 1.64.1 (Chromium)                                                                                                                                                   |
| Demo fixture TypeScript / Vite  | 5.9.3 / 7.3.7                                                                                                                                                                                                                                                 |
| `pnpm check`                    | passed in CI ([Engineering quality run](https://github.com/straumandi/modulelens/actions/runs/39958985752): `check`, `security`, `quality-gate` all succeeded, ubuntu-24.04, Node 24)                                                                         |
| `pnpm check:ui`                 | passed in the same CI run (part of `check`)                                                                                                                                                                                                                   |
| `pnpm check:security`           | passed in CI (`security` job). Not run locally: pinned scanners not installed.                                                                                                                                                                                |
| Package smoke                   | macOS arm64: **passed locally** (6 checks: checksum and layout, version/help/schema, real TypeScript/Vite/Node workflow on the bundled demo, packaged UI and authenticated session, read-only install, clean uninstall). Linux x64: runs in CI's `check` job. |
| Known limitations               | Archives are not code-signed or notarized. No published release, npm package or crate. Private vulnerability reporting must be enabled before publication (see SECURITY.md).                                                                                  |

## Pre-release record: `main` at `8807a99` (22 November 2026)

No release has been published. This record captures the current v0.1 release-candidate preparation after PR #57 (archive/inventory integrity & expanded axe checks) and PR #59 (November dependency updates). Open Dependabot draft PR #47 (`typescript 7.0.2` in `fixtures/demo`) remains held back because v0.1 admits TypeScript 5.9.3 only.

| Item                            | Value                                                                                                                                                                                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commit                          | `8807a99` (`main` base; PR adds this reconciliation record)                                                                                                                                                                                                            |
| Local platform                  | macOS arm64 (`darwin-arm64`)                                                                                                                                                                                                                                           |
| Rust / Node / pnpm / Playwright | rustc 1.99.1 (pinned by `rust-toolchain.toml`) / Node 22.21.0 / pnpm 11.25.0 / Playwright 1.65.0 (Chromium)                                                                                                                                                            |
| Demo fixture TypeScript / Vite  | 5.9.3 / 8.3.6 (recorded site/demo JSON fixture uses 5.9.3 / 7.3.7)                                                                                                                                                                                                     |
| `pnpm check`                    | **passed locally** (policy/tooling, `check:docs` 49 Markdown files, format, Oxlint 1.91.0, TS 7.0.2 frontend typecheck, Rust fmt/clippy/49 unit tests, contracts, web/site Vite 8.3.6 builds, 16 adapter tests, 12 API/trust/watch tests, 6 CLI tests)                 |
| `pnpm check:ui`                 | **passed locally** (32/32 Playwright journeys: both themes, keyboard, mobile, 320 px zoom, watch mode, saved reports, site, expanded axe)                                                                                                                              |
| `pnpm check:security`           | **not run locally** (pinned scanners not installed on this host; runs in CI `security` job)                                                                                                                                                                            |
| Package smoke                   | macOS arm64: **passed locally** (`LENS_RELEASE_CLEAN=1 pnpm package`, `pnpm smoke:package` 8/8 checks including archive/inventory integrity and build-path audit, `CI=1 pnpm test:packaged-ui` 3/3 live packaged journeys). Linux x64: runs in CI's `check` job.       |
| Known limitations               | Archives are not code-signed or notarized. No published release, npm package or crate. Owner-operated publication steps (author e-mail history rewrite, full `gitleaks git` history scan on final refs, visibility flip, private vulnerability reporting, Pages) open. |
