use rusqlite::{Connection, TransactionBehavior, params};
use serde::Serialize;
use serde_json::Value;
use std::{path::Path, sync::Mutex, time::Duration};
use tauri::State;

const INITIAL_REWARD: &str = "onboarding:first-completion";
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_profile.sql"),
    include_str!("../migrations/002_bible_state.sql"),
    include_str!("../migrations/003_memory.sql"),
    include_str!("../migrations/004_progress.sql"),
    include_str!("../migrations/005_resources.sql"),
    include_str!("../migrations/006_transfer.sql"),
];

pub struct Storage(pub(crate) Mutex<Connection>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    revision: u32,
    settings: Value,
    has_settings: bool,
    onboarding: String,
    freezes: u32,
}

impl Storage {
    pub fn open(path: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let mut db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.pragma_update(None, "foreign_keys", true)?;

        let version = db.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))? as usize;
        if version != MIGRATIONS.len() {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            // Recheck under the write lock because a concurrent open may have migrated.
            let version = tx.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))? as usize;
            if version > MIGRATIONS.len() {
                return Err("This profile was written by a newer version of Stillbrook.".into());
            }
            let existing: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*')", [], |row| row.get(0))?;
            if version < MIGRATIONS.len() && (version != 0 || existing) {
                crate::migration_backup::save(path, version as u32).map_err(|error| format!(
                    "The upgrade stopped before changing the schema because its recovery copy could not be verified in {}. {error}",
                    crate::migration_backup::directory(path).display(),
                ))?;
            }
            for (index, sql) in MIGRATIONS.iter().enumerate().skip(version) {
                tx.execute_batch(sql)?;
                tx.pragma_update(None, "user_version", (index + 1) as u32)?;
            }
            tx.commit()?;
        }
        let journal: String = db.pragma_query_value(None, "journal_mode", |r| r.get(0))?;
        if !journal.eq_ignore_ascii_case("wal") {
            db.pragma_update(None, "journal_mode", "WAL")?;
        }
        Ok(Self(Mutex::new(db)))
    }

    pub fn startup_theme(&self) -> Option<&'static str> {
        let db = self.0.lock().ok()?;
        let saved: Option<String> = db
            .query_row("SELECT json_extract(settings, '$.theme') FROM profile WHERE id = 1", [], |row| row.get(0))
            .ok()?;
        match saved.as_deref() {
            Some("dark") => Some("dark"),
            Some("light") => Some("light"),
            _ => None,
        }
    }

    fn read(db: &Connection) -> rusqlite::Result<Profile> {
        let (revision, persisted, onboarding, freezes): (u32, Option<String>, String, u32) = db.query_row(
            "SELECT revision, settings, onboarding, (SELECT COUNT(*) FROM freeze_rewards) FROM profile WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?;
        let settings = persisted
            .as_deref()
            .map(serde_json::from_str)
            .transpose()
            .map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    1,
                    rusqlite::types::Type::Text,
                    Box::new(error),
                )
            })?;
        Ok(Profile {
            revision,
            has_settings: persisted.is_some(),
            settings: settings.unwrap_or(Value::Null),
            onboarding,
            freezes,
        })
    }

    fn load(&self) -> Result<Profile, String> {
        let db = self.0.lock().map_err(message)?;
        Self::read(&db).map_err(message)
    }

    fn update(&self, settings: Value, revision: u32, action: Action) -> Result<Profile, String> {
        let settings = settings.to_string();
        if settings.len() > 16_384 {
            return Err("preferences-too-large".into());
        }

        let mut db = self.0.lock().map_err(message)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(message)?;
        let current = Self::read(&tx).map_err(message)?;
        if current.revision != revision {
            return Err("revision-conflict".into());
        }
        let onboarding = match action {
            Action::Complete => {
                tx.execute(
                    "INSERT INTO freeze_rewards (id) VALUES (?1) ON CONFLICT(id) DO NOTHING",
                    [INITIAL_REWARD],
                )
                .map_err(message)?;
                "complete"
            }
            Action::Skip if current.onboarding == "pending" => {
                tx.execute(
                    "INSERT INTO freeze_rewards (id) VALUES (?1) ON CONFLICT(id) DO NOTHING",
                    [INITIAL_REWARD],
                )
                .map_err(message)?;
                "skipped"
            }
            _ => &current.onboarding,
        };
        tx.execute(
            "UPDATE profile SET revision = revision + 1, settings = ?1, onboarding = ?2 WHERE id = 1",
            params![settings, onboarding],
        ).map_err(message)?;
        let updated = Self::read(&tx).map_err(message)?;
        tx.commit().map_err(message)?;
        Ok(updated)
    }
}

enum Action {
    Save,
    Skip,
    Complete,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub fn load_profile(storage: State<'_, Storage>) -> Result<Profile, String> {
    storage.load()
}

#[tauri::command]
pub fn save_profile(
    storage: State<'_, Storage>,
    settings: Value,
    revision: u32,
    skip: bool,
) -> Result<Profile, String> {
    storage.update(
        settings,
        revision,
        if skip { Action::Skip } else { Action::Save },
    )
}

#[tauri::command]
pub fn complete_onboarding(
    storage: State<'_, Storage>,
    settings: Value,
    revision: u32,
) -> Result<Profile, String> {
    storage.update(settings, revision, Action::Complete)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn previous_profile(path: &Path) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        conn.pragma_update(None, "wal_autocheckpoint", 0).unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.execute_batch(MIGRATIONS[1]).unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();
        conn.execute("UPDATE profile SET onboarding='skipped', settings=?1 WHERE id=1", [r#"{"theme":"dark"}"#]).unwrap();
        conn.execute("INSERT INTO bible_state (key,data) VALUES (?1,?2)",
            ["annotation:JHN.3.16-16", r#"{"note":"committed in WAL"}"#]).unwrap();
        conn
    }

    fn snapshots(path: &Path) -> Vec<std::path::PathBuf> {
        std::fs::read_dir(crate::migration_backup::directory(path)).ok().into_iter().flatten()
            .map(|item| item.unwrap().path()).filter(|file| file.extension().is_some_and(|ext| ext == "sqlite3")).collect()
    }

    fn version(conn: &Connection) -> u32 {
        conn.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap()
    }

    fn note(conn: &Connection) -> String {
        conn.query_row("SELECT json_extract(data, '$.note') FROM bible_state WHERE key='annotation:JHN.3.16-16'", [],
            |row| row.get(0)).unwrap()
    }

    #[test]
    fn verified_snapshot_includes_wal_commits_and_can_be_opened_as_a_separate_profile() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("old.sqlite3");
        let old = previous_profile(&path);
        assert!(folder.path().join("old.sqlite3-wal").metadata().unwrap().len() > 32);
        let migrated = Storage::open(&path).unwrap();
        assert_eq!(version(&old), MIGRATIONS.len() as u32);
        assert_eq!(migrated.load().unwrap().settings, json!({"theme":"dark"}));
        assert_eq!(note(&old), "committed in WAL");

        let found = snapshots(&path);
        assert_eq!(found.len(), 1);
        let saved = Connection::open_with_flags(&found[0], rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        assert_eq!(version(&saved), 2);
        assert_eq!(note(&saved), "committed in WAL");
        assert_eq!(saved.pragma_query_value(None, "integrity_check", |row| row.get::<_, String>(0)).unwrap(), "ok");
        assert_eq!(saved.pragma_query_value(None, "journal_mode", |row| row.get::<_, String>(0)).unwrap(), "delete");

        let recovered_folder = tempfile::tempdir().unwrap();
        let recovered = recovered_folder.path().join("recovered.sqlite3");
        std::fs::copy(&found[0], &recovered).unwrap();
        let restored = Storage::open(&recovered).unwrap();
        assert_eq!(note(&restored.0.lock().unwrap()), "committed in WAL");
        assert_eq!(restored.load().unwrap().onboarding, "skipped");
        drop(migrated);
        assert!(Storage::open(&path).is_ok());
        assert_eq!(snapshots(&path), found);
    }

    #[test]
    fn failed_snapshot_leaves_the_old_database_and_failed_migration_keeps_its_snapshot() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("protected.sqlite3");
        let old = previous_profile(&path);
        let destination = crate::migration_backup::directory(&path);
        std::fs::create_dir_all(destination.parent().unwrap()).unwrap();
        std::fs::write(&destination, "a file occupies the snapshot directory").unwrap();

        let error = Storage::open(&path).err().unwrap();
        assert!(error.to_string().contains("stopped before changing the schema"));
        assert_eq!(version(&old), 2);
        assert_eq!(note(&old), "committed in WAL");
        assert!(snapshots(&path).is_empty());

        std::fs::remove_file(destination).unwrap();
        old.execute("CREATE TABLE memory_state (id INTEGER PRIMARY KEY)", []).unwrap();
        assert!(Storage::open(&path).is_err());
        assert_eq!(version(&old), 2);
        let found = snapshots(&path);
        assert_eq!(found.len(), 1);
        let saved = Connection::open_with_flags(&found[0], rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        assert_eq!(version(&saved), 2);
        assert_eq!(note(&saved), "committed in WAL");
    }

    #[test]
    fn migration_skip_completion_and_repeat_survive_a_reopen() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("test.db");
        let db = Storage::open(&path).unwrap();
        assert!(snapshots(&path).is_empty());
        assert!(!db.load().unwrap().has_settings);
        let skipped = db
            .update(json!({"language": "zh-Hans"}), 0, Action::Skip)
            .unwrap();
        assert_eq!(
            (skipped.onboarding.as_str(), skipped.freezes),
            ("skipped", 1)
        );
        let done = db
            .update(json!({"language": "zh-Hant"}), 1, Action::Complete)
            .unwrap();
        assert_eq!((done.onboarding.as_str(), done.freezes), ("complete", 1));
        let repeat = db
            .update(json!({"theme": "dark"}), 2, Action::Complete)
            .unwrap();
        assert_eq!(repeat.freezes, 1);
        drop(db);

        let reopened = Storage::open(&path).unwrap();
        let current = reopened.load().unwrap();
        assert_eq!(current.revision, 3);
        assert_eq!(current.settings, json!({"theme": "dark"}));
        assert_eq!(current.freezes, 1);
        assert_eq!(
            reopened.update(json!({}), 0, Action::Save).unwrap_err(),
            "revision-conflict"
        );
    }

    #[test]
    fn newer_schema_is_rejected_without_downgrading_it() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("future.db");
        Connection::open(&path)
            .unwrap()
            .pragma_update(None, "user_version", 99)
            .unwrap();
        assert!(Storage::open(&path).is_err());
        let version: i32 = Connection::open(&path)
            .unwrap()
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 99);
    }
}
