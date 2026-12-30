use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use rand::RngCore;
use serde::{Deserialize, Serialize};

fn default_port() -> u16 {
    22
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub auth: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub key_text: String,
    #[serde(default)]
    pub has_key: bool,
    #[serde(default)]
    pub key_passphrase: String,
}

pub fn is_valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn generate_id() -> String {
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    let mut out = String::with_capacity(32);
    for b in bytes {
        out.push_str(&format!("{:02x}", b));
    }
    out
}

pub fn validate(p: &Profile) -> Result<(), String> {
    if !p.id.is_empty() && !is_valid_id(&p.id) {
        return Err("invalid profile id: must be hex only".into());
    }
    if p.host.trim().is_empty() {
        return Err("host is required".into());
    }
    if p.username.trim().is_empty() {
        return Err("username is required".into());
    }
    if p.port == 0 {
        return Err("port must be between 1 and 65535".into());
    }
    if p.auth != "password" && p.auth != "key" {
        return Err("auth must be \"password\" or \"key\"".into());
    }
    Ok(())
}

pub fn profiles_path(dir: &Path) -> PathBuf {
    dir.join("profiles.json")
}

pub fn key_path(dir: &Path, id: &str) -> PathBuf {
    dir.join("keys").join(format!("{}.key", id))
}

#[cfg(unix)]
pub(crate) fn write_private(path: &Path, data: &[u8]) -> io::Result<()> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)?;
    f.write_all(data)?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    Ok(())
}

#[cfg(not(unix))]
pub(crate) fn write_private(path: &Path, data: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)?;
    f.write_all(data)?;
    Ok(())
}

fn read_profiles(dir: &Path) -> Result<Vec<Profile>, String> {
    let path = profiles_path(dir);
    match fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("failed to read profiles: {e}")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(format!("failed to read profiles: {e}")),
    }
}

fn write_profiles(dir: &Path, list: &[Profile]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(list).map_err(|e| format!("failed to serialize profiles: {e}"))?;
    write_private(&profiles_path(dir), text.as_bytes()).map_err(|e| format!("failed to write profiles: {e}"))
}

fn sanitized(dir: &Path, mut p: Profile) -> Profile {
    p.key_text = String::new();
    p.has_key = key_path(dir, &p.id).exists();
    p
}

pub fn list(dir: &Path) -> Result<Vec<Profile>, String> {
    let list = read_profiles(dir)?;
    Ok(list.into_iter().map(|p| sanitized(dir, p)).collect())
}

pub fn get(dir: &Path, id: &str) -> Result<Profile, String> {
    if !is_valid_id(id) {
        return Err("invalid profile id".into());
    }
    let list = read_profiles(dir)?;
    let mut p = list
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| format!("profile not found: {id}"))?;
    if p.key_text.is_empty() {
        if let Ok(text) = fs::read_to_string(key_path(dir, id)) {
            p.key_text = text;
        }
    }
    p.has_key = key_path(dir, id).exists();
    Ok(p)
}

pub fn save(dir: &Path, mut p: Profile) -> Result<Profile, String> {
    if p.id.is_empty() {
        p.id = generate_id();
    }
    validate(&p)?;

    if !p.key_text.is_empty() {
        write_private(&key_path(dir, &p.id), p.key_text.as_bytes())
            .map_err(|e| format!("failed to write key file: {e}"))?;
    }
    let has_key = key_path(dir, &p.id).exists();

    let mut list = read_profiles(dir)?;
    let stored = Profile {
        key_text: String::new(),
        has_key,
        ..p.clone()
    };
    if let Some(existing) = list.iter_mut().find(|x| x.id == stored.id) {
        *existing = stored.clone();
    } else {
        list.push(stored.clone());
    }
    write_profiles(dir, &list)?;
    Ok(stored)
}

pub fn delete(dir: &Path, id: &str) -> Result<(), String> {
    if !is_valid_id(id) {
        return Err("invalid profile id".into());
    }
    let mut list = read_profiles(dir)?;
    list.retain(|p| p.id != id);
    write_profiles(dir, &list)?;
    let key = key_path(dir, id);
    match fs::remove_file(&key) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("failed to remove key file: {e}")),
    }
    Ok(())
}
