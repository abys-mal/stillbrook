use crate::update_state::{CachedRelease, DAY, Mode, PACKAGE_LIMIT, Phase, Preferences, RETRY, UpdateState, now};
use reqwest::{Url, redirect};
use serde::{Deserialize, Serialize};
use std::{fs::File, future::Future, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, Updater, UpdaterExt};

pub struct Portable(pub bool);
pub struct ActiveProfile(pub Mutex<File>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    current_version: String,
    configured: bool,
    portable: bool,
    portable_url: Option<String>,
    channel: &'static str,
    mode: Mode,
    disabled: bool,
    last_check: Option<u64>,
    version: Option<String>,
    notes: Option<String>,
    date: Option<String>,
    ready: bool,
    announce: bool,
    auto_download: bool,
    phase: Phase,
}

struct Trust {
    hosts: Vec<String>,
    private: bool,
}

fn https(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some() && url.username().is_empty() && url.password().is_none()
}

fn allowed(url: &Url, hosts: &[String]) -> bool {
    https(url) && url.host_str().is_some_and(|host| hosts.iter().any(|value| value == host))
}

fn trust(app: &AppHandle) -> Option<Trust> {
    let config = app.config().plugins.0.get("updater")?;
    if config["pubkey"].as_str()?.trim().is_empty() || config["requireSignedVersion"].as_bool() != Some(true) ||
        ["dangerousInsecureTransportProtocol", "dangerousAcceptInvalidCerts", "dangerousAcceptInvalidHostnames"]
            .iter().any(|key| config[key].as_bool() == Some(true)) {
        return None;
    }
    let mut hosts = Vec::new();
    for endpoint in config["endpoints"].as_array()? {
        let url = Url::parse(endpoint.as_str()?).ok()?;
        if !https(&url) { return None; }
        if let Some(host) = url.host_str() { hosts.push(host.to_owned()); }
    }
    if hosts.is_empty() { return None; }
    if hosts.iter().any(|host| host == "github.com") {
        hosts.extend(["objects.githubusercontent.com", "release-assets.githubusercontent.com"].map(String::from));
    }
    let private = app.config().plugins.0.get("stillbrookUpdates")
        .and_then(|value| value["channel"].as_str()) == Some("private");
    Some(Trust { hosts, private })
}

fn updater(app: &AppHandle, trust: &Trust, timeout: u64) -> Result<Updater, String> {
    let hosts = trust.hosts.clone();
    let private = trust.private;
    app.updater_builder().timeout(Duration::from_secs(timeout))
        .version_comparator(move |current, release| release.version > current && (private || release.version.pre.is_empty()))
        .configure_client(move |builder| {
            trusted_client(builder, hosts.clone())
        }).build().map_err(|_| "update-unconfigured".into())
}

fn trusted_client(builder: reqwest::ClientBuilder, hosts: Vec<String>) -> reqwest::ClientBuilder {
    builder.https_only(true).redirect(redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() < 5 && allowed(attempt.url(), &hosts) { attempt.follow() }
        else { attempt.error("untrusted update redirect") }
    }))
}

async fn receive_package(
    client: reqwest::Client, update: &Update, limit: usize,
    progress: impl Fn(Phase),
) -> Result<Vec<u8>, String> {
    use reqwest::header::{ACCEPT, CONTENT_LENGTH, HeaderValue};
    let failed = |_| "update-download-or-signature".to_owned();
    let mut headers = update.headers.clone();
    headers.entry(ACCEPT).or_insert(HeaderValue::from_static("application/octet-stream"));
    let mut response = client.get(update.download_url.clone()).headers(headers).send().await.map_err(failed)?;
    if !response.status().is_success() { return Err("update-download-or-signature".into()); }
    let total = response.headers().get(CONTENT_LENGTH).and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    if total.is_some_and(|length| length > limit as u64) { return Err("update-too-large".into()); }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(failed)? {
        let needed = bytes.len().checked_add(chunk.len()).ok_or("update-too-large")?;
        if needed > limit { return Err("update-too-large".into()); }
        if needed > bytes.capacity() {
            let capacity = bytes.capacity().saturating_mul(2).max(needed).min(limit);
            bytes.try_reserve_exact(capacity - bytes.len()).map_err(|_| "update-download-or-signature")?;
        }
        bytes.extend_from_slice(&chunk);
        progress(Phase::Downloading { received: bytes.len(), total });
    }
    progress(Phase::Verifying);
    update.verify(&bytes).map_err(|_| "update-download-or-signature")?;
    Ok(bytes)
}

fn restore(app: &AppHandle, release: &CachedRelease, seconds: u64) -> Result<Update, String> {
    let trust = trust(app).ok_or("update-unconfigured")?;
    let update = updater(app, &trust, seconds)?.restore_update(release.manifest.clone())
        .map_err(|_| "update-manifest")?.ok_or("update-ineligible")?;
    if update.version != release.version || update.signature.trim().is_empty() || !allowed(&update.download_url, &trust.hosts) {
        return Err("update-ineligible".into());
    }
    Ok(update)
}

fn status(app: &AppHandle, prefs: Preferences) -> UpdateStatus {
    let state = app.state::<UpdateState>();
    let portable = app.state::<Portable>().0;
    let trust = trust(app);
    let configured = trust.is_some();
    let channel = if trust.as_ref().is_some_and(|value| value.private) { "private" } else { "stable" };
    let release = prefs.release.as_ref().filter(|item| !prefs.disabled && configured && restore(app, item, 25).is_ok());
    let announce = release.is_some_and(|value| prefs.announce(&value.version, now()));
    let ready = release.is_some() && prefs.ready && !portable;
    let portable_url = if portable && configured {
        app.config().plugins.0.get("stillbrookUpdates")
            .and_then(|value| value["portableUrl"].as_str())
            .and_then(|value| Url::parse(value).ok())
            .filter(|url| trust.as_ref().is_some_and(|value| allowed(url, &value.hosts)))
            .map(|url| url.to_string())
    } else { None };
    UpdateStatus {
        current_version: app.package_info().version.to_string(), configured, portable, portable_url,
        channel, mode: prefs.mode, disabled: prefs.disabled, last_check: prefs.last_check,
        version: release.map(|value| value.version.clone()),
        notes: release.and_then(|value| value.notes.clone()), date: release.and_then(|value| value.date.clone()),
        ready, announce,
        auto_download: announce && !ready && !portable && prefs.mode == Mode::Download && now() >= prefs.retry_download,
        phase: if prefs.disabled { Phase::Idle } else { state.phase.lock().map(|value| value.clone()).unwrap_or_default() },
    }
}

#[tauri::command]
pub async fn read_update(app: AppHandle) -> Result<UpdateStatus, String> {
    Ok(status(&app, app.state::<UpdateState>().read()?))
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum PreferenceAction {
    Mode { mode: Mode },
    Disable,
    Enable,
    Remind,
    Skip,
    Cancel,
}

#[tauri::command]
pub async fn update_preferences(app: AppHandle, action: PreferenceAction) -> Result<UpdateStatus, String> {
    let state = app.state::<UpdateState>();
    let prefs = state.edit(|prefs| {
        match action {
            PreferenceAction::Mode { mode } if !prefs.disabled && mode != prefs.mode => {
                prefs.mode = mode;
                prefs.generation = prefs.generation.saturating_add(1);
            }
            PreferenceAction::Disable if !prefs.disabled => {
                prefs.disabled = true;
                prefs.generation = prefs.generation.saturating_add(1);
                prefs.release = None;
                prefs.ready = false;
                state.clear_package();
            }
            PreferenceAction::Enable if prefs.disabled => {
                prefs.disabled = false;
                prefs.generation = prefs.generation.saturating_add(1);
                prefs.next_check = 0;
            }
            PreferenceAction::Cancel if !prefs.disabled => {
                prefs.generation = prefs.generation.saturating_add(1);
            }
            PreferenceAction::Remind if !prefs.disabled => {
                prefs.reminded_version = prefs.release.as_ref().map(|value| value.version.clone());
                prefs.remind_after = now() + DAY;
            }
            PreferenceAction::Skip if !prefs.disabled => {
                prefs.skip = prefs.release.as_ref().map(|value| value.version.clone());
            }
            _ => {}
        }
        Ok(prefs.clone())
    })?;
    Ok(status(&app, prefs))
}

async fn until_disabled<T>(state: &UpdateState, generation: u64, future: impl Future<Output = T>) -> Result<T, String> {
    let mut future = std::pin::pin!(future);
    loop {
        state.read()?.accept(generation)?;
        if let Ok(result) = tokio::time::timeout(Duration::from_millis(300), future.as_mut()).await {
            state.read()?.accept(generation)?;
            return Ok(result);
        }
    }
}

#[tauri::command]
pub async fn check_update(app: AppHandle, manual: Option<bool>) -> Result<UpdateStatus, String> {
    let state = app.state::<UpdateState>();
    let prefs = state.read()?;
    let manual = manual.unwrap_or(true);
    let Some(trust) = trust(&app) else { return Ok(status(&app, prefs)); };
    if prefs.disabled || !manual && !prefs.automatic_due(now()) { return Ok(status(&app, prefs)); }
    let _lease = state.lease()?;
    let selected = state.edit(|prefs| {
        if prefs.disabled || !manual && !prefs.automatic_due(now()) { return Ok(None); }
        prefs.next_check = now() + RETRY;
        Ok(Some(prefs.generation))
    })?;
    let Some(generation) = selected else { return Ok(status(&app, state.read()?)); };
    let fetch = updater(&app, &trust, 25)?;
    state.set_phase(Phase::Checking);
    let result = until_disabled(&state, generation, fetch.check()).await;
    state.set_phase(Phase::Idle);
    let fetched = match result? {
        Ok(update) => update,
        Err(_) => {
            state.edit(|prefs| {
                prefs.accept(generation)?;
                prefs.failures = (prefs.failures + 1).min(6);
                prefs.next_check = now() + (RETRY << (prefs.failures - 1));
                Ok(())
            })?;
            return Err("update-check-failed".into());
        }
    };
    if fetched.as_ref().is_some_and(|update| !allowed(&update.download_url, &trust.hosts) || update.signature.trim().is_empty()) {
        return Err("update-ineligible".into());
    }
    let prefs = state.edit(|prefs| {
        prefs.accept(generation)?;
        let same = match (&prefs.release, &fetched) {
            (Some(previous), Some(next)) => previous.manifest == next.raw_json,
            _ => false,
        };
        if !same {
            state.clear_package();
            prefs.ready = false;
            prefs.retry_download = 0;
        }
        prefs.release = fetched.map(|update| CachedRelease { version: update.version,
            notes: update.body.map(|notes| notes.chars().take(12_000).collect()),
            date: update.date.map(|date| date.to_string()), manifest: update.raw_json });
        prefs.last_check = Some(now());
        prefs.next_check = now() + DAY;
        prefs.failures = 0;
        Ok(prefs.clone())
    })?;
    Ok(status(&app, prefs))
}

#[tauri::command]
pub async fn download_update(app: AppHandle, version: String, automatic: bool) -> Result<UpdateStatus, String> {
    let state = app.state::<UpdateState>();
    let prefs = state.read()?;
    if prefs.disabled { return Err("updates-disabled".into()); }
    if app.state::<Portable>().0 { return Err("update-portable".into()); }
    let _lease = state.lease()?;
    let (generation, release) = state.edit(|prefs| {
        prefs.accept(prefs.generation)?;
        if automatic && (prefs.mode != Mode::Download || !prefs.announce(&version, now()) || prefs.retry_download > now()) {
            return Err("update-not-due".into());
        }
        let release = prefs.release.as_ref().filter(|item| item.version == version).cloned().ok_or("update-check-required")?;
        prefs.retry_download = now() + RETRY;
        Ok((prefs.generation, release))
    })?;
    let update = restore(&app, &release, 25)?;
    let trust = trust(&app).ok_or("update-unconfigured")?;
    let client = trusted_client(reqwest::Client::builder(), trust.hosts)
        .user_agent("Stillbrook updater")
        .no_gzip().no_brotli().no_deflate().no_zstd()
        .connect_timeout(Duration::from_secs(25)).timeout(Duration::from_secs(600))
        .build().map_err(|_| "update-download-or-signature")?;
    state.set_phase(Phase::Downloading { received: 0, total: None });
    let result = until_disabled(&state, generation, receive_package(client, &update, PACKAGE_LIMIT,
        |phase| state.set_phase(phase))).await;
    state.set_phase(Phase::Idle);
    let bytes = result??;
    let prefs = state.edit(|prefs| {
        prefs.accept(generation)?;
        state.save_package(&bytes)?;
        prefs.ready = true;
        Ok(prefs.clone())
    })?;
    Ok(status(&app, prefs))
}

// The trusted webview reports a verified IndexedDB recovery copy while holding the transfer lock.
// SQLite and package eligibility are checked independently again during installation.
#[tauri::command]
pub async fn approve_update_recovery(app: AppHandle, version: String, receipt: String) -> Result<(), String> {
    let state = app.state::<UpdateState>();
    let prefs = state.read()?;
    prefs.accept(prefs.generation)?;
    if app.state::<Portable>().0 { return Err("update-portable".into()); }
    if !prefs.ready || !prefs.release.is_some_and(|release| release.version == version) {
        return Err("update-download-required".into());
    }
    if receipt.len() != 36 || !receipt.bytes().all(|value| value.is_ascii_hexdigit() || value == b'-') {
        return Err("update-recovery-required".into());
    }
    *state.recovery.lock().map_err(|_| "update-recovery-required")? = Some((version, receipt, prefs.generation));
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: AppHandle, version: String, receipt: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || install(&app, &version, receipt.as_deref()))
        .await.map_err(|_| "update-install-failed")?
}

fn install(app: &AppHandle, version: &str, receipt: Option<&str>) -> Result<(), String> {
    let state = app.state::<UpdateState>();
    let prefs = state.read()?;
    if prefs.disabled { return Err("updates-disabled".into()); }
    if app.state::<Portable>().0 { return Err("update-portable".into()); }
    let _lease = state.lease()?;
    let release = prefs.release.filter(|entry| entry.version == version && prefs.ready).ok_or("update-download-required")?;
    let approved = state.recovery.lock().map_err(|_| "update-recovery-required")?.take();
    if !approved.is_some_and(|(prepared_version, token, generation)|
        prepared_version == version && Some(token.as_str()) == receipt && generation == prefs.generation) {
        return Err("update-recovery-required".into());
    }
    let update = restore(app, &release, 25)?;
    let bytes = state.read_package().map_err(|_| "update-download-required")?;
    if update.verify(&bytes).is_err() {
        state.edit(|current| {
            current.accept(prefs.generation)?;
            current.ready = false;
            state.clear_package();
            Ok(())
        })?;
        return Err("update-download-or-signature".into());
    }
    let active = app.state::<ActiveProfile>();
    let lock = active.0.lock().map_err(|_| "update-profile-busy")?;
    lock.unlock().map_err(|_| "update-profile-busy")?;
    if lock.try_lock().is_err() {
        lock.lock_shared().map_err(|_| "update-profile-busy")?;
        return Err("update-profile-busy".into());
    }
    state.set_phase(Phase::Preparing);
    let result = (|| {
        state.read()?.accept(prefs.generation)?;
        let data = app.state::<crate::validation::DataDirectory>();
        let storage = app.state::<crate::storage::Storage>();
        let mut db = storage.0.lock().map_err(|_| "update-snapshot-failed")?;
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(|_| "update-snapshot-failed")?;
        let schema: u32 = tx.pragma_query_value(None, "user_version", |row| row.get(0)).map_err(|_| "update-snapshot-failed")?;
        crate::migration_backup::save_in(&data.0.join("stillbrook.sqlite3"), schema, &data.0.join("backups").join("pre-update"))
            .map_err(|_| "update-snapshot-failed")?;
        // Linearize the final native handoff with the user's master setting.
        state.edit(|current| {
            current.accept(prefs.generation)?;
            state.set_phase(Phase::Installing);
            update.restart_after_install(false).install(bytes).map_err(|_| "update-install-failed".into())
        })
    })();
    state.set_phase(Phase::Idle);
    lock.unlock().map_err(|_| "update-profile-busy")?;
    lock.lock_shared().map_err(|_| "update-profile-busy")?;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn official_verifier_accepts_version_bound_signature_and_rejects_invalid_inputs() {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), json!({
            "pubkey": include_str!("../fixtures/update-public.txt").trim(),
            "endpoints": ["https://example.invalid/stillbrook-test"],
            "requireSignedVersion": true
        }));
        let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
        let updater = app.updater_builder().version_comparator(|current, release|
            release.version > current && release.version.pre.is_empty()).build().unwrap();
        let mut manifest = json!({
            "version": "2.0.0", "url": "https://example.invalid/stillbrook-test.exe",
            "signature": include_str!("../fixtures/update-signature.txt").trim(),
        });
        let update = updater.restore_update(manifest.clone()).unwrap().unwrap();
        assert!(update.verify(b"stillbrook signing fixture").is_ok());
        assert!(update.verify(b"modified signing fixture").is_err());
        assert!(update.install(b"modified signing fixture").is_err());
        manifest["version"] = json!("3.0.0");
        assert!(updater.restore_update(manifest.clone()).unwrap().unwrap().verify(b"stillbrook signing fixture").is_err());
        manifest["version"] = json!("3.0.0-preview.1");
        assert!(updater.restore_update(manifest.clone()).unwrap().is_none());
        manifest["version"] = json!("0.0.0");
        assert!(updater.restore_update(manifest.clone()).unwrap().is_none());
        assert!(updater.restore_update(json!({"version": "invalid"})).is_err());
        manifest["version"] = json!("2.0.0");
        manifest.as_object_mut().unwrap().remove("signature");
        assert!(updater.restore_update(manifest.clone()).is_err());
        manifest["signature"] = json!("not the key signature");
        assert!(updater.restore_update(manifest).unwrap().unwrap().verify(b"stillbrook signing fixture").is_err());
    }

    #[test]
    #[ignore = "requires an installer, its update manifest and a public updater configuration"]
    fn verifies_staged_release_signature() {
        let path = |name| std::env::var_os(name).map(std::path::PathBuf::from).expect(name);
        let read = |name| std::fs::read(path(name)).expect(name);
        let config: serde_json::Value = serde_json::from_slice(&read("STILLBROOK_VERIFY_CONFIG")).unwrap();
        assert_eq!(config["plugins"]["updater"]["requireSignedVersion"], true);
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), config["plugins"]["updater"].clone());
        let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
        let updater = app.updater_builder().version_comparator(|_, _| true).build().unwrap();
        let manifest = serde_json::from_slice(&read("STILLBROOK_VERIFY_MANIFEST")).unwrap();
        let update = updater.restore_update(manifest).unwrap().unwrap();
        update.verify(&read("STILLBROOK_VERIFY_INSTALLER")).expect("Installer signature, public key or signed version mismatch");
        std::fs::OpenOptions::new().write(true).create_new(true).open(path("STILLBROOK_VERIFY_RECEIPT"))
            .and_then(|mut file| std::io::Write::write_all(&mut file, b"verified")).unwrap();
    }

    #[test]
    fn disabling_from_another_process_cancels_late_work_and_blocks_followup() {
        tauri::async_runtime::block_on(async {
            let root = tempfile::tempdir().unwrap();
            let client = UpdateState::new(root.path().to_path_buf());
            let other = UpdateState::new(root.path().to_path_buf());
            let calls = std::sync::atomic::AtomicUsize::new(0);
            let held = until_disabled(&client, 0, async {
                calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                other.edit(|prefs| {
                    prefs.disabled = true;
                    prefs.generation += 1;
                    Ok(())
                }).unwrap();
                tokio::time::sleep(Duration::from_millis(1000)).await;
                "late-backend-result"
            }).await;
            assert!(held.is_err());
            let blocked = until_disabled(&client, 0, async {
                calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            }).await;
            assert!(blocked.is_err());
            assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
            assert!(!client.read().unwrap().automatic_due(now()));
        });
    }

    #[test]
    #[ignore = "requires the disposable loopback TLS fixture in tools/update-https-fixture.mjs"]
    fn signed_download_with_controlled_https_endpoint() {
        tauri::async_runtime::block_on(async {
            let endpoint = std::env::var("STILLBROOK_QA_ENDPOINT").unwrap();
            let pem = std::fs::read(std::env::var_os("STILLBROOK_QA_CERT_PEM").unwrap()).unwrap();
            let root = reqwest::Certificate::from_pem(&pem).unwrap();
            let mut context = tauri::test::mock_context(tauri::test::noop_assets());
            context.config_mut().plugins.0.insert("updater".into(), json!({
                "pubkey": include_str!("../fixtures/update-public.txt").trim(),
                "endpoints": [endpoint],
                "requireSignedVersion": true
            }));
            let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
            let hosts = vec!["127.0.0.1".to_owned()];
            let client = trusted_client(reqwest::Client::builder(), hosts).add_root_certificate(root.clone())
                .timeout(Duration::from_secs(5)).build().unwrap();
            let updater = app.updater_builder().timeout(Duration::from_secs(5)).configure_client(move |client|
                client.https_only(true).add_root_certificate(root.clone())).build().unwrap();
            let profile = tempfile::tempdir().unwrap();
            let state = UpdateState::new(profile.path().to_path_buf());
            let mut update = until_disabled(&state, 0, updater.check()).await.unwrap().unwrap().unwrap();
            for (scenario, expected) in [("length", "update-too-large"), ("chunked", "update-too-large"),
                ("no-length", "update-too-large"), ("short", "update-download-or-signature"),
                ("corrupt", "update-download-or-signature")] {
                update.download_url.set_query(Some(scenario));
                assert_eq!(receive_package(client.clone(), &update, 128, |_| {}).await.unwrap_err(), expected, "{scenario}");
                assert!(!state.read().unwrap().ready);
                assert!(state.read_package().is_err());
            }
            update.download_url.set_query(Some("valid"));
            let verified = receive_package(client.clone(), &update, 128, |_| {}).await.unwrap();
            assert_eq!(verified, b"stillbrook signing fixture");
            let signature = std::mem::replace(&mut update.signature, "invalid signature".into());
            assert!(receive_package(client.clone(), &update, 128, |_| {}).await.is_err());
            update.signature = signature;
            update.download_url.set_query(Some("disabled"));
            let disabled = until_disabled(&state, 0, receive_package(client.clone(), &update, 4096, |phase| {
                if matches!(phase, Phase::Downloading { .. }) {
                    state.edit(|prefs| { prefs.disabled = true; prefs.generation = 1; Ok(()) }).unwrap();
                }
            })).await;
            assert_eq!(disabled.unwrap_err(), "updates-disabled");
            assert!(!state.read().unwrap().ready);
            assert!(state.read_package().is_err());
            assert!(until_disabled(&state, 0, updater.check()).await.is_err());
            assert!(until_disabled(&state, 0, receive_package(client, &update, 128, |_| {})).await.is_err());
        });
    }

    #[test]
    fn endpoints_and_artifacts_require_https_and_allowed_origins() {
        let hosts = vec!["github.com".into(), "release-assets.githubusercontent.com".into()];
        for url in ["http://github.com/update", "https://github.com.other.test/update", "https://user@github.com/update"] {
            assert!(!allowed(&Url::parse(url).unwrap(), &hosts));
        }
        assert!(allowed(&Url::parse("https://release-assets.githubusercontent.com/update").unwrap(), &hosts));
    }
}
