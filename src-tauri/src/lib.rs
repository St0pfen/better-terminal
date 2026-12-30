pub mod device_file;
pub mod keygen;
pub mod known_hosts;
pub mod profiles;
pub mod remote_path;
pub mod sftp;
pub mod ssh;
pub mod text_file;

#[cfg(feature = "app")]
pub mod commands;

#[cfg(feature = "app")]
pub mod keep_alive;

#[cfg(feature = "app")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(keep_alive::plugin())
        .manage(commands::Sessions::default())
        .manage(commands::Connects::default())
        .invoke_handler(tauri::generate_handler![
            commands::profiles_list,
            commands::profile_save,
            commands::profile_delete,
            commands::hostkey_forget,
            commands::known_hosts_list,
            commands::ssh_keygen,
            commands::ssh_connect,
            commands::ssh_cancel,
            commands::ssh_write,
            commands::ssh_resize,
            commands::ssh_disconnect,
            commands::sftp_home,
            commands::sftp_list,
            commands::sftp_stat,
            commands::sftp_upload,
            commands::sftp_download,
            commands::sftp_read,
            commands::sftp_write,
            commands::sftp_mkdir,
            commands::sftp_rename,
            commands::sftp_remove,
            commands::keep_alive,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Better Terminal");
}
