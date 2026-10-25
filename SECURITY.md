# Security policy

ModuleLens runs on your machine. It starts your project's installed TypeScript and Vite through Node, and it serves an authenticated local inspector on `127.0.0.1`. The [threat model](docs/engineering/THREAT_MODEL.md) describes the trust boundaries.

## Reporting a vulnerability

Report privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue, pull request or discussion with vulnerability details.

If that button is not available, open an issue titled "Security contact request" with **no details**. The maintainer will reply with a private channel.

Please include the ModuleLens version (`modulelens --version`), platform, Node version, the steps or a minimal project that reproduces the problem, and the impact you observed. Remove secrets, private source and personal paths first.

This is an independent project maintained on a best-effort basis. You can expect an acknowledgement within 7 days. Fixes are released as soon as a correct change is ready, and reporters are credited unless they prefer otherwise.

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
