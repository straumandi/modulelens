# Watch mode (#9)

Acceptance: a CLI/UI enable/disable control for a trusted project with a documented observed
set; conservative invalidation of discovery and resolution on source, tsconfig, Vite config,
package export and lockfile/install changes; debounced bursts without an unbounded resolver
storm; results bound to a project generation and visibly stale while recomputing; creation,
deletion, rename, symlink, failure and shutdown handled; no execution outside the trust gate.

Approach: `crates/modulelens/src/watch.rs` polls a bounded snapshot (≤ 20 000 entries, depth 16) once a second instead of using OS notifications (`notify`/FSEvents/inotify). Polling has
identical semantics on macOS and Linux, cannot exhaust inotify watch limits on large trees,
has no event-overflow or rename-pairing edge cases, adds no dependency, and its cost is
measured below. Fingerprints are size, mtime, inode and, for configuration files up to 1 MiB,
a content digest, so same-size config edits within the timestamp granularity are seen.
Symlinks are recorded by target and never followed. A change settles once two snapshots
300 ms apart agree (at most 3 s), then advances one generation. Invalidation is conservative:
every generation re-scans imports and re-runs the selected analysis, because creating or
deleting any file can change how an unrelated specifier resolves. Only one analysis (the
selected one) and one scan run per generation; the existing two-worker limit and request
supersession bound the rest. Generations are stamped server-side on `ImportList` and
completed `AnalysisTask`s. Enabling always advances the generation (changes while off were
not observed). Disable and session shutdown cancel and await the single polling task.

Risks: a deliberately continuous writer refreshes every 3 s. Hidden files, `node_modules`
contents beyond install markers, build/generated trees and workspace packages outside the
project folder are not observed (documented in COMPATIBILITY.md). Linux x64 is covered by CI,
not run locally. Windows is unsupported.

Verification commands: `cargo test`; `node --test tests/watch.test.mjs` (real CLI server,
installed TypeScript/Node resolvers, temporary project: tsconfig + source burst → one
generation, workspace package exports, rename, deletion, ignored trees, disable/enable,
untrusted/malformed requests, deleted root, SIGINT shutdown); Playwright `watch mode` journey
in both themes (stale → live, renamed selected import, keyboard toggle, axe); `pnpm check`;
`pnpm check:ui`.

Benchmark (`cargo test --release benchmark_observe -- --ignored --nocapture`, Apple M3 Max,
APFS): 5 103 observed entries plus a 2 000-file `node_modules` package that is skipped,
10.9 ms per snapshot. At one snapshot per second that is about 1 % of one core while idle; a
settled change costs two to ten extra snapshots, one bounded import scan and one analysis.
Observed write-to-generation latency in the integration test is 1.0–1.6 s.
