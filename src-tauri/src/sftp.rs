use std::future::Future;
use std::pin::Pin;

use russh_sftp::client::SftpSession;
use russh_sftp::protocol::FileType;
use serde::Serialize;

use crate::remote_path;
use crate::text_file;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct RemoteEntry {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub mtime: Option<i64>,
}

fn kind_of(ft: FileType) -> &'static str {
    if ft.is_dir() {
        "dir"
    } else if ft.is_symlink() {
        "symlink"
    } else {
        "file"
    }
}

pub async fn home(sftp: &SftpSession) -> Result<String, String> {
    let path = sftp
        .canonicalize(".")
        .await
        .map_err(|e| format!("sftp realpath failed: {e}"))?;
    Ok(remote_path::normalize(path.to_string().as_str()))
}

pub async fn list(sftp: &SftpSession, path: &str) -> Result<Vec<RemoteEntry>, String> {
    let dir = remote_path::normalize(path);
    let mut entries = Vec::new();
    let mut iter = sftp
        .read_dir(dir.clone())
        .await
        .map_err(|e| format!("sftp list failed: {e}"))?;
    for entry in iter.by_ref() {
        let name = entry.file_name().to_string();
        let meta = entry.metadata();
        let kind = kind_of(entry.file_type());
        entries.push(RemoteEntry {
            path: remote_path::join(&dir, &name),
            name,
            kind: kind.to_string(),
            size: meta.len(),
            mtime: meta.mtime.map(|t| t as i64),
        });
    }
    entries.sort_by(|a, b| {
        let a_dir = a.kind == "dir";
        let b_dir = b.kind == "dir";
        b_dir
            .cmp(&a_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

pub async fn read(sftp: &SftpSession, path: &str) -> Result<String, String> {
    let bytes = sftp
        .read(path)
        .await
        .map_err(|e| format!("sftp read failed: {e}"))?;
    text_file::check_editable(&bytes)?;
    String::from_utf8(bytes).map_err(|_| "file is not valid UTF-8".to_string())
}

pub async fn write(sftp: &SftpSession, path: &str, content: &str) -> Result<(), String> {
    sftp.write(path, content.as_bytes())
        .await
        .map_err(|e| format!("sftp write failed: {e}"))
}

pub async fn mkdir(sftp: &SftpSession, path: &str) -> Result<(), String> {
    sftp.create_dir(path)
        .await
        .map_err(|e| format!("sftp mkdir failed: {e}"))
}

pub async fn rename(sftp: &SftpSession, from: &str, to: &str) -> Result<(), String> {
    sftp.rename(from, to)
        .await
        .map_err(|e| format!("sftp rename failed: {e}"))
}

fn remove_recursive<'a>(
    sftp: &'a SftpSession,
    path: String,
) -> Pin<Box<dyn Future<Output = Result<(), String>> + Send + 'a>> {
    Box::pin(async move {
        let meta = sftp
            .symlink_metadata(path.clone())
            .await
            .map_err(|e| format!("sftp stat failed: {e}"))?;
        if meta.file_type().is_dir() {
            let mut names = Vec::new();
            let mut iter = sftp
                .read_dir(path.clone())
                .await
                .map_err(|e| format!("sftp list failed: {e}"))?;
            for entry in iter.by_ref() {
                names.push(remote_path::join(&path, &entry.file_name().to_string()));
            }
            for child in names {
                remove_recursive(sftp, child).await?;
            }
            sftp.remove_dir(path)
                .await
                .map_err(|e| format!("sftp rmdir failed: {e}"))
        } else {
            sftp.remove_file(path)
                .await
                .map_err(|e| format!("sftp remove failed: {e}"))
        }
    })
}

pub async fn remove(sftp: &SftpSession, path: &str) -> Result<(), String> {
    remove_recursive(sftp, path.to_string()).await
}
