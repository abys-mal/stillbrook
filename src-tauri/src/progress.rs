use crate::storage::Storage;
use rusqlite::params;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
struct Sources {
    chapters: BTreeMap<String, Value>,
    memory: Vec<Value>,
    resources: Value,
}

#[derive(Debug, Serialize)]
pub struct ProgressInput {
    revision: u32,
    data: Value,
    settings: Value,
    sources: Sources,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn load(storage: &Storage) -> Result<ProgressInput, String> {
    let mut db = storage.0.lock().map_err(message)?;
    let tx = db.transaction().map_err(message)?;
    let (revision, data): (u32, String) = tx
        .query_row(
            "SELECT revision, data FROM progress_state WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(message)?;
    let settings: Option<String> = tx
        .query_row("SELECT settings FROM profile WHERE id = 1", [], |row| {
            row.get(0)
        })
        .map_err(message)?;
    let settings = settings
        .as_deref()
        .map(serde_json::from_str)
        .transpose()
        .map_err(message)?
        .unwrap_or(Value::Null);
    let chapters = {
        let mut query = tx.prepare(
            "SELECT key, data FROM bible_state WHERE (key >= 'qualification:' AND key < 'qualification;') OR (key >= 'listen:' AND key < 'listen;')",
        ).map_err(message)?;
        let rows = query
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(message)?;
        rows.map(|row| {
            let (key, data) = row.map_err(message)?;
            Ok((key, serde_json::from_str(&data).map_err(message)?))
        })
        .collect::<Result<_, String>>()?
    };
    let memory = {
        let mut query = tx
            .prepare("SELECT data FROM memory_events")
            .map_err(message)?;
        let rows = query
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(message)?;
        rows.map(|row| serde_json::from_str(&row.map_err(message)?).map_err(message))
            .collect::<Result<_, _>>()?
    };
    let resources: Option<String> = tx
        .query_row(
            "SELECT json_extract(data, '$.events') FROM resource_state WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .map_err(message)?;
    let resources = resources
        .as_deref()
        .map(serde_json::from_str)
        .transpose()
        .map_err(message)?
        .unwrap_or(Value::Null);
    tx.commit().map_err(message)?;
    Ok(ProgressInput {
        revision,
        data: serde_json::from_str(&data).map_err(message)?,
        settings,
        sources: Sources {
            chapters,
            memory,
            resources,
        },
    })
}

fn commit(storage: &Storage, revision: u32, data: Value) -> Result<bool, String> {
    let encoded = data.to_string();
    if data.get("version").and_then(Value::as_u64) != Some(1) || encoded.len() > 32 * 1024 * 1024 {
        return Err("invalid-progress-transaction".into());
    }
    let db = storage.0.lock().map_err(message)?;
    db.execute(
        "UPDATE progress_state SET data = ?1, revision = revision + 1 WHERE id = 1 AND revision = ?2",
        params![encoded, revision],
    ).map(|count| count == 1).map_err(message)
}

#[tauri::command]
pub async fn load_progress(app: AppHandle) -> Result<ProgressInput, String> {
    tauri::async_runtime::spawn_blocking(move || load(&app.state::<Storage>()))
        .await
        .map_err(message)?
}

#[tauri::command]
pub async fn commit_progress(app: AppHandle, revision: u32, data: Value) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || commit(&app.state::<Storage>(), revision, data))
        .await
        .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn phase_three_profile_and_activity_survive_upgrade_and_stale_commits() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("progress.sqlite3");
        let db = rusqlite::Connection::open(&path).unwrap();
        for sql in [
            include_str!("../migrations/001_profile.sql"),
            include_str!("../migrations/002_bible_state.sql"),
            include_str!("../migrations/003_memory.sql"),
        ] {
            db.execute_batch(sql).unwrap();
        }
        db.pragma_update(None, "user_version", 3).unwrap();
        db.execute_batch(
            "UPDATE profile SET onboarding = 'skipped';
             INSERT INTO bible_state VALUES ('position', '{}'), ('qualification:JHN.3:2027-01-05', '{}');
             INSERT INTO memory_events (id, data) VALUES ('past:complete', '{}');",
        ).unwrap();
        drop(db);
        let upgraded = Storage::open(&path).unwrap();
        let entry = load(&upgraded).unwrap();
        assert!(entry.data.is_null());
        assert_eq!(entry.sources.chapters.len(), 1);
        assert_eq!(entry.sources.memory.len(), 1);
        assert_eq!(entry.revision, 0);
        let reward_count: u32 = upgraded
            .0
            .lock()
            .unwrap()
            .query_row("SELECT count(*) FROM freeze_rewards", [], |row| row.get(0))
            .unwrap();
        assert_eq!(reward_count, 1);
        let ledger = json!({"version":1,"highWaterMs":123});
        assert!(commit(&upgraded, 0, ledger.clone()).unwrap());
        assert!(!commit(&upgraded, 0, json!({"version":1})).unwrap());
        drop(upgraded);
        let reopened = load(&Storage::open(&path).unwrap()).unwrap();
        assert_eq!(reopened.revision, 1);
        assert_eq!(reopened.data, ledger);
        assert_eq!(reopened.sources.memory.len(), 1);
    }
}
