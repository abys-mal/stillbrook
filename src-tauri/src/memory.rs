use crate::storage::Storage;
use rusqlite::{TransactionBehavior, params};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
pub struct MemorySnapshot {
    revision: u32,
    data: Value,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn load(storage: &Storage) -> Result<MemorySnapshot, String> {
    let db = storage.0.lock().map_err(message)?;
    let (revision, data): (u32, String) = db
        .query_row(
            "SELECT revision, data FROM memory_state WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(message)?;
    Ok(MemorySnapshot {
        revision,
        data: serde_json::from_str(&data).map_err(message)?,
    })
}

fn commit(
    storage: &Storage,
    revision: u32,
    data: Value,
    events: Vec<Value>,
) -> Result<MemorySnapshot, String> {
    let encoded = data.to_string();
    if data.get("schemaVersion").and_then(Value::as_u64) != Some(1)
        || encoded.len() > 8 * 1024 * 1024
        || events.len() > 16
    {
        return Err("invalid-memory-transaction".into());
    }
    let next = revision.checked_add(1).ok_or("memory-revision-overflow")?;
    let mut db = storage.0.lock().map_err(message)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(message)?;
    let changed = tx
        .execute(
            "UPDATE memory_state SET data = ?1, revision = ?2 WHERE id = 1 AND revision = ?3",
            params![encoded, next, revision],
        )
        .map_err(message)?;
    if changed != 1 {
        return Err("memory-revision-conflict".into());
    }
    for event in events {
        let id = event
            .get("id")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty() && id.len() <= 200)
            .ok_or("invalid-memory-event-id")?;
        let encoded = event.to_string();
        if encoded.len() > 16_384 || event.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
            return Err("invalid-memory-event".into());
        }
        tx.execute(
            "INSERT INTO memory_events (id, data) VALUES (?1, ?2) ON CONFLICT(id) DO NOTHING",
            params![id, encoded],
        )
        .map_err(message)?;
    }
    tx.commit().map_err(message)?;
    Ok(MemorySnapshot {
        revision: next,
        data,
    })
}

#[tauri::command]
pub async fn load_memory_state(app: AppHandle) -> Result<MemorySnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || load(&app.state::<Storage>()))
        .await
        .map_err(message)?
}

#[tauri::command]
pub async fn commit_memory_state(
    app: AppHandle,
    revision: u32,
    data: Value,
    events: Vec<Value>,
) -> Result<MemorySnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        commit(&app.state::<Storage>(), revision, data, events)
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
    fn migrates_and_commits_snapshot_and_events_as_one_transaction() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("stillbrook.sqlite3");
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../migrations/001_profile.sql"))
            .unwrap();
        db.execute_batch(include_str!("../migrations/002_bible_state.sql"))
            .unwrap();
        db.execute(
            "INSERT INTO bible_state VALUES ('position', '{\"book\":\"JHN\"}')",
            [],
        )
        .unwrap();
        db.pragma_update(None, "user_version", 2).unwrap();
        drop(db);

        let snapshot = json!({"schemaVersion":1,"session":{"cursor":1}});
        let event = json!({"schemaVersion":1,"id":"review:1"});
        let storage = Storage::open(&path).unwrap();
        assert_eq!(load(&storage).unwrap().revision, 0);
        assert!(
            commit(
                &storage,
                0,
                snapshot.clone(),
                vec![event.clone(), json!({})]
            )
            .is_err()
        );
        assert_eq!(load(&storage).unwrap().revision, 0);
        assert_eq!(
            commit(&storage, 0, snapshot.clone(), vec![event.clone()])
                .unwrap()
                .revision,
            1
        );
        assert_eq!(
            commit(&storage, 0, snapshot.clone(), vec![]).unwrap_err(),
            "memory-revision-conflict"
        );
        commit(&storage, 1, snapshot.clone(), vec![event]).unwrap();
        drop(storage);

        let reopened = Storage::open(&path).unwrap();
        assert_eq!(load(&reopened).unwrap().data, snapshot);
        let db = reopened.0.lock().unwrap();
        let event_count: u32 = db
            .query_row("SELECT count(*) FROM memory_events", [], |row| row.get(0))
            .unwrap();
        let bible_count: u32 = db
            .query_row("SELECT count(*) FROM bible_state", [], |row| row.get(0))
            .unwrap();
        assert_eq!((event_count, bible_count), (1, 1));
    }
}
