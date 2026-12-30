use std::collections::HashMap;
use std::sync::Arc;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

use crate::known_hosts;
use crate::profiles::{self, Profile};
use crate::sftp::RemoteEntry;
use crate::ssh::{self, AuthMethod, ConnectParams, EventFn, SshEvent, SshSession};

#[derive(Clone, Debug, Serialize)]
pub struct ConnectInfo {
    pub session_id: String,
    pub host_key_fingerprint: String,
    pub host_key_new: bool,
}

#[derive(Default)]
pub struct Sessions(pub Arc<Mutex<HashMap<String, SshSession>>>);

fn config_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|e| format!("failed to resolve app config dir: {e}"))
}

fn missing(session_id: &str) -> String {
    format!("session not found: {session_id}")
}

#[tauri::command]
pub fn profiles_list(app: AppHandle) -> Result<Vec<Profile>, String> {
    let dir = config_dir(&app)?;
    profiles::list(&dir)
}

#[tauri::command]
pub fn profile_save(app: AppHandle, profile: Profile) -> Result<Profile, String> {
    let dir = config_dir(&app)?;
    profiles::save(&dir, profile)
}

#[tauri::command]
pub fn profile_delete(app: AppHandle, id: String) -> Result<(), String> {
    let dir = config_dir(&app)?;
    profiles::delete(&dir, &id)
}

#[tauri::command]
pub fn hostkey_forget(app: AppHandle, host: String, port: u16) -> Result<(), String> {
    let dir = config_dir(&app)?;
    known_hosts::forget(&dir, &host, port)
}

#[tauri::command]
pub async fn ssh_connect(
    app: AppHandle,
    state: State<'_, Sessions>,
    id: String,
    cols: u16,
    rows: u16,
    on_event: Channel<SshEvent>,
) -> Result<ConnectInfo, String> {
    let dir = config_dir(&app)?;
    let profile = profiles::get(&dir, &id)?;
    let auth = if profile.auth == "key" {
        if profile.key_text.is_empty() {
            return Err("profile has no private key".into());
        }
        AuthMethod::PrivateKey(profile.key_text.clone())
    } else {
        AuthMethod::Password(profile.password.clone())
    };
    let params = ConnectParams {
        config_dir: dir,
        host: profile.host.clone(),
        port: profile.port,
        username: profile.username.clone(),
        auth,
    };
    let channel = on_event.clone();
    let on_event_fn: EventFn = Arc::new(move |ev| {
        let _ = channel.send(ev);
    });
    let (session, host_key) = ssh::connect(params, cols, rows, on_event_fn).await?;
    let session_id = profiles::generate_id();
    let info = ConnectInfo {
        session_id: session_id.clone(),
        host_key_fingerprint: host_key.fingerprint,
        host_key_new: host_key.is_new,
    };
    state.0.lock().await.insert(session_id, session);
    Ok(info)
}

#[tauri::command]
pub async fn ssh_write(
    state: State<'_, Sessions>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let sessions = state.0.lock().await;
    let session = sessions.get(&session_id).ok_or_else(|| missing(&session_id))?;
    session.write(&data).await
}

#[tauri::command]
pub async fn ssh_resize(
    state: State<'_, Sessions>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions = state.0.lock().await;
    let session = sessions.get(&session_id).ok_or_else(|| missing(&session_id))?;
    session.resize(cols, rows).await
}

#[tauri::command]
pub async fn ssh_disconnect(state: State<'_, Sessions>, session_id: String) -> Result<(), String> {
    let session = state.0.lock().await.remove(&session_id);
    match session {
        Some(s) => {
            s.close().await;
            Ok(())
        }
        None => Err(missing(&session_id)),
    }
}

#[tauri::command]
pub async fn sftp_home(state: State<'_, Sessions>, session_id: String) -> Result<String, String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.home().await
}

#[tauri::command]
pub async fn sftp_list(
    state: State<'_, Sessions>,
    session_id: String,
    path: String,
) -> Result<Vec<RemoteEntry>, String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.list(&path).await
}

#[tauri::command]
pub async fn sftp_read(
    state: State<'_, Sessions>,
    session_id: String,
    path: String,
) -> Result<String, String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.read_file(&path).await
}

#[tauri::command]
pub async fn sftp_write(
    state: State<'_, Sessions>,
    session_id: String,
    path: String,
    content: String,
) -> Result<(), String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.write_file(&path, &content).await
}

#[tauri::command]
pub async fn sftp_mkdir(
    state: State<'_, Sessions>,
    session_id: String,
    path: String,
) -> Result<(), String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.mkdir(&path).await
}

#[tauri::command]
pub async fn sftp_rename(
    state: State<'_, Sessions>,
    session_id: String,
    from: String,
    to: String,
) -> Result<(), String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.rename(&from, &to).await
}

#[tauri::command]
pub async fn sftp_remove(
    state: State<'_, Sessions>,
    session_id: String,
    path: String,
) -> Result<(), String> {
    let mut sessions = state.0.lock().await;
    let session = sessions
        .get_mut(&session_id)
        .ok_or_else(|| missing(&session_id))?;
    session.remove(&path).await
}
