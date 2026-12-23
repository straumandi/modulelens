# Resolver support and investigation matrix

Adapters use the installed native tools, relative to the selected importer. They
never evaluate the target module. Trusted TypeScript/Vite packages and executable
Vite configuration/plugins can execute code; this is not a sandbox.

| Context    | Tested versions                                     | Mode / native boundary                                                                                                                                    |
| ---------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript | 5.9.3, 6.0.3, 7.1.2                                 | import/require compiler resolution, nearest in-root tsconfig, or the project it references that includes the importer; extended configs must stay in root |
| Vite       | 7.3.7, 7.3.8, 8.3.5, 8.3.6, 8.3.8, 8.4.5            | client development ESM `client.pluginContainer.resolveId`; CJS/build/SSR/test-runner modes unavailable                                                    |
| Node       | 22.21.0, 22.24.0, 24.22.1, 24.24.0, 26.3.0, 26.15.1 | ESM `import.meta.resolve(specifier, importerURL)` with parent-resolution flag; CJS `createRequire(importer).resolve`                                      |

## Which versions run

- **Tested versions** run without a note.
- **Releases close to a tested version** run too. For TypeScript and Vite these are other patch
  releases of a tested minor version, for example Vite 8.4.6. For Node these are all other
  releases of Node 22 (from 22.16.0), 24 and 26. `doctor` shows them as `unverified`, and every
  answer has an `Unverified version` entry. Such releases rarely change resolution, but this says
  only that the tool ran, not that it was tested.
- **Everything else** (other minor versions of TypeScript and Vite, other major versions of Node,
  prereleases, missing tools) yields unsupported evidence before its implementation is loaded.

ModuleLens 0.1.1 treats Node like the other tools: only patch releases of a tested minor version run.

All adapters also require a Node runtime that passes the same gate, and discovery requires
such a TypeScript. To add a tested version, run the corpus and update the gate, documentation
and CI runtime pin together. The source/frontend toolchain's Node minimum is not a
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
Other patches of 7.3, 8.3 and 8.4 run with a note; other minor versions, such as 7.4.x, stay
rejected.

Before other patch releases were allowed to run (23 December 2026), the resolver matrix ran once
on macOS arm64 with some of them: TypeScript 5.9.2 and 6.0.2, Vite 7.3.6, 8.3.7 and 8.4.4, and
Node 24.22.0 and 26.3.1. All 11 tests passed in each of the five runs. These versions still get
the note, because no repeated check covers them.

Before other minor versions of Node were allowed to run (23 December 2026), the complete adapter
corpus ran once on macOS arm64 with the first allowed and a late release of each major version:
Node 22.16.0, 22.23.5, 24.0.0, 24.23.0, 26.0.0 and 26.14.0. All 45 tests passed in each of the six
runs. Minor versions of TypeScript and Vite stay rejected, because they can change the resolver
interfaces that the adapter calls.

## TypeScript 6 and 7, Vite 8.4 and current Node

Admitted on 23 December 2026. The corpus runs three times in every `pnpm check`:
TypeScript 5.9.3 with Vite 8.3.8, 6.0.3 with Vite 7.3.8, and 7.1.2 with Vite 8.4.5. Each run
asserts the versions that answered. All 39 tests passed on macOS arm64 with Node 22.21.0,
22.24.0, 24.22.1, 24.24.0, 26.3.0 and 26.15.1. Linux x64 evidence is CI on Node 24.22.1.

TypeScript 5 and 6 expose the JavaScript compiler API. TypeScript 7 is a native compiler, so
the adapter uses the project's own `typescript/sync` client: `parseConfigFile`,
`createModuleResolver().resolveModuleName` and `createSourceFile`. It starts the project's
compiler binary as a child in the worker's process group, so the same timeout and
cancellation apply. The client may not write files, external content mappers stay off, and
configuration outside the selected root is refused as before. TypeScript 7.0 only
has an `unstable` form of this API and stays unsupported.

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
