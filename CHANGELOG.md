# Changelog

All notable changes to ModuleLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- Assets are located relative to the installed binary instead of the build machine.
- Read-only projects load their Vite configuration with Vite's native loader and record that as evidence.
