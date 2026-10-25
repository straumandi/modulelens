# ModuleLens engineering profile

The analysis engine consumes validated observations from actual installed resolver APIs. Project execution, worker supervision, API trust/auth, and filesystem containment are separate responsibilities. Keep the two-theme investigation flow and locally inspectable evidence.

Highest-risk surfaces: project tooling execution and target-module non-execution; importer/mode accuracy; alias/runtime classification; package identity; deadlines/output limits; cancelled work and authenticated loopback access. Tests must include actual installed tooling and assertions that resolution does not load the application target. Document the exact supported version matrix.

Outstanding follow-ups: component responsibility size; current CI results and platform coverage. Resolver outcomes, findings and analysis states are Rust enums generated into TypeScript unions; every browser boundary validates against the generated contract (see docs/plans/GENERATED_CONTRACTS.md). Saved reports are reopened only through the contract: Rust `report_file::read` (version, strict fields, `Report::check_bounds`) and browser `parseReport`. Reopening never runs the worker.

Trust boundaries, redaction and residual risks: [THREAT_MODEL.md](THREAT_MODEL.md). New endpoints, inputs and exports update it with their tests.
