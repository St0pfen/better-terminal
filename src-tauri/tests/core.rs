use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

use better_terminal_lib::{known_hosts, profiles, remote_path, text_file};
use better_terminal_lib::profiles::Profile;

static COUNTER: AtomicUsize = AtomicUsize::new(0);

fn temp_dir(tag: &str) -> PathBuf {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!(
        "bt-unit-{}-{}-{}",
        std::process::id(),
        tag,
        n
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[cfg(unix)]
fn mode_of(path: &std::path::Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).unwrap().permissions().mode() & 0o777
}

fn sample_profile() -> Profile {
    Profile {
        id: String::new(),
        name: "Box".into(),
        host: "example.com".into(),
        port: 2222,
        username: "alice".into(),
        auth: "key".into(),
        password: String::new(),
        key_text: "-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n-----END OPENSSH PRIVATE KEY-----\n".into(),
        has_key: false,
        key_passphrase: String::new(),
    }
}

#[test]
fn profiles_roundtrip_permissions_and_key_handling() {
    let dir = temp_dir("profiles");
    let saved = profiles::save(&dir, sample_profile()).unwrap();
    assert!(!saved.id.is_empty());
    assert!(saved.id.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(saved.key_text, "");
    assert!(saved.has_key);

    let profiles_json = dir.join("profiles.json");
    assert!(profiles_json.exists());
    #[cfg(unix)]
    assert_eq!(mode_of(&profiles_json), 0o600);

    let key_file = dir.join("keys").join(format!("{}.key", saved.id));
    assert!(key_file.exists());
    #[cfg(unix)]
    assert_eq!(mode_of(&key_file), 0o600);
    assert_eq!(
        fs::read_to_string(&key_file).unwrap(),
        "-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n-----END OPENSSH PRIVATE KEY-----\n"
    );

    let listed = profiles::list(&dir).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, saved.id);
    assert_eq!(listed[0].key_text, "");
    assert!(listed[0].has_key);
    assert_eq!(listed[0].port, 2222);

    // Save again with empty key_text: key must be kept, has_key stays true.
    let mut edit = saved.clone();
    edit.name = "Box Renamed".into();
    edit.key_text = String::new();
    edit.has_key = false;
    let saved2 = profiles::save(&dir, edit).unwrap();
    assert_eq!(saved2.id, saved.id);
    assert_eq!(saved2.name, "Box Renamed");
    assert!(saved2.has_key);
    assert!(key_file.exists());
    assert_eq!(profiles::list(&dir).unwrap().len(), 1);

    // profile_get returns key_text loaded from disk for ssh auth.
    let full = profiles::get(&dir, &saved.id).unwrap();
    assert!(full.key_text.contains("BEGIN OPENSSH PRIVATE KEY"));
    assert_eq!(full.name, "Box Renamed");

    // Delete removes profile and key file.
    profiles::delete(&dir, &saved.id).unwrap();
    assert!(profiles::list(&dir).unwrap().is_empty());
    assert!(!key_file.exists());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn profiles_validation_rejects_bad_input() {
    let dir = temp_dir("profiles-validation");

    let mut p = sample_profile();
    p.host = "".into();
    assert!(profiles::save(&dir, p.clone()).is_err());

    let mut p = sample_profile();
    p.username = "  ".into();
    assert!(profiles::validate(&p).is_err());

    let mut p = sample_profile();
    p.port = 0;
    assert!(profiles::validate(&p).is_err());

    let mut p = sample_profile();
    p.auth = "agent".into();
    assert!(profiles::validate(&p).is_err());

    let mut p = sample_profile();
    p.id = "../evil".into();
    assert!(profiles::save(&dir, p.clone()).is_err());

    let mut p = sample_profile();
    p.id = "ab cd".into();
    assert!(profiles::validate(&p).is_err());

    assert!(profiles::delete(&dir, "../evil").is_err());
    assert!(profiles::delete(&dir, "").is_err());
    assert!(!profiles::is_valid_id(""));
    assert!(!profiles::is_valid_id("../evil"));
    assert!(profiles::is_valid_id("deadBEEF01"));

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn profiles_default_port_and_password_auth() {
    let dir = temp_dir("profiles-password");
    let mut p = sample_profile();
    p.auth = "password".into();
    p.key_text = String::new();
    p.password = "secret".into();
    p.port = 22;
    let saved = profiles::save(&dir, p).unwrap();
    assert!(!saved.has_key);
    assert_eq!(saved.password, "secret");
    assert!(!dir.join("keys").join(format!("{}.key", saved.id)).exists());
    let got = profiles::get(&dir, &saved.id).unwrap();
    assert_eq!(got.password, "secret");
    let _ = fs::remove_dir_all(&dir);
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

#[test]
fn known_hosts_pin_match_mismatch_forget_fingerprint() {
    let dir = temp_dir("known-hosts");
    let blob = b"host-key-blob-v1";

    let first = known_hosts::verify(&dir, "example.com", 22, "ssh-ed25519", &b64(blob)).unwrap();
    assert!(first.is_new);
    assert_eq!(
        first.fingerprint,
        known_hosts::fingerprint(blob)
    );
    assert!(first.fingerprint.starts_with("SHA256:"));
    assert!(!first.fingerprint.contains('='));
    // sha256(b"host-key-blob-v1")
    assert_eq!(first.fingerprint.len(), "SHA256:".len() + 43);

    // persisted file exists
    let kh = dir.join("known_hosts.json");
    assert!(kh.exists());
    #[cfg(unix)]
    assert_eq!(mode_of(&kh), 0o600);

    let second = known_hosts::verify(&dir, "example.com", 22, "ssh-ed25519", &b64(blob)).unwrap();
    assert!(!second.is_new);
    assert_eq!(second.fingerprint, first.fingerprint);

    // Same host, different port is a different entry.
    let other_port = known_hosts::verify(&dir, "example.com", 2222, "ssh-ed25519", &b64(blob)).unwrap();
    assert!(other_port.is_new);

    // Different blob => mismatch error naming host and mentioning Forget host key.
    let err = known_hosts::verify(&dir, "example.com", 22, "ssh-ed25519", &b64(b"other")).unwrap_err();
    assert!(err.contains("example.com"), "err: {err}");
    assert!(err.contains("Forget host key"), "err: {err}");

    // Forget => unknown again.
    known_hosts::forget(&dir, "example.com", 22).unwrap();
    let again = known_hosts::verify(&dir, "example.com", 22, "ssh-ed25519", &b64(b"other")).unwrap();
    assert!(again.is_new);
    // other port entry still pinned
    let still = known_hosts::verify(&dir, "example.com", 2222, "ssh-ed25519", &b64(blob)).unwrap();
    assert!(!still.is_new);

    // Forget unknown host is harmless.
    known_hosts::forget(&dir, "nothere.example", 22).unwrap();

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn remote_path_normalize_parent_join() {
    assert_eq!(remote_path::normalize("/a/b/../c"), "/a/c");
    assert_eq!(remote_path::normalize("/a//b///c"), "/a/b/c");
    assert_eq!(remote_path::normalize("/a/./b/"), "/a/b");
    assert_eq!(remote_path::normalize("/../.."), "/");
    assert_eq!(remote_path::normalize("/"), "/");
    assert_eq!(remote_path::normalize("//"), "/");
    assert_eq!(remote_path::normalize("/a/../../b"), "/b");
    assert_eq!(remote_path::normalize("a/b/../c"), "a/c");

    assert_eq!(remote_path::parent_of("/a/b"), "/a");
    assert_eq!(remote_path::parent_of("/a"), "/");
    assert_eq!(remote_path::parent_of("/"), "/");
    assert_eq!(remote_path::parent_of("/a/b/c"), "/a/b");

    assert_eq!(remote_path::join("/a/", "b"), "/a/b");
    assert_eq!(remote_path::join("/a", "b"), "/a/b");
    assert_eq!(remote_path::join("/", "b"), "/b");
    assert_eq!(remote_path::join("/a/b", "c"), "/a/b/c");
}

#[test]
fn text_file_check_editable() {
    assert!(text_file::check_editable(b"hello\nworld\n").is_ok());
    assert!(text_file::check_editable("ünïcödé".as_bytes()).is_ok());

    let big = vec![b'a'; text_file::MAX_EDITABLE_BYTES + 1];
    let err = text_file::check_editable(&big).unwrap_err();
    assert!(err.to_lowercase().contains("large") || err.contains("2 MiB"), "err: {err}");

    let exact = vec![b'a'; text_file::MAX_EDITABLE_BYTES];
    assert!(text_file::check_editable(&exact).is_ok());

    let mut with_nul = b"abc".to_vec();
    with_nul.push(0);
    let err = text_file::check_editable(&with_nul).unwrap_err();
    assert!(err.to_lowercase().contains("binary"), "err: {err}");

    // NUL after the first 8 KiB is not detected as binary.
    let mut late_nul = vec![b'a'; 9000];
    late_nul.push(0);
    assert!(text_file::check_editable(&late_nul).is_ok());

    let invalid = [0xffu8, 0xfe, 0x41];
    let err = text_file::check_editable(&invalid).unwrap_err();
    assert!(err.to_lowercase().contains("utf-8"), "err: {err}");
}
