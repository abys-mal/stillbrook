use rusqlite::{backup::{Backup, StepResult}, Connection, OpenFlags};
use std::{fs, path::{Path, PathBuf}, thread, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};

pub fn directory(database: &Path) -> PathBuf {
    database.parent().unwrap_or_else(|| Path::new(".")).join("backups").join("pre-migration")
}

// The caller holds BEGIN IMMEDIATE on the live database throughout the snapshot and migration.
pub fn save(database: &Path, version: u32) -> Result<PathBuf, Box<dyn std::error::Error>> {
    save_in(database, version, &directory(database))
}

pub fn save_in(database: &Path, version: u32, folder: &Path) -> Result<PathBuf, Box<dyn std::error::Error>> {
    fs::create_dir_all(folder)?;
    let temporary = tempfile::Builder::new().prefix(".stillbrook-snapshot-").tempfile_in(folder)?;
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let source = Connection::open_with_flags(database, flags)?;
    let mut destination = Connection::open(temporary.path())?;
    {
        let backup = Backup::new(&source, &mut destination)?;
        let started = Instant::now();
        loop {
            match backup.step(256)? {
                StepResult::Done => break,
                StepResult::More => (),
                _ if started.elapsed() < Duration::from_secs(5) => thread::sleep(Duration::from_millis(20)),
                _ => return Err("The SQLite snapshot could not acquire a read lock.".into()),
            }
        }
    }
    // The recovery file must open independently of the live WAL and its shared-memory file.
    let journal: String = destination.query_row("PRAGMA journal_mode=DELETE", [], |row| row.get(0))?;
    if !journal.eq_ignore_ascii_case("delete") {
        return Err("SQLite could not make the recovery file self-contained.".into());
    }
    drop(destination);
    {
        let verify = Connection::open_with_flags(temporary.path(), flags)?;
        let saved: u32 = verify.pragma_query_value(None, "user_version", |row| row.get(0))?;
        let result: String = verify.pragma_query_value(None, "integrity_check", |row| row.get(0))?;
        if saved != version || result != "ok" {
            return Err("SQLite could not verify the recovery file and its source schema version.".into());
        }
    }
    temporary.as_file().sync_all()?;
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis();
    let suffix = temporary.path().file_name().and_then(|name| name.to_str())
        .and_then(|name| name.strip_prefix(".stillbrook-snapshot-")).ok_or("Missing snapshot identifier")?;
    let path = folder.join(format!("stillbrook-schema-{version}-{timestamp}-{suffix}.sqlite3"));
    temporary.persist_noclobber(&path)?;
    Ok(path)
}

