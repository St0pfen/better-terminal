use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

use better_terminal_lib::device_file;
use better_terminal_lib::known_hosts::{self, HostKeyOutcome};
use better_terminal_lib::profiles::{self, Profile};
use better_terminal_lib::{keygen, sftp, ssh};
use base64::Engine;

static COUNTER: AtomicUsize = AtomicUsize::new(0);

fn temp_dir(tag: &str) -> PathBuf {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!(
        "bt-v02-{}-{}-{}",
        std::process::id(),
        tag,
        n
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn sample_profile() -> Profile {
    Profile {
        id: String::new(),
        name: "Box".into(),
        host: "example.com".into(),
        port: 2222,
        username: "alice".into(),
        auth: "password".into(),
        password: "secret".into(),
        key_text: String::new(),
        has_key: false,
        key_passphrase: String::new(),
    }
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

#[test]
fn profile_key_passphrase_roundtrip_and_default() {
    let dir = temp_dir("passphrase");
    let mut p = sample_profile();
    p.auth = "key".into();
    p.key_passphrase = "s3cret".into();
    let saved = profiles::save(&dir, p).unwrap();
    assert_eq!(saved.key_passphrase, "s3cret");
    let got = profiles::get(&dir, &saved.id).unwrap();
    assert_eq!(got.key_passphrase, "s3cret");
    let listed = profiles::list(&dir).unwrap();
    assert_eq!(listed[0].key_passphrase, "s3cret");

    // Older profiles.json without the field still deserialize with "".
    let old = r#"[{"id":"ab12","name":"Old","host":"h","port":22,"username":"u","auth":"password","password":"p","key_text":"","has_key":false}]"#;
    fs::write(profiles::profiles_path(&dir), old).unwrap();
    let list = profiles::list(&dir).unwrap();
    assert_eq!(list[0].key_passphrase, "");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn known_hosts_list_and_policy() {
    let dir = temp_dir("kh-policy");
    assert!(known_hosts::list(&dir).unwrap().is_empty());

    let blob = b"host-key-blob-v2";
    let key_b64 = b64(blob);

    // Unknown without accept: report unknown, do NOT pin.
    let outcome =
        known_hosts::check_with_policy(&dir, "example.com", 22, "ssh-ed25519", &key_b64, false)
            .unwrap();
    match outcome {
        HostKeyOutcome::Unknown {
            fingerprint,
            algorithm,
        } => {
            assert_eq!(fingerprint, known_hosts::fingerprint(blob));
            assert_eq!(algorithm, "ssh-ed25519");
        }
        other => panic!("expected unknown, got {other:?}"),
    }
    assert!(known_hosts::list(&dir).unwrap().is_empty());

    // Unknown with accept: pin as new.
    let pinned =
        known_hosts::check_with_policy(&dir, "example.com", 22, "ssh-ed25519", &key_b64, true)
            .unwrap();
    assert_eq!(
        pinned,
        HostKeyOutcome::New {
            fingerprint: known_hosts::fingerprint(blob)
        }
    );

    let rows = known_hosts::list(&dir).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].host, "example.com");
    assert_eq!(rows[0].port, 22);
    assert_eq!(rows[0].algorithm, "ssh-ed25519");
    assert_eq!(rows[0].fingerprint, known_hosts::fingerprint(blob));
    assert!(rows[0].added_at.is_some());

    // Known + matching succeeds even without accept.
    let known =
        known_hosts::check_with_policy(&dir, "example.com", 22, "ssh-ed25519", &key_b64, false)
            .unwrap();
    assert_eq!(
        known,
        HostKeyOutcome::Known {
            fingerprint: known_hosts::fingerprint(blob)
        }
    );

    // Mismatch is an error naming the host, even with accept_new = true.
    let err =
        known_hosts::check_with_policy(&dir, "example.com", 22, "ssh-ed25519", &b64(b"other"), true)
            .unwrap_err();
    assert!(err.starts_with("host key mismatch:"), "err: {err}");
    assert!(err.contains("example.com"), "err: {err}");

    known_hosts::forget(&dir, "example.com", 22).unwrap();
    assert!(known_hosts::list(&dir).unwrap().is_empty());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn keygen_roundtrip_and_profile_update() {
    let dir = temp_dir("keygen");
    let saved = profiles::save(&dir, sample_profile()).unwrap();

    // Unknown profile fails.
    assert!(keygen::generate_for_profile(&dir, "deadbeef").is_err());

    let generated = keygen::generate_for_profile(&dir, &saved.id).unwrap();
    assert_eq!(generated.algorithm, "ssh-ed25519");
    assert!(
        generated
            .public_key_line
            .starts_with("ssh-ed25519 ")
    );
    assert!(
        generated
            .public_key_line
            .ends_with(" better-terminal@Box"),
        "line: {}",
        generated.public_key_line
    );
    assert!(generated.fingerprint.starts_with("SHA256:"));
    assert!(!generated.fingerprint.contains('='));

    let mut parts = generated.public_key_line.split(' ');
    assert_eq!(parts.next(), Some("ssh-ed25519"));
    let pub_b64 = parts.next().unwrap();
    let blob = base64::engine::general_purpose::STANDARD
        .decode(pub_b64)
        .unwrap();
    assert_eq!(generated.fingerprint, known_hosts::fingerprint(&blob));

    // Profile now uses key auth and the stored private key decodes and matches.
    let updated = profiles::get(&dir, &saved.id).unwrap();
    assert_eq!(updated.auth, "key");
    assert!(updated.has_key);
    let key_file = profiles::key_path(&dir, &saved.id);
    let stored = fs::read_to_string(&key_file).unwrap();
    assert!(stored.contains("BEGIN OPENSSH PRIVATE KEY"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&key_file).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }

    let decoded = ssh::decode_private_key(&stored, None).unwrap();
    let public = decoded.public_key().to_openssh().unwrap();
    let pub_without_comment = generated
        .public_key_line
        .split_whitespace()
        .take(2)
        .collect::<Vec<_>>()
        .join(" ");
    assert_eq!(public, pub_without_comment);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn encrypted_private_key_passphrase_flow() {
    let material = keygen::generate("Enc").unwrap();
    let plain = ssh::decode_private_key(&material.private_key_openssh, None).unwrap();
    let mut rng = rand10::rng();
    let encrypted = plain.encrypt(&mut rng, "testpass").unwrap();
    let enc_text = encrypted
        .to_openssh(russh::keys::ssh_key::LineEnding::LF)
        .unwrap()
        .to_string();
    assert_ne!(enc_text, material.private_key_openssh);

    let err = ssh::decode_private_key(&enc_text, None).unwrap_err();
    assert_eq!(err, "this key is encrypted - enter the passphrase");
    let err = ssh::decode_private_key(&enc_text, Some("")).unwrap_err();
    assert_eq!(err, "this key is encrypted - enter the passphrase");

    let ok = ssh::decode_private_key(&enc_text, Some("testpass")).unwrap();
    let pub_line = ok.public_key().to_openssh().unwrap();
    let generated_without_comment = material
        .generated
        .public_key_line
        .split_whitespace()
        .take(2)
        .collect::<Vec<_>>()
        .join(" ");
    assert_eq!(pub_line, generated_without_comment);

    let wrong = ssh::decode_private_key(&enc_text, Some("wrong")).unwrap_err();
    assert_ne!(wrong, "this key is encrypted - enter the passphrase");
}

#[test]
fn connect_outcome_serialization() {
    let connected = ssh::ConnectOutcome::Connected {
        session_id: "abc".into(),
        host_key_fingerprint: "SHA256:fp".into(),
        host_key_new: true,
    };
    let value = serde_json::to_value(&connected).unwrap();
    assert_eq!(value["status"], "connected");
    assert_eq!(value["session_id"], "abc");
    assert_eq!(value["host_key_fingerprint"], "SHA256:fp");
    assert_eq!(value["host_key_new"], true);

    let unknown = ssh::ConnectOutcome::HostKeyUnknown {
        host: "example.com".into(),
        port: 2222,
        fingerprint: "SHA256:fp".into(),
        algorithm: "ssh-ed25519".into(),
    };
    let value = serde_json::to_value(&unknown).unwrap();
    assert_eq!(value["status"], "host_key_unknown");
    assert_eq!(value["host"], "example.com");
    assert_eq!(value["port"], 2222);
    assert_eq!(value["fingerprint"], "SHA256:fp");
    assert_eq!(value["algorithm"], "ssh-ed25519");
}

#[test]
fn file_stat_from_sftp_metadata() {
    use russh_sftp::client::fs::Metadata;
    use russh_sftp::protocol::FileAttributes;

    let mut file = FileAttributes::empty();
    file.size = Some(42);
    file.permissions = Some(0o100644);
    file.uid = Some(1000);
    file.gid = Some(1001);
    file.mtime = Some(1_700_000_000);
    let stat = sftp::stat_from_meta("/home/alice/a.txt", &file as &Metadata);
    assert_eq!(
        stat,
        sftp::FileStat {
            path: "/home/alice/a.txt".into(),
            kind: "file".into(),
            size: 42,
            mode: 0o100644,
            mtime: Some(1_700_000_000),
            uid: 1000,
            gid: 1001,
        }
    );
    let json = serde_json::to_value(&stat).unwrap();
    assert_eq!(json["kind"], "file");
    assert_eq!(json["mode"], 0o100644);

    let mut dir = FileAttributes::empty();
    dir.permissions = Some(0o040755);
    assert_eq!(sftp::stat_from_meta("/d", &dir).kind, "dir");

    let mut link = FileAttributes::empty();
    link.permissions = Some(0o120777);
    assert_eq!(sftp::stat_from_meta("/l", &link).kind, "symlink");
}

#[test]
fn connect_times_out_on_silent_host() {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let _hold = tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            drop(socket);
        });
        let dir = temp_dir("timeout");
        let params = ssh::ConnectParams {
            config_dir: dir.clone(),
            host: "127.0.0.1".into(),
            port: addr.port(),
            username: "alice".into(),
            auth: ssh::AuthMethod::Password("secret".into()),
            term: "xterm-256color".into(),
            accept_new_host_key: false,
        };
        let started = std::time::Instant::now();
        let result = ssh::connect_with_timeout(
            params,
            80,
            24,
            std::sync::Arc::new(|_| {}),
            std::time::Duration::from_millis(300),
        )
        .await;
        let err = match result {
            Ok(_) => panic!("expected timeout error"),
            Err(e) => e,
        };
        assert!(err.contains("timed out"), "err: {err}");
        assert!(
            started.elapsed() < std::time::Duration::from_secs(3),
            "elapsed: {:?}",
            started.elapsed()
        );
        let _ = fs::remove_dir_all(&dir);
    });
}

#[test]
fn device_file_uri_parsing_and_host_roundtrip() {
    assert_eq!(
        device_file::uri_to_path("file:///tmp/a%20b.txt").unwrap(),
        "/tmp/a b.txt"
    );
    assert_eq!(
        device_file::uri_to_path("file://localhost/tmp/x").unwrap(),
        "/tmp/x"
    );
    assert_eq!(
        device_file::uri_to_path("/tmp/plain.txt").unwrap(),
        "/tmp/plain.txt"
    );
    assert_eq!(
        device_file::uri_to_path("file:///tmp/%C3%BC%2Fy").unwrap(),
        "/tmp/ü/y"
    );
    assert!(device_file::uri_to_path("content://x/y").is_err());

    let dir = temp_dir("device-file");
    let path = dir.join("out.bin");
    let uri = format!("file://{}", path.display());
    let data: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    {
        let mut writer = device_file::open_writer(&uri).unwrap();
        for chunk in data.chunks(4096) {
            writer.write_chunk(chunk).unwrap();
        }
        writer.finish().unwrap();
    }
    assert_eq!(fs::read(&path).unwrap(), data);

    let mut reader = device_file::open_reader(&uri).unwrap();
    let mut buf = vec![0u8; 1024];
    let mut out = Vec::new();
    loop {
        let n = reader.read_chunk(&mut buf).unwrap();
        if n == 0 {
            break;
        }
        out.extend_from_slice(&buf[..n]);
    }
    assert_eq!(out, data);

    // Plain path also works.
    let plain = path.to_string_lossy().to_string();
    let mut reader = device_file::open_reader(&plain).unwrap();
    let n = reader.read_chunk(&mut buf).unwrap();
    assert_eq!(&buf[..n], &data[..n]);

    let _ = fs::remove_dir_all(&dir);
}
