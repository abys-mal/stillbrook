use crate::storage::Storage;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use std::collections::BTreeMap;
use tauri::{AppHandle, Manager};

fn load(storage: &Storage) -> Result<BTreeMap<String, Value>, String> {
    let db = storage.0.lock().map_err(message)?;
    let mut statement = db
        .prepare("SELECT key, data FROM bible_state")
        .map_err(message)?;
    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(message)?;
    rows.map(|row| {
        let (key, data) = row.map_err(message)?;
        Ok((key, serde_json::from_str(&data).map_err(message)?))
    })
    .collect()
}

fn read_record(storage: &Storage, key: &str) -> Result<Option<Value>, String> {
    if !valid_key(key) {
        return Err("invalid Bible state key".into());
    }
    let db = storage.0.lock().map_err(message)?;
    let data = db
        .query_row("SELECT data FROM bible_state WHERE key = ?1", [key], |row| row.get::<_, String>(0))
        .optional()
        .map_err(message)?;
    data.map(|record| serde_json::from_str(&record).map_err(message)).transpose()
}

fn valid_key(key: &str) -> bool {
    key == "position"
        || (key.len() <= 180
            && key
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b".-:~".contains(&c))
            && [
                "annotation:",
                "history:",
                "manual:",
                "qualification:",
                "listen:",
            ]
            .iter()
            .any(|prefix| key.starts_with(prefix) && key.len() > prefix.len()))
}

pub type BibleChanges = BTreeMap<String, Option<Value>>;

fn apply_changes(db: &Connection, changes: BibleChanges) -> Result<(), String> {
    for (key, data) in changes {
        if let Some(value) = data {
            let serialized = value.to_string();
            if serialized.len() > 65_536 {
                return Err("Bible state record too large".into());
            }
            let sql = if key.starts_with("listen:") {
                "INSERT INTO bible_state (key, data) VALUES (?1, ?2) ON CONFLICT(key) DO NOTHING"
            } else {
                "INSERT INTO bible_state (key, data) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET data = excluded.data"
            };
            db.execute(sql, params![key, serialized]).map_err(message)?;
        } else {
            db.execute("DELETE FROM bible_state WHERE key = ?1", [key])
                .map_err(message)?;
        }
    }
    Ok(())
}

fn write(storage: &Storage, changes: BibleChanges) -> Result<(), String> {
    if changes.len() > 32 || changes.keys().any(|key| !valid_key(key)) {
        return Err("invalid Bible state update".into());
    }
    let mut db = storage.0.lock().map_err(message)?;
    let tx = db.transaction().map_err(message)?;
    apply_changes(&tx, changes)?;
    tx.commit().map_err(message)
}

fn write_annotations(
    storage: &Storage, expected: BibleChanges, changes: BibleChanges, complete: bool,
) -> Result<bool, String> {
    if expected.len() > 120_000 || changes.len() > 120_000
        || expected.keys().chain(changes.keys()).any(|key| !key.starts_with("annotation:") || !valid_key(key))
        || !complete && changes.keys().any(|key| !expected.contains_key(key))
    {
        return Err("invalid annotation update".into());
    }
    let mut db = storage.0.lock().map_err(message)?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(message)?;
    if complete {
        let count: i64 = tx.query_row(
            "SELECT count(*) FROM bible_state WHERE key >= 'annotation:' AND key < 'annotation;'", [], |row| row.get(0),
        ).map_err(message)?;
        if count != expected.values().filter(|value| value.is_some()).count() as i64 { return Ok(false); }
    }
    let mut query = tx.prepare_cached("SELECT data FROM bible_state WHERE key = ?1").map_err(message)?;
    for (key, value) in expected {
        let current = query.query_row([key], |row| row.get::<_, String>(0)).optional().map_err(message)?;
        let current = current.map(|text| serde_json::from_str(&text)).transpose().map_err(message)?;
        if current != value { return Ok(false); }
    }
    drop(query);
    apply_changes(&tx, changes)?;
    tx.commit().map_err(message)?;
    Ok(true)
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub async fn load_bible_state(app: AppHandle) -> Result<BTreeMap<String, Value>, String> {
    tauri::async_runtime::spawn_blocking(move || load(&app.state::<Storage>()))
        .await
        .map_err(message)?
}

#[tauri::command]
pub async fn load_bible_record(app: AppHandle, key: String) -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || read_record(&app.state::<Storage>(), &key))
        .await
        .map_err(message)?
}

#[tauri::command]
pub async fn write_bible_state(
    app: AppHandle,
    changes: BibleChanges,
    expected_annotations: Option<BibleChanges>,
    complete: Option<bool>,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        match expected_annotations {
            Some(expected) => write_annotations(&storage, expected, changes, complete.unwrap_or(false)),
            None => write(&storage, changes).map(|_| true),
        }
    })
        .await
        .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use serde_json::json;

    #[test]
    fn stale_annotation_comparison_never_replaces_other_fields() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        let first = Storage::open(&path).unwrap();
        let second = Storage::open(&path).unwrap();
        let key = "annotation:PSA.23.2-3".to_string();
        let stale = BTreeMap::from([(key.clone(), None)]);
        let note = json!({"note":"saved elsewhere","bookmarked":false,"color":"sage"});
        assert!(write_annotations(&first, stale.clone(), BTreeMap::from([(key.clone(), Some(note.clone()))]), false).unwrap());
        let updated = json!({"note":"saved elsewhere","bookmarked":true,"color":"sage"});
        assert!(!write_annotations(&second, stale, BTreeMap::from([(key.clone(), Some(updated.clone()))]), false).unwrap());
        assert!(write_annotations(&second, BTreeMap::from([(key.clone(), Some(note))]),
            BTreeMap::from([(key.clone(), Some(updated.clone()))]), false).unwrap());
        assert_eq!(read_record(&first, &key).unwrap(), Some(updated));
        assert!(!write_annotations(&first, BTreeMap::new(), BTreeMap::new(), true).unwrap());
    }

    #[test]
    fn upgrades_existing_profile_and_persists_independent_records() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("stillbrook.sqlite3");
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../migrations/001_profile.sql"))
            .unwrap();
        db.execute("UPDATE profile SET onboarding = 'skipped' WHERE id = 1", [])
            .unwrap();
        db.pragma_update(None, "user_version", 1).unwrap();
        drop(db);
        let storage = Storage::open(&path).unwrap();
        let state = BTreeMap::from([
            (
                "position".into(),
                Some(json!({"book":"JHN","chapter":3,"verse":16})),
            ),
            (
                "annotation:JHN.3.16-17".into(),
                Some(json!({"note":"saved"})),
            ),
        ]);
        write(&storage, state).unwrap();
        drop(storage);
        let storage = Storage::open(&path).unwrap();
        assert_eq!(load(&storage).unwrap().len(), 2);
        assert_eq!(read_record(&storage, "position").unwrap().unwrap()["verse"], 16);
        assert!(read_record(&storage, "annotation:GEN.1.1-1").unwrap().is_none());
        assert!(read_record(&storage, "unrelated").is_err());
        assert!(
            write(
                &storage,
                BTreeMap::from([("unrelated".into(), Some(json!(null)))])
            )
            .is_err()
        );
        write(&storage, BTreeMap::from([("position".into(), None)])).unwrap();
        assert_eq!(
            load(&storage).unwrap()["annotation:JHN.3.16-17"]["note"],
            "saved"
        );
    }
}
