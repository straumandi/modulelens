# Public-release and project-site publication checklist (#13)

Acceptance: audit history and release artifacts for credentials, private source,
personal paths and sensitive evidence; verify the candidate against scope,
compatibility, package contents, install evidence and required checks; verify the
site (recorded examples, base paths, links, mobile, accurate copy); prepare
description/topics, release notes, metadata, screenshots and demo; record the exact
owner-operated publication sequence and rollback; leave publication pending.

Approach: a pattern scan of the full history and the extracted macOS archive, the
existing package smoke and visual baselines, a new site journey that proves one origin
and no API calls, and a single record (docs/RELEASE_READINESS.md) that links the
existing compatibility, release check, releasing and publishing documents instead of
repeating them. Defects found during the audit are fixed in the same PR with a check
that would have caught them.

Found: pnpm `.bin` shims in the bundled demo embedded the build checkout path. Fixed
in packaging; `smoke:package` now scans every shipped file and fails without the fix.
The site still describes an "early source preview" with unpinned tools; correcting it
needs refreshed site visual baselines and is left as a follow-up.

Owner decisions and gates (not done here): private security intake, the institutional
author e-mail in 30 commits, a full `gitleaks git` history scan with the pinned scanner,
Linux archive inspection from the release dry run, Pages plan/audience, topics, and
every publication step. This PR refs #13; it cannot close it, because closure needs
the owner's publication decision.

Verification: pnpm check, pnpm check:ui, pnpm test:visual, pnpm package,
pnpm smoke:package (including the negative run without the fix).
