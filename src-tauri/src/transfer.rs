use crate::storage::Storage;
use rusqlite::{Connection, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use tauri::{AppHandle, Manager};

type Rows<T> = BTreeMap<String, T>;
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Core {
    profile: Value,
    bible: Rows<Value>,
    memory: Value,
    memory_events: Rows<Value>,
    progress: Value,
    resources: Value,
    resource_media: Rows<String>,
    rewards: Rows<String>,
}

fn msg(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn rows(db: &Connection, sql: &str) -> Result<Rows<String>> {
    let mut query = db.prepare(sql).map_err(msg)?;
    query
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(msg)?
        .collect::<rusqlite::Result<_>>()
        .map_err(msg)
}

fn values(db: &Connection, sql: &str) -> Result<Rows<Value>> {
    rows(db, sql)?
        .into_iter()
        .map(|(key, value)| Ok((key, serde_json::from_str(&value).map_err(msg)?)))
        .collect()
}

fn state(db: &Connection, table: &str) -> Result<Value> {
    let raw: String = db
        .query_row(&format!("SELECT data FROM {table} WHERE id=1"), [], |row| {
            row.get(0)
        })
        .map_err(msg)?;
    serde_json::from_str(&raw).map_err(msg)
}

fn read(db: &Connection, media: bool) -> Result<Core> {
    let (settings, onboarding): (Option<String>, String) = db
        .query_row(
            "SELECT settings,onboarding FROM profile WHERE id=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(msg)?;
    let settings: Value =
        serde_json::from_str(settings.as_deref().unwrap_or("null")).map_err(msg)?;
    Ok(Core {
        profile: json!({"settings": settings, "onboarding": onboarding}),
        bible: values(db, "SELECT key,data FROM bible_state")?,
        memory: state(db, "memory_state")?,
        memory_events: values(db, "SELECT id,data FROM memory_events")?,
        progress: state(db, "progress_state")?,
        resources: state(db, "resource_state")?,
        resource_media: if media {
            rows(db, "SELECT key,data FROM resource_media")?
        } else {
            Rows::new()
        },
        rewards: rows(db, "SELECT id,awarded_at FROM freeze_rewards")?,
    })
}

struct HashWriter(Sha256);

impl std::io::Write for HashWriter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.update(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> { Ok(()) }
}

fn stamp(core: &Core) -> Result<String> {
    let mut writer = HashWriter(Sha256::new());
    serde_json::to_writer(&mut writer, core).map_err(msg)?;
    Ok(format!("{:x}", writer.0.finalize()))
}

#[derive(Serialize)]
pub struct Snapshot {
    core: Core,
    stamp: String,
    token: Option<String>,
}

#[tauri::command]
pub async fn snapshot_personal(app: AppHandle, media: bool) -> Result<Snapshot> {
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        let mut db = storage.0.lock().map_err(msg)?;
        let tx = db.transaction().map_err(msg)?;
        let core = read(&tx, media)?;
        let token = read_token(&tx)?;
        tx.commit().map_err(msg)?;
        Ok(Snapshot {
            stamp: stamp(&core)?,
            core,
            token,
        })
    })
    .await
    .map_err(msg)?
}

fn read_token(db: &Connection) -> Result<Option<String>> {
    db.query_row("SELECT token FROM transfer_state WHERE id=1", [], |row| row.get(0)).map_err(msg)
}

fn replace(db: &mut Connection, expected: &str, expected_token: Option<&str>, token: &str, core: Core) -> Result<Option<String>> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(msg)?;
    if read_token(&tx)?.as_deref() != expected_token || stamp(&read(&tx, true)?)? != expected {
        return Ok(None);
    }
    let settings = &core.profile["settings"];
    let onboarding = core.profile["onboarding"]
        .as_str()
        .ok_or("invalid onboarding")?;
    tx.execute(
        "UPDATE profile SET settings=?1,onboarding=?2,revision=revision+1 WHERE id=1",
        params![
            (!settings.is_null()).then(|| settings.to_string()),
            onboarding
        ],
    )
    .map_err(msg)?;
    for (table, value) in [
        ("memory_state", core.memory),
        ("progress_state", core.progress),
        ("resource_state", core.resources),
    ] {
        tx.execute(
            &format!("UPDATE {table} SET data=?1,revision=revision+1 WHERE id=1"),
            [value.to_string()],
        )
        .map_err(msg)?;
    }
    for (table, column, values) in [
        (
            "bible_state",
            "key",
            core.bible
                .into_iter()
                .map(|(key, value)| (key, value.to_string()))
                .collect::<Rows<_>>(),
        ),
        (
            "memory_events",
            "id",
            core.memory_events
                .into_iter()
                .map(|(key, value)| (key, value.to_string()))
                .collect(),
        ),
        ("resource_media", "key", core.resource_media),
        ("freeze_rewards", "id", core.rewards),
    ] {
        tx.execute(&format!("DELETE FROM {table}"), [])
            .map_err(msg)?;
        let data_column = if table == "freeze_rewards" {
            "awarded_at"
        } else {
            "data"
        };
        let mut insert = tx
            .prepare(&format!(
                "INSERT INTO {table} ({column},{data_column}) VALUES (?1,?2)"
            ))
            .map_err(msg)?;
        for (key, data) in values {
            insert.execute(params![key, data]).map_err(msg)?;
        }
    }
    tx.execute("UPDATE transfer_state SET token=?1 WHERE id=1", [token])
        .map_err(msg)?;
    let committed = stamp(&read(&tx, true)?)?;
    tx.commit().map_err(msg)?;
    Ok(Some(committed))
}

#[tauri::command]
pub async fn apply_personal(
    app: AppHandle,
    expected: String,
    expected_token: Option<String>,
    token: String,
    next: Value,
) -> Result<Option<String>> {
    if token.len() != 36 || !token.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
        return Err("invalid transfer identity".into());
    }
    let core: Core = serde_json::from_value(next).map_err(msg)?;
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        let mut db = storage.0.lock().map_err(msg)?;
        replace(&mut db, &expected, expected_token.as_deref(), &token, core)
    })
    .await
    .map_err(msg)?
}

#[tauri::command]
pub async fn transfer_token(app: AppHandle) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        let db = storage.0.lock().map_err(msg)?;
        read_token(&db)
    })
    .await
    .map_err(msg)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rollback_cannot_replace_content_written_by_another_connection_or_transfer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        let store = Storage::open(&path).unwrap();
        let writer = Storage::open(&path).unwrap();
        let mut main = store.0.lock().unwrap();
        let initial = stamp(&read(&main, true).unwrap()).unwrap();
        let staged = read(&main, true).unwrap();
        let commit = replace(&mut main, &initial, None, "first-transfer", staged).unwrap().unwrap();

        writer.0.lock().unwrap().execute(
            "INSERT INTO bible_state (key, data) VALUES (?1, ?2)",
            ["annotation:PSA.23.2-2", r#"{"note":"committed by another window"}"#],
        ).unwrap();
        let rollback = read(&main, true).unwrap();
        assert!(replace(&mut main, &commit, Some("first-transfer"), "rollback", rollback).unwrap().is_none());
        let current = read(&main, true).unwrap();
        assert_eq!(current.bible["annotation:PSA.23.2-2"]["note"], "committed by another window");

        let shared = stamp(&current).unwrap();
        assert_eq!(replace(&mut main, &shared, Some("first-transfer"), "second-transfer", current).unwrap(), Some(shared.clone()));
        let next = read(&main, true).unwrap();
        assert!(replace(&mut main, &shared, Some("first-transfer"), "stale-rollback", next).unwrap().is_none());
    }

    #[test]
    fn transfer_is_atomic_and_rejects_stale_snapshots() {
        let dir = tempfile::tempdir().unwrap();
        let db = Storage::open(&dir.path().join("test.sqlite")).unwrap();
        let mut connection = db.0.lock().unwrap();
        let prior = stamp(&read(&connection, true).unwrap()).unwrap();
        let mut invalid = read(&connection, true).unwrap();
        invalid.profile["onboarding"] = json!("invalid");
        invalid.bible.insert(
            "position".into(),
            json!({"book":"PSA","chapter":23,"verse":1}),
        );
        assert!(replace(&mut connection, &prior, None, "test", invalid).is_err());
        assert_eq!(stamp(&read(&connection, true).unwrap()).unwrap(), prior);
        let mut next = read(&connection, true).unwrap();
        next.profile["onboarding"] = json!("skipped");
        let committed = replace(&mut connection, &prior, None, "test", next).unwrap().unwrap();
        let new = read(&connection, true).unwrap();
        assert_eq!(new.profile["onboarding"], "skipped");
        assert_eq!(committed, stamp(&new).unwrap());
        assert!(replace(&mut connection, &prior, Some("test"), "stale", new).unwrap().is_none());
    }
}
