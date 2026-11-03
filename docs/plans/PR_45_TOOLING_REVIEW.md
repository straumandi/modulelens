# PR #45: oxlint compatibility review

The dependency update left the exact-version policy on 1.88.0, so baseline checks stop before exercising the new tool. Keep exact pin enforcement and all shared configuration hashes; update only this tool's expected version to 1.89.0.

Acceptance: frozen installation, policy checks, existing rule/configuration coverage and the full baseline must pass with the new version. Do not suppress new findings or rewrite visual baselines. Rust/adapter behavior is unchanged. Browser and, where applicable, real Docker checks remain required CI gates.

Verification: `pnpm install --frozen-lockfile` and `pnpm check` passed, including the new exact pin, unchanged lint/format configuration, type checking, Rust format/Clippy/tests/build, contract checks, production builds and real adapter/API integrations. Required GitHub security, browser and applicable engine checks must pass on the pushed revision. Tool pins are coordinated suite metadata: review sibling pin alignment when integrating the independent dependency PRs.

Local Chromium browser run: 30 passed, one failed (search keyboard focus after export). The same journey passed on unchanged main, and runtime code is identical between this dependency PR and its base. The test sent the next shortcut before asynchronous dialog focus restoration completed. Add an explicit focus-restoration assertion before the shortcut; retain every existing assertion.

After adding the focus-restoration boundary assertion, the full `pnpm check:ui` passed all 31 journeys. The initial failure remains recorded above.
