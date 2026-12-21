const COMMANDS: &[&str] = &[
    "audio_length",
    "audio_part",
    "load_resources",
    "commit_resources",
    "read_resource_media",
    "personal_media_size",
    "load_progress",
    "commit_progress",
    "load_memory_state",
    "commit_memory_state",
    "load_bible_state",
    "load_bible_record",
    "write_bible_state",
    "save_verse_image",
    "snapshot_personal",
    "apply_personal",
    "transfer_token",
    "backup_status",
    "configure_backups",
    "write_backup",
    "open_storage_directory",
    "read_update",
    "update_preferences",
    "check_update",
    "download_update",
    "approve_update_recovery",
    "install_update",
    "load_profile",
    "save_profile",
    "complete_onboarding",
    "validate_storage",
    "validate_file",
    "inspect_text_file",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("could not generate Tauri app permissions");
}
