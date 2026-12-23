# MCP server for agents

Acceptance: a coding agent can answer "where does this import go, and why does it fail in Node?" with one call; an agent can never start project code unless a person registered the server for that; cancelled calls leave no process behind.

Approach: `mcp.rs` exposes the existing worker operations and report reader through the official Rust SDK, [`rmcp`](https://github.com/modelcontextprotocol/rust-sdk), and reduces reports to a short answer.

Decisions:

- `rmcp` instead of a hand-written JSON-RPC loop: it covers the 2026-07-28 revision and older clients, and it is the protocol project's own SDK. Only `macros`, `server` and `transport-io` are enabled, so no HTTP or auth code is included. The lockfile holds 3.16.0, because 3.17.0 was one day old.
- Trust comes only from the command line. Without it, the tools that run project code do not exist, instead of failing when called, so that no wording in a repository can lead an agent to a tool that asks for trust.
- `list_imports` and `explain_import` do not claim `readOnlyHint`. ModuleLens changes nothing, but the configuration it loads is a program.
- No MCP roots or sampling. The current revision deprecates them; the project folder comes from the command line.

Risks: the client's model sees file names and resolver messages. A changed `rmcp` major version needs the protocol tests to pass on both revisions.

Not included: checking all imports of a project in one call. Each check starts a Node process today, so that needs a batch operation in the worker.

Verification: `cargo test`, `tests/mcp.test.mjs` (real binary and resolvers, both revisions, answers checked against their schemas, trust, refused paths, redaction, cancellation and disconnect), and the packaged binary in `pnpm smoke:package`.
