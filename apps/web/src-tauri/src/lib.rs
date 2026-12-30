mod hid_win;
mod monitor;
mod protocol;
mod settings;
mod tray;
mod win_mouse;

use hid_win::NativeHidDeviceInfo;
use monitor::LiveBatteryEvent;
use settings::{AppSettings, GameProfile};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder};
use tray::TrayBatteryInfo;
use win_mouse::WindowsMouseSettings;

/// Serializes window recreation so concurrent tray/single-instance triggers cannot race.
static WINDOW_CREATE_LOCK: LazyLock<parking_lot::Mutex<()>> =
    LazyLock::new(|| parking_lot::Mutex::new(()));

pub struct AppState {
    pub settings: RwLock<AppSettings>,
    pub last_tray_info: Mutex<Option<TrayBatteryInfo>>,
    pub last_battery: Mutex<Option<LiveBatteryEvent>>,
    pub desired_runtime_profile: parking_lot::Mutex<Option<GameProfile>>,
    pub smart_low_bat_applied: AtomicBool,
    pub explicit_quit: AtomicBool,
}

/// Spawns `open_or_create_main_window` off the event-loop thread.
/// Required on Windows/Tauri v2 when invoked from tray or single-instance callbacks
/// to avoid WebView2 creation deadlocks.
pub fn spawn_open_or_create_main_window(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        open_or_create_main_window(&handle);
    });
}

/// Focuses the existing `main` WebView2 window or creates it fresh on demand
/// (when the window was previously destroyed on minimize-to-tray to free RAM).
pub fn open_or_create_main_window(app: &AppHandle) {
    let _guard = WINDOW_CREATE_LOCK.lock();

    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return;
    }

    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Razored")
        .inner_size(1040.0, 680.0)
        .min_inner_size(760.0, 440.0)
        .resizable(true)
        .center()
        .visible(true);

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone()).unwrap_or_else(|_| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Razored")
                .inner_size(1040.0, 680.0)
                .min_inner_size(760.0, 440.0)
                .resizable(true)
                .center()
                .visible(true)
        });
    }

    if let Ok(win) = builder.build() {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg(windows)]
fn read_windows_build_string() -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_QUERY_VALUE,
        REG_DWORD, REG_SZ,
    };

    let subkey: Vec<u16> = OsStr::new(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .encode_wide()
        .chain(Some(0))
        .collect();

    unsafe {
        let mut hkey: HKEY = null_mut();
        if RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            subkey.as_ptr(),
            0,
            KEY_QUERY_VALUE,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return None;
        }

        let read_sz = |name: &str| -> Option<String> {
            let val_w: Vec<u16> = OsStr::new(name).encode_wide().chain(Some(0)).collect();
            let mut reg_type = 0u32;
            let mut byte_len = 0u32;
            if RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                null_mut(),
                &mut reg_type,
                null_mut(),
                &mut byte_len,
            ) != ERROR_SUCCESS
                || reg_type != REG_SZ
                || byte_len < 2
            {
                return None;
            }
            let mut buf = vec![0u16; (byte_len as usize + 1) / 2];
            if RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                null_mut(),
                &mut reg_type,
                buf.as_mut_ptr() as *mut u8,
                &mut byte_len,
            ) != ERROR_SUCCESS
            {
                return None;
            }
            let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            let s = String::from_utf16_lossy(&buf[..end]).trim().to_string();
            if s.is_empty() { None } else { Some(s) }
        };

        let read_dword = |name: &str| -> Option<u32> {
            let val_w: Vec<u16> = OsStr::new(name).encode_wide().chain(Some(0)).collect();
            let mut reg_type = 0u32;
            let mut value = 0u32;
            let mut byte_len = std::mem::size_of::<u32>() as u32;
            if RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                null_mut(),
                &mut reg_type,
                &mut value as *mut u32 as *mut u8,
                &mut byte_len,
            ) == ERROR_SUCCESS
                && reg_type == REG_DWORD
            {
                Some(value)
            } else {
                None
            }
        };

        let mut product = read_sz("ProductName").unwrap_or_else(|| "Windows".to_string());
        let display_ver = read_sz("DisplayVersion");
        let build_str = read_sz("CurrentBuildNumber");
        let ubr = read_dword("UBR");
        RegCloseKey(hkey);

        if let Some(ref b) = build_str {
            if b.parse::<u32>().unwrap_or(0) >= 22000 && product.contains("Windows 10") {
                product = product.replacen("Windows 10", "Windows 11", 1);
            }
        }

        let mut parts = vec![product];
        if let Some(dv) = display_ver {
            parts.push(dv);
        }
        if let Some(b) = build_str {
            if let Some(u) = ubr {
                parts.push(format!("(Build {}.{})", b, u));
            } else {
                parts.push(format!("(Build {})", b));
            }
        }
        Some(parts.join(" "))
    }
}

#[cfg(not(windows))]
fn read_windows_build_string() -> Option<String> {
    None
}

#[tauri::command]
fn get_windows_build_info() -> Option<String> {
    read_windows_build_string()
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://github.com/") {
        return Err("Only https://github.com/ URLs are permitted".into());
    }

    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use std::ptr::{null, null_mut};
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let target: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(Some(0)).collect();
        let res = unsafe {
            ShellExecuteW(
                null_mut(),
                op.as_ptr(),
                target.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            )
        };
        if (res as isize) <= 32 {
            return Err(format!("Failed to open browser URL (code {})", res as isize));
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = trimmed;
        Err("Opening external URLs is supported on Windows desktop builds.".into())
    }
}

#[tauri::command]
async fn list_razer_devices() -> Result<Vec<NativeHidDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(hid_win::list_razer_devices)
        .await
        .map_err(|e| format!("HID worker failed: {}", e))?
}

#[tauri::command]
async fn send_razer_report(
    state: State<'_, Arc<AppState>>,
    device_id: String,
    report: Vec<u8>,
    delay_ms: u64,
) -> Result<Vec<u8>, String> {
    let allow_experimental = state
        .settings
        .read()
        .map(|s| s.allow_experimental_writes)
        .unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        hid_win::send_razer_report(&device_id, &report, delay_ms, allow_experimental)
    })
    .await
    .map_err(|e| format!("HID worker failed: {}", e))?
}

#[tauri::command]
fn get_app_settings(state: State<'_, Arc<AppState>>) -> AppSettings {
    state
        .settings
        .read()
        .map(|s| s.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn save_app_settings(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    mut settings: AppSettings,
) -> Result<AppSettings, String> {
    settings.normalize();

    settings::sync_windows_autostart(settings.autostart_windows, settings.start_minimized)?;
    settings::save_settings_to_disk(&settings)?;

    let menu_changed = state
        .settings
        .read()
        .map(|s| {
            s.locale != settings.locale
                || s.game_profiles != settings.game_profiles
                || s.allow_experimental_writes != settings.allow_experimental_writes
        })
        .unwrap_or(false);

    if let Ok(mut guard) = state.settings.write() {
        *guard = settings.clone();
    }

    if menu_changed {
        tray::update_tray_menu(
            &app,
            &settings.locale,
            &settings.game_profiles,
            settings.allow_experimental_writes,
        );
    }
    monitor::refresh_tray_from_state(&app, &state);

    Ok(settings)
}

#[tauri::command]
async fn list_running_processes() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(monitor::list_running_processes)
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn get_live_battery(state: State<'_, Arc<AppState>>) -> Option<LiveBatteryEvent> {
    state.last_battery.lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
fn get_active_game_profile(state: State<'_, Arc<AppState>>) -> Option<GameProfile> {
    state.desired_runtime_profile.lock().clone()
}

#[tauri::command]
async fn detect_synapse_conflicts() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(monitor::detect_synapse_conflicts)
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn save_device_snapshot_if_missing(
    device_key: String,
    snapshot: serde_json::Value,
) -> Result<serde_json::Value, String> {
    settings::save_device_snapshot_if_missing(&device_key, snapshot)
}

#[tauri::command]
fn get_device_snapshot(device_key: String) -> Option<serde_json::Value> {
    settings::get_device_snapshot(&device_key)
}

#[tauri::command]
async fn get_windows_mouse_settings() -> Result<WindowsMouseSettings, String> {
    tauri::async_runtime::spawn_blocking(win_mouse::get_windows_mouse_settings)
        .await
        .map_err(|e| format!("Windows mouse worker failed: {}", e))?
}

#[tauri::command]
async fn set_windows_mouse_acceleration(enabled: bool) -> Result<WindowsMouseSettings, String> {
    tauri::async_runtime::spawn_blocking(move || win_mouse::set_windows_mouse_acceleration(enabled))
        .await
        .map_err(|e| format!("Windows mouse worker failed: {}", e))?
}

#[tauri::command]
async fn set_windows_mouse_speed(speed: u32) -> Result<WindowsMouseSettings, String> {
    tauri::async_runtime::spawn_blocking(move || win_mouse::set_windows_mouse_speed(speed))
        .await
        .map_err(|e| format!("Windows mouse worker failed: {}", e))?
}

#[tauri::command]
async fn fix_windows_mouse_settings() -> Result<WindowsMouseSettings, String> {
    tauri::async_runtime::spawn_blocking(win_mouse::fix_windows_mouse_settings)
        .await
        .map_err(|e| format!("Windows mouse worker failed: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let arg_minimized = args.iter().any(|a| a == "--minimized");
    let initial_settings = settings::load_settings();
    let start_minimized = arg_minimized || initial_settings.start_minimized;

    let initial_locale = initial_settings.locale.clone();
    let initial_profiles = initial_settings.game_profiles.clone();
    let initial_allow_experimental = initial_settings.allow_experimental_writes;
    let app_state = Arc::new(AppState {
        settings: RwLock::new(initial_settings),
        last_tray_info: Mutex::new(None),
        last_battery: Mutex::new(None),
        desired_runtime_profile: parking_lot::Mutex::new(None),
        smart_low_bat_applied: AtomicBool::new(false),
        explicit_quit: AtomicBool::new(false),
    });

    let setup_state = Arc::clone(&app_state);
    let run_state = Arc::clone(&app_state);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            spawn_open_or_create_main_window(app);
        }))
        .manage(app_state)
        .setup(move |app| {
            tray::init_tray(
                app.handle(),
                &initial_locale,
                &initial_profiles,
                initial_allow_experimental,
            )?;

            // When starting minimized, do NOT even spawn WebView2 until clicked from the tray
            if !start_minimized {
                open_or_create_main_window(app.handle());
            }

            monitor::spawn_monitor(app.handle().clone(), Arc::clone(&setup_state));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_razer_devices,
            send_razer_report,
            get_app_settings,
            save_app_settings,
            list_running_processes,
            get_live_battery,
            get_active_game_profile,
            detect_synapse_conflicts,
            save_device_snapshot_if_missing,
            get_device_snapshot,
            get_windows_mouse_settings,
            set_windows_mouse_acceleration,
            set_windows_mouse_speed,
            fix_windows_mouse_settings,
            get_windows_build_info,
            open_external_url
        ])
        .build(tauri::generate_context!())
        .expect("error while building Razored");

    app.run(move |_app_handle, event| match event {
        RunEvent::ExitRequested { api, .. } => {
            // When minimize_to_tray_on_close is enabled, closing the last window destroys WebView2
            // (freeing ~80-150 MB of RAM) while keeping the lightweight Rust tray process alive.
            let explicit = run_state.explicit_quit.load(Ordering::SeqCst);
            let stay_in_tray = run_state
                .settings
                .read()
                .map(|s| s.minimize_to_tray_on_close)
                .unwrap_or(true);
            if !explicit && stay_in_tray {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            monitor::cleanup_notification_icon();
        }
        _ => {}
    });
}
