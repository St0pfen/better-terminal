//! Foreground-service keep-alive toggle exposed to the web UI.

use serde_json::Value;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

pub struct KeepAlive(PluginHandle<tauri::Wry>);

pub fn plugin() -> TauriPlugin<tauri::Wry> {
    Builder::new("keep_alive")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle =
                    api.register_android_plugin("de.st0pfen.betterterminal", "KeepAlivePlugin")?;
                app.manage(KeepAlive(handle));
            }
            #[cfg(not(target_os = "android"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}

pub fn set<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let state = app
            .try_state::<KeepAlive>()
            .ok_or_else(|| "keep-alive plugin is not registered".to_string())?;
        let command = if enabled { "start" } else { "stop" };
        state
            .0
            .run_mobile_plugin::<Value>(command, ())
            .map_err(|e| format!("keep_alive failed: {e}"))?;
        let _ = app;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, enabled);
    }
    Ok(())
}
