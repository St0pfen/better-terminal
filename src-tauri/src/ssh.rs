use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine;
use russh::client::{Handle, Msg};
use russh::keys::PublicKeyOrCertificate;
use russh::{ChannelMsg, ChannelWriteHalf};
use russh_sftp::client::SftpSession;
use serde::{Deserialize, Serialize};

use crate::known_hosts::{self, HostKeyOutcome};
use crate::sftp::{self, FileStat, RemoteEntry};
pub use crate::known_hosts::HostKeyInfo;

pub type EventFn = Arc<dyn Fn(SshEvent) + Send + Sync>;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SshEvent {
    Data { b64: String },
    Exit { code: u32 },
    Closed { reason: String },
    Error { message: String },
}

/// Return shape of `ssh_connect`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum ConnectOutcome {
    Connected {
        session_id: String,
        host_key_fingerprint: String,
        host_key_new: bool,
    },
    HostKeyUnknown {
        host: String,
        port: u16,
        fingerprint: String,
        algorithm: String,
    },
}

pub enum AuthMethod {
    Password(String),
    PrivateKey {
        key_text: String,
        passphrase: Option<String>,
    },
}

pub struct ConnectParams {
    pub config_dir: PathBuf,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: AuthMethod,
    pub term: String,
    pub accept_new_host_key: bool,
}

#[derive(Debug)]
pub struct HandlerError(pub String);

impl From<russh::Error> for HandlerError {
    fn from(e: russh::Error) -> Self {
        HandlerError(e.to_string())
    }
}

pub struct ClientHandler {
    dir: PathBuf,
    host: String,
    port: u16,
    accept_new_host_key: bool,
    result: Arc<Mutex<Option<Result<HostKeyOutcome, String>>>>,
}

impl russh::client::Handler for ClientHandler {
    type Error = HandlerError;

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let key = server_public_key.public_key();
        let algorithm = key.algorithm().as_str().to_string();
        let blob = key
            .to_bytes()
            .map_err(|e| HandlerError(format!("failed to encode server key: {e}")))?;
        let key_b64 = base64::engine::general_purpose::STANDARD.encode(&blob);
        let checked = known_hosts::check_with_policy(
            &self.dir,
            &self.host,
            self.port,
            &algorithm,
            &key_b64,
            self.accept_new_host_key,
        );
        match checked {
            Ok(outcome) => {
                *self.result.lock().unwrap() = Some(Ok(outcome));
                Ok(true)
            }
            Err(msg) => {
                *self.result.lock().unwrap() = Some(Err(msg.clone()));
                Err(HandlerError(msg))
            }
        }
    }
}

pub struct SshSession {
    handle: Handle<ClientHandler>,
    writer: ChannelWriteHalf<Msg>,
    sftp: Option<SftpSession>,
}

impl SshSession {
    pub async fn write(&self, data: &str) -> Result<(), String> {
        self.writer
            .data(data.as_bytes())
            .await
            .map_err(|e| format!("write failed: {e}"))
    }

    pub async fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        self.writer
            .window_change(cols as u32, rows as u32, 0, 0)
            .await
            .map_err(|e| format!("resize failed: {e}"))
    }

    pub async fn ensure_sftp(&mut self) -> Result<&mut SftpSession, String> {
        if self.sftp.is_none() {
            let channel = self
                .handle
                .channel_open_session()
                .await
                .map_err(|e| format!("sftp channel failed: {e}"))?;
            channel
                .request_subsystem(true, "sftp")
                .await
                .map_err(|e| format!("sftp subsystem request failed: {e}"))?;
            let session = SftpSession::new(channel.into_stream())
                .await
                .map_err(|e| format!("sftp init failed: {e}"))?;
            self.sftp = Some(session);
        }
        Ok(self.sftp.as_mut().unwrap())
    }

    pub async fn home(&mut self) -> Result<String, String> {
        sftp::home(self.ensure_sftp().await?).await
    }

    pub async fn list(&mut self, path: &str) -> Result<Vec<RemoteEntry>, String> {
        sftp::list(self.ensure_sftp().await?, path).await
    }

    pub async fn stat(&mut self, path: &str) -> Result<FileStat, String> {
        sftp::stat(self.ensure_sftp().await?, path).await
    }

    pub async fn upload(&mut self, remote_path: &str, uri: &str) -> Result<(), String> {
        sftp::upload(self.ensure_sftp().await?, remote_path, uri).await
    }

    pub async fn download(&mut self, remote_path: &str, uri: &str) -> Result<(), String> {
        sftp::download(self.ensure_sftp().await?, remote_path, uri).await
    }

    pub async fn read_file(&mut self, path: &str) -> Result<String, String> {
        sftp::read(self.ensure_sftp().await?, path).await
    }

    pub async fn write_file(&mut self, path: &str, content: &str) -> Result<(), String> {
        sftp::write(self.ensure_sftp().await?, path, content).await
    }

    pub async fn mkdir(&mut self, path: &str) -> Result<(), String> {
        sftp::mkdir(self.ensure_sftp().await?, path).await
    }

    pub async fn rename(&mut self, from: &str, to: &str) -> Result<(), String> {
        sftp::rename(self.ensure_sftp().await?, from, to).await
    }

    pub async fn remove(&mut self, path: &str) -> Result<(), String> {
        sftp::remove(self.ensure_sftp().await?, path).await
    }

    pub async fn close(&self) {
        let _ = self.writer.close().await;
        let _ = self
            .handle
            .disconnect(russh::Disconnect::ByApplication, "", "en")
            .await;
    }
}

fn looks_encrypted(key_text: &str, err: &russh::keys::Error) -> bool {
    let lower = err.to_string().to_lowercase();
    key_text.contains("ENCRYPTED")
        || lower.contains("encrypt")
        || lower.contains("bcrypt")
        || lower.contains("password")
}

/// Decode an OpenSSH/PEM private key. An empty passphrase means "none".
pub fn decode_private_key(
    key_text: &str,
    passphrase: Option<&str>,
) -> Result<russh::keys::PrivateKey, String> {
    let pass = passphrase.filter(|p| !p.is_empty());
    match russh::keys::decode_secret_key(key_text, pass) {
        Ok(key) => Ok(key),
        Err(e) => {
            if pass.is_none() && looks_encrypted(key_text, &e) {
                Err("this key is encrypted - enter the passphrase".into())
            } else {
                Err(format!("failed to read private key: {e}"))
            }
        }
    }
}

/// Result of a connection attempt (before authentication or after).
pub enum ConnectResult {
    Connected {
        session: SshSession,
        host_key: HostKeyInfo,
    },
    HostKeyUnknown {
        host: String,
        port: u16,
        fingerprint: String,
        algorithm: String,
    },
}

pub const CONNECT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(12);

pub async fn connect(
    params: ConnectParams,
    cols: u16,
    rows: u16,
    on_event: EventFn,
) -> Result<ConnectResult, String> {
    connect_with_timeout(params, cols, rows, on_event, CONNECT_TIMEOUT).await
}

pub async fn connect_with_timeout(
    params: ConnectParams,
    cols: u16,
    rows: u16,
    on_event: EventFn,
    timeout: std::time::Duration,
) -> Result<ConnectResult, String> {
    let result = Arc::new(Mutex::new(None));
    let host_trimmed = params.host.trim().to_string();
    let handler = ClientHandler {
        dir: params.config_dir.clone(),
        host: params.host.clone(),
        port: params.port,
        accept_new_host_key: params.accept_new_host_key,
        result: result.clone(),
    };
    let config = Arc::new(russh::client::Config::default());
    let host = params.host.clone();
    let port = params.port;
    let mut handle = match tokio::time::timeout(
        timeout,
        russh::client::connect(config, (host.as_str(), port), handler),
    )
    .await
    {
        Ok(Ok(handle)) => handle,
        Ok(Err(e)) => {
            let stored = result.lock().unwrap().take();
            return Err(match stored {
                Some(Err(msg)) => msg,
                _ => e.0,
            });
        }
        Err(_) => {
            let stored = result.lock().unwrap().take();
            return Err(match stored {
                Some(Err(msg)) => msg,
                _ => format!(
                    "connect timed out after {}s: {}:{}",
                    timeout.as_secs(),
                    host,
                    port
                ),
            });
        }
    };

    let host_key = {
        let mut slot = result.lock().unwrap();
        match slot.take() {
            Some(Ok(outcome)) => outcome,
            Some(Err(msg)) => return Err(msg),
            None => return Err("host key was not verified".into()),
        }
    };

    let host_key = match host_key {
        HostKeyOutcome::Known { fingerprint } => HostKeyInfo {
            fingerprint,
            is_new: false,
        },
        HostKeyOutcome::New { fingerprint } => HostKeyInfo {
            fingerprint,
            is_new: true,
        },
        HostKeyOutcome::Unknown {
            fingerprint,
            algorithm,
        } => {
            let _ = handle
                .disconnect(russh::Disconnect::ByApplication, "", "en")
                .await;
            return Ok(ConnectResult::HostKeyUnknown {
                host: host_trimmed,
                port: params.port,
                fingerprint,
                algorithm,
            });
        }
    };

    let authed = match params.auth {
        AuthMethod::Password(password) => {
            let res = handle
                .authenticate_password(params.username.clone(), password)
                .await
                .map_err(|e| format!("authentication error: {e}"))?;
            res.success()
        }
        AuthMethod::PrivateKey {
            key_text,
            passphrase,
        } => {
            let key = decode_private_key(&key_text, passphrase.as_deref())?;
            let hash_alg = handle
                .best_supported_rsa_hash()
                .await
                .map_err(|e| format!("authentication error: {e}"))?
                .flatten();
            let key = russh::keys::PrivateKeyWithHashAlg::new(Arc::new(key), hash_alg);
            let res = handle
                .authenticate_publickey(params.username.clone(), key)
                .await
                .map_err(|e| format!("authentication error: {e}"))?;
            res.success()
        }
    };
    if !authed {
        return Err("authentication failed".into());
    }

    let channel = handle
        .channel_open_session()
        .await
        .map_err(|e| format!("channel open failed: {e}"))?;
    let term = params.term.trim();
    let term = if term.is_empty() { "xterm-256color" } else { term };
    channel
        .request_pty(true, term, cols as u32, rows as u32, 0, 0, &[])
        .await
        .map_err(|e| format!("pty request failed: {e}"))?;
    channel
        .request_shell(true)
        .await
        .map_err(|e| format!("shell request failed: {e}"))?;

    let (mut read_half, write_half) = channel.split();
    let sink = on_event.clone();
    tokio::spawn(async move {
        let mut exit_code: Option<u32> = None;
        let mut reason = "connection closed".to_string();
        loop {
            match read_half.wait().await {
                Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
                    sink(SshEvent::Data { b64 });
                }
                Some(ChannelMsg::ExitStatus { exit_status }) => {
                    exit_code = Some(exit_status);
                }
                Some(ChannelMsg::ExitSignal {
                    signal_name,
                    error_message,
                    ..
                }) => {
                    reason = if error_message.is_empty() {
                        format!("connection closed ({signal_name:?})")
                    } else {
                        format!("connection closed ({signal_name:?}: {error_message})")
                    };
                }
                Some(ChannelMsg::Close) | Some(ChannelMsg::Eof) | None => break,
                Some(_) => {}
            }
        }
        if let Some(code) = exit_code {
            sink(SshEvent::Exit { code });
        }
        sink(SshEvent::Closed { reason });
    });

    let session = SshSession {
        handle,
        writer: write_half,
        sftp: None,
    };
    Ok(ConnectResult::Connected { session, host_key })
}
