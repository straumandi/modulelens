# Dependency PR review - 23 December 2026

Combines and verifies the open Dependabot PRs #72 (GitHub Actions) and #73 (npm) on `main`.

Main changes: Vite 8.4 for the inspector and site build, Playwright 1.66.1, Oxlint 1.98.0, Oxfmt 0.83.0, Tailwind 4.3.5, Lucide 1.94.0, React Query 5.108.9 and Radix patch releases.

## Acceptance and risk

- Update the exact reviewed tool pins in `.engineering/policy.json` (`oxlint` 1.98.0, `oxlint-tsgolint` 7.1.2000, `oxfmt` 0.83.0). Shared-file hashes, lint rules and required checks are unchanged.
- Move the pinned visual-test image to the official Playwright `v1.66.1-noble` image, because the browser in the image must match `@playwright/test`. The digest was read from Microsoft's registry.
- Keep `fixtures/demo` on Vite 8.3.8. #73 proposed 8.4.4 there, which the resolver does not admit yet; admitting it needs the resolver corpus, not a version bump.
- Keep TypeScript 5.9.3 in the project and demo. #47 proposed TypeScript 7, whose API differs; that needs an adapter change.
- `apps/site/src/site.css` differs only in whitespace inside one `calc()`, from the new formatter.

## Verification (macOS arm64, Node 22.21.0, pnpm 11.25.0, Rust 1.99.1)

- Passed: `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm check:ui` (32/32 journeys), `pnpm package`, `pnpm smoke:package` (8/8), `pnpm test:packaged-ui` (3/3).
- Passed: `pnpm test:visual`, 17/17 against the existing baselines, so no screenshot changed.
- Pending in CI: Linux x64 `check`, visual comparison, `security` scanners and `quality-gate`.
- The workflow action pins were compared with the tags of their official repositories.
