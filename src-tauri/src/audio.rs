use reqwest::{Client, Url, header};
use std::sync::OnceLock;
use std::time::Duration;
use tauri::ipc::Response;

const MAX_SIZE: u64 = 48 * 1024 * 1024;
const CHUNK: u64 = 512 * 1024;

fn media_url(input: &str) -> Result<Url, String> {
    let url = Url::parse(input).map_err(|_| "Invalid recording URL")?;
    let allowed = match url.host_str() {
        Some("www.audiotreasure.com") => url.path().starts_with("/content/WEBD_AT/"),
        Some("media.fhl.net") => url.path().starts_with("/unv1/"),
        Some("publicdomainaudiobibles.com") => url.path().starts_with("/content/mp3/Hymns/"),
        Some("account-media.s3.amazonaws.com") => url.path().starts_with("/13123/uploaded/"),
        _ => false,
    };
    if !allowed
        || url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.path().ends_with(".mp3")
    {
        return Err("Recording URL is outside the approved publishers".into());
    }
    Ok(url)
}

fn client() -> Result<&'static Client, String> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(18))
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

#[tauri::command]
pub async fn audio_length(url: String) -> Result<u64, String> {
    let url = media_url(&url)?;
    let choir = url.host_str() == Some("account-media.s3.amazonaws.com");
    let response = client()?
        .head(url)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    let headers = response.headers();
    let length = headers
        .get(header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| (512..=MAX_SIZE).contains(value));
    let audio = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value.starts_with("audio/")
                || choir && matches!(value, "application/octet-stream" | "binary/octet-stream")
        });
    if response.status().is_success() && audio {
        return length.ok_or_else(|| "Unrecognized recording size".into());
    }
    Err("Recording unavailable".into())
}

#[tauri::command]
pub async fn audio_part(
    url: String,
    start: u64,
    size: u64,
    total: u64,
) -> Result<Response, String> {
    if !(1..=CHUNK).contains(&size)
        || !(512..=MAX_SIZE).contains(&total)
        || start > total.saturating_sub(size)
        || size > total
    {
        return Err("Invalid recording range".into());
    }
    let first = start;
    let last = start + size - 1;
    let mut response = client()?
        .get(media_url(&url)?)
        .header(header::RANGE, format!("bytes={first}-{last}"))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    let expected = format!("bytes {first}-{last}/{total}");
    if response.status() != reqwest::StatusCode::PARTIAL_CONTENT
        || response.content_length() != Some(size)
        || response
            .headers()
            .get(header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            != Some(expected.as_str())
    {
        return Err("Publisher returned an unexpected recording range".into());
    }
    let mut body = Vec::with_capacity(size as usize);
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        if body.len() + chunk.len() > size as usize {
            return Err("Recording range exceeded its expected size".into());
        }
        body.extend_from_slice(&chunk);
    }
    if body.len() != size as usize {
        return Err("Incomplete recording range".into());
    }
    Ok(Response::new(body))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transfers_are_limited_to_approved_https_recordings() {
        assert!(media_url("https://media.fhl.net/unv1/19/19_023.mp3").is_ok());
        assert!(
            media_url("https://www.audiotreasure.com/content/WEBD_AT/01_Genesis_01.mp3").is_ok()
        );
        assert!(media_url("https://media.fhl.net/else/19_023.mp3").is_err());
        assert!(media_url("https://example.com/unv1/19/19_023.mp3").is_err());
        assert!(media_url("https://user@media.fhl.net/unv1/19/19_023.mp3").is_err());
        assert!(media_url("http://media.fhl.net/unv1/19/19_023.mp3").is_err());
    }
}
