use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use better_terminal_lib::ssh::{self, AuthMethod, ConnectParams, EventFn, HostKeyInfo, SshEvent, SshSession};

fn decode_b64(s: &str) -> Vec<u8> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(s).unwrap_or_default()
}

fn concat_data(events: &[SshEvent]) -> Vec<u8> {
    let mut out = Vec::new();
    for e in events {
        if let SshEvent::Data { b64 } = e {
            out.extend_from_slice(&decode_b64(b64));
        }
    }
    out
}

#[tokio::test]
#[ignore]
async fn real_server_echo_and_sftp_list_root() {
    let spec = match std::env::var("BT_SSH_TEST") {
        Ok(v) if !v.trim().is_empty() => v,
        _ => {
            println!("BT_SSH_TEST not set; skipping real-server integration test");
            return;
        }
    };
    let mut parts = spec.splitn(4, ':');
    let host = parts.next().expect("host").to_string();
    let port: u16 = parts.next().expect("port").parse().expect("port number");
    let user = parts.next().expect("user").to_string();
    let password = parts.next().expect("password").to_string();

    let dir = std::env::temp_dir().join(format!("bt-it-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();

    let events: Arc<Mutex<Vec<SshEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let on_event: EventFn = Arc::new(move |ev| {
        sink.lock().unwrap().push(ev);
    });

    let params = ConnectParams {
        config_dir: dir.clone(),
        host: host.clone(),
        port,
        username: user,
        auth: AuthMethod::Password(password),
    };

    let (mut session, hostkey): (SshSession, HostKeyInfo) =
        ssh::connect(params, 80, 24, on_event).await.expect("connect");
    assert!(!hostkey.fingerprint.is_empty());
    assert!(hostkey.fingerprint.starts_with("SHA256:"));

    // The PTY echoes the typed command, so the marker must not appear verbatim
    // in the input line (e.g. `echo bt-ok` would match its own echo).
    session.write("printf 'bt-ok-%d\\n' 42\n").await.expect("write");

    let deadline = Instant::now() + Duration::from_secs(15);
    let mut seen = false;
    while Instant::now() < deadline {
        {
            let evs = events.lock().unwrap();
            let data = concat_data(&evs);
            if String::from_utf8_lossy(&data).contains("bt-ok-42") {
                // Ensure it's the command output, not just the echoed input.
                seen = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(seen, "did not see bt-ok in shell output");

    let entries = session.list("/").await.expect("sftp list /");
    assert!(!entries.is_empty(), "root should not be empty");

    session.close().await;
    let _ = std::fs::remove_dir_all(&dir);
}
