mod api;
mod assets;
mod model;
mod privacy;
mod server;
mod worker;
use anyhow::{Context, Result, bail};
use clap::{Parser, Subcommand};
use privacy::terminal_safe;
use serde_json::json;
use std::{io::IsTerminal, path::PathBuf};

#[derive(Parser)]
#[command(
    name = "modulelens",
    version,
    about = "Follow an import. Find the disagreement.",
    long_about = "Compare real TypeScript, Vite client, and Node resolver outcomes.\nLocal by default. No source uploads. No automatic configuration changes.",
    after_help = "START HERE\n  modulelens demo\n  modulelens open .\n  modulelens explain --file src/server.ts --import '@/lib/money' --trust\n\nProject tools and Vite configuration can execute code. Use --trust only for projects you trust.\nRequires Node.js 22.16 or later on PATH to run the installed resolvers."
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}
#[derive(Subcommand)]
enum Commands {
    /// Open the local inspector for a project
    Open {
        #[arg(default_value = ".")]
        project: PathBuf,
        #[arg(long)]
        trust: bool,
        #[arg(long, default_value_t = 0)]
        port: u16,
        #[arg(long)]
        no_browser: bool,
    },
    /// Explore the bundled example using its actual installed resolvers
    Demo {
        #[arg(long, default_value_t = 0)]
        port: u16,
        #[arg(long)]
        no_browser: bool,
    },
    /// Explain one import without loading the application module
    Explain {
        #[arg(long, default_value = ".")]
        project: PathBuf,
        #[arg(long)]
        file: String,
        #[arg(long = "import")]
        specifier: String,
        #[arg(long, default_value = "typescript,vite,node")]
        contexts: String,
        #[arg(long,default_value="esm",value_parser=["esm","cjs"])]
        mode: String,
        #[arg(long)]
        trust: bool,
        #[arg(long)]
        json: bool,
    },
    /// Discover literal imports in project source files (bounded scan)
    Scan {
        #[arg(default_value = ".")]
        project: PathBuf,
        #[arg(long)]
        trust: bool,
        #[arg(long)]
        json: bool,
    },
    /// Emit a JSON Schema for frontend and tooling contracts
    Schema {
        /// `report` is the portable report format; `api` covers local API and example payloads
        #[arg(long, default_value = "report", value_parser = ["report", "api"])]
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
            _ => bail!("Choose contexts from typescript,vite,node."),
        })
        .collect()
}
fn render(report: &model::Report) {
    let color = std::io::stdout().is_terminal() && std::env::var_os("NO_COLOR").is_none();
    let accent = if color { "\x1b[38;5;141m" } else { "" };
    let reset = if color { "\x1b[0m" } else { "" };
    println!("\n  {accent}◈ ModuleLens{reset}  ·  import inspection\n");
    println!(
        "  {}\n  {}:{}\n",
        terminal_safe(&report.specifier),
        terminal_safe(&report.importer),
        report.line
    );
    for o in &report.observations {
        println!(
            "  {:<12} {:<15} {}",
            o.context.as_str(),
            o.status.as_str(),
            terminal_safe(o.target.as_deref().unwrap_or("No target"))
        );
    }
    println!(
        "\n  {accent}{}{reset}\n\n  {}\n\n  Next step\n  {}\n\n  Resolution only. Module loading and execution were not checked.\n",
        terminal_safe(&report.finding.title),
        terminal_safe(&report.finding.description),
        terminal_safe(&report.finding.next_step)
    );
}
#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Cli::parse()).await {
        Ok(code) => std::process::ExitCode::from(code),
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
            port,
            no_browser,
        } => {
            server::serve(
                project
                    .canonicalize()
                    .context("Project directory not found")?,
                trust,
                port,
                no_browser,
            )
            .await?;
            Ok(0)
        }
        Commands::Demo { port, no_browser } => {
            server::serve(
                assets::Assets::locate()?.demo.canonicalize().context(
                    "The bundled demo project is missing; reinstall the release archive.",
                )?,
                true,
                port,
                no_browser,
            )
            .await?;
            Ok(0)
        }
        Commands::Explain {
            project,
            file,
            specifier,
            contexts: selected,
            mode,
            trust,
            json: as_json,
        } => {
            let selected = contexts(&selected)?;
            model::check_request(&file, &specifier, &selected).map_err(anyhow::Error::msg)?;
            require_trust(trust)?;
            let root = project.canonicalize()?;
            let resolution: model::Resolution=worker::request(&root,json!({"operation":"explain","importer":file,"specifier":specifier,"contexts":selected,"mode":mode})).await?;
            let report = model::explain(resolution);
            let code = if report.observations.iter().any(|o| o.status.unavailable()) {
                2
            } else if report.finding.severity == model::Severity::Warning {
                1
            } else {
                0
            };
            if as_json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&model::shareable(report))?
                );
            } else {
                render(&report);
            }
            Ok(code)
        }
        Commands::Scan {
            project,
            trust,
            json: as_json,
        } => {
            require_trust(trust)?;
            let root = project.canonicalize()?;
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
        Commands::Schema { contract } => {
            let schema = if contract == "api" {
                schemars::schema_for!(api::ApiContract)
            } else {
                schemars::schema_for!(model::Report)
            };
            println!("{}", serde_json::to_string_pretty(&schema)?);
            Ok(0)
        }
    }
}
