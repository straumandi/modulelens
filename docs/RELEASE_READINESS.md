# v0.1 release readiness and owner publication sequence (#13)

## Launch record - 0.1.0

ModuleLens 0.1.0 is public. Everything below this section is the dated preparation record, kept for history; statements there about a private repository, a blocked security route or pending steps are superseded.

- **Tag and builds:** `v0.1.0` points to `44f785b`. The [dry run](https://github.com/straumandi/modulelens/actions/runs/51077288495) and the [release run](https://github.com/straumandi/modulelens/actions/runs/51078196821) passed the package smoke tests on macOS arm64 and Linux x64. The extracted release archives were identical to the inspected dry-run archives.
- **Secret scan:** pinned Gitleaks 8.30.1 found no leaks in 163 commits across every ref, including merge commits and pull request refs, after tagging. The release archives and CI logs were clean. In issue and pull request text it flagged only commit hashes in Dependabot changelog links.
- **Visibility:** public since 23 December 2026. Private vulnerability reporting is enabled and the CI of all external contributors needs approval. No test report from a second account was sent.
- **Release and site:** published on 23 December 2026: [release](https://github.com/straumandi/modulelens/releases/tag/v0.1.0), [site](https://straumandi.github.io/modulelens/) ([Pages run](https://github.com/straumandi/modulelens/actions/runs/51220113689)).
- **Public smoke:** signed-out downloads of both archives matched their checksums and the inspected files. `--version` ran on macOS arm64 and in an Ubuntu 24.04 x64 container; `explain` on the bundled demo reported "The alias stops before the runtime." and exited 1, as documented on macOS. The live site loaded without failed requests and its links resolved. Phone width and both themes were not rechecked on the live site.

## Current candidate preparation - 15 November 2026

Based on main `343c560`; the PR records the final tested head and fresh CI. Only publication preparation (#13) and release tracker #15 remain open for the agreed 0.1 scope. Exact supported Node runtimes and project TypeScript/Vite versions remain required.

- Full fetched history: pinned Gitleaks 8.30.1 scanned 77 commits with `git --log-opts=--all --redact` and found no leaks. This covers fetched refs at this audit time, not future commits, unfetched refs or third-party services. The PR security workflow scans the current source tree; repeat the full-history audit on the final publication refs.
- Package acceptance now checks **both** archive and inventory checksums, exact embedded/sidecar inventory bytes, product/version and source provenance, and every shipped file for this builder's checkout/home paths. ModuleLens preserves the documented exception for upstream native addons' generic build home; its unique checkout path is always checked.
- Inventory properties `sourceCommit`, `sourceTree` and `sourceDirty` identify the source base and whether local changes were present. A dirty build is development evidence; the owner must use a clean reviewed commit for publication. Checksums and this metadata are not signatures or third-party attestations.
- Repository settings were read, not changed: private, no Pages site, no topics. History rewriting, private security-intake verification, visibility, release publication and Pages remain owner-operated steps. The prior owner decision about author e-mail is preserved; no history was rewritten.
- Final native archive, browser and CI evidence is linked in the PR and the [candidate plan](plans/V01_RELEASE_CANDIDATE.md). An unrun or failed check is still a blocker.
- **22 November 2026 reconciliation:**
  - The static-site setup copy follow-up from the 26 October audit is resolved on `main`: `apps/site/src/main.tsx` shows the pinned checkout toolchain (`Rust 1.99.1`, `Node 22.16+`, `pnpm 11.25.0`) and states that preview archives for macOS arm64 and Linux x64 require only Node on `PATH`, while the embedded interactive explorer remains explicitly labelled as a recorded fixture (Vite 7.3.7 / TypeScript 5.9.3).
  - Open Dependabot draft PR #47 (`build(deps-dev): bump typescript from 5.9.3 to 7.0.2`) remains **held back** and should be closed by the owner: the frontend checker is already on TypeScript 7.0.2 on `main`, while PR #47 only bumps `fixtures/demo` from 5.9.3 to 7.0.2, which intentionally fails `tests/contracts.test.mjs` because the resolver adapter explicitly admits only TypeScript 5.9.3 for v0.1 (see [TYPESCRIPT_UPDATE_REVIEW.md](plans/TYPESCRIPT_UPDATE_REVIEW.md)). Admitting TypeScript 7 in the resolver adapter is separate post-v0.1 feature work.
  - Release notes ([release-notes/v0.1.0.md](release-notes/v0.1.0.md)), [COMPATIBILITY.md](COMPATIBILITY.md), [STATUS.md](STATUS.md) and [RELEASE_CHECK.md](RELEASE_CHECK.md) are aligned with the admitted Vite scope and the current candidate verification record.
- **21 December 2026 update:** advisories published after 22 November made `main` fail its own `security` gate. The [security update](plans/DEPENDENCY_REVIEW_20261221.md) must merge before the release: it replaces the vulnerable `serde_json` in the binary and moves the bundled demo to Vite 8.3.8. The 22 November record in [RELEASE_CHECK.md](RELEASE_CHECK.md) describes the older dependency set; record fresh results for the tagged commit. Vite 7.3.8, the patched Vite 7, is admitted as well (see [resolver support](RESOLVER_SUPPORT.md#vite-versions)).
- **22 December 2026 owner decisions:** keep the existing repository and its full history, and leave the institutional author e-mail in old commits. This replaces the 3 November decision to rewrite authorship; no history is rewritten. Pinned Gitleaks 8.30.1 over mirror clones with every ref, including pull request refs, found no leaks in 160 commits on 22 December with `main` at `3cc49ba`. Repeat it after this PR merges, right before the visibility change.
- **0.1.0 release PR:** the documents and site in the tagged commit describe the published release. They are accurate once the repository is public, private vulnerability reporting is enabled and the draft release is published, so do those together, in the order below. The PR does not tag, publish or change visibility.

## Earlier preparation record

The following dated audit is retained for history; its open-issue counts, versions and pending scans are **not** the current candidate verdict. Use the current section and final PR evidence above.

Prepared 26 October 2026 on `main` at `0d6bfaa`, whose Engineering quality run
[40252247684](https://github.com/straumandi/modulelens/actions/runs/40252247684)
succeeded. This record prepares publication. **It does not authorize it.** No
visibility, release, package or Pages change was made. Every step in
[the owner sequence](#owner-operated-sequence) waits for Andi's explicit decision.

## Readiness at a glance

| Area                     | State                                                                                                                                                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch issues #3–#12     | All closed through merged PRs (#27–#36)                                                                                                                                                                              |
| Required PR gate         | Ruleset "Protect main" active: PR required, `quality-gate` check required, review threads resolved, no deletion or force push                                                                                        |
| Secrets in history       | None found by pattern scan; full `gitleaks git` history scan **pending** (see below)                                                                                                                                 |
| Personal data in history | **Owner decision:** an institutional e-mail address is the author of 30 commits                                                                                                                                      |
| Release artifacts        | macOS arm64 archive audited; one path leak found and **fixed** in this PR; Linux x64 archive must be inspected from the release dry run                                                                              |
| Static site              | Recorded fixture only, `/modulelens/` base path, one origin and no API calls (tested). **Follow-up:** setup copy still says "early source preview" and "Rust stable"; fixing it needs reviewed site visual baselines |
| Private security intake  | **Blocked:** private-vulnerability-reporting API returns 404; no route verified. Launch blocker recorded in [SECURITY.md](../SECURITY.md)                                                                            |
| Pages capability         | **Unconfirmed:** no Pages site exists and the account plan is not visible to the API token; private-repository Pages needs a paid plan                                                                               |
| Package names            | No npm package or crate is planned for v0.1; GitHub release archives only                                                                                                                                            |

## Audit: repository history

Method: `git log --all -p` over all 62 commits on every fetched ref, searched for
GitHub/npm/Slack/OpenAI/AWS token formats, private-key headers, bearer and session
credentials (`Bearer <uuid>`, `#session=<uuid>`), password assignments, absolute
home paths (`/Users/<name>`, `/home/<name>`) and e-mail addresses.

- **Credentials:** none found.
- **Paths:** only synthetic test values (`/home/al`, `/home/alex`, `/home/user/project`
  in redaction and watch tests, `/Users/someone/project` in a link-check test).
- **Author identities:** 20 commits use the GitHub no-reply address, 9 are Dependabot,
  3 are an agent identity, and **30 commits use an institutional e-mail address**.
  Making the repository public publishes these addresses. Options: accept it, or
  rewrite authorship before the visibility change. A rewrite changes every later
  commit ID and the history behind merged PRs, so decide before publication, not after.
  Configure the no-reply address for future commits either way: the local git
  identity on the preparing machine still uses the institutional address, including
  for this PR's commit. RebuildLens and ResourceFitLens history show the same pattern.
- **Limitation:** CI's `gitleaks dir` scans the current tree, not history, and the
  pinned scanners are not installed on the machine that prepared this record. Before
  the visibility change run `gitleaks git --redact` (pinned 8.30.1) over the full
  history and attach the result here. A finding means rotating the secret, not only
  deleting it.

## Audit: release artifacts

`pnpm package` + `pnpm smoke:package` on macOS 27 arm64 (Node 22.21.0): 501 files,
8 smoke checks passed. The extracted archive was searched for the build checkout,
home directory, credentials and session tokens.

- **Found and fixed:** six pnpm shims under `share/modulelens/demo/node_modules/**/.bin`
  carried the build checkout path in `NODE_PATH` and `cmd-shim-target` lines. The
  adapter loads TypeScript and Vite as modules, so packaging now skips `.bin`, and
  `smoke:package` scans **every** shipped file (it previously scanned only the binary)
  for the checkout and home paths. Without the fix the new check fails on
  `postcss/node_modules/.bin/nanoid`; with it all checks pass.
- The archive contains the support documents, AGENTS.md and `docs/plans/*`. Whether
  internal plans belong in a user archive is an owner choice; it is not a privacy leak.
- Archives are not code-signed or notarized (macOS Gatekeeper may warn). Provenance is
  SHA256SUMS plus the CycloneDX inventory; artifact attestations are unavailable for
  private repositories.

## Release candidate versus published scope

The candidate's scope is the [compatibility matrix](COMPATIBILITY.md),
[resolver support](RESOLVER_SUPPORT.md) and [status](STATUS.md): TypeScript 5.9.3 and
Vite 7.3.7 / 7.3.8 / 8.3.5 / 8.3.6 / 8.3.8 fixtures; resolver runtimes Node 22.21.0, 24.22.1 or 26.3.0; macOS arm64
and Linux x64 (glibc 2.39+) archives; watch mode; saved-report round trip; both
themes. Out of scope and stated as such: build/SSR/Vitest/editor/custom-loader
resolution, Windows, Intel macOS, npm/crate distribution, hosted analysis. The
[release check record](RELEASE_CHECK.md) must get a new section for the tagged commit
with that commit's CI run URLs and both platforms' smoke results.

## Prepared materials

- **Release notes draft:** [release-notes/v0.1.0.md](release-notes/v0.1.0.md), derived
  from the `Unreleased` changelog. Move those notes under the version in the release PR.
- **Repository description (current, accurate):** "Explain why an import works in your
  editor but fails when you run it. Rust core, real resolver adapters, local browser UI."
- **Proposed topics:** `typescript`, `vite`, `nodejs`, `module-resolution`, `developer-tools`,
  `rust`, `cli`. Not applied; changing repository settings is the owner's action.
- **Package metadata:** `Cargo.toml` now names the repository; license MIT; version
  0.1.0 in `Cargo.toml` and `package.json`.
- **Screenshots:** `assets/inspector-preview.webp`, `inspector-light.webp`,
  `inspector-mobile.webp`, `site-preview.webp`, all from the recorded fixture.
- **Concise demo:** `bin/modulelens demo` opens the recorded example. The core concept
  in one line: the same `import '@/lib/money'` resolves for TypeScript and Vite but not
  for direct Node ESM, and ModuleLens shows each tool's own evidence for why.

## Owner-operated sequence

Each step needs Andi's explicit go-ahead. Stop at the first failure.

1. **Prerequisites (owner decisions of 3 November 2026).** (a) Security route: GitHub
   private vulnerability reporting, enabled and verified in step 6. (b) Author e-mail:
   kept as is, no rewrite (22 December 2026). (c) Site: GitHub Pages, published only after the repository is public
   (step 8).
2. **History scan.** Run `gitleaks git --redact` over the full history; rotate anything real.
3. **Release PR.** Follow [releasing](RELEASING.md#release-procedure-owner): set the
   version, move the changelog notes, add the release check record section, merge
   through the gate.
4. **Tag and dry run.** Tag `v0.1.0`, run _Release archives (manual)_ with `publish`
   unchecked. Download both artifacts and inspect contents, inventories, checksums and
   smoke logs; repeat the path/secret scan on the Linux archive.
5. **Draft release.** Run the workflow again with `publish` checked; review the draft's
   assets, checksums and notes.
6. **Visibility.** In repository settings, change visibility to public. Confirm the
   description and topics. Do not change visibility to work around a Pages limitation.
   Then enable private vulnerability reporting (Settings → Security) and send a test
   report from a second account; record receipt in SECURITY.md before announcing.
7. **Publish the release.** Publish the reviewed draft.
8. **Pages.** Select GitHub Actions as the Pages source and run _Publish project site
   (manual)_ with `publish_site=true` ([publishing](PUBLISHING.md)).
9. **Post-publication smoke.** From a clean machine or container and a signed-out
   browser: download both archives from the public release, verify `SHA256SUMS`, follow
   the README "From a release archive" steps (expect `explain` exit 1 with "The alias
   stops before the runtime."), open the Pages URL and check its links, assets under
   `/modulelens/`, both themes and a phone width. Attach the results to #13 and #15.

### Rollback

- Draft release: delete it.
- Published release with a defect: return it to draft or delete it, then publish a fixed
  patch version. Never replace assets under an existing version or move a published tag.
- Pages: disable Pages or re-run the workflow from the previous good commit.
- Visibility: switching back to private hides the repository but does not recall clones,
  forks, caches or search indexes. Treat anything published as public permanently,
  and rotate any secret that was exposed.
