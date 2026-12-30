use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine;
use russh::client::{Handle, Msg};
use russh::keys::PublicKeyOrCertificate;
use russh::{ChannelMsg, ChannelWriteHalf};
use russh_sftp::client::SftpSession;
use serde::Serialize;

use crate::known_hosts;
use crate::sftp::{self, RemoteEntry};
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

pub enum AuthMethod {
    Password(String),
    PrivateKey(String),
}

pub struct ConnectParams {
    pub config_dir: PathBuf,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: AuthMethod,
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
    result: Arc<Mutex<Option<Result<HostKeyInfo, String>>>>,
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
        let checked = known_hosts::verify(&self.dir, &self.host, self.port, &algorithm, &key_b64);
        match &checked {
            Ok(info) => {
                *self.result.lock().unwrap() = Some(Ok(info.clone()));
                Ok(true)
            }
            Err(msg) => {
                *self.result.lock().unwrap() = Some(Err(msg.clone()));
                Err(HandlerError(msg.clone()))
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

fn decode_private_key(key_text: &str) -> Result<russh::keys::PrivateKey, String> {
    // shortcut: encrypted private keys are rejected, add passphrase prompt when users need it
    match russh::keys::decode_secret_key(key_text, None) {
        Ok(key) => Ok(key),
        Err(e) => {
            let lower = e.to_string().to_lowercase();
            if key_text.contains("ENCRYPTED")
                || lower.contains("encrypt")
                || lower.contains("bcrypt")
                || lower.contains("password")
            {
                Err("encrypted private keys are not supported yet".into())
            } else {
                Err(format!("failed to read private key: {e}"))
            }
        }
    }
}

pub async fn connect(
    params: ConnectParams,
    cols: u16,
    rows: u16,
    on_event: EventFn,
) -> Result<(SshSession, HostKeyInfo), String> {
    let result = Arc::new(Mutex::new(None));
    let handler = ClientHandler {
        dir: params.config_dir.clone(),
        host: params.host.clone(),
        port: params.port,
        result: result.clone(),
    };
    let config = Arc::new(russh::client::Config::default());
    let mut handle = russh::client::connect(config, (params.host.as_str(), params.port), handler)
        .await
        .map_err(|e| e.0)?;

    let host_key = {
        let mut slot = result.lock().unwrap();
        match slot.take() {
            Some(Ok(info)) => info,
            Some(Err(msg)) => return Err(msg),
            None => return Err("host key was not verified".into()),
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
        AuthMethod::PrivateKey(key_text) => {
            let key = decode_private_key(&key_text)?;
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
    channel
        .request_pty(true, "xterm-256color", cols as u32, rows as u32, 0, 0, &[])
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
    Ok((session, host_key))
}
