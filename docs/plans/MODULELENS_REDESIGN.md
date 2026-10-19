# ModuleLens design refresh

Owner request: give ModuleLens the same design care as RebuildLens and ResourceFitLens. Scope: the import inspector, project site, original vector identity/favicon and repository presentation. Preserve the chosen nongreen light cobalt/dark violet direction, existing evidence and trust boundaries, full creator credit and vivid red heart.

## Direction and implementation

A focused resolution workspace with three clear stages: choose an import, compare actual resolver observations, inspect the evidence. Quiet pane surfaces, stronger type hierarchy, contextual result cards, a focused explanation and well-contained traces make the investigation easier to follow. The site presents one recorded import branching into three independent resolver contexts, with a short source-checkout path and explicit support limits.

Keep React/TypeScript, Vite, the current Radix primitives and TanStack Query. Shared context display metadata belongs in a small UI module used by the site and inspector. Replace the styles with focused tokens/component rules; keep site styles separate. Use an original split-prism M mark as a small SVG. No dependencies, backend, resolver, fixture or contract changes are needed.

## Acceptance

- Cohesive app, project site, original SVG mark, built favicon, README banner and actual browser previews.
- Keep the import/scope/result/evidence workflow quick and preserve every observation, version, status, path, finding and next-step boundary.
- Keep trust, busy/error/cancelled states, live versus recorded labels, privacy-aware export defaults and no automatic fixes.
- A declaration/runtime target difference is not automatically a defect; missing or unsupported observations remain explicit.
- Readable phone/tablet/desktop layouts in both themes, no page overflow, bounded code, 12px text floor, visible keyboard focus, tabs, source search and reduced motion.
- Keep the creator credit, GitHub link and saturated red heart intact.
- Verify the existing journeys and a screen/theme/app-site matrix with axe. Review actual captures and run formatting, lint, types and production builds. Full live Rust/tool/API checks run in current-head CI.
- Update draft PR #26; do not merge, publish Pages or change repository visibility.

## Risks

Long specifiers/paths and real diagnostics must wrap or scroll inside their own regions. The embedded inspector must remain usable at its actual display size. Source and full trace stay excluded from exports by default. New visual claims must come from the recorded fixture, not an approximation of a resolver or an invented live scan.

Validation and remaining limits are recorded in the PR. The work does not broaden supported resolver versions or establish cross-platform coverage.

## Verification record

- Passed locally: TypeScript checking, type-aware Oxlint with warnings denied, changed-file Oxfmt, and production builds for both frontends (including hashed SVG favicon assets).
- Passed browser journeys: recorded context comparison, expected declaration/runtime pairing, literal-import search, privacy-aware JSON export, evidence, keyboard tabs, mobile overflow, system theme with blocked storage, heading/text baseline, creator attribution and reduced motion. Clipboard denial now has an explicit regression check.
- The design matrix checks app and site at 360px, 768px and 1280px in both themes: axe WCAG A/AA rules, 12px text floor, no page overflow, loaded logo, selected resolver state, bounded diagnostics that scroll with the keyboard, and focus transfer to evidence. Wide 1536px captures additionally show the three-pane workspace. Screenshots were inspected, including phone layout, both themes, the site and original SVG banner.
- Local browser runs use the available Chromium executable through the existing opt-in MODULELENS_BROWSER setting, with each test in a separate invocation because that environment uses Chromium's single-process fallback. CI uses the normal Playwright browser and complete suite with zero retries.
- Local full baseline, Rust/live-project integration and security checks are blocked by this frontend checkout's missing Rust/security toolchain. The draft PR's actual-head CI runs the complete repository baseline, real adapters/API/live browser journey, security checks and quality gate. Do not treat local frontend checks as evidence of the resolver engine or claim broader platform coverage.

No dependency, resolver, backend, contract, fixture, workflow or engineering-policy changes are included. Privacy, project trust and publication choices remain as described above. Current-head CI status is recorded on the PR.
