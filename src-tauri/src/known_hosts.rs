use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::profiles::write_private;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct KnownHost {
    #[serde(default)]
    pub algorithm: String,
    #[serde(default)]
    pub key_b64: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostKeyInfo {
    pub fingerprint: String,
    pub is_new: bool,
}

pub fn known_hosts_path(dir: &Path) -> PathBuf {
    dir.join("known_hosts.json")
}

fn entry_key(host: &str, port: u16) -> String {
    format!("{}:{}", host.trim(), port)
}

fn read_store(dir: &Path) -> Result<BTreeMap<String, KnownHost>, String> {
    match fs::read_to_string(known_hosts_path(dir)) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("failed to read known hosts: {e}")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(format!("failed to read known hosts: {e}")),
    }
}

fn write_store(dir: &Path, map: &BTreeMap<String, KnownHost>) -> Result<(), String> {
    let text = serde_json::to_string_pretty(map)
        .map_err(|e| format!("failed to serialize known hosts: {e}"))?;
    write_private(&known_hosts_path(dir), text.as_bytes())
        .map_err(|e| format!("failed to write known hosts: {e}"))
}

/// `SHA256:` + base64(sha256(key_blob)) without `=` padding.
pub fn fingerprint(key_blob: &[u8]) -> String {
    let digest = Sha256::digest(key_blob);
    let b64 = base64::engine::general_purpose::STANDARD.encode(digest);
    format!("SHA256:{}", b64.trim_end_matches('='))
}

/// Trust-on-first-use host key verification.
/// `key_b64` is the base64 SSH public key blob as found in known_hosts.
pub fn verify(
    dir: &Path,
    host: &str,
    port: u16,
    algorithm: &str,
    key_b64: &str,
) -> Result<HostKeyInfo, String> {
    let blob = base64::engine::general_purpose::STANDARD
        .decode(key_b64)
        .unwrap_or_else(|_| key_b64.as_bytes().to_vec());
    let fp = fingerprint(&blob);
    let key = entry_key(host, port);
    let mut store = read_store(dir)?;
    if let Some(existing) = store.get(&key) {
        if existing.algorithm == algorithm && existing.key_b64 == key_b64 {
            return Ok(HostKeyInfo {
                fingerprint: fp,
                is_new: false,
            });
        }
        return Err(format!(
            "host key mismatch for {}:{} — use \"Forget host key\" if the server really changed",
            host.trim(),
            port
        ));
    }
    store.insert(
        key,
        KnownHost {
            algorithm: algorithm.to_string(),
            key_b64: key_b64.to_string(),
        },
    );
    write_store(dir, &store)?;
    Ok(HostKeyInfo {
        fingerprint: fp,
        is_new: true,
    })
}

pub fn forget(dir: &Path, host: &str, port: u16) -> Result<(), String> {
    let key = entry_key(host, port);
    let mut store = read_store(dir)?;
    if store.remove(&key).is_some() {
        write_store(dir, &store)?;
    }
    Ok(())
}
