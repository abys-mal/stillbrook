use crate::storage::Storage;
use rusqlite::{OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
pub struct ResourceSnapshot {
    revision: u32,
    data: Value,
}

#[derive(Deserialize)]
pub struct MediaChange {
    key: String,
    data: Option<String>,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn valid_key(key: &str) -> bool {
    let Some((id, kind)) = key.split_once(':') else {
        return false;
    };
    id.starts_with("personal-")
        && id.len() <= 55
        && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        && matches!(kind, "score" | "audio")
}

fn load(storage: &Storage) -> Result<ResourceSnapshot, String> {
    let db = storage.0.lock().map_err(message)?;
    let (revision, json): (u32, String) = db
        .query_row(
            "SELECT revision, data FROM resource_state WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(message)?;
    Ok(ResourceSnapshot {
        revision,
        data: serde_json::from_str(&json).map_err(message)?,
    })
}

fn commit(
    storage: &Storage,
    revision: u32,
    data: Value,
    media: Vec<MediaChange>,
) -> Result<bool, String> {
    let encoded = data.to_string();
    if data.get("version").and_then(Value::as_u64) != Some(1)
        || encoded.len() > 8 * 1024 * 1024
        || media.len() > 2
    {
        return Err("invalid-resource-update".into());
    }
    let mut db = storage.0.lock().map_err(message)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(message)?;
    let updated = tx.execute(
        "UPDATE resource_state SET revision = revision + 1, data = ?1 WHERE id = 1 AND revision = ?2",
        params![encoded, revision],
    ).map_err(message)?;
    if updated == 0 {
        return Ok(false);
    }
    for asset in media {
        if !valid_key(&asset.key) {
            return Err("invalid-resource-media-key".into());
        }
        if let Some(data) = asset.data {
            if data.is_empty() || data.len() > 24 * 1024 * 1024 {
                return Err("invalid-resource-media-size".into());
            }
            tx.execute("INSERT INTO resource_media (key, data) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET data = excluded.data",
                params![asset.key, data]).map_err(message)?;
        } else {
            tx.execute("DELETE FROM resource_media WHERE key = ?1", [asset.key])
                .map_err(message)?;
        }
    }
    tx.commit().map_err(message)?;
    Ok(true)
}

#[tauri::command]
pub async fn load_resources(app: AppHandle) -> Result<ResourceSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || load(&app.state::<Storage>()))
        .await
        .map_err(message)?
}

#[tauri::command]
pub async fn commit_resources(
    app: AppHandle,
    revision: u32,
    data: Value,
    media: Vec<MediaChange>,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        commit(&app.state::<Storage>(), revision, data, media)
    })
    .await
    .map_err(message)?
}

#[tauri::command]
pub async fn personal_media_size(app: AppHandle) -> Result<i64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        let db = storage.0.lock().map_err(message)?;
        db.query_row("SELECT coalesce(sum(length(CAST(data AS BLOB)) * 3 / 4 - (substr(data,-1)='=') - (substr(data,-2,1)='=')), 0) FROM resource_media", [], |row| row.get(0)).map_err(message)
    })
    .await
    .map_err(message)?
}

#[tauri::command]
pub async fn read_resource_media(app: AppHandle, key: String) -> Result<Option<String>, String> {
    if !valid_key(&key) {
        return Err("invalid-resource-media-key".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let storage = app.state::<Storage>();
        let db = storage.0.lock().map_err(message)?;
        db.query_row(
            "SELECT data FROM resource_media WHERE key = ?1",
            [key],
            |row| row.get(0),
        )
        .optional()
        .map_err(message)
    })
    .await
    .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn upgrades_phase_four_and_rolls_back_a_bad_attachment() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("phase-four.sqlite");
        let db = rusqlite::Connection::open(&path).unwrap();
        for sql in [
            include_str!("../migrations/001_profile.sql"),
            include_str!("../migrations/002_bible_state.sql"),
            include_str!("../migrations/003_memory.sql"),
            include_str!("../migrations/004_progress.sql"),
        ] {
            db.execute_batch(sql).unwrap();
        }
        db.execute("UPDATE progress_state SET revision = 4", [])
            .unwrap();
        db.pragma_update(None, "user_version", 4).unwrap();
        drop(db);
        let storage = Storage::open(&path).unwrap();
        let state = json!({"version":1,"hymns":{}});
        assert!(
            commit(
                &storage,
                0,
                state.clone(),
                vec![MediaChange {
                    key: "bad".into(),
                    data: Some("AA==".into())
                }]
            )
            .is_err()
        );
        assert_eq!(load(&storage).unwrap().revision, 0);
        assert!(
            commit(
                &storage,
                0,
                state.clone(),
                vec![MediaChange {
                    key: "personal-demo:score".into(),
                    data: Some("AA==".into())
                }]
            )
            .unwrap()
        );
        assert!(!commit(&storage, 0, state.clone(), vec![]).unwrap());
        drop(storage);
        let reopened = Storage::open(&path).unwrap();
        assert_eq!(load(&reopened).unwrap().data, state);
        let db = reopened.0.lock().unwrap();
        assert_eq!(
            db.query_row("SELECT revision FROM progress_state", [], |r| r
                .get::<_, u32>(0))
                .unwrap(),
            4
        );
        assert_eq!(
            db.query_row("SELECT data FROM resource_media", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "AA=="
        );
    }
}
