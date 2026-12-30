pub mod known_hosts;
pub mod profiles;
pub mod remote_path;
pub mod sftp;
pub mod ssh;
pub mod text_file;

#[cfg(feature = "app")]
pub mod commands;

#[cfg(feature = "app")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::Sessions::default())
        .invoke_handler(tauri::generate_handler![
            commands::profiles_list,
            commands::profile_save,
            commands::profile_delete,
            commands::hostkey_forget,
            commands::ssh_connect,
            commands::ssh_write,
            commands::ssh_resize,
            commands::ssh_disconnect,
            commands::sftp_home,
            commands::sftp_list,
            commands::sftp_read,
            commands::sftp_write,
            commands::sftp_mkdir,
            commands::sftp_rename,
            commands::sftp_remove,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Better Terminal");
}
