# ModuleLens for Claude

Claude can answer "why does this import work in my editor but fail in Node?" by asking the TypeScript, Vite and Node of your own project.

This plugin is one skill, a text file with instructions. It teaches Claude how to check a project, how to explain one import or check many, and how to read the answers.

## Install the program first

The skill uses the ModuleLens program, which is not part of this plugin. Follow the [install steps](https://github.com/straumandi/modulelens#getting-started). It runs on macOS with Apple Silicon and Linux x64 (glibc 2.34 or newer). Windows is not supported yet. If the program is missing, Claude tells you so and points to the same steps.

## Use it

Open a project and ask, for example:

- "Why does @/lib/money fail in Node when my editor finds it?"
- "I moved some files. Check every import in src and list the broken ones."
- "Which TypeScript, Vite and Node versions does this project use, and does ModuleLens support them?"

If something does not work, see [help](https://github.com/straumandi/modulelens/blob/main/docs/COMPATIBILITY.md).

## What runs, and what it can see

The plugin itself starts nothing: it has no hooks, no server and no scripts. Claude runs the program as a normal command, so your permission settings apply.

Checking which tools a project has does not run project code. Explaining an import does: it loads the TypeScript and Vite configuration of the project, including plugins. It needs an option that says you trust the project, and the skill tells Claude not to use it for an unknown repository without asking you.

- **Reaches Claude:** import names, file paths, tool versions and the configuration entries that decided the result.
- **Reaches us:** nothing. The program has no telemetry and needs no account.

## More

If you want Claude to have these answers as tools, the program also contains a local MCP server: see the [guide to the tools](https://github.com/straumandi/modulelens/blob/main/docs/MCP.md).

[Privacy policy](https://github.com/straumandi/modulelens/blob/main/PRIVACY.md) · [Source code, MIT license](https://github.com/straumandi/modulelens) · [Report a problem](https://github.com/straumandi/modulelens/issues) · [Report a vulnerability](https://github.com/straumandi/modulelens/blob/main/SECURITY.md)
