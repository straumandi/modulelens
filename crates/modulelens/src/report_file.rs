//! Saved report files. Reading never runs project tooling: a saved report is offline evidence,
//! validated against the same contract as live output and shown as recorded.
use crate::model::Report;
use anyhow::{Context, Result, bail, ensure};
use std::{
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read, Write},
    path::Path,
};

/// Same budget the browser applies to a report it opens.
pub const REPORT_FILE_MAX: u64 = 16 * 1024 * 1024;

pub fn read(path: &Path) -> Result<Report> {
    let shown = path.display();
    let metadata =
        fs::metadata(path).with_context(|| format!("Report file {shown} was not found."))?;
    ensure!(
        metadata.is_file(),
        "{shown} is not a file. Pass a saved report (.json)."
    );
    let mut bytes = Vec::new();
    File::open(path)
        .with_context(|| format!("Report file {shown} could not be opened."))?
        .take(REPORT_FILE_MAX + 1)
        .read_to_end(&mut bytes)
        .with_context(|| format!("Report file {shown} could not be read."))?;
    ensure!(
        bytes.len() as u64 <= REPORT_FILE_MAX,
        "{shown} is larger than the 16 MiB a ModuleLens report may be."
    );
    let report: Report = serde_json::from_slice(&bytes)
        .with_context(|| format!("{shown} is not a ModuleLens report this version can read."))?;
    report
        .check_bounds()
        .with_context(|| format!("{shown} is not a valid ModuleLens report."))?;
    Ok(report)
}

fn folder(path: &Path) -> &Path {
    match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    }
}

/// Fails early, before any tool runs, when a report could not be saved to `path`.
pub fn check_destination(path: &Path, force: bool) -> Result<()> {
    let shown = path.display();
    path.file_name()
        .with_context(|| format!("{shown} does not name a file."))?;
    ensure!(
        folder(path).is_dir(),
        "The folder for {shown} does not exist. Create it first or choose another path."
    );
    if let Ok(existing) = fs::symlink_metadata(path) {
        ensure!(
            !existing.is_dir(),
            "{shown} is a folder. Choose a file name such as report.json."
        );
        ensure!(
            force,
            "{shown} already exists. Choose another name, or pass --force to replace it."
        );
    }
    Ok(())
}

/// Writes a report atomically. An existing file is replaced only with `force`; otherwise the
/// save fails without touching it, even if the file appears while the report is written.
pub fn write(path: &Path, report: &Report, force: bool) -> Result<()> {
    check_destination(path, force)?;
    let shown = path.display();
    let name = path.file_name().unwrap_or_default();
    let folder = folder(path);
    let mut text = serde_json::to_vec_pretty(report)?;
    text.push(b'\n');
    let temporary = folder.join(format!(
        ".{}.{}.tmp",
        name.to_string_lossy(),
        uuid::Uuid::new_v4()
    ));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(&text)?;
        file.sync_all()?;
        drop(file);
        if force {
            return fs::rename(&temporary, path);
        }
        // A hard link never replaces an existing file, unlike rename.
        match fs::hard_link(&temporary, path) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => Err(e),
            Err(_) => {
                // Some filesystems lack hard links; create_new still refuses to overwrite.
                let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
                file.write_all(&text)?;
                file.sync_all()
            }
            Ok(()) => Ok(()),
        }
    })();
    let _ = fs::remove_file(&temporary);
    match result {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {
            bail!("{shown} already exists. Choose another name, or pass --force to replace it.")
        }
        Err(e) => Err(e).with_context(|| format!("The report could not be saved to {shown}.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Context as Ctx, Observation, Resolution, ResolverStatus, explain};

    fn report() -> Report {
        explain(Resolution {
            project_name: "fixture".into(),
            importer: "src/a.ts".into(),
            specifier: "kit".into(),
            line: 1,
            source: vec![],
            observations: vec![Observation {
                context: Ctx::Node,
                version: "v24".into(),
                status: ResolverStatus::Resolved,
                target: Some("a.js".into()),
                package_name: None,
                evidence: vec![],
            }],
        })
    }
    fn folder() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("modulelens-report-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn saved_reports_round_trip_and_leave_no_temporary_files() {
        let dir = folder();
        let path = dir.join("report.json");
        let original = report();
        write(&path, &original, false).unwrap();
        let read_back = read(&path).unwrap();
        assert_eq!(
            serde_json::to_value(&read_back).unwrap(),
            serde_json::to_value(&original).unwrap()
        );
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn existing_files_are_replaced_only_with_force() {
        let dir = folder();
        let path = dir.join("report.json");
        fs::write(&path, "keep").unwrap();
        let error = write(&path, &report(), false).unwrap_err().to_string();
        assert!(error.contains("already exists"), "{error}");
        assert_eq!(fs::read_to_string(&path).unwrap(), "keep");
        write(&path, &report(), true).unwrap();
        assert!(read(&path).is_ok());
        assert!(
            write(&dir, &report(), true)
                .unwrap_err()
                .to_string()
                .contains("is a folder")
        );
        assert!(write(&dir.join("missing/r.json"), &report(), false).is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn unreadable_or_foreign_files_are_rejected_with_their_reason() {
        let dir = folder();
        let path = dir.join("r.json");
        assert!(
            read(&path)
                .unwrap_err()
                .to_string()
                .contains("was not found")
        );
        assert!(
            read(&dir)
                .unwrap_err()
                .to_string()
                .contains("is not a file")
        );
        let mut value = serde_json::to_value(report()).unwrap();
        value["schemaVersion"] = 2.into();
        fs::write(&path, value.to_string()).unwrap();
        let error = format!("{:#}", read(&path).unwrap_err());
        assert!(
            error.contains("unsupported report schema version 2"),
            "{error}"
        );
        fs::write(&path, "{\"imports\":[]}").unwrap();
        assert!(read(&path).is_err());
        let file = File::create(&path).unwrap();
        file.set_len(REPORT_FILE_MAX + 1).unwrap();
        assert!(read(&path).unwrap_err().to_string().contains("16 MiB"));
        fs::remove_dir_all(dir).unwrap();
    }
}
