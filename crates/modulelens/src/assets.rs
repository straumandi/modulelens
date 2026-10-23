//! Locates the browser UI, resolver adapter and demo project relative to the installed
//! executable, never relative to the machine that compiled it.
//!
//! Release archive layout (see docs/RELEASING.md):
//!
//! ```text
//! bin/modulelens
//! share/modulelens/web/index.html
//! share/modulelens/adapters/worker.mjs
//! share/modulelens/demo/
//! ```
//!
//! A source checkout (`target/<profile>/modulelens`) uses `apps/web/dist`,
//! `packages/adapters/worker.mjs` and `fixtures/demo` from the repository instead.
use anyhow::{Result, bail};
use std::path::{Path, PathBuf};

pub const ENV: &str = "MODULELENS_ASSETS";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Assets {
    pub web: PathBuf,
    pub worker: PathBuf,
    pub demo: PathBuf,
}
impl Assets {
    fn installed(share: &Path) -> Self {
        Self {
            web: share.join("web"),
            worker: share.join("adapters/worker.mjs"),
            demo: share.join("demo"),
        }
    }
    fn checkout(root: &Path) -> Self {
        Self {
            web: root.join("apps/web/dist"),
            worker: root.join("packages/adapters/worker.mjs"),
            demo: root.join("fixtures/demo"),
        }
    }
    /// Recognizes an installed share directory or a source checkout at `dir`.
    fn at(dir: &Path) -> Option<Self> {
        if dir.join("adapters/worker.mjs").is_file() {
            Some(Self::installed(dir))
        } else if dir.join("packages/adapters/worker.mjs").is_file()
            && dir.join("pnpm-workspace.yaml").is_file()
        {
            Some(Self::checkout(dir))
        } else {
            None
        }
    }
    /// Assets for the running executable, or an actionable error naming where they were expected.
    pub fn locate() -> Result<Self> {
        let exe = std::env::current_exe()
            .and_then(|p| p.canonicalize())
            .map_err(|e| anyhow::anyhow!("Cannot determine the ModuleLens executable path: {e}"))?;
        Self::find(&exe, std::env::var_os(ENV).map(PathBuf::from).as_deref())
    }
    /// Search order: an explicit `MODULELENS_ASSETS` directory, `<exe>/../share/modulelens`,
    /// then a source checkout containing `target/<profile>/<exe>`.
    pub fn find(exe: &Path, explicit: Option<&Path>) -> Result<Self> {
        if let Some(dir) = explicit {
            return Self::at(dir).ok_or_else(|| {
                anyhow::anyhow!(
                    "{ENV} points to {}, which is neither a ModuleLens share directory nor a source checkout.",
                    dir.display()
                )
            });
        }
        let bin = exe.parent().unwrap_or(exe);
        let prefix = bin.parent().unwrap_or(bin);
        let share = prefix.join("share/modulelens");
        if let Some(assets) = Self::at(&share) {
            return Ok(assets);
        }
        // target/debug/modulelens or target/<triple>/release/modulelens inside a checkout.
        if let Some(root) = bin
            .ancestors()
            .skip(1)
            .take(3)
            .find(|dir| dir.file_name().is_some_and(|n| n == "target"))
            .and_then(Path::parent)
            && let Some(assets) = Self::at(root)
        {
            return Ok(assets);
        }
        bail!(
            "ModuleLens assets were not found next to {}.\n\n  Expected {}. Reinstall from a complete release archive, or set {ENV} to the share directory.",
            exe.display(),
            share.display()
        )
    }
    /// The production browser UI, or an error that says how to get one.
    pub fn web_ui(&self) -> Result<&Path> {
        if !self.web.join("index.html").is_file() {
            bail!(
                "The browser UI is missing from {}. In a source checkout run `pnpm build:web`; otherwise reinstall the release archive.",
                self.web.display()
            );
        }
        Ok(&self.web)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }
    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "modulelens assets ü {name} {}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    #[test]
    fn installed_layout_is_found_next_to_the_executable() {
        let root = temp("installed");
        touch(&root.join("share/modulelens/adapters/worker.mjs"));
        let assets = Assets::find(&root.join("bin/modulelens"), None).unwrap();
        assert_eq!(
            assets.worker,
            root.join("share/modulelens/adapters/worker.mjs")
        );
        assert!(
            assets.web_ui().is_err(),
            "a missing UI is reported, not assumed"
        );
        touch(&root.join("share/modulelens/web/index.html"));
        assert!(assets.web_ui().is_ok());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn checkout_layout_is_found_from_target_profiles() {
        let root = temp("checkout");
        touch(&root.join("pnpm-workspace.yaml"));
        touch(&root.join("packages/adapters/worker.mjs"));
        for exe in [
            "target/debug/modulelens",
            "target/release/modulelens",
            "target/aarch64-apple-darwin/release/modulelens",
        ] {
            let assets = Assets::find(&root.join(exe), None).unwrap();
            assert_eq!(assets.demo, root.join("fixtures/demo"), "{exe}");
        }
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn missing_or_wrong_locations_fail_with_the_expected_path() {
        let root = temp("missing");
        let error = Assets::find(&root.join("bin/modulelens"), None)
            .unwrap_err()
            .to_string();
        assert!(error.contains("share/modulelens"), "{error}");
        let error = Assets::find(&root.join("bin/modulelens"), Some(&root))
            .unwrap_err()
            .to_string();
        assert!(error.contains(ENV), "{error}");
        fs::remove_dir_all(root).unwrap();
    }
}
