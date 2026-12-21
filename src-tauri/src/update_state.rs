use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const DAY: u64 = 86_400;
pub const RETRY: u64 = 900;
pub const PACKAGE_LIMIT: usize = 256 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    #[default]
    Notify,
    Download,
    Manual,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Preferences {
    pub mode: Mode,
    pub disabled: bool,
    pub generation: u64,
    pub last_check: Option<u64>,
    pub next_check: u64,
    pub failures: u32,
    pub skip: Option<String>,
    pub reminded_version: Option<String>,
    pub remind_after: u64,
    pub release: Option<CachedRelease>,
    pub ready: bool,
    pub retry_download: u64,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct CachedRelease {
    pub version: String,
    pub notes: Option<String>,
    pub date: Option<String>,
    pub manifest: Value,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

impl Preferences {
    pub fn automatic_due(&self, time: u64) -> bool {
        !self.disabled && self.mode != Mode::Manual &&
            (self.next_check <= time || self.next_check.saturating_sub(time) > DAY)
    }

    pub fn announce(&self, version: &str, time: u64) -> bool {
        !self.disabled && self.mode != Mode::Manual && self.skip.as_deref() != Some(version) &&
            !(self.reminded_version.as_deref() == Some(version) && self.remind_after > time)
    }

    pub fn accept(&self, generation: u64) -> Result<(), String> {
        if self.disabled { Err("updates-disabled".into()) }
        else if self.generation != generation { Err("update-superseded".into()) }
        else { Ok(()) }
    }
}

pub struct UpdateState {
    root: PathBuf,
    pub phase: Mutex<Phase>,
    pub recovery: Mutex<Option<(String, String, u64)>>,
}

#[derive(Clone, Default, Serialize)]
#[serde(tag = "stage", rename_all = "kebab-case")]
pub enum Phase {
    #[default]
    Idle,
    Checking,
    Downloading { received: usize, total: Option<u64> },
    Verifying,
    Preparing,
    Installing,
}

fn lock_file(path: &Path) -> std::io::Result<File> {
    OpenOptions::new().create(true).truncate(false).read(true).write(true).open(path)
}

fn save(folder: &Path, path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(folder)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    temp.persist(path)?;
    Ok(())
}

impl UpdateState {
    pub fn new(root: PathBuf) -> Self {
        Self { root, phase: Mutex::new(Phase::Idle), recovery: Mutex::new(None) }
    }

    pub fn shared_profile(root: &Path) -> Result<File, String> {
        let lock = lock_file(&root.join("application-profile.lock")).map_err(message)?;
        lock.try_lock_shared().map_err(|_| "update-profile-busy".to_owned())?;
        Ok(lock)
    }

    fn guarded<T>(&self, run: impl FnOnce(Preferences, &Path) -> Result<T, String>) -> Result<T, String> {
        let file = lock_file(&self.root.join("update-preferences.lock")).map_err(message)?;
        file.lock().map_err(message)?;
        let path = self.root.join("update-preferences.json");
        let state = match fs::read(&path) {
            Ok(data) => serde_json::from_slice(&data).map_err(|_| "update-preferences-unreadable")?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Preferences::default(),
            Err(error) => return Err(message(error)),
        };
        run(state, &path)
    }

    pub fn read(&self) -> Result<Preferences, String> {
        self.guarded(|prefs, _| Ok(prefs))
    }

    pub fn edit<T>(&self, f: impl FnOnce(&mut Preferences) -> Result<T, String>) -> Result<T, String> {
        self.guarded(|mut prefs, path| {
            let result = f(&mut prefs)?;
            let bytes = serde_json::to_vec(&prefs).map_err(message)?;
            save(&self.root, path, &bytes).map_err(message)?;
            Ok(result)
        })
    }

    pub fn lease(&self) -> Result<File, String> {
        let lock = lock_file(&self.root.join("update-operation.lock")).map_err(message)?;
        lock.try_lock().map_err(|_| "update-busy".to_owned())?;
        Ok(lock)
    }

    pub fn set_phase(&self, phase: Phase) {
        if let Ok(mut current) = self.phase.lock() { *current = phase; }
    }

    pub fn clear_package(&self) {
        let _ = fs::remove_file(self.package());
    }

    fn package(&self) -> PathBuf { self.root.join("verified-update.bin") }

    pub fn save_package(&self, bytes: &[u8]) -> Result<(), String> {
        save(&self.root, &self.package(), bytes).map_err(message)
    }

    pub fn read_package(&self) -> Result<Vec<u8>, String> {
        let path = self.package();
        if fs::metadata(&path).map_err(message)?.len() > PACKAGE_LIMIT as u64 {
            return Err("update-too-large".into());
        }
        fs::read(path).map_err(message)
    }
}

fn message(error: impl std::fmt::Display) -> String { error.to_string() }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_preferences_persist_and_default_to_notify() {
        let root = tempfile::tempdir().unwrap();
        let state = UpdateState::new(root.path().to_path_buf());
        let prefs = state.read().unwrap();
        assert_eq!(prefs.mode, Mode::Notify);
        assert!(prefs.automatic_due(1));
        state.edit(|prefs| {
            prefs.mode = Mode::Download;
            prefs.disabled = true;
            prefs.generation += 1;
            Ok(())
        }).unwrap();
        let reopened = UpdateState::new(root.path().to_path_buf());
        let prefs = reopened.read().unwrap();
        assert_eq!(prefs.mode, Mode::Download);
        assert!(!prefs.automatic_due(DAY));
        assert!(!prefs.announce("2.0.0", DAY));
        assert!(prefs.accept(0).is_err());
        reopened.edit(|prefs| { prefs.disabled = false; prefs.generation += 1; Ok(()) }).unwrap();
        let prefs = reopened.read().unwrap();
        assert!(prefs.automatic_due(DAY));
        assert!(prefs.accept(1).is_err());
        assert!(prefs.accept(2).is_ok());
    }

    #[test]
    fn scheduling_and_alerts_use_the_saved_version_and_deadline() {
        let prefs = Preferences {
            next_check: 100 + DAY, skip: Some("1.1.0".into()), reminded_version: Some("1.2.0".into()),
            remind_after: 200, ..Preferences::default()
        };
        assert!(!prefs.automatic_due(100));
        assert!(prefs.automatic_due(100 + DAY));
        assert!(!prefs.announce("1.1.0", 300));
        assert!(!prefs.announce("1.2.0", 199));
        assert!(prefs.announce("1.2.0", 200));
        assert!(prefs.announce("1.3.0", 100));
    }

    #[test]
    fn process_leases_block_duplicate_operations_and_keep_running_profiles_shared() {
        let root = tempfile::tempdir().unwrap();
        let state = UpdateState::new(root.path().to_path_buf());
        let other = UpdateState::new(root.path().to_path_buf());
        let first = state.lease().unwrap();
        assert!(other.lease().is_err());
        drop(first);
        assert!(other.lease().is_ok());
        let a = UpdateState::shared_profile(root.path()).unwrap();
        let b = UpdateState::shared_profile(root.path()).unwrap();
        a.unlock().unwrap();
        assert!(a.try_lock().is_err());
        drop(b);
        a.try_lock().unwrap();
        assert!(UpdateState::shared_profile(root.path()).is_err());
    }
}
