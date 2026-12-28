# MCP server for coding agents

`modulelens mcp` lets a coding agent ask where an import resolves, over the [Model Context Protocol](https://modelcontextprotocol.io) on stdin and stdout. The agent's client starts it; there is no account, network port or background process. It is available since version 0.1.1.

## Set up

Register the server, from the project folder. It needs Node 22 or newer; `npx` downloads the program at the first start:

```sh
claude mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust    # Claude Code
codex mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust     # Codex
```

**`--trust` is your decision, not the agent's.** It lets the agent run this project's TypeScript and Vite configuration, which are programs and can do anything you can do. Use it only for a project whose code you already run. Without `--trust` the agent can only check the installed tools and read saved reports, and no tool call can change that.

Clients that use a JSON file, such as a shared `.mcp.json` for Claude Code, take the same command. Leave `--trust` out of files that you commit, so that everyone decides for themselves:

```json
{
  "mcpServers": {
    "modulelens": {
      "command": "npx",
      "args": ["-y", "@straumandi/modulelens", "mcp"]
    }
  }
}
```

If `modulelens` is a dev dependency of the project, `npx` starts that version. If you installed the program in another way, write `modulelens` in place of `npx -y @straumandi/modulelens`. If the project allows only another package manager (`devEngines`), npm refuses to run there; use `pnpm dlx @straumandi/modulelens` or `yarn dlx -q @straumandi/modulelens` instead.

The project is, in this order: the folder in `--project`, the project that Claude Code names in `CLAUDE_PROJECT_DIR`, the folder that is open in the client if the client answers that question, or the folder in which the client starts the server. In a monorepo, add `--project /path/to/package` to select the package with the failing import.

With `--trust` the server never asks which folder is open: you trusted one project, not each one you open later. VS Code starts a server that you installed for all projects in your home folder, so register a trusted server in `.vscode/mcp.json` of the project instead.

### Cursor, VS Code, Gemini CLI and Antigravity

- Cursor: [install the server](https://cursor.com/install-mcp?name=modulelens&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzdHJhdW1hbmRpL21vZHVsZWxlbnMiLCJtY3AiXX0%3D) for all projects.
- VS Code: [install the server](https://vscode.dev/redirect/mcp/install?name=modulelens&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40straumandi%2Fmodulelens%22%2C%22mcp%22%5D%7D) for all projects.
- Gemini CLI: `gemini extensions install https://github.com/straumandi/modulelens`. The extension also contains the skill.
- Google Antigravity: `agy plugin install https://github.com/straumandi/modulelens`. The plugin also contains the skill. It needs a version newer than 0.2.3; older ones do not find the open project there.

The others need version 0.2.3 or newer of the program, because these editors can start a server outside the project. VS Code, Gemini CLI and Antigravity's command line were tested; the Cursor button was not tested in the Cursor editor itself, only the same server in Cursor's command-line agent.

### Claude Code plugin

The plugin registers this server and adds the [ModuleLens skill](https://github.com/straumandi/modulelens/blob/main/skills/modulelens/SKILL.md) in one step. It gets the program from npm, in exactly the version of the plugin, so you only need Node 22 or newer with npm. The first start needs the internet. Files in the project, such as `.npmrc` or `node_modules`, cannot change which program starts.

```sh
claude plugin marketplace add straumandi/modulelens
claude plugin install modulelens@modulelens
```

The server gets the folder of the open Claude Code project in `CLAUDE_PROJECT_DIR`. If you registered the server before with `claude mcp add`, remove that entry with `claude mcp remove modulelens`, unless it uses `--trust`; otherwise Claude Code may offer the same tools twice.

The plugin never passes `--trust`. To let the agent resolve imports in one project, register the server yourself in that project's folder:

```sh
claude mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust
```

Claude Code stores this for you and this folder only. Both servers then run in that project, and only yours offers the tools that need `--trust`.

## Tools

| Tool             | Needs `--trust` | Input                                                                              | Answer                                                                                                                                         |
| ---------------- | --------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `check_project`  | no              | none                                                                               | Whether TypeScript, Vite and Node are installed and supported, and whether the server may run them                                             |
| `read_report`    | no              | `path` of a report inside the project                                              | The recorded answer of `modulelens explain --output`                                                                                           |
| `list_imports`   | yes             | `path`, `contains`, `limit` (default 50, at most 200)                              | Literal imports with file and line, the number left out, and what was not analyzed                                                             |
| `check_imports`  | yes             | `path` of a file or folder, `contexts` (optional), `mode` (optional)               | The imports that a resolver can't find, with file and line, and the number that could not be checked, with the reason                          |
| `explain_import` | yes             | `file`, `import`, `contexts` (optional), `mode` (`esm`/`cjs`), `detail` (optional) | Where TypeScript, Vite and Node resolve the import, the evidence that matters, the rule that explains a disagreement and a suggested next step |

Use `check_imports` after moving or renaming files. It asks about all literal imports in one call and starts each tool once. It lists problems only: at most 50, the rest are counted. Two things to know:

- For code that only runs in the browser, leave `node` out of `contexts`. Node can't resolve most extensionless imports or aliases, and does not have to.
- `notChecked` means unknown, not fine. Vite, for example, is not asked about `require()`. One check covers at most 500 files and 1,000 imports and stops asking after 15 seconds; `incomplete` and `gaps` say so. Choose a smaller folder then.

Answers are structured and come with a JSON Schema. Long texts and lists are shortened, and the answer says how much was left out. Compiler traces are never included; use `modulelens explain --include-trace` for those.

`explain_import` shows evidence only where it explains something: for a resolver that found no target or gave no answer, the path mapping of a broken alias, and every note that limits the answer, such as an unverified tool version. Stack frames inside Node are left out. `evidenceOmitted` counts the other entries; `detail: true` shows them, except compiler traces.

## What it cannot do

- It never loads or runs the imported module, so a resolved import can still fail when it runs.
- It changes no file and installs nothing. The project's own configuration can, as in any build; that is why `--trust` exists.
- Paths and links that lead outside the project folder are refused.
- Source text is not returned. File names, import texts, tool versions and the resolvers' messages do reach the agent and therefore its model provider. Known secret values and your home folder are replaced first; see the [threat model](engineering/THREAT_MODEL.md).

At most two resolver processes run at once. Each stops after 25 seconds, when the client cancels the call, or when the client disconnects.

Protocol revisions: 2026-07-28 and the earlier ones that start with `initialize`. Tests: `tests/mcp.test.mjs`.
