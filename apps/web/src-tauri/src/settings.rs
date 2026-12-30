use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const CURRENT_SCHEMA_VERSION: u32 = 1;

pub const SUPPORTED_LOCALES: &[&str] = &[
    "en", "ru", "uk", "kk", "es", "fr", "de", "pl", "pt", "tr", "zh",
];

fn default_schema_version() -> u32 {
    CURRENT_SCHEMA_VERSION
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct GameProfile {
    pub id: String,
    pub name: String,
    pub process_name: String,
    pub dpi: u16,
    pub polling_rate: u16,
    pub enabled: bool,
}

impl Default for GameProfile {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            process_name: String::new(),
            dpi: 800,
            polling_rate: 1000,
            enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct SmartPollingSettings {
    pub enabled: bool,
    pub desktop_hz: u16,
    pub low_battery_hz: u16,
    pub low_battery_threshold: u8,
}

impl Default for SmartPollingSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            desktop_hz: 1000,
            low_battery_hz: 500,
            low_battery_threshold: 20,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct AppSettings {
    #[serde(rename = "schemaVersion", default = "default_schema_version")]
    pub schema_version: u32,
    pub locale: String,
    pub start_minimized: bool,
    pub minimize_to_tray_on_close: bool,
    pub show_tray_battery: bool,
    pub battery_poll_seconds: u64,
    pub low_battery_notify: bool,
    pub low_battery_threshold: u8,
    pub autostart_windows: bool,
    pub allow_experimental_writes: bool,
    pub smart_polling: SmartPollingSettings,
    pub game_profiles_enabled: bool,
    pub game_profiles: Vec<GameProfile>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_SCHEMA_VERSION,
            locale: detect_system_locale(),
            start_minimized: false,
            minimize_to_tray_on_close: true,
            show_tray_battery: true,
            battery_poll_seconds: 30,
            low_battery_notify: true,
            low_battery_threshold: 15,
            autostart_windows: false,
            allow_experimental_writes: false,
            smart_polling: SmartPollingSettings::default(),
            game_profiles_enabled: false,
            game_profiles: Vec::new(),
        }
    }
}

impl AppSettings {
    pub fn normalize(&mut self) {
        self.schema_version = CURRENT_SCHEMA_VERSION;
        let lower = self.locale.trim().to_ascii_lowercase();
        if SUPPORTED_LOCALES.contains(&lower.as_str()) {
            self.locale = lower;
        } else {
            self.locale = detect_system_locale();
        }
        self.battery_poll_seconds = self.battery_poll_seconds.clamp(15, 600);
        self.low_battery_threshold = self.low_battery_threshold.clamp(5, 50);
        self.smart_polling.low_battery_threshold =
            self.smart_polling.low_battery_threshold.clamp(5, 50);
        if ![125, 250, 500, 1000].contains(&self.smart_polling.desktop_hz) {
            self.smart_polling.desktop_hz = 1000;
        }
        if ![125, 250, 500, 1000].contains(&self.smart_polling.low_battery_hz) {
            self.smart_polling.low_battery_hz = 500;
        }
        for profile in &mut self.game_profiles {
            profile.dpi = profile.dpi.clamp(100, 35000);
            if ![125, 250, 500, 1000, 2000, 4000, 8000].contains(&profile.polling_rate) {
                profile.polling_rate = 1000;
            }
        }
    }
}

/// Maps Windows `GetUserDefaultUILanguage()` primary LANGID to a supported Razored locale.
#[cfg(windows)]
pub fn detect_system_locale() -> String {
    use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;
    let lang_id = unsafe { GetUserDefaultUILanguage() };
    let primary = lang_id & 0x03FF;
    let code = match primary {
        0x19 => "ru",
        0x22 => "uk",
        0x3F => "kk",
        0x0A => "es",
        0x0C => "fr",
        0x07 => "de",
        0x15 => "pl",
        0x16 => "pt",
        0x1F => "tr",
        0x04 => "zh",
        _ => "en",
    };
    code.to_string()
}

#[cfg(not(windows))]
pub fn detect_system_locale() -> String {
    "en".to_string()
}

pub fn settings_file_path() -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let mut dir = PathBuf::from(appdata);
        dir.push("Razored");
        dir.push("settings.json");
        return dir;
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            return parent.join("settings.json");
        }
    }

    PathBuf::from("settings.json")
}

fn legacy_openrazor_settings_path() -> Option<PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    let mut dir = PathBuf::from(appdata);
    dir.push("OpenRazor");
    dir.push("settings.json");
    Some(dir)
}

fn backup_corrupt_settings_file(path: &Path) {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup_name = format!(
        "{}.corrupt.{}.bak",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("settings.json"),
        ts
    );
    let backup_path = path.with_file_name(backup_name);
    let _ = fs::copy(path, backup_path);
}

pub fn load_settings_from_path(path: &Path) -> AppSettings {
    let mut settings = if path.exists() {
        match fs::read_to_string(path) {
            Ok(contents) => match serde_json::from_str::<AppSettings>(&contents) {
                Ok(parsed) => parsed,
                Err(_) => {
                    backup_corrupt_settings_file(path);
                    AppSettings::default()
                }
            },
            Err(_) => AppSettings::default(),
        }
    } else {
        AppSettings::default()
    };
    settings.normalize();
    settings
}

pub fn load_settings() -> AppSettings {
    let path = settings_file_path();
    let mut migrated = false;

    let mut settings = if path.exists() {
        load_settings_from_path(&path)
    } else if let Some(legacy_path) = legacy_openrazor_settings_path().filter(|p| p.exists()) {
        // One-time silent migration from legacy %APPDATA%\OpenRazor\settings.json
        migrated = true;
        load_settings_from_path(&legacy_path)
    } else {
        let mut s = AppSettings::default();
        s.normalize();
        s
    };

    if migrated {
        let _ = save_settings_to_disk(&settings);
        let _ = cleanup_legacy_autostart_entry();
    }

    // Reconcile autostart toggle with Windows StartupApproved\Run and repair stale portable exe paths
    reconcile_windows_autostart(&mut settings);

    settings
}

/// Atomically replaces `target` by writing a temporary sibling file, flushing with `sync_all`,
/// and atomically renaming/replacing (`MoveFileExW` on Windows).
pub fn save_settings_to_path(path: &Path, settings: &AppSettings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create settings directory: {}", e))?;
    }

    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {}", e))?;

    let tmp_name = format!(
        "{}.tmp.{}",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("settings.json"),
        std::process::id()
    );
    let tmp_path = path.with_file_name(tmp_name);

    {
        let mut f = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temporary settings file: {}", e))?;
        f.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write temporary settings file: {}", e))?;
        f.sync_all()
            .map_err(|e| format!("Failed to flush temporary settings file: {}", e))?;
    }

    atomic_replace(&tmp_path, path)
}

#[cfg(windows)]
fn atomic_replace(src: &Path, dst: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let src_w: Vec<u16> = src.as_os_str().encode_wide().chain(Some(0)).collect();
    let dst_w: Vec<u16> = dst.as_os_str().encode_wide().chain(Some(0)).collect();
    let ok = unsafe {
        MoveFileExW(
            src_w.as_ptr(),
            dst_w.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok == 0 {
        let err = unsafe { GetLastError() };
        let _ = fs::remove_file(src);
        return Err(format!(
            "Failed to atomically replace settings file (Win32 error {})",
            err
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn atomic_replace(src: &Path, dst: &Path) -> Result<(), String> {
    fs::rename(src, dst).map_err(|e| {
        let _ = fs::remove_file(src);
        format!("Failed to replace settings file: {}", e)
    })
}

pub fn save_settings_to_disk(settings: &AppSettings) -> Result<(), String> {
    save_settings_to_path(&settings_file_path(), settings)
}

pub fn snapshots_file_path() -> PathBuf {
    settings_file_path().with_file_name("snapshots.json")
}

pub fn snapshot_is_empty(snapshot: &serde_json::Value) -> bool {
    let dpi_empty = snapshot.get("dpi").map_or(true, |v| v.is_null());
    let stages_empty = snapshot.get("dpiStages").map_or(true, |v| v.is_null());
    let polling_empty = snapshot.get("pollingRate").map_or(true, |v| v.is_null());
    dpi_empty && stages_empty && polling_empty
}

pub fn load_device_snapshots_from_path(path: &Path) -> serde_json::Map<String, serde_json::Value> {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

pub fn load_device_snapshots() -> serde_json::Map<String, serde_json::Value> {
    load_device_snapshots_from_path(&snapshots_file_path())
}

pub fn save_device_snapshot_if_missing_at(
    path: &Path,
    device_key: &str,
    snapshot: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let key = device_key.trim().to_string();
    if key.is_empty() {
        return Err("Empty device snapshot key".into());
    }
    let mut all = load_device_snapshots_from_path(path);
    if let Some(existing) = all.get(&key) {
        if !snapshot_is_empty(existing) {
            return Ok(existing.clone());
        }
    }
    // Do not permanently save an empty snapshot (e.g. sleeping wireless mouse)
    if snapshot_is_empty(&snapshot) {
        return Ok(snapshot);
    }
    all.insert(key.clone(), snapshot.clone());
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create snapshots directory: {}", e))?;
    }
    let json = serde_json::to_string_pretty(&serde_json::Value::Object(all))
        .map_err(|e| format!("Failed to serialize snapshots: {}", e))?;
    let tmp_path = path.with_file_name(format!("snapshots.json.tmp.{}", std::process::id()));
    {
        let mut f = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp snapshots file: {}", e))?;
        f.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write temp snapshots file: {}", e))?;
        f.sync_all()
            .map_err(|e| format!("Failed to flush temp snapshots file: {}", e))?;
    }
    atomic_replace(&tmp_path, path)?;
    Ok(snapshot)
}

pub fn save_device_snapshot_if_missing(
    device_key: &str,
    snapshot: serde_json::Value,
) -> Result<serde_json::Value, String> {
    save_device_snapshot_if_missing_at(&snapshots_file_path(), device_key, snapshot)
}

pub fn get_device_snapshot(device_key: &str) -> Option<serde_json::Value> {
    load_device_snapshots().get(device_key.trim()).cloned()
}

#[cfg(windows)]
fn cleanup_legacy_autostart_entry() -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    let subkey = to_wide(r"Software\Microsoft\Windows\CurrentVersion\Run");
    let legacy_name = to_wide("OpenRazor");

    unsafe {
        let mut hkey: HKEY = null_mut();
        let status = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        );
        if status != ERROR_SUCCESS {
            return Ok(());
        }
        let del_status = RegDeleteValueW(hkey, legacy_name.as_ptr());
        RegCloseKey(hkey);
        if del_status != ERROR_SUCCESS && del_status != ERROR_FILE_NOT_FOUND {
            return Err(format!(
                "Failed to remove legacy OpenRazor autostart entry (Win32 error {})",
                del_status
            ));
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn cleanup_legacy_autostart_entry() -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
fn read_registry_string(subkey: &str, value_name: &str) -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null_mut};
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE,
        REG_SZ,
    };

    let subkey_w: Vec<u16> = OsStr::new(subkey).encode_wide().chain(Some(0)).collect();
    let val_w: Vec<u16> = OsStr::new(value_name).encode_wide().chain(Some(0)).collect();

    unsafe {
        let mut hkey: HKEY = null_mut();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey_w.as_ptr(),
            0,
            KEY_QUERY_VALUE,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return None;
        }

        let mut reg_type = 0u32;
        let mut byte_len = 0u32;
        let q1 = RegQueryValueExW(
            hkey,
            val_w.as_ptr(),
            null_mut(),
            &mut reg_type,
            null_mut(),
            &mut byte_len,
        );
        if q1 != ERROR_SUCCESS || reg_type != REG_SZ || byte_len < 2 {
            RegCloseKey(hkey);
            return None;
        }

        let mut buf = vec![0u16; (byte_len as usize + 1) / 2];
        let q2 = RegQueryValueExW(
            hkey,
            val_w.as_ptr(),
            null_mut(),
            &mut reg_type,
            buf.as_mut_ptr() as *mut u8,
            &mut byte_len,
        );
        RegCloseKey(hkey);
        if q2 != ERROR_SUCCESS {
            return None;
        }

        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..end]))
    }
}

/// Checks `HKCU\...\Explorer\StartupApproved\Run\Razored`.
/// First byte even (e.g., 0x02 or 0x06) = approved/enabled; odd (e.g., 0x03) = disabled in Task Manager.
#[cfg(windows)]
fn is_startup_approved(value_name: &str) -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE,
    };

    let subkey_w: Vec<u16> = OsStr::new(
        r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
    )
    .encode_wide()
    .chain(Some(0))
    .collect();
    let val_w: Vec<u16> = OsStr::new(value_name).encode_wide().chain(Some(0)).collect();

    unsafe {
        let mut hkey: HKEY = null_mut();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey_w.as_ptr(),
            0,
            KEY_QUERY_VALUE,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return true;
        }

        let mut reg_type = 0u32;
        let mut data = [0u8; 16];
        let mut byte_len = data.len() as u32;
        let ok = RegQueryValueExW(
            hkey,
            val_w.as_ptr(),
            null_mut(),
            &mut reg_type,
            data.as_mut_ptr(),
            &mut byte_len,
        );
        RegCloseKey(hkey);
        if ok != ERROR_SUCCESS || byte_len == 0 {
            return true;
        }
        // Windows Task Manager disables startup items by setting byte[0] to an odd value (0x03)
        (data[0] & 0x01) == 0
    }
}

#[cfg(windows)]
pub fn reconcile_windows_autostart(settings: &mut AppSettings) {
    let run_val = read_registry_string(r"Software\Microsoft\Windows\CurrentVersion\Run", "Razored");
    let approved = is_startup_approved("Razored");
    let effective = run_val.is_some() && approved;

    if let Some(cmd) = run_val {
        if approved && settings.autostart_windows {
            // Repair stale executable path if the portable .exe was moved
            if let Ok(cur_exe) = std::env::current_exe() {
                let cur_str = cur_exe.to_string_lossy().to_ascii_lowercase();
                if !cmd.to_ascii_lowercase().contains(&cur_str) {
                    let _ = sync_windows_autostart(true, settings.start_minimized);
                }
            }
        }
    }

    if settings.autostart_windows != effective {
        settings.autostart_windows = effective;
    }
}

#[cfg(not(windows))]
pub fn reconcile_windows_autostart(_settings: &mut AppSettings) {}

#[cfg(windows)]
pub fn sync_windows_autostart(enabled: bool, start_minimized: bool) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    let subkey = to_wide(r"Software\Microsoft\Windows\CurrentVersion\Run");
    let value_name = to_wide("Razored");
    let legacy_name = to_wide("OpenRazor");

    unsafe {
        let mut hkey: HKEY = null_mut();
        let status = RegCreateKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            null(),
            &mut hkey,
            null_mut(),
        );
        if status != ERROR_SUCCESS {
            return Err(format!(
                "Failed to open Windows Run registry key (Win32 error {})",
                status
            ));
        }

        // Always remove legacy OpenRazor entry if present
        let _ = RegDeleteValueW(hkey, legacy_name.as_ptr());

        let res = if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Failed to resolve executable path: {}", e))?;
            let exe_str = exe.to_string_lossy();
            let cmd = if start_minimized {
                format!("\"{}\" --minimized", exe_str)
            } else {
                format!("\"{}\"", exe_str)
            };
            let wide_cmd = to_wide(&cmd);
            let byte_len = (wide_cmd.len() * std::mem::size_of::<u16>()) as u32;
            let set_status = RegSetValueExW(
                hkey,
                value_name.as_ptr(),
                0,
                REG_SZ,
                wide_cmd.as_ptr() as *const u8,
                byte_len,
            );
            if set_status != ERROR_SUCCESS {
                Err(format!(
                    "Failed to write Razored autostart registry value (Win32 error {})",
                    set_status
                ))
            } else {
                // Clear any Task Manager disabled flag in StartupApproved\Run so autostart takes effect
                let approved_subkey =
                    to_wide(r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run");
                let mut approved_hkey: HKEY = null_mut();
                if RegOpenKeyExW(
                    HKEY_CURRENT_USER,
                    approved_subkey.as_ptr(),
                    0,
                    KEY_SET_VALUE,
                    &mut approved_hkey,
                ) == ERROR_SUCCESS
                {
                    let _ = RegDeleteValueW(approved_hkey, value_name.as_ptr());
                    RegCloseKey(approved_hkey);
                }
                Ok(())
            }
        } else {
            let del_status = RegDeleteValueW(hkey, value_name.as_ptr());
            if del_status != ERROR_SUCCESS && del_status != ERROR_FILE_NOT_FOUND {
                Err(format!(
                    "Failed to remove Razored autostart registry value (Win32 error {})",
                    del_status
                ))
            } else {
                Ok(())
            }
        };

        RegCloseKey(hkey);
        res
    }
}

#[cfg(not(windows))]
pub fn sync_windows_autostart(_enabled: bool, _start_minimized: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_settings_roundtrip_and_schema_version() {
        let dir = std::env::temp_dir().join(format!("razored_test_{}", std::process::id()));
        let path = dir.join("settings.json");

        let mut s = AppSettings::default();
        s.locale = "ru".to_string();
        s.battery_poll_seconds = 5; // should clamp to 15
        s.normalize();
        assert_eq!(s.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(s.battery_poll_seconds, 15);

        save_settings_to_path(&path, &s).expect("atomic save succeeds");
        let raw = fs::read_to_string(&path).expect("settings readable");
        assert!(raw.contains("\"schemaVersion\": 1"));
        let loaded: AppSettings = serde_json::from_str(&raw).expect("valid JSON");
        assert_eq!(loaded, s);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn partial_game_profile_defaults_and_polling_normalization() {
        let json = r#"{
            "locale": "en",
            "game_profiles": [
                { "id": "p1", "name": "CS2", "process_name": "cs2.exe", "dpi": 50000, "polling_rate": 3333 }
            ]
        }"#;
        let mut parsed: AppSettings = serde_json::from_str(json).expect("partial profile parses");
        parsed.normalize();
        assert_eq!(parsed.game_profiles.len(), 1);
        assert!(parsed.game_profiles[0].enabled);
        assert_eq!(parsed.game_profiles[0].dpi, 35000);
        assert_eq!(parsed.game_profiles[0].polling_rate, 1000);
    }

    #[test]
    fn corrupt_settings_file_is_backed_up_before_falling_back() {
        let dir = std::env::temp_dir().join(format!("razored_corrupt_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        fs::write(&path, "{ invalid json !!!").unwrap();

        let loaded = load_settings_from_path(&path);
        assert_eq!(loaded.schema_version, CURRENT_SCHEMA_VERSION);

        let has_backup = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("settings.json.corrupt.")
            });
        assert!(has_backup, "expected corrupt settings backup file");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_settings_with_removed_bridge_fields_parse_cleanly() {
        let legacy_json = r#"{
            "schemaVersion": 1,
            "locale": "en",
            "enable_bridge": true,
            "bridge_allowed_origin": "https://example.github.io",
            "allow_experimental_writes": true
        }"#;
        let mut parsed: AppSettings =
            serde_json::from_str(legacy_json).expect("legacy settings with unknown fields should parse");
        parsed.normalize();
        assert!(parsed.allow_experimental_writes);
        assert_eq!(parsed.locale, "en");
    }

    #[test]
    fn empty_snapshot_is_skipped_and_overwritten_when_real_values_arrive() {
        let dir = std::env::temp_dir().join(format!("razored_snaps_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("snapshots.json");

        let empty = serde_json::json!({
            "deviceKey": "sn:TEST1234",
            "dpi": null,
            "dpiStages": null,
            "pollingRate": null
        });
        let _ = save_device_snapshot_if_missing_at(&path, "sn:TEST1234", empty.clone())
            .expect("empty snapshot should not error");
        assert!(!path.exists(), "empty snapshot must not be persisted");

        // Simulate a pre-existing empty snapshot on disk from an older build
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            &path,
            serde_json::to_string_pretty(&serde_json::json!({ "sn:TEST1234": empty })).unwrap(),
        )
        .unwrap();

        let real = serde_json::json!({
            "deviceKey": "sn:TEST1234",
            "dpi": { "x": 800, "y": 800 },
            "dpiStages": null,
            "pollingRate": 1000
        });
        let saved = save_device_snapshot_if_missing_at(&path, "sn:TEST1234", real.clone())
            .expect("real snapshot should overwrite empty");
        assert_eq!(saved["pollingRate"], 1000);

        // Once non-empty, subsequent snapshots must NOT overwrite the original baseline
        let later = serde_json::json!({
            "deviceKey": "sn:TEST1234",
            "dpi": { "x": 1600, "y": 1600 },
            "dpiStages": null,
            "pollingRate": 500
        });
        let kept = save_device_snapshot_if_missing_at(&path, "sn:TEST1234", later)
            .expect("existing non-empty snapshot should be preserved");
        assert_eq!(kept["pollingRate"], 1000);

        let _ = fs::remove_dir_all(&dir);
    }
}
