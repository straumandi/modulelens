# Security policy

ModuleLens runs on your machine. It starts your project's installed TypeScript and Vite through Node, and it serves an authenticated local inspector on `127.0.0.1`. The [threat model](docs/engineering/THREAT_MODEL.md) describes the trust boundaries.

## Reporting a vulnerability

Private security intake is **not yet verified**. On 25 October 2026, the owner's
private-vulnerability-reporting API check returned HTTP404 for this private
repository. The GitHub advisory form must not be treated as an available route.
Public launch is blocked until the owner establishes a private channel and verifies
receipt from a separate account.

**Decided route (owner, 3 November 2026):** GitHub private vulnerability reporting.
GitHub offers it only for public repositories, so it is enabled right after the
visibility change and verified from a second account before the release is announced.
Until that check passes, no route is verified.

Do not post vulnerability details in issues, pull requests or discussions. Existing
collaborators may use an already established private channel; this policy does not
invent a contact address. A non-sensitive contact request alone can be filed through
the support workflow, without logs, reproduction details or exploit information.

Please include the ModuleLens version (`modulelens --version`), platform, Node version, the steps or a minimal project that reproduces the problem, and the impact you observed. Remove secrets, private source and personal paths first.

This is an independent project maintained on a best-effort basis. No acknowledgement or fix deadline is promised before a reporting route is established. Reporter credit is agreed privately.

## Supported versions

Only the latest released version receives security fixes. Pre-release source previews are not supported.

## In scope

- Access to the local API from another origin, site or host; session credential leaks; bypassing the trust gate
- ModuleLens itself executing or loading a project's **application** modules (resolution must not run the target)
- Reading or writing files outside the selected project through ModuleLens
- Secrets, home paths or source leaking into terminal output, reports or exports against the documented defaults
- Release archives that differ from their published checksums or inventory

## By design (not vulnerabilities)

- After you trust a project, its installed TypeScript, Vite configuration and plugins run with your user's permissions. Only trust projects you would build yourself.
- Worker processes isolate failures and support cancellation. They are not a security sandbox.
- A report you choose to export contains the paths and diagnostics shown in its preview.
