//! Export only the displayed support snapshot, to a destination chosen by the user.
use std::{ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf};
use tauri::Manager;
use windows_sys::Win32::UI::Controls::Dialogs::{
    CommDlgExtendedError, GetSaveFileNameW, OFN_DONTADDTORECENT, OFN_EXPLORER, OFN_NOCHANGEDIR,
    OFN_OVERWRITEPROMPT, OFN_PATHMUSTEXIST, OPENFILENAMEW,
};

const FAILED: &str = "SUPPORT_EXPORT_FAILED";

fn encode(value: &serde_json::Value) -> Result<Vec<u8>, &'static str> {
    let statistics = value["schema_version"] == 1 && value["kind"] == "connection_statistics";
    if (value["schema_version"] != 4 && !statistics) || value["platform"] != "WINDOWS" {
        return Err(FAILED);
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|_| FAILED)?;
    if bytes.len() > if statistics { 2_097_152 } else { 262_144 } {
        return Err(FAILED);
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn save_support_diagnostics(
    app: tauri::AppHandle,
    diagnostics: serde_json::Value,
) -> Result<bool, &'static str> {
    let bytes = encode(&diagnostics)?;
    let owner = app
        .get_webview_window("main")
        .ok_or(FAILED)?
        .hwnd()
        .map_err(|_| FAILED)?
        .0 as isize;
    let (sender, receiver) = std::sync::mpsc::channel();
    // Use the window's UI/STA thread for the owned shell dialog. File I/O stays off it.
    app.run_on_main_thread(move || {
        let _ = sender.send(choose_path(owner));
    })
    .map_err(|_| FAILED)?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = receiver.recv().map_err(|_| FAILED)?? else {
            return Ok(false);
        };
        std::fs::write(path, bytes).map_err(|_| FAILED)?;
        Ok(true)
    })
    .await
    .map_err(|_| FAILED)?
}

fn choose_path(owner: isize) -> Result<Option<PathBuf>, &'static str> {
    let mut filename = vec![0u16; 32_768];
    let default: Vec<u16> = "PrettyLisaVPN-diagnostics.json".encode_utf16().collect();
    filename[..default.len()].copy_from_slice(&default);
    let filter: Vec<u16> = "JSON (*.json)\0*.json\0\0".encode_utf16().collect();
    let extension: Vec<u16> = "json\0".encode_utf16().collect();
    let mut dialog = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: owner as _,
        lpstrFilter: filter.as_ptr(),
        nFilterIndex: 1,
        lpstrFile: filename.as_mut_ptr(),
        nMaxFile: filename.len() as u32,
        lpstrDefExt: extension.as_ptr(),
        Flags: OFN_EXPLORER
            | OFN_OVERWRITEPROMPT
            | OFN_PATHMUSTEXIST
            | OFN_NOCHANGEDIR
            | OFN_DONTADDTORECENT,
        ..Default::default()
    };
    // All buffers outlive this modal call. No destination is accepted from JavaScript.
    if unsafe { GetSaveFileNameW(&mut dialog) } == 0 {
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(None)
        } else {
            Err(FAILED)
        };
    }
    let length = filename.iter().position(|c| *c == 0).ok_or(FAILED)?;
    let path = PathBuf::from(OsString::from_wide(&filename[..length]));
    Ok(Some(path))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exports_complete_unicode_snapshot_and_rejects_invalid_or_oversized_input() {
        let value = serde_json::json!({"schema_version":4,"platform":"WINDOWS",
            "language":"ru","logs":{"events":[{"code":"VPN_HTTPS_TIMEOUT"}],
            "last_failure":{"code":"VPN_HTTPS_TIMEOUT"}},"label":"диагностика"});
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&encode(&value).unwrap()).unwrap(),
            value
        );
        assert!(encode(&serde_json::json!({"schema_version":1,"platform":"WINDOWS", "kind":"connection_statistics", "samples":[]})).is_ok());
        assert!(encode(
            &serde_json::json!({"schema_version":1,"platform":"WINDOWS", "kind":"other"})
        )
        .is_err());
        assert!(encode(&serde_json::json!({})).is_err());
        let mut oversized = value;
        oversized["label"] = "x".repeat(262_144).into();
        assert!(encode(&oversized).is_err());
    }
}
