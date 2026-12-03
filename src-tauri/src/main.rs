// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use tauri::Manager;

#[tauri::command]
fn read_locale_config(app: tauri::AppHandle) -> Option<String> {
    if let Ok(dir) = app.path().app_config_dir() {
        let cfg_path = dir.join("config.json");
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(loc) = val.get("locale").and_then(|v| v.as_str()) {
                    let trimmed = loc.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let fallback = parent.join("default-locale.txt");
            if let Ok(raw) = fs::read_to_string(&fallback) {
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }

    None
}

#[tauri::command]
fn write_locale_config(app: tauri::AppHandle, locale: String) -> Result<(), String> {
    let trimmed = locale.trim();
    if trimmed.is_empty()
        || trimmed.len() > 16
        || !trimmed.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("Invalid locale code".to_string());
    }

    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let cfg_path = dir.join("config.json");

    let mut obj = fs::read_to_string(&cfg_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&raw).ok())
        .unwrap_or_default();
    obj.insert("locale".to_string(), serde_json::Value::String(trimmed.to_string()));

    let json = serde_json::to_string_pretty(&obj).map_err(|e| e.to_string())?;
    fs::write(&cfg_path, json).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![read_locale_config, write_locale_config])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
