# ModuleLens for coding agents

Your agent can answer "why does this import work in my editor or in Vite, but fail in Node?" from the project's own tools instead of guessing.

- **Tools (MCP server `modulelens`)**: `check_project` says whether TypeScript, Vite and Node are installed and supported. `read_report` reads a saved ModuleLens report.
- **Skill `modulelens`**: which command answers which question, how to read the result, and what it does not prove.

## Install in Claude Code

```text
/plugin install modulelens --marketplace straumandi/modulelens
```

## Use it

Ask, for example: "Why does `@/utils` fail in Node?" To answer that, the tools have to load your TypeScript and Vite configuration, which can execute code. This plugin never allows that by itself. You can allow it for one project; run this in its folder:

```sh
claude mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust
```

It adds the tools `list_imports`, `check_imports` and `explain_import` there.

You need Node.js 22 or newer with npm, on macOS with Apple Silicon or Linux x64 (glibc 2.34 or newer). Windows is not supported yet.

## What runs, and what it can see

The plugin has no hooks and needs no account. At the start of a session, your agent runs `npx` with the npm package [`@straumandi/modulelens`](https://www.npmjs.com/package/@straumandi/modulelens), in exactly the version of this plugin. The first start downloads it from the npm registry. The package has no install scripts, and files in your project cannot change which program starts. The server runs on your computer, talks to the agent over stdin and stdout, and stops with the session.

- **Reads:** the installed versions of TypeScript, Vite and Node, and report files inside the open project. Links that lead outside are refused.
- **Starts:** your Node program, to check these versions. It does not load your configuration or your code.
- **Never:** changes a file, installs something in your project, or opens a network connection.
- **Reaches your agent, and so its model provider:** tool versions, and the file names, import texts and messages in a report you ask it to read. Known secret values and your home folder are replaced first.

There is no telemetry. The skill can suggest `modulelens explain`, `check` or `scan` in the shell. They need `--trust`, and the skill tells the agent to use it only in projects you trust.

## More

[Guide to the tools](https://github.com/straumandi/modulelens/blob/main/docs/MCP.md) · [Source code, MIT license](https://github.com/straumandi/modulelens) · [Report a problem](https://github.com/straumandi/modulelens/issues) · [Report a vulnerability](https://github.com/straumandi/modulelens/blob/main/SECURITY.md)
