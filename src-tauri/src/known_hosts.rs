use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::profiles::write_private;

/// Stored entry (known_hosts.json is a map keyed by `host:port`).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct StoredHost {
    #[serde(default)]
    algorithm: String,
    #[serde(default)]
    key_b64: String,
    #[serde(default)]
    added_at: Option<i64>,
}

/// Public row returned by `known_hosts_list`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct KnownHost {
    pub host: String,
    pub port: u16,
    pub algorithm: String,
    pub fingerprint: String,
    pub added_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostKeyInfo {
    pub fingerprint: String,
    pub is_new: bool,
}

/// Result of checking a server key against the trust-on-first-use store.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HostKeyOutcome {
    Known { fingerprint: String },
    New { fingerprint: String },
    Unknown { fingerprint: String, algorithm: String },
}

pub fn known_hosts_path(dir: &Path) -> PathBuf {
    dir.join("known_hosts.json")
}

fn entry_key(host: &str, port: u16) -> String {
    format!("{}:{}", host.trim(), port)
}

fn read_store(dir: &Path) -> Result<BTreeMap<String, StoredHost>, String> {
    match fs::read_to_string(known_hosts_path(dir)) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("failed to read known hosts: {e}")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(format!("failed to read known hosts: {e}")),
    }
}

fn write_store(dir: &Path, map: &BTreeMap<String, StoredHost>) -> Result<(), String> {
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

fn fingerprint_of_b64(key_b64: &str) -> String {
    let blob = base64::engine::general_purpose::STANDARD
        .decode(key_b64)
        .unwrap_or_else(|_| key_b64.as_bytes().to_vec());
    fingerprint(&blob)
}

fn now_unix() -> Option<i64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs() as i64)
}

/// Trust-on-first-use policy check.
///
/// Known+matching key => `Known`. An unknown key is only pinned when
/// `accept_new` is true; otherwise returns `Unknown` without writing anything.
/// A mismatching key for a known host is always an error.
pub fn check_with_policy(
    dir: &Path,
    host: &str,
    port: u16,
    algorithm: &str,
    key_b64: &str,
    accept_new: bool,
) -> Result<HostKeyOutcome, String> {
    let fp = fingerprint_of_b64(key_b64);
    let key = entry_key(host, port);
    let mut store = read_store(dir)?;
    if let Some(existing) = store.get(&key) {
        if existing.algorithm == algorithm && existing.key_b64 == key_b64 {
            return Ok(HostKeyOutcome::Known { fingerprint: fp });
        }
        return Err(format!(
            "host key mismatch: {}:{} — use \"Forget host key\" if the server really changed",
            host.trim(),
            port
        ));
    }
    if !accept_new {
        return Ok(HostKeyOutcome::Unknown {
            fingerprint: fp,
            algorithm: algorithm.to_string(),
        });
    }
    store.insert(
        key,
        StoredHost {
            algorithm: algorithm.to_string(),
            key_b64: key_b64.to_string(),
            added_at: now_unix(),
        },
    );
    write_store(dir, &store)?;
    Ok(HostKeyOutcome::New { fingerprint: fp })
}

/// Trust-on-first-use verification that pins unknown keys immediately.
/// `key_b64` is the base64 SSH public key blob as found in known_hosts.
pub fn verify(
    dir: &Path,
    host: &str,
    port: u16,
    algorithm: &str,
    key_b64: &str,
) -> Result<HostKeyInfo, String> {
    let fp = fingerprint_of_b64(key_b64);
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
            "host key mismatch: {}:{} — use \"Forget host key\" if the server really changed",
            host.trim(),
            port
        ));
    }
    store.insert(
        key,
        StoredHost {
            algorithm: algorithm.to_string(),
            key_b64: key_b64.to_string(),
            added_at: now_unix(),
        },
    );
    write_store(dir, &store)?;
    Ok(HostKeyInfo {
        fingerprint: fp,
        is_new: true,
    })
}

pub fn list(dir: &Path) -> Result<Vec<KnownHost>, String> {
    let store = read_store(dir)?;
    let mut rows: Vec<KnownHost> = store
        .into_iter()
        .map(|(key, entry)| {
            let (host, port) = match key.rsplit_once(':') {
                Some((h, p)) => (h.to_string(), p.parse::<u16>().unwrap_or(22)),
                None => (key, 22),
            };
            KnownHost {
                host,
                port,
                algorithm: entry.algorithm,
                fingerprint: fingerprint_of_b64(&entry.key_b64),
                added_at: entry.added_at,
            }
        })
        .collect();
    rows.sort_by(|a, b| a.host.cmp(&b.host).then(a.port.cmp(&b.port)));
    Ok(rows)
}

pub fn forget(dir: &Path, host: &str, port: u16) -> Result<(), String> {
    let key = entry_key(host, port);
    let mut store = read_store(dir)?;
    if store.remove(&key).is_some() {
        write_store(dir, &store)?;
    }
    Ok(())
}
