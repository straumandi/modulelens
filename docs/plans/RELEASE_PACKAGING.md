# Release packaging

Issue #6. Branch `feat/release-packaging` from `main`.

## Acceptance criteria

- The binary locates the UI, adapter and demo relative to its installed path (`share/modulelens`) or a source checkout, never `CARGO_MANIFEST_DIR`; unit tests cover installed, checkout and missing layouts with spaces and non-ASCII paths.
- `pnpm package` builds a locked release archive per required platform with UI, adapter, demo project and its lockfile-installed tools, a CycloneDX inventory and SHA256 checksums. Build-machine paths are remapped out of the binary.
- `pnpm smoke:package` verifies the checksum first, then runs the packaged CLI, real workflow and UI from an unrelated directory with only Node on `PATH`, including a read-only installation and uninstall.
- CI builds and smoke-tests the Linux x64 archive on every PR inside the gated `check` job. An owner-triggered workflow builds both platforms and can create only a draft release from a tag.
- RELEASING.md documents the tooling comparison, prerequisites, npm launcher approach, name availability, procedure and rollback.

## Finding fixed

Vite's default config loader writes a bundled config into the project. In a read-only installation the demo's Vite context failed with EACCES. The adapter now retries with Vite's native loader for EACCES/EPERM/EROFS and records a "Configuration loader" evidence entry; an adapter test covers a read-only project.

## Not done here (owner actions)

Reserving npm/crates.io names, running the release workflow, publishing a release, and npm launcher packages. macOS arm64 evidence is local plus the manual release workflow; PR CI covers Linux x64 only, because macOS runner minutes on a private repository are a cost decision.
