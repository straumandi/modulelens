# Resolver support and investigation matrix

Adapters use the installed native tools, relative to the selected importer. They
never evaluate the target module. Trusted TypeScript/Vite packages and executable
Vite configuration/plugins can execute code; this is not a sandbox.

| Context    | Exact admitted versions           | Mode / native boundary                                                                                                                                    |
| ---------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript | 5.9.3                             | import/require compiler resolution, nearest in-root tsconfig, or the project it references that includes the importer; extended configs must stay in root |
| Vite       | 7.3.7, 7.3.8, 8.3.5, 8.3.6, 8.3.8 | client development ESM `client.pluginContainer.resolveId`; CJS/build/SSR/test-runner modes unavailable                                                    |
| Node       | 22.21.0, 24.22.1, 26.3.0          | ESM `import.meta.resolve(specifier, importerURL)` with parent-resolution flag; CJS `createRequire(importer).resolve`                                      |

All adapters also require one of the admitted Node runtimes. Missing or unverified
tool versions yield unsupported evidence before loading their implementation.
Discovery requires supported TypeScript. These exact patch gates are deliberate;
new versions require running the corpus and updating the gate, documentation and
CI runtime pin together. The source/frontend toolchain's Node minimum is not a
claim that every such runtime is a verified resolver runtime.

The native corpus ran on **macOS arm64** with all three Node versions, installed
TypeScript 5.9.3/Vite 7.3.7, pnpm 11.25.0's symlinked virtual store and purpose-built
nested node_modules/workspace-link layouts. CI runs the same corpus on Linux x64 (`ubuntu-24.04`), pinned to Node 24.22.1; Node
22.21.0 and 26.3.0 are not yet observed on Linux. Native
Windows, Yarn PnP, additional npm/pnpm versions and other tool versions are not
established by these local runs. Flat/nested node_modules are controlled fixtures,
not a claim that all package managers/install configurations were tested.

## Choosing the TypeScript configuration

The nearest `tsconfig.json` above the importer is read first. If it does not include the
importer, its project references are searched breadth-first (at most 64 configurations) and
the first referenced project that includes the file is used, as the TypeScript language
service does. A `Project reference` evidence entry shows the path taken. References outside
the selected root are never read. If one was not read and no other project includes the
file, a solution configuration without files of its own fails instead of guessing; any other
configuration stays selected with an `Unchecked project reference` entry.

## Vite versions

Vite 8.3.5 was admitted on 3 November 2026 after the unchanged corpus (16 adapter and
matrix tests, including virtual/external IDs and plugin/config failures) passed with the
demo fixture on Vite 8.3.5: macOS arm64 on Node 22.21.0 and 26.3.0, and Linux x64 in CI on
Node 24.22.1. The adapter calls the same `client.pluginContainer.resolveId` API on both
majors. The recorded demo report (`packages/contracts/demo.json`) is still the earlier
Vite 7.3.7 recording and says so in its evidence; 7.3.7 stays admitted.

Vite 8.3.6 is admitted by the 15 November dependency review after running the
same real adapter corpus on macOS arm64 / Node 22.21.0. Linux x64 evidence for
this patch must come from this PR's fresh CI; the older 8.3.5 results do not prove it.
The recorded demo remains unchanged.

Vite 8.3.8 is admitted by the 21 December security update after the same corpus passed
with the demo fixture on 8.3.8: macOS arm64 on Node 22.21.0 and 26.3.0. Linux x64
evidence comes from that PR's CI. It contains the fix for GHSA-p4f5-76q4-ffq7.

Vite 7.3.8 carries the same fix for Vite 7. It was admitted on 22 December after the
unchanged corpus passed with the demo fixture temporarily on 7.3.8, on macOS arm64 with
Node 22.21.0 and 26.3.0. `tests/resolver-matrix-vite7.test.mjs` now repeats the resolver
matrix on 7.3.8 in every `pnpm check`, including Linux x64 CI.

Prefer 7.3.8 or 8.3.8. The older versions stay admitted because existing projects still
use them; admission is about verified resolver behavior, not a security recommendation.
Unverified versions, including 7.4.x, 8.3.7 and 8.4.x, stay rejected.

## Corpus and oracles

`pnpm test:adapters` runs the existing fixture and `tests/resolver-matrix.test.mjs`.
The corpus uses actual compiler/Vite/Node APIs, not protocol doubles. Conditional
package exports select declarations for TypeScript, browser for Vite, and native
import/require branches for Node. Blocked exports and missing dependencies remain
unresolved. Importer-local duplicate packages have distinct canonical package.json
identity/version evidence; a name alone never proves the same installed instance.
Workspace links use canonical package paths. Application entries throw if executed,
so successful resolution demonstrates that they were not loaded.

Native ESM file URLs receive a regular-file check: missing files and directories
are unresolved instead of presenting a native URL as a loadable file. URL encoding
preserves spaces, Unicode and `#` in importer/target paths. Vite virtual IDs are
labelled virtual, with the escaped native ID in evidence; external results are
labelled external. Neither is called an observed file load. Plugin/config failures
are adapter failures, not broken-import diagnoses. Vite resources close in finally.

Tests cover read-only config loading, importer traversal/symlink containment,
conditional/blocked exports, ESM existence, CJS, browser conditions, workspace links,
duplicates, virtual/external IDs, absent dependencies, unsupported tools, config/
plugin failures, special paths and discovery bounds. Lifecycle failure/hang/
flood/cancellation coverage lives in the API, trust, CLI and browser suites.
Existing API trust/auth and redaction tests remain required.

## Discovery boundary

Recognized literal forms: import/export declarations, `import = require`, literal
`import()`/`require()` calls (including no-substitution templates), and TypeScript
import types. Computed calls and unsupported `require.*`/`import.*` call forms are
reported as skipped with path/line/reason, without copying the source expression.
Syntax diagnostics and oversized source files also produce notices. This is
syntactic discovery: a locally shadowed `require` is not semantically verified.

Discovery skips symlinks, dot directories, dependencies, declaration files,
configuration files and named generated/build directories. It reads at most 500
source files (256 KiB each), 10000 entries, depth 10 and 1000 literal imports.
Any budget exhaustion marks `limited`; skipped notices retain at most 64 details
and a total count. The inspector displays both. Use a direct CLI query for an
import omitted by the scan. These bounds do not sandbox concurrent hostile file
changes in a project the operator has trusted.

## Real source investigations beyond the demo

[Sanitized reports](evidence/resolver-matrix/investigations.json) record resolution
from three actual Lens source projects, separately from synthetic fixtures. Source
and compiler trace are excluded; tool versions, importer, configuration, native
responses and canonical package evidence remain. These are three related React/
Vite projects, not independent ecosystem/platform coverage.

Reproduce after installing their pinned dependencies and building this CLI:

```sh
node scripts/investigate-resolvers.mjs --trust . ../rebuildlens-issue9 ../resourcefitlens-issue15
```

Supply the corresponding source roots in that order if directories differ. Review
those projects' configs before passing `--trust`. The command performs resolution
only and overwrites only this repository's investigation artifact. Native tool
responses are the oracle; disagreement is interpreted with scope, not guessed
loader/alias causes. The reports retain any direct Node extension gap honestly.

References: [Node ESM](https://nodejs.org/api/esm.html),
[TypeScript resolution](https://www.typescriptlang.org/docs/handbook/modules/reference.html),
[Vite environment instances](https://vite.dev/guide/api-environment-instances).
