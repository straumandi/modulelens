# Release PR review

The packager split Rust remap flags at spaces in checkout/home paths, so packaging failed in common filesystem locations. Use Cargo encoded flags, preserving caller flags, and compile a real tiny crate in a Unicode path with spaces as a regression. The smoke test compared filenames only when claiming the installation stayed unchanged; compare file-content hashes too, with a regression that rewrites an existing file. Verify the baseline, browser journeys, package and extracted-archive smoke before pushing.

Verified: pnpm check passed (13 Rust, 29 contract, 8 real resolver tests and the API integration, plus both new package regressions); pnpm check:ui passed 14/14. Packaging and all six extracted-archive smoke checks passed on macOS arm64, including a separate run with Node 22.21.0. Linux packaging and security must pass the pushed CI revision.
