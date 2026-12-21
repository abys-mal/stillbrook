use rusqlite::{Connection, params};
use serde::Serialize;
use std::{
    fs::File,
    io::{Read, Seek, Write},
    path::{Path, PathBuf},
    time::Instant,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const ROWS: u32 = 50_000;
const MAX_FILE_BYTES: u64 = 1024 * 1024;
const FILE_SAMPLE: &str = "Stillbrook validation / 靜水 / 静水\n";

pub struct DataDirectory(pub PathBuf);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseValidation {
    engine: String,
    rows: u32,
    write_ms: f64,
    query_ms: f64,
    matches: u32,
}

#[cfg(test)]
fn benchmark_in_memory() -> Result<DatabaseValidation, Box<dyn std::error::Error>> {
    search_benchmark(Connection::open_in_memory()?)
}

fn search_benchmark(mut db: Connection) -> Result<DatabaseValidation, Box<dyn std::error::Error>> {
    db.execute_batch(
        "CREATE VIRTUAL TABLE search USING fts5(words, tokenize = 'unicode61');
                      CREATE VIRTUAL TABLE han USING fts5(text, tokenize = 'trigram');",
    )?;
    let start = Instant::now();
    let tx = db.transaction()?;
    {
        let mut words = tx.prepare("INSERT INTO search (words) VALUES (?1)")?;
        let mut han = tx.prepare("INSERT INTO han (text) VALUES (?1)")?;
        for index in 0..ROWS {
            let (en, zh) = if index % 100 == 0 {
                ("still waters", "安歇的水边")
            } else {
                ("green hills", "山丘上的树")
            };
            words.execute(params![format!("Synthetic entry {index} by the {en}")])?;
            han.execute(params![format!("测试条目{index}，{zh}")])?;
        }
    }
    tx.commit()?;
    let write_ms = start.elapsed().as_secs_f64() * 1000.0;

    let start = Instant::now();
    let english: u32 = db.query_row(
        "SELECT COUNT(*) FROM search WHERE search MATCH ?1",
        ["\"still waters\""],
        |row| row.get(0),
    )?;
    let chinese: u32 = db.query_row(
        "SELECT COUNT(*) FROM han WHERE han MATCH ?1",
        ["歇的水"],
        |row| row.get(0),
    )?;
    let query_ms = start.elapsed().as_secs_f64() * 1000.0;
    if english != 500 || chinese != 500 {
        return Err("unexpected full-text match count".into());
    }
    Ok(DatabaseValidation {
        engine: "SQLite FTS5".into(),
        rows: ROWS,
        write_ms,
        query_ms,
        matches: english + chinese,
    })
}

#[tauri::command]
pub async fn validate_storage(app: AppHandle) -> Result<DatabaseValidation, String> {
    let path = app.state::<DataDirectory>().0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let folder = tempfile::tempdir_in(path).map_err(|error| error.to_string())?;
        let db = Connection::open(folder.path().join("benchmark.sqlite3"))
            .map_err(|error| error.to_string())?;
        search_benchmark(db).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn validate_round_trip(directory: &Path) -> std::io::Result<usize> {
    let mut file = tempfile::NamedTempFile::new_in(directory)?;
    file.write_all(FILE_SAMPLE.as_bytes())?;
    file.as_file().sync_all()?;
    file.rewind()?;
    let mut received = String::new();
    file.read_to_string(&mut received)?;
    if received != FILE_SAMPLE {
        return Err(std::io::Error::other("round-trip data mismatch"));
    }
    Ok(received.len())
}

#[tauri::command]
pub async fn validate_file(app: AppHandle) -> Result<usize, String> {
    let path = app.state::<DataDirectory>().0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        validate_round_trip(&path).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn read_bounded_utf8(path: &Path) -> Result<usize, String> {
    let file = File::open(path).map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err("file-too-large".into());
    }
    std::str::from_utf8(&bytes).map_err(|error| error.to_string())?;
    Ok(bytes.len())
}

#[tauri::command]
pub async fn inspect_text_file(app: AppHandle) -> Result<Option<usize>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let selected = app
            .dialog()
            .file()
            .add_filter("UTF-8 text", &["txt"])
            .blocking_pick_file();
        let Some(file) = selected else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|error| error.to_string())?;
        read_bounded_utf8(&path).map(Some)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fts_indexes_realistic_row_count_and_finds_both_scripts() {
        let result = benchmark_in_memory().unwrap();
        assert_eq!((result.rows, result.matches), (ROWS, 1000));
    }

    #[test]
    fn native_round_trip_cleans_up_and_text_inspection_is_bounded() {
        let folder = tempfile::tempdir().unwrap();
        assert_eq!(
            validate_round_trip(folder.path()).unwrap(),
            FILE_SAMPLE.len()
        );
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0);

        let selected = folder.path().join("selected.txt");
        std::fs::write(&selected, FILE_SAMPLE).unwrap();
        assert_eq!(read_bounded_utf8(&selected).unwrap(), FILE_SAMPLE.len());
        std::fs::write(&selected, [0xff]).unwrap();
        assert!(read_bounded_utf8(&selected).is_err());
        std::fs::write(&selected, vec![b'a'; MAX_FILE_BYTES as usize + 1]).unwrap();
        assert_eq!(read_bounded_utf8(&selected).unwrap_err(), "file-too-large");
    }
}
