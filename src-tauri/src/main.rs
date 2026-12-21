#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod backups;
mod bible;
mod creator;
mod memory;
mod migration_backup;
mod progress;
mod resources;
mod storage;
mod transfer;
mod update_state;
mod updates;
mod validation;

fn portable_folder(path: &std::path::Path) -> std::io::Result<std::fs::File> {
    std::fs::create_dir_all(path.join("WebView2"))?;
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path.join("stillbrook.lock"))?;
    lock.try_lock().map_err(std::io::Error::other)?;
    Ok(lock)
}

fn main() {
    let portable = cfg!(feature = "portable") || std::env::args_os().any(|arg| arg == "--portable");
    #[cfg(target_os = "windows")]
    if portable {
        // WebView2 gives this environment override priority over the builder data path.
        // Windows supports thread-safe environment mutation. Do it before initializing Tauri.
        unsafe { std::env::remove_var("WEBVIEW2_USER_DATA_FOLDER"); }
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            use tauri::Manager;
            use tauri_plugin_dialog::DialogExt;
            let adjacent = if portable {
                let exe = std::env::current_exe()?;
                let path = exe.parent().ok_or("Missing executable folder")?.join("Stillbrook Data");
                match portable_folder(&path) {
                    Ok(lock) => { app.manage(lock); Some(path) }
                    Err(error) => {
                        let handle = app.handle().clone();
                        app.dialog().message(format!("Stillbrook portable data is unavailable. Choose a writable folder and close any other portable instance.\n\n{error}"))
                            .title("Stillbrook").show(move |_| handle.exit(1));
                        return Ok(());
                    }
                }
            } else { None };
            let path = match std::env::var_os("STILLBROOK_DATA_DIR").filter(|_| !portable) {
                Some(value) if std::path::Path::new(&value).is_absolute() => value.into(),
                Some(_) => return Err("STILLBROOK_DATA_DIR must be absolute".into()),
                None => match &adjacent { Some(path) => path.clone(), None => app.path().app_local_data_dir()? },
            };
            std::fs::create_dir_all(&path)?;
            let active_profile = match update_state::UpdateState::shared_profile(&path) {
                Ok(file) => file,
                Err(_) => {
                    let handle = app.handle().clone();
                    app.dialog().message("Stillbrook is preparing an application update for this data folder. Wait for setup to complete before opening this profile.")
                        .title("Stillbrook update").show(move |_| handle.exit(1));
                    return Ok(());
                }
            };
            let db = match storage::Storage::open(&path.join("stillbrook.sqlite3")) {
                Ok(db) => db,
                Err(error) => {
                    let handle = app.handle().clone();
                    app.dialog().message(format!("Stillbrook could not open the local profile. Close other Stillbrook windows and check that the data folder is writable and has free space. If an upgrade is pending, keep the original database and any recovery copies.\n\nData folder: {}\n{error}", path.display()))
                        .title("Stillbrook storage recovery").show(move |_| handle.exit(1));
                    return Ok(());
                }
            };
            let startup_theme = db.startup_theme();
            app.manage(db);
            app.manage(backups::BackupLock(std::sync::Mutex::new(())));
            app.manage(update_state::UpdateState::new(path.clone()));
            app.manage(validation::DataDirectory(path));
            app.manage(updates::Portable(portable));
            app.manage(updates::ActiveProfile(std::sync::Mutex::new(active_profile)));
            let window = &app.config().app.windows[0];
            let mut builder = tauri::WebviewWindowBuilder::from_config(app, window)?;
            if let Some(path) = adjacent { builder = builder.data_directory(path.join("WebView2")); }
            match startup_theme {
                Some("dark") => builder = builder.theme(Some(tauri::Theme::Dark))
                    .background_color(tauri::webview::Color(32, 38, 34, 255))
                    .initialization_script("window.__stillbrookStartupTheme = 'dark'"),
                Some("light") => builder = builder.theme(Some(tauri::Theme::Light))
                    .initialization_script("window.__stillbrookStartupTheme = 'light'"),
                _ => builder = builder.initialization_script("window.__stillbrookStartupTheme = 'system'"),
            }
            builder.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio::audio_length,
            audio::audio_part,
            resources::load_resources,
            resources::commit_resources,
            resources::read_resource_media,
            resources::personal_media_size,
            progress::load_progress,
            progress::commit_progress,
            memory::load_memory_state,
            memory::commit_memory_state,
            bible::load_bible_state,
            bible::load_bible_record,
            bible::write_bible_state,
            creator::save_verse_image,
            transfer::snapshot_personal,
            transfer::apply_personal,
            transfer::transfer_token,
            backups::backup_status,
            backups::configure_backups,
            backups::write_backup,
            backups::open_storage_directory,
            updates::read_update,
            updates::update_preferences,
            updates::check_update,
            updates::download_update,
            updates::approve_update_recovery,
            updates::install_update,
            storage::load_profile,
            storage::save_profile,
            storage::complete_onboarding,
            validation::validate_storage,
            validation::validate_file,
            validation::inspect_text_file
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Stillbrook");
}

#[cfg(test)]
mod portable_tests {
    use super::portable_folder;

    #[test]
    fn portable_folder_reports_unusable_paths_and_excludes_second_launches() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("Stillbrook Data");
        std::fs::write(&path, b"not a directory").unwrap();
        assert!(portable_folder(&path).is_err());
        std::fs::remove_file(&path).unwrap();
        let first = portable_folder(&path).unwrap();
        assert!(path.join("WebView2").is_dir());
        assert!(portable_folder(&path).is_err());
        drop(first);
        assert!(portable_folder(&path).is_ok());
    }
}
