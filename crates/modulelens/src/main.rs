// First, so that its macros apply to every module.
#[macro_use]
mod output;
mod api;
mod assets;
mod check;
mod folder;
mod mcp;
mod model;
mod privacy;
mod report_file;
mod server;
mod watch;
mod worker;
use anyhow::{Context, Result, bail, ensure};
use clap::{Parser, Subcommand};
use privacy::terminal_safe;
use serde_json::json;
use std::{
    io::IsTerminal,
    path::{Path, PathBuf},
};

#[derive(Parser)]
#[command(
    name = "modulelens",
    version,
    about = "Follow an import. Find the disagreement.",
    long_about = "Compare real TypeScript, Vite client, and Node resolver outcomes.\nLocal by default. No source uploads. No automatic configuration changes.",
    after_help = "START HERE\n  modulelens demo\n  modulelens doctor .\n  modulelens open .\n  modulelens open . --trust --watch\n  modulelens explain --file src/server.ts --import '@/lib/money' --trust --output report.json\n  modulelens report report.json\n\nProject tools and Vite configuration can execute code. Use --trust only for projects you trust.\nRequires Node.js 22.16 or later on PATH to run the installed resolvers.\n\nEXIT CODES\n  0  completed without an actionable warning\n  1  a supported rule found a warning\n  2  invalid input, incomplete tool availability, or operational failure"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}
#[derive(Subcommand)]
enum Commands {
    /// Open the local inspector for a project
    Open {
        /// Project folder that contains package.json
        #[arg(default_value = ".")]
        project: PathBuf,
        /// Allow running the project's TypeScript and Vite configuration, which can execute code.
        /// Without it, the inspector asks first
        #[arg(long)]
        trust: bool,
        /// Refresh imports and the selected analysis when source, config, package or lockfiles change
        #[arg(long, requires = "trust")]
        watch: bool,
        /// Local port; 0 chooses a free one
        #[arg(long, default_value_t = 0)]
        port: u16,
        /// Print the link without opening a browser
        #[arg(long)]
        no_browser: bool,
    },
    /// Explore the bundled example using its actual installed resolvers
    Demo {
        /// Local port; 0 chooses a free one
        #[arg(long, default_value_t = 0)]
        port: u16,
        /// Print the link without opening a browser
        #[arg(long)]
        no_browser: bool,
    },
    /// Explain one import without loading the application module
    Explain {
        /// Project folder that contains package.json
        #[arg(long, default_value = ".")]
        project: PathBuf,
        /// The importing file, relative to the project
        #[arg(long)]
        file: String,
        /// The exact text between the quotes of the import
        #[arg(long = "import", value_name = "SPECIFIER")]
        specifier: String,
        /// Resolvers to ask, separated by commas. Leave out those that never run this file
        #[arg(long, default_value = "typescript,vite,node")]
        contexts: String,
        /// Resolution mode. Defaults to the importer's extension (.cjs/.cts are CommonJS), else esm
        #[arg(long, value_parser = ["esm", "cjs"])]
        mode: Option<String>,
        /// Allow running the project's TypeScript and Vite configuration, which can execute code
        #[arg(long)]
        trust: bool,
        /// Print the report as JSON on stdout; diagnostics stay on stderr
        #[arg(long)]
        json: bool,
        /// Save the versioned report to this file (refuses to replace an existing file)
        #[arg(long, value_name = "FILE")]
        output: Option<PathBuf>,
        /// Replace an existing --output file
        #[arg(long, requires = "output")]
        force: bool,
        /// Include the source excerpt in JSON and saved reports (off by default)
        #[arg(long)]
        include_source: bool,
        /// Include full compiler traces in JSON and saved reports (off by default)
        #[arg(long)]
        include_trace: bool,
    },
    /// Reopen a saved report offline. Project tools are not run; the evidence is shown as recorded
    Report {
        /// Report saved with `explain --output`
        file: PathBuf,
        /// Print the report as JSON on stdout
        #[arg(long)]
        json: bool,
    },
    /// Check Node, TypeScript and Vite availability for a project without running project code
    Doctor {
        /// Project folder that contains package.json
        #[arg(default_value = ".")]
        project: PathBuf,
        /// Print the result as JSON on stdout
        #[arg(long)]
        json: bool,
    },
    /// Discover literal imports in project source files (bounded scan)
    Scan {
        /// Project folder that contains package.json
        #[arg(default_value = ".")]
        project: PathBuf,
        /// Allow running the project's installed TypeScript, which can execute code
        #[arg(long)]
        trust: bool,
        /// Print the imports as JSON on stdout
        #[arg(long)]
        json: bool,
    },
    /// Check all imports in a file or folder and list those that a resolver can't find
    #[command(
        after_help = "Example:\n  modulelens check src --contexts typescript,vite --trust\n\nLeave node out of --contexts for code that only runs in the browser.\n\nEXIT CODES\n  0  every import was checked and found\n  1  a resolver found no target for at least one import\n  2  some imports could not be checked, invalid input, or operational failure"
    )]
    Check {
        /// File or folder, relative to the project
        #[arg(default_value = ".")]
        path: String,
        /// Project folder that contains package.json
        #[arg(long, default_value = ".")]
        project: PathBuf,
        /// Resolvers to ask, separated by commas. Leave out those that never run this code
        #[arg(long, default_value = "typescript,vite,node")]
        contexts: String,
        /// How the code runs in Node: `cjs` if it is compiled to CommonJS. `require()` is always cjs
        #[arg(long, value_parser = ["esm", "cjs"])]
        mode: Option<String>,
        /// Allow running the project's TypeScript and Vite configuration, which can execute code
        #[arg(long)]
        trust: bool,
        /// Print the result as JSON on stdout
        #[arg(long)]
        json: bool,
    },
    /// Serve tools to a coding agent over MCP (stdin and stdout)
    #[command(
        after_help = "Example:\n  claude mcp add modulelens -- modulelens mcp --trust\n  codex mcp add modulelens -- modulelens mcp --trust\n\nWithout --trust the agent can only check the installed tools and read saved reports."
    )]
    Mcp {
        /// Project folder that contains package.json. Without it: the folder that is open in the
        /// client if it says so and --trust is not set, otherwise the current folder
        #[arg(long, env = "CLAUDE_PROJECT_DIR")]
        project: Option<PathBuf>,
        /// Allow the agent to run this project's TypeScript and Vite configuration, which can
        /// execute code
        #[arg(long)]
        trust: bool,
    },
    /// Emit a JSON Schema for frontend and tooling contracts
    Schema {
        /// `report` is the portable report format, `check` the output of `check --json`; `api`
        /// covers local API and example payloads
        #[arg(long, default_value = "report", value_parser = ["report", "check", "api"])]
        contract: String,
    },
}
fn require_trust(trust: bool) -> Result<()> {
    if !trust {
        bail!(
            "Project tooling has not been trusted.\n\n  Running installed TypeScript and Vite configuration can execute project code.\n  Review the project, then repeat with --trust, or use `modulelens demo`."
        );
    }
    Ok(())
}
fn contexts(value: &str) -> Result<Vec<model::Context>> {
    value
        .split(',')
        .map(|c| match c.trim() {
            "typescript" => Ok(model::Context::Typescript),
            "vite" => Ok(model::Context::Vite),
            "node" => Ok(model::Context::Node),
            "" => bail!(
                "--contexts has an empty entry. Choose one to three of typescript,vite,node separated by commas."
            ),
            other => bail!(
                "Unknown context \"{other}\". Choose one to three of typescript,vite,node separated by commas."
            ),
        })
        .collect()
}
fn mode(value: Option<&str>) -> Option<model::Mode> {
    value.map(|m| {
        if m == "cjs" {
            model::Mode::Cjs
        } else {
            model::Mode::Esm
        }
    })
}
/// Canonical project directory, with an error that names the path the user gave.
fn project_dir(path: &Path) -> Result<PathBuf> {
    let root = path
        .canonicalize()
        .with_context(|| format!("Project folder {} could not be opened", path.display()))?;
    ensure!(
        root.is_dir(),
        "{} is a file. Pass the project folder that contains package.json.",
        path.display()
    );
    Ok(root)
}
fn styles() -> (&'static str, &'static str) {
    let color = std::io::stdout().is_terminal() && std::env::var_os("NO_COLOR").is_none();
    if color {
        ("\x1b[38;5;141m", "\x1b[0m")
    } else {
        ("", "")
    }
}
/// Where the observations in a rendered report came from.
enum Origin<'a> {
    Live,
    Saved(&'a Path),
}
fn render(report: &model::Report, origin: Origin) {
    let (accent, reset) = styles();
    let heading = match origin {
        Origin::Live => "import inspection",
        Origin::Saved(_) => "saved report · offline evidence",
    };
    println!("\n  {accent}◈ ModuleLens{reset}  ·  {heading}\n");
    // Line 0 means that the import text was not found in the importing file.
    let line = match report.line {
        0 => " (this import is not in the file)".into(),
        line => format!(":{line}"),
    };
    println!(
        "  {}\n  {}{line}\n",
        terminal_safe(&report.specifier),
        terminal_safe(&report.importer)
    );
    for o in &report.observations {
        println!(
            "  {:<12} {:<15} {}",
            o.context.as_str(),
            o.status.as_str(),
            terminal_safe(o.target.as_deref().unwrap_or("No target"))
        );
    }
    for o in report
        .observations
        .iter()
        .filter(|o| o.status.unavailable())
    {
        if let Some(diagnostic) = o.evidence.first() {
            println!(
                "\n  {} {}: {}",
                o.context.as_str(),
                o.status.as_str(),
                terminal_safe(&diagnostic.value)
            );
        }
    }
    let mut notes: Vec<&str> = report
        .observations
        .iter()
        .flat_map(|o| &o.evidence)
        .filter(|e| e.label == model::UNVERIFIED_LABEL)
        .map(|e| e.value.as_str())
        .collect();
    notes.sort_unstable();
    notes.dedup();
    for note in notes {
        println!("\n  note: {}", terminal_safe(note));
    }
    println!(
        "\n  {accent}{}{reset}\n\n  {}\n\n  Next step\n  {}\n\n  Resolution only. Module loading and execution were not checked.",
        terminal_safe(&report.finding.title),
        terminal_safe(&report.finding.description),
        terminal_safe(&report.finding.next_step)
    );
    if let Origin::Saved(file) = origin {
        println!(
            "  Recorded in {}. Project tools were not run; repeat `modulelens explain` to resolve again.",
            terminal_safe(&file.display().to_string())
        );
    }
    println!();
}
/// Every text in the result is already display-safe.
fn render_check(result: &check::ImportCheck) {
    let (accent, reset) = styles();
    println!("\n  {accent}◈ ModuleLens{reset}  ·  import check\n");
    for p in &result.problems {
        let tools: Vec<_> = p.unresolved.iter().map(|c| c.as_str()).collect();
        println!(
            "  {}:{}  {}\n    not found by {}\n",
            p.file,
            p.line,
            p.import,
            tools.join(", ")
        );
    }
    if result.problems_omitted > 0 {
        println!(
            "  {} more problems. Check a smaller folder to see them.\n",
            result.problems_omitted
        );
    }
    println!(
        "  {} checked, {} with a problem, {} not checked.",
        result.checked,
        result.problems.len() as u32 + result.problems_omitted,
        result.not_checked
    );
    for gap in &result.gaps {
        let tool = gap
            .context
            .map_or(String::new(), |c| format!("{}: ", c.as_str()));
        println!("  Not checked ({}): {tool}{}", gap.imports, gap.reason);
    }
    if result.incomplete {
        println!("  The search stopped at its limit. Check smaller folders to cover the rest.");
    }
    if result.not_analyzed > 0 {
        println!(
            "  {} computed imports or unreadable files were not analyzed.",
            result.not_analyzed
        );
    }
    for note in &result.notes {
        println!("  note: {note}");
    }
    println!("\n  `modulelens explain` shows why. Resolution only; nothing was loaded.\n");
}
fn render_capabilities(root: &Path, caps: &api::Capabilities) {
    let (accent, reset) = styles();
    println!("\n  {accent}◈ ModuleLens{reset}  ·  environment check\n");
    println!(
        "  Project      {}\n  ModuleLens   {}\n",
        terminal_safe(&root.display().to_string()),
        env!("CARGO_PKG_VERSION")
    );
    for tool in &caps.tools {
        println!(
            "  {:<12} {:<12} {}",
            tool.context.as_str(),
            terminal_safe(tool.version.as_deref().unwrap_or("—")),
            match tool.status {
                api::ToolStatus::Available => "available",
                api::ToolStatus::Unverified => "unverified",
                api::ToolStatus::Missing => "missing",
                api::ToolStatus::Unsupported => "unsupported",
            }
        );
    }
    for tool in caps
        .tools
        .iter()
        .filter(|t| t.status != api::ToolStatus::Available)
    {
        println!(
            "\n  {}: {}",
            tool.context.as_str(),
            terminal_safe(&tool.detail)
        );
    }
    println!(
        "\n  {}\n  Tools were located without running project code. Analyses still need --trust.\n",
        if caps.complete() {
            "Every resolver context can run for this project."
        } else {
            "Some contexts are unavailable. ModuleLens reports them instead of guessing."
        }
    );
}
#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Cli::parse()).await {
        Ok(code) => output::exit_code(code),
        Err(error) => {
            eprintln!(
                "\n  ModuleLens couldn't complete this request.\n\n  {}\n",
                terminal_safe(&format!("{error:#}"))
            );
            std::process::ExitCode::from(2)
        }
    }
}
async fn run(cli: Cli) -> Result<u8> {
    match cli.command {
        Commands::Open {
            project,
            trust,
            watch,
            port,
            no_browser,
        } => {
            server::serve(
                project_dir(&project)?,
                server::Options {
                    trusted: trust,
                    watch,
                    port,
                    no_browser,
                },
            )
            .await?;
            Ok(0)
        }
        Commands::Demo { port, no_browser } => {
            server::serve(
                assets::Assets::locate()?.demo.canonicalize().context(
                    "The bundled demo project is missing; reinstall the release archive.",
                )?,
                server::Options {
                    trusted: true,
                    watch: false,
                    port,
                    no_browser,
                },
            )
            .await?;
            Ok(0)
        }
        Commands::Explain {
            project,
            file,
            specifier,
            contexts: selected,
            mode: requested_mode,
            trust,
            json: as_json,
            output,
            force,
            include_source,
            include_trace,
        } => {
            let selected = contexts(&selected)?;
            model::check_request(&file, &specifier, &selected).map_err(anyhow::Error::msg)?;
            let mode = model::check_mode(&file, mode(requested_mode.as_deref()), &selected)
                .map_err(anyhow::Error::msg)?;
            let root = project_dir(&project)?;
            ensure!(
                root.join(&file).is_file(),
                "The importing file {file} was not found in {}. --file is relative to --project.",
                root.display()
            );
            if let Some(path) = &output {
                report_file::check_destination(path, force)?;
            }
            require_trust(trust)?;
            let resolution: model::Resolution=worker::request(&root,json!({"operation":"explain","importer":file,"specifier":specifier,"contexts":selected,"mode":mode})).await?;
            let report = model::explain(resolution);
            let code = model::exit_code(&report);
            let sharing = model::Sharing {
                source: include_source,
                trace: include_trace,
            };
            let shared = model::shareable(report.clone(), sharing);
            if let Some(path) = &output {
                report_file::write(path, &shared, force)?;
                eprintln!(
                    "  Saved report to {} (source excerpt {}, compiler trace {}).",
                    terminal_safe(&path.display().to_string()),
                    if include_source {
                        "included"
                    } else {
                        "excluded"
                    },
                    if include_trace {
                        "included"
                    } else {
                        "excluded"
                    }
                );
            }
            if as_json {
                println!("{}", serde_json::to_string_pretty(&shared)?);
            } else {
                render(&report, Origin::Live);
            }
            Ok(code)
        }
        Commands::Report {
            file,
            json: as_json,
        } => {
            let report = report_file::read(&file)?;
            if as_json {
                println!("{}", serde_json::to_string_pretty(&report)?);
            } else {
                render(&report, Origin::Saved(&file));
            }
            Ok(model::exit_code(&report))
        }
        Commands::Doctor {
            project,
            json: as_json,
        } => {
            let root = project_dir(&project)?;
            let caps: api::Capabilities =
                worker::request(&root, json!({"operation":"capabilities"})).await?;
            if as_json {
                println!("{}", serde_json::to_string_pretty(&caps)?);
            } else {
                render_capabilities(&root, &caps);
            }
            Ok(if caps.complete() { 0 } else { 2 })
        }
        Commands::Scan {
            project,
            trust,
            json: as_json,
        } => {
            let root = project_dir(&project)?;
            require_trust(trust)?;
            let result: api::ImportList =
                worker::request(&root, json!({"operation":"scan"})).await?;
            if as_json {
                println!("{}", serde_json::to_string_pretty(&result)?);
            } else {
                println!("\n  ModuleLens · literal imports\n");
                for item in &result.imports {
                    println!(
                        "  {}:{}  {}",
                        terminal_safe(&item.importer),
                        item.line,
                        terminal_safe(&item.specifier)
                    );
                }
                println!("\n  Bounded discovery. Computed imports are not analyzed.\n");
            }
            Ok(0)
        }
        Commands::Check {
            path,
            project,
            contexts: selected,
            mode: requested_mode,
            trust,
            json: as_json,
        } => {
            let root = project_dir(&project)?;
            let request = check::request(
                &root,
                Some(&path),
                Some(contexts(&selected)?),
                mode(requested_mode.as_deref()),
            )?;
            require_trust(trust)?;
            let found: check::Checked = worker::request(&root, request).await?;
            let result = check::ImportCheck::from(found);
            if as_json {
                println!("{}", serde_json::to_string_pretty(&result)?);
            } else {
                render_check(&result);
            }
            Ok(result.exit_code())
        }
        Commands::Mcp { project, trust } => {
            mcp::serve(project.as_deref(), trust).await?;
            Ok(0)
        }
        Commands::Schema { contract } => {
            let schema = match contract.as_str() {
                "api" => schemars::schema_for!(api::ApiContract),
                "check" => schemars::schema_for!(check::ImportCheck),
                _ => schemars::schema_for!(model::Report),
            };
            println!("{}", serde_json::to_string_pretty(&schema)?);
            Ok(0)
        }
    }
}
