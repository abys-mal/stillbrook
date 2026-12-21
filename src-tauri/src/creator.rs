use std::{io::Write, path::Path};
use tauri::{
    AppHandle,
    ipc::{InvokeBody, Request},
};
use tauri_plugin_dialog::DialogExt;

const MAX_BYTES: usize = 64 * 1024 * 1024;

fn image_format(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() > MAX_BYTES {
        return None;
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        && bytes.ends_with(b"\x00\x00\x00\x00IEND\xaeB\x60\x82")
    {
        return Some(("PNG image", "png"));
    }
    if bytes.starts_with(b"\xff\xd8\xff") && bytes.ends_with(b"\xff\xd9") {
        return Some(("JPEG image", "jpg"));
    }
    None
}

fn write_image(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let parent = target
        .parent()
        .ok_or_else(|| std::io::Error::other("No save folder"))?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    file.persist(target)?;
    Ok(())
}

#[tauri::command]
pub async fn save_verse_image(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected image bytes".into());
    };
    let (label, extension) = image_format(bytes).ok_or("Invalid image export")?;
    let name = request
        .headers()
        .get("stillbrook-filename")
        .and_then(|value| value.to_str().ok())
        .filter(|value| {
            value.len() <= 90
                && value.starts_with("stillbrook-")
                && value.ends_with(&format!(".{extension}"))
                && value
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'.')
        })
        .map(str::to_owned)
        .unwrap_or_else(|| format!("stillbrook-verse.{extension}"));
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = app
            .dialog()
            .file()
            .set_title(label)
            .set_file_name(name)
            .add_filter(label, &[extension])
            .blocking_save_file()
        else {
            return Ok(false);
        };

        let path = path.into_path().map_err(|error| error.to_string())?;
        let expected_extension = path
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|value| {
                value.eq_ignore_ascii_case(extension)
                    || (extension == "jpg" && value.eq_ignore_ascii_case("jpeg"))
            });
        if !expected_extension {
            return Err("File extension does not match the image format".into());
        }
        write_image(&path, &bytes).map_err(|error| error.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_image_signatures_and_writes_exact_bytes_to_chosen_file() {
        let png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x00IEND\xaeB\x60\x82";
        let jpeg = b"\xff\xd8\xff\x00\xff\xd9";
        assert_eq!(image_format(png).unwrap().1, "png");
        assert_eq!(image_format(jpeg).unwrap().1, "jpg");
        assert!(image_format(&png[..8]).is_none());
        let directory = tempfile::tempdir().unwrap();
        let target = directory.path().join("verse.jpg");
        write_image(&target, jpeg).unwrap();
        assert_eq!(std::fs::read(target).unwrap(), jpeg);
    }
}
