# Trust PR review

The unauthenticated-project session bootstrap read package.json synchronously with no byte bound before trust was granted. Read only regular files asynchronously with a 64 KiB budget and fall back to the directory name for oversized/non-file inputs. Verify a large manifest and /dev/zero symlink through the real API, then run the baseline and browser suites before pushing.

Verified: pnpm check passed (24 Rust tests, 29 contract tests, 8 adapter tests and 8 API/trust integrations); pnpm check:ui passed 14/14; pnpm audit --audit-level high passed. Full security validation remains in GitHub CI because the pinned scanner binaries are unavailable locally.
