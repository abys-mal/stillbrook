use crate::validation::DataDirectory;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    AppHandle, Manager,
    ipc::{InvokeBody, Request},
};
use tauri_plugin_dialog::DialogExt;

const MAX: usize = 96 * 1024 * 1024;
pub struct BackupLock(pub Mutex<()>);
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Preferences {
    enabled: bool,
    retention: usize,
    destination: Option<PathBuf>,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            enabled: true,
            retention: 7,
            destination: None,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    enabled: bool,
    retention: usize,
    destination: String,
    automatic_bytes: u64,
    last_day: Option<String>,
    last_success_ms: Option<u64>,
    records: usize,
}
#[derive(Deserialize)]
struct Envelope {
    format: String,
    version: u32,
    payload: String,
    digest: String,
}
fn msg(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn disk_error(error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::StorageFull => "backup-local-quota".into(),
        std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem => "backup-local-permission".into(),
        _ => msg(error),
    }
}

fn verified(bytes: &[u8]) -> Result<()> {
    if bytes.is_empty() || bytes.len() > MAX {
        return Err("backup-size".into());
    }
    let envelope: Envelope = serde_json::from_slice(bytes).map_err(|_| "backup-format")?;
    if envelope.format != "stillbrook-backup"
        || envelope.version != 1
        || format!("{:x}", Sha256::digest(envelope.payload.as_bytes())) != envelope.digest
    {
        return Err("backup-integrity".into());
    }
    Ok(())
}

fn save(target: &Path, bytes: &[u8], check: bool) -> Result<()> {
    use std::io::{Seek, SeekFrom};
    let dir = target.parent().ok_or("backup-destination")?;
    let mut pending = tempfile::Builder::new()
        .prefix(".stillbrook-write-")
        .tempfile_in(dir)
        .map_err(disk_error)?;
    pending.write_all(bytes).map_err(disk_error)?;
    pending.as_file().sync_all().map_err(disk_error)?;
    if check {
        pending.seek(SeekFrom::Start(0)).map_err(msg)?;
        let mut data = Vec::new();
        Read::by_ref(&mut pending)
            .take(bytes.len() as u64 + 1)
            .read_to_end(&mut data)
            .map_err(msg)?;
        if data.len() != bytes.len() {
            return Err("backup-integrity".into());
        }
        verified(&data)?;
    }
    pending.persist(target).map_err(|error| disk_error(error.error))?;
    Ok(())
}

fn preferences(root: &Path) -> Result<Preferences> {
    match fs::read(root.join("backup-settings.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(msg),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Preferences::default()),
        Err(err) => Err(msg(err)),
    }
}
fn folder(root: &Path, prefs: &Preferences) -> PathBuf {
    prefs
        .destination
        .clone()
        .unwrap_or_else(|| root.join("backups"))
}
fn prepare(root: &Path, prefs: &Preferences) -> Result<PathBuf> {
    let dir = folder(root, prefs);
    if prefs.destination.is_none() {
        fs::create_dir_all(&dir).map_err(msg)?;
    }
    if !dir.is_dir() {
        return Err("backup-destination".into());
    }
    Ok(dir)
}
fn day_format(day: &str) -> bool {
    day.len() == 10
        && day.bytes().enumerate().all(|(i, byte)| {
            if i == 4 || i == 7 {
                byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        })
}
fn filename(day: &str) -> String {
    format!("stillbrook-daily-{day}.stillbrook")
}

fn entries(dir: &Path) -> Result<Vec<(String, PathBuf, u64, Option<u64>)>> {
    let mut result = Vec::new();
    for entry in fs::read_dir(dir).map_err(msg)? {
        let entry = entry.map_err(msg)?;
        let name = entry.file_name();
        let Some(day) = name
            .to_str()
            .and_then(|name| name.strip_prefix("stillbrook-daily-"))
            .and_then(|name| name.strip_suffix(".stillbrook"))
            .filter(|name| day_format(name))
        else {
            continue;
        };
        if !entry.file_type().map_err(msg)?.is_file() {
            continue;
        }
        let meta = entry.metadata().map_err(msg)?;
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|t| t.as_millis() as u64);
        result.push((day.to_owned(), entry.path(), meta.len(), modified));
    }
    result.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(result)
}
fn status(root: &Path) -> Result<BackupStatus> {
    let prefs = preferences(root)?;
    let dir = prepare(root, &prefs)?;
    let items = entries(&dir)?;
    let safety_bytes = fs::metadata(
        root.join("backups")
            .join("stillbrook-before-restore.stillbrook"),
    )
    .map(|m| m.len())
    .unwrap_or(0);
    Ok(BackupStatus {
        enabled: prefs.enabled,
        retention: prefs.retention,
        destination: dir.to_string_lossy().into_owned(),
        automatic_bytes: items.iter().map(|row| row.2).sum::<u64>() + safety_bytes,
        last_day: items.first().map(|row| row.0.clone()),
        last_success_ms: items.first().and_then(|row| row.3),
        records: items.len(),
    })
}
fn guarded<T>(app: &AppHandle, f: impl FnOnce(&Path) -> Result<T>) -> Result<T> {
    let data = app.state::<DataDirectory>();
    let state = app.state::<BackupLock>();
    let _guard = state.0.lock().map_err(msg)?;
    f(&data.0)
}
#[tauri::command]
pub async fn backup_status(app: AppHandle) -> Result<BackupStatus> {
    tauri::async_runtime::spawn_blocking(move || guarded(&app, status))
        .await
        .map_err(msg)?
}
#[tauri::command]
pub async fn configure_backups(
    app: AppHandle,
    enabled: bool,
    retention: usize,
    destination: String,
) -> Result<BackupStatus> {
    if !(1..=90).contains(&retention) {
        return Err("backup-retention".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let chosen = if destination == "choose" {
            let Some(path) = app
                .dialog()
                .file()
                .set_title("Stillbrook backups")
                .blocking_pick_folder()
            else {
                return guarded(&app, status);
            };
            Some(path.into_path().map_err(msg)?)
        } else {
            None
        };
        guarded(&app, |root| {
            let prior = preferences(root)?;
            let next = Preferences {
                enabled,
                retention,
                destination: match destination.as_str() {
                    "keep" => prior.destination,
                    "default" => None,
                    "choose" => chosen,
                    _ => return Err("backup-destination".into()),
                },
            };
            // Persist the new setting only if the selected directory actually accepts writes.
            let dir = prepare(root, &next)?;
            tempfile::NamedTempFile::new_in(dir).map_err(msg)?;
            save(
                &root.join("backup-settings.json"),
                &serde_json::to_vec(&next).map_err(msg)?,
                false,
            )?;
            status(root)
        })
    })
    .await
    .map_err(msg)?
}
fn automatic(root: &Path, day: &str, bytes: &[u8]) -> Result<bool> {
    if !day_format(day) {
        return Err("backup-date".into());
    }
    let prefs = preferences(root)?;
    if !prefs.enabled {
        return Ok(false);
    }
    let dir = prepare(root, &prefs)?;
    let existing = entries(&dir)?;
    if existing
        .first()
        .is_some_and(|latest| latest.0.as_str() >= day)
    {
        return Ok(false);
    }
    save(&dir.join(filename(day)), bytes, true)?;
    for (_, stale, _, _) in entries(&dir)?.into_iter().skip(prefs.retention) {
        fs::remove_file(stale).map_err(msg)?;
    }
    Ok(true)
}
#[tauri::command]
pub async fn write_backup(app: AppHandle, request: Request<'_>) -> Result<bool> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("backup-format".into());
    };
    if data.len() > MAX {
        return Err("backup-size".into());
    }
    let headers = request.headers();
    let mode = headers
        .get("stillbrook-mode")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_owned();
    let day = headers
        .get("stillbrook-day")
        .and_then(|v| v.to_str().ok())
        .filter(|day| day_format(day))
        .unwrap_or("")
        .to_owned();
    let bytes = data.clone();
    tauri::async_runtime::spawn_blocking(move || match mode.as_str() {
        "automatic" => guarded(&app, |root| automatic(root, &day, &bytes)),
        "safety" => guarded(&app, |root| {
            let dir = root.join("backups");
            fs::create_dir_all(&dir).map_err(disk_error)?;
            save(
                &dir.join("stillbrook-before-restore.stillbrook"),
                &bytes,
                true,
            )?;
            Ok(true)
        }),
        "manual" => {
            let Some(path) = app
                .dialog()
                .file()
                .set_title("Save Stillbrook backup")
                .set_file_name(if day.is_empty() {
                    "stillbrook.stillbrook".to_owned()
                } else {
                    format!("stillbrook-{day}.stillbrook")
                })
                .add_filter("Stillbrook backup", &["stillbrook"])
                .blocking_save_file()
            else {
                return Ok(false);
            };
            let path = path.into_path().map_err(msg)?;
            if !path
                .extension()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.eq_ignore_ascii_case("stillbrook"))
            {
                return Err("backup-extension".into());
            }
            save(&path, &bytes, true)?;
            Ok(true)
        }
        _ => Err("backup-mode".into()),
    })
    .await
    .map_err(msg)?
}
#[tauri::command]
pub async fn open_storage_directory(app: AppHandle, area: String) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = guarded(&app, |root| match area.as_str() {
            "backups" => prepare(root, &preferences(root)?),
            "profile" => Ok(root.to_owned()),
            _ => Err("invalid-storage-area".into()),
        })?;
        #[cfg(windows)]
        std::process::Command::new("explorer.exe")
            .arg(dir)
            .spawn()
            .map_err(msg)?;
        Ok(())
    })
    .await
    .map_err(msg)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn daily_duplicates_are_skipped_and_only_verified_backups_displace_older_ones() {
        let dir = tempfile::tempdir().unwrap();
        let payload = r#"{"sample":true}"#;
        let envelope = json!({"format":"stillbrook-backup", "version":1, "payload":payload,
            "digest":format!("{:x}", Sha256::digest(payload))})
        .to_string();
        assert!(automatic(dir.path(), "2026-12-01", envelope.as_bytes()).unwrap());
        assert!(!automatic(dir.path(), "2026-12-01", envelope.as_bytes()).unwrap());
        assert!(automatic(dir.path(), "2026-12-02", b"invalid").is_err());
        for day in 2..=10 {
            assert!(
                automatic(
                    dir.path(),
                    &format!("2026-12-{day:02}"),
                    envelope.as_bytes()
                )
                .unwrap()
            );
        }
        let records = entries(&dir.path().join("backups")).unwrap();
        assert_eq!(records.len(), 7);
        assert_eq!(records.last().unwrap().0, "2026-12-04");
    }
}
