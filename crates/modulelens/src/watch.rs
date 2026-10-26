//! Watch mode: bounded polling of the files that can change import discovery or resolution.
//! Watching never executes project code. A settled change advances the project generation;
//! the inspector then re-queries the trusted tools and labels older results stale.
use crate::{
    api::{WatchChange, WatchStatus},
    model::{PATH_MAX, truncate},
};
use std::{
    collections::BTreeMap,
    hash::{DefaultHasher, Hasher},
    io::{self, Read},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, UNIX_EPOCH},
};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

/// Dependency stores, build output and generated code. Their contents are not walked.
pub const SKIPPED_DIRS: &[&str] = &[
    "node_modules",
    "dist",
    "build",
    "out",
    "target",
    "coverage",
    "generated",
    "__generated__",
];
/// Files a package manager rewrites when installed dependency identities change.
pub const DEPENDENCY_MARKERS: &[&str] = &[
    "node_modules/.modules.yaml",
    "node_modules/.package-lock.json",
    "node_modules/.pnpm/lock.yaml",
    "node_modules/.yarn-state.yml",
    "node_modules/.yarn-integrity",
];
pub const LOCKFILES: &[&str] = &[
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
];
const EXTENSIONS: &[&str] = &[
    "ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "json", "jsonc",
];
/// Observed entries per snapshot. Larger trees are watched partially and reported as limited.
pub const ENTRIES_MAX: usize = 20_000;
const DEPTH_MAX: usize = 16;
/// Configuration files up to this size are compared by content, not only size and time.
const HASHED_MAX: u64 = 1024 * 1024;
pub const CHANGED_PATHS_MAX: usize = 16;

#[derive(Clone, Debug, PartialEq, Eq)]
enum Fingerprint {
    File {
        len: u64,
        modified: u128,
        inode: u64,
        digest: Option<u64>,
    },
    /// Symlinks are recorded by target and never followed.
    Link(PathBuf),
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Snapshot {
    entries: BTreeMap<String, Fingerprint>,
    pub limited: bool,
}
impl Snapshot {
    pub fn len(&self) -> usize {
        self.entries.len()
    }
}

fn relevant(name: &str) -> bool {
    LOCKFILES.contains(&name)
        || name
            .rsplit_once('.')
            .is_some_and(|(_, ext)| EXTENSIONS.contains(&ext))
}
/// Whether a change can alter how every import resolves, not only the edited file's imports.
pub fn configuration(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    path.starts_with("node_modules/")
        || LOCKFILES.contains(&name)
        || name.ends_with(".json")
        || name.ends_with(".jsonc")
        || name.contains(".config.")
}
fn configuration_digest(path: &Path) -> io::Result<Option<u64>> {
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    if !file.metadata()?.is_file() {
        return Err(io::Error::other(
            "Watch configuration must be a regular file.",
        ));
    }
    let mut bytes = Vec::new();
    file.take(HASHED_MAX + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > HASHED_MAX {
        return Ok(None);
    }
    let mut hasher = DefaultHasher::new();
    hasher.write(&bytes);
    Ok(Some(hasher.finish()))
}
fn fingerprint(path: &Path, key: &str, meta: &std::fs::Metadata) -> io::Result<Fingerprint> {
    if meta.file_type().is_symlink() {
        return std::fs::read_link(path).map(Fingerprint::Link);
    }
    #[cfg(unix)]
    let inode = std::os::unix::fs::MetadataExt::ino(meta);
    #[cfg(not(unix))]
    let inode = 0;
    let digest = if configuration(key) && meta.len() <= HASHED_MAX {
        configuration_digest(path)?
    } else {
        None
    };
    Ok(Fingerprint::File {
        len: meta.len(),
        modified: meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos()),
        inode,
        digest,
    })
}

/// Records the observed files under `root`. Fails only when the project root itself cannot
/// be read; entries that vanish or become unreadable mid-walk mark the snapshot limited.
pub fn observe(root: &Path, cancel: &CancellationToken) -> io::Result<Snapshot> {
    let mut snapshot = Snapshot::default();
    let mut pending = vec![(root.to_path_buf(), String::new(), 0usize)];
    let mut first = true;
    let mut visited = 0;
    'walk: while let Some((dir, prefix, depth)) = pending.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(error) if first => return Err(error),
            Err(_) => {
                snapshot.limited = true;
                continue;
            }
        };
        first = false;
        for entry in entries {
            if cancel.is_cancelled() {
                return Err(io::Error::new(io::ErrorKind::Interrupted, "Watch stopped."));
            }
            // Bound the traversal itself, including irrelevant files and empty directories.
            if visited >= ENTRIES_MAX {
                snapshot.limited = true;
                break 'walk;
            }
            visited += 1;
            let Ok(entry) = entry else {
                snapshot.limited = true;
                continue;
            };
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                snapshot.limited = true;
                continue;
            };
            let key = format!("{prefix}{name}");
            if meta.is_dir() {
                if SKIPPED_DIRS.contains(&name.as_str()) {
                    continue;
                }
                if depth >= DEPTH_MAX {
                    snapshot.limited = true;
                    continue;
                }
                pending.push((entry.path(), format!("{key}/"), depth + 1));
                continue;
            }
            if !meta.file_type().is_symlink() && !relevant(&name) {
                continue;
            }
            if !meta.is_file() && !meta.file_type().is_symlink() {
                snapshot.limited = true;
                continue;
            }
            match fingerprint(&entry.path(), &key, &meta) {
                Ok(value) => {
                    snapshot.entries.insert(key, value);
                }
                Err(_) => snapshot.limited = true,
            }
        }
    }
    for marker in DEPENDENCY_MARKERS {
        let path = root.join(marker);
        if let Ok(meta) = std::fs::symlink_metadata(&path) {
            if !meta.is_file() && !meta.file_type().is_symlink() {
                snapshot.limited = true;
                continue;
            }
            match fingerprint(&path, marker, &meta) {
                Ok(value) => {
                    snapshot.entries.insert((*marker).to_owned(), value);
                }
                Err(_) => snapshot.limited = true,
            }
        }
    }
    Ok(snapshot)
}

/// Created, deleted, renamed (a deletion plus a creation) and modified entries.
pub fn diff(before: &Snapshot, after: &Snapshot) -> Option<WatchChange> {
    let mut changed: Vec<&String> = after
        .entries
        .iter()
        .filter(|(key, value)| before.entries.get(*key) != Some(value))
        .map(|(key, _)| key)
        .chain(
            before
                .entries
                .keys()
                .filter(|key| !after.entries.contains_key(*key)),
        )
        .collect();
    if changed.is_empty() {
        return None;
    }
    changed.sort();
    let total = changed.len();
    Some(WatchChange {
        configuration: changed.iter().any(|path| {
            let link = |s: &Snapshot| matches!(s.entries.get(*path), Some(Fingerprint::Link(_)));
            configuration(path) || link(before) || link(after)
        }),
        paths: changed
            .into_iter()
            .take(CHANGED_PATHS_MAX)
            .map(|path| {
                let mut path = path.clone();
                truncate(&mut path, PATH_MAX);
                path
            })
            .collect(),
        total: u32::try_from(total).unwrap_or(u32::MAX),
    })
}

#[derive(Clone, Copy, Debug)]
pub struct Timing {
    /// Delay between snapshots while the project is quiet.
    pub interval: Duration,
    /// A change is published once two snapshots this far apart agree…
    pub quiet: Duration,
    /// …or after this long, so a continuous writer cannot postpone refreshes forever.
    pub settle_max: Duration,
}
impl Default for Timing {
    fn default() -> Self {
        Self {
            interval: Duration::from_millis(1000),
            quiet: Duration::from_millis(300),
            settle_max: Duration::from_secs(3),
        }
    }
}

/// One project's watcher. At most one polling task runs; it is owned and awaited on disable.
pub struct Watch {
    root: PathBuf,
    timing: Timing,
    generation: AtomicU64,
    status: std::sync::Mutex<WatchStatus>,
    running: tokio::sync::Mutex<Option<(CancellationToken, JoinHandle<()>)>>,
}
impl Watch {
    pub fn new(root: PathBuf, timing: Timing) -> Arc<Self> {
        Arc::new(Self {
            root,
            timing,
            generation: AtomicU64::new(0),
            status: std::sync::Mutex::new(WatchStatus::Off { generation: 0 }),
            running: tokio::sync::Mutex::new(None),
        })
    }
    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }
    pub fn status(&self) -> WatchStatus {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
    fn publish(&self, status: WatchStatus) {
        *self.status.lock().unwrap_or_else(|e| e.into_inner()) = status;
    }
    /// Starts watching. Changes made while the watcher was off were not observed, so enabling
    /// always advances the generation and the inspector refreshes once.
    pub async fn enable(self: &Arc<Self>) -> WatchStatus {
        let mut running = self.running.lock().await;
        if running
            .as_ref()
            .is_some_and(|(_, task)| !task.is_finished())
        {
            return self.status();
        }
        let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        self.publish(WatchStatus::Starting { generation });
        let cancel = CancellationToken::new();
        let task = tokio::spawn(Arc::clone(self).poll(cancel.clone()));
        *running = Some((cancel, task));
        self.status()
    }
    /// Stops the owned polling task and waits for it, so no walk outlives the request.
    pub async fn disable(&self) -> WatchStatus {
        if let Some((cancel, task)) = self.running.lock().await.take() {
            cancel.cancel();
            let _ = task.await;
        }
        self.publish(WatchStatus::Off {
            generation: self.generation(),
        });
        self.status()
    }
    async fn snapshot(&self, cancel: &CancellationToken) -> io::Result<Snapshot> {
        let (root, cancel) = (self.root.clone(), cancel.clone());
        tokio::task::spawn_blocking(move || observe(&root, &cancel))
            .await
            .unwrap_or_else(|e| Err(io::Error::other(e)))
    }
    async fn pause(cancel: &CancellationToken, delay: Duration) -> bool {
        tokio::select! {
            _ = cancel.cancelled() => false,
            _ = tokio::time::sleep(delay) => true,
        }
    }
    fn watching(&self, snapshot: &Snapshot, last_change: Option<WatchChange>) {
        self.publish(WatchStatus::Watching {
            generation: self.generation(),
            observed: u32::try_from(snapshot.len()).unwrap_or(u32::MAX),
            limited: snapshot.limited,
            last_change,
        });
    }
    fn fail(&self, error: io::Error) {
        let mut error = format!(
            "Watching stopped: the project folder could not be read ({error}). Results are no longer refreshed; turn watching on again to retry."
        );
        truncate(&mut error, 4096);
        self.publish(WatchStatus::Failed {
            generation: self.generation(),
            error,
        });
    }
    async fn poll(self: Arc<Self>, cancel: CancellationToken) {
        let mut current = match self.snapshot(&cancel).await {
            Ok(snapshot) => snapshot,
            Err(_) if cancel.is_cancelled() => return,
            Err(error) => return self.fail(error),
        };
        self.watching(&current, None);
        while Self::pause(&cancel, self.timing.interval).await {
            let mut latest = match self.snapshot(&cancel).await {
                Ok(snapshot) => snapshot,
                Err(_) if cancel.is_cancelled() => return,
                Err(error) => return self.fail(error),
            };
            if latest == current {
                continue;
            }
            // Debounce a burst (an editor save, a checkout, an install) into one generation.
            let deadline = Instant::now() + self.timing.settle_max;
            while Instant::now() < deadline {
                if !Self::pause(&cancel, self.timing.quiet).await {
                    return;
                }
                let again = match self.snapshot(&cancel).await {
                    Ok(snapshot) => snapshot,
                    Err(_) if cancel.is_cancelled() => return,
                    Err(error) => return self.fail(error),
                };
                let settled = again == latest;
                latest = again;
                if settled {
                    break;
                }
            }
            if let Some(change) = diff(&current, &latest) {
                self.generation.fetch_add(1, Ordering::SeqCst);
                self.watching(&latest, Some(change));
            } else if latest.limited != current.limited {
                let last_change = match self.status() {
                    WatchStatus::Watching { last_change, .. } => last_change,
                    _ => None,
                };
                self.watching(&latest, last_change);
            }
            current = latest;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn project() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("modulelens-watch-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(dir.join("dist")).unwrap();
        fs::write(dir.join("package.json"), r#"{"name":"w"}"#).unwrap();
        fs::write(dir.join("tsconfig.json"), "{}").unwrap();
        fs::write(dir.join("src/a.ts"), "import './b';").unwrap();
        fs::write(dir.join("src/notes.md"), "ignored").unwrap();
        fs::write(dir.join("node_modules/pkg/package.json"), "{}").unwrap();
        fs::write(dir.join("dist/a.js"), "").unwrap();
        dir
    }
    fn snap(root: &Path) -> Snapshot {
        observe(root, &CancellationToken::new()).unwrap()
    }

    #[test]
    fn observes_sources_and_configuration_but_not_dependency_or_build_trees() {
        let root = project();
        let snapshot = snap(&root);
        let keys: Vec<_> = snapshot.entries.keys().cloned().collect();
        assert_eq!(keys, ["package.json", "src/a.ts", "tsconfig.json"]);
        fs::write(root.join("node_modules/.modules.yaml"), "a").unwrap();
        assert!(
            snap(&root)
                .entries
                .contains_key("node_modules/.modules.yaml")
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn classifies_creation_deletion_rename_and_same_size_config_edits() {
        let root = project();
        let before = snap(&root);
        assert_eq!(diff(&before, &snap(&root)), None);
        fs::write(root.join("src/b.ts"), "export {}").unwrap();
        let created = diff(&before, &snap(&root)).unwrap();
        assert_eq!(
            (created.paths.clone(), created.configuration),
            (vec!["src/b.ts".to_owned()], false)
        );
        let before = snap(&root);
        fs::rename(root.join("src/b.ts"), root.join("src/c.ts")).unwrap();
        let renamed = diff(&before, &snap(&root)).unwrap();
        assert_eq!(renamed.paths, ["src/b.ts", "src/c.ts"]);
        let before = snap(&root);
        // Same length, possibly the same timestamp granularity: content digest still differs.
        fs::write(root.join("tsconfig.json"), "[]").unwrap();
        let edited = diff(&before, &snap(&root)).unwrap();
        assert!(edited.configuration);
        let before = snap(&root);
        fs::remove_file(root.join("src/c.ts")).unwrap();
        assert_eq!(diff(&before, &snap(&root)).unwrap().paths, ["src/c.ts"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn records_symlinks_without_following_them() {
        let root = project();
        let outside = project();
        std::os::unix::fs::symlink(&outside, root.join("linked")).unwrap();
        let before = snap(&root);
        assert!(before.entries.contains_key("linked"));
        assert!(!before.entries.keys().any(|k| k.starts_with("linked/")));
        fs::remove_file(root.join("linked")).unwrap();
        std::os::unix::fs::symlink(root.join("src"), root.join("linked")).unwrap();
        assert!(diff(&before, &snap(&root)).unwrap().configuration);
        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }

    #[test]
    fn large_trees_are_limited_and_changed_paths_are_bounded() {
        let root = project();
        for i in 0..40 {
            fs::write(root.join(format!("src/f{i}.ts")), "").unwrap();
        }
        let mut before = snap(&root);
        before.entries.retain(|k, _| !k.starts_with("src/f"));
        let change = diff(&before, &snap(&root)).unwrap();
        assert_eq!((change.paths.len(), change.total), (CHANGED_PATHS_MAX, 40));
        assert!(
            observe(
                Path::new("/definitely/missing/modulelens"),
                &CancellationToken::new()
            )
            .is_err()
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn traversal_budget_includes_irrelevant_entries_and_configuration_reads_are_bounded() {
        let root = project();
        for i in 0..ENTRIES_MAX {
            fs::write(root.join(format!("ignored-{i}.txt")), "").unwrap();
        }
        assert!(snap(&root).limited);
        let path = root.join("large.config.json");
        let file = fs::File::create(&path).unwrap();
        file.set_len(HASHED_MAX + 1).unwrap();
        assert_eq!(configuration_digest(&path).unwrap(), None);
        fs::remove_dir_all(root).unwrap();
    }

    /// `cargo test --release benchmark_observe -- --ignored --nocapture`
    #[test]
    #[ignore = "benchmark; run explicitly"]
    fn benchmark_observe() {
        let root = project();
        for d in 0..100 {
            fs::create_dir_all(root.join(format!("src/feature{d}"))).unwrap();
            for f in 0..50 {
                fs::write(root.join(format!("src/feature{d}/m{f}.ts")), "export {};\n").unwrap();
            }
            fs::write(root.join(format!("src/feature{d}/package.json")), "{}").unwrap();
        }
        for i in 0..2_000 {
            fs::write(root.join(format!("node_modules/pkg/f{i}.js")), "").unwrap();
        }
        let cancel = CancellationToken::new();
        let first = observe(&root, &cancel).unwrap();
        let runs = 20;
        let start = Instant::now();
        for _ in 0..runs {
            assert_eq!(observe(&root, &cancel).unwrap(), first);
        }
        let each = start.elapsed() / runs;
        println!(
            "observed {} entries (limited: {}) in {each:?} per snapshot",
            first.len(),
            first.limited
        );
        fs::remove_dir_all(root).unwrap();
    }

    fn fast() -> Timing {
        Timing {
            interval: Duration::from_millis(40),
            quiet: Duration::from_millis(120),
            settle_max: Duration::from_millis(600),
        }
    }
    async fn wait_for(watch: &Watch, done: impl Fn(&WatchStatus) -> bool) -> WatchStatus {
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let status = watch.status();
                if done(&status) {
                    return status;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("watch status did not arrive")
    }

    #[tokio::test]
    async fn a_burst_of_writes_advances_one_generation_and_disable_stops_polling() {
        let root = project();
        let watch = Watch::new(root.clone(), fast());
        assert!(matches!(
            watch.enable().await,
            WatchStatus::Starting { generation: 1 }
        ));
        wait_for(&watch, |s| matches!(s, WatchStatus::Watching { .. })).await;
        for i in 0..5 {
            fs::write(root.join("src/a.ts"), format!("import './b{i}';")).unwrap();
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        let status = wait_for(&watch, |s| {
            matches!(
                s,
                WatchStatus::Watching {
                    last_change: Some(_),
                    ..
                }
            )
        })
        .await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(watch.generation(), 2, "{status:?}");
        assert!(matches!(
            watch.disable().await,
            WatchStatus::Off { generation: 2 }
        ));
        fs::write(root.join("src/a.ts"), "changed while off").unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(watch.generation(), 2);
        // Re-enabling refreshes once because the edit above was not observed.
        watch.enable().await;
        assert_eq!(watch.generation(), 3);
        watch.disable().await;
        fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn coverage_changes_are_published_without_a_source_change() {
        let root = project();
        let watch = Watch::new(root.clone(), fast());
        watch.enable().await;
        wait_for(&watch, |s| {
            matches!(s, WatchStatus::Watching { limited: false, .. })
        })
        .await;
        let deep = (0..=DEPTH_MAX + 1).fold(root.join("empty"), |p, _| p.join("nested"));
        fs::create_dir_all(deep).unwrap();
        wait_for(&watch, |s| {
            matches!(s, WatchStatus::Watching { limited: true, .. })
        })
        .await;
        assert_eq!(watch.generation(), 1);
        fs::remove_dir_all(root.join("empty")).unwrap();
        wait_for(&watch, |s| {
            matches!(s, WatchStatus::Watching { limited: false, .. })
        })
        .await;
        assert_eq!(watch.generation(), 1);
        watch.disable().await;
        fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn a_deleted_project_root_is_a_visible_failure_with_the_generation_kept() {
        let root = project();
        let watch = Watch::new(root.clone(), fast());
        watch.enable().await;
        wait_for(&watch, |s| matches!(s, WatchStatus::Watching { .. })).await;
        fs::remove_dir_all(&root).unwrap();
        let failed = wait_for(&watch, |s| matches!(s, WatchStatus::Failed { .. })).await;
        let WatchStatus::Failed { generation, error } = failed else {
            unreachable!()
        };
        assert_eq!(generation, 1);
        assert!(error.contains("turn watching on again"));
        assert!(!error.contains(&root.to_string_lossy().to_string()));
        assert!(matches!(watch.disable().await, WatchStatus::Off { .. }));
    }
}
