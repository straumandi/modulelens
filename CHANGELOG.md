# Changelog

All notable changes to ModuleLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- `explain --output` saves a versioned report atomically and never overwrites without `--force`; `--include-source` and `--include-trace` opt in to private detail.
- `modulelens report` reopens a saved report offline, validated against the contract and labelled as saved evidence. The inspector's **Open report** does the same in the browser.
- `modulelens doctor` reports TypeScript, Vite and Node availability for a project without running project code.
- Actionable exit-2 diagnostics for unknown, empty or duplicate contexts, contradictory `--mode`, and missing projects or importers, checked before any tool runs. Missing tools and Node older than 22.16 explain how to fix them.
- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- Assets are located relative to the installed binary instead of the build machine.
- Read-only projects load their Vite configuration with Vite's native loader and record that as evidence.
