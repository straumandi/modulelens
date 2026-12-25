# ModuleLens

An import works in your editor but fails when you run it. Find out why.

ModuleLens asks your project's own TypeScript, Vite and Node where an import goes, compares the answers and explains the difference. It works on your computer, without an account, and changes no files in your project.

## Try it

```sh
npx @straumandi/modulelens demo
```

`pnpm dlx`, `yarn dlx` and `bunx` work too. The demo opens a small example project in your browser.

## Use it in your project

```sh
npm install --save-dev @straumandi/modulelens

npx modulelens check src --trust     # which imports can't be found?
npx modulelens explain --file src/server.ts --import '@/lib/money' --trust
npx modulelens open .                # the same in the browser
```

`--trust` lets ModuleLens run your TypeScript and Vite configuration, which are programs. Use it only for projects whose code you already run.

## Use it with a coding agent

```sh
claude mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust
codex mcp add modulelens -- npx -y @straumandi/modulelens mcp --trust
```

Then ask, for example, "Why does this import fail in Node?". Without `--trust`, the agent can only check the installed tools and read saved reports.

## Requirements

- macOS on Apple Silicon, or Linux x64 with glibc 2.34 or newer (not Alpine). Before glibc 2.39, for example on Debian 12, Linux prints a harmless "weak version" warning.
- Node.js 22 (from 22.16), 24 or 26

The program itself is in a separate package for each system. Your package manager installs only the matching one. There are no install scripts. Don't leave out optional dependencies, for example with `--omit=optional`.

[Documentation](https://github.com/straumandi/modulelens#readme) · [MCP guide](https://github.com/straumandi/modulelens/blob/main/docs/MCP.md) · [Changes](https://github.com/straumandi/modulelens/blob/main/CHANGELOG.md) · [Report a problem](https://github.com/straumandi/modulelens/issues)
