use crate::hid_win::{self, NativeHidDeviceInfo};
use crate::protocol::{
    build_dpi_report, build_polling_v1_report, build_polling_v2_report, build_razer_report,
    lookup_device_spec, NOSTORE, STATUS_SUCCESS,
};
use crate::settings::GameProfile;
use crate::tray::{self, TrayBatteryInfo};
use crate::AppState;
use parking_lot::Mutex as PlMutex;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::Ordering;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, LazyLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// Tracks last known classic (`0x00/0x05`) polling rate per device path so game-profile
/// and Smart Polling transitions avoid redundant non-volatile writes when Hz is unchanged.
static LAST_POLLING_V1_HZ: LazyLock<PlMutex<HashMap<String, u16>>> =
    LazyLock::new(|| PlMutex::new(HashMap::new()));

fn decode_polling_rate_v1(code: u8) -> Option<u16> {
    match code {
        0x01 => Some(1000),
        0x02 => Some(500),
        0x04 => Some(250),
        0x08 => Some(125),
        _ => None,
    }
}

fn read_current_polling_v1_hz(dev: &NativeHidDeviceInfo) -> Option<u16> {
    let res = send_with_explicit_tx(dev, 0x00, 0x85, 0x01, &[])?;
    decode_polling_rate_v1(res[8])
}

/// Lightweight rolling discharge rate estimator for rich tray tooltips (`~41h left`).
#[derive(Default)]
pub struct BatteryDrainEstimator {
    samples: VecDeque<(Instant, u8)>,
}

impl BatteryDrainEstimator {
    pub fn record(&mut self, now: Instant, pct: u8, charging: bool) -> Option<f32> {
        if charging {
            self.samples.clear();
            return None;
        }
        // Reset history if charge jumped upward (e.g. briefly plugged in)
        if let Some(&(_, last_pct)) = self.samples.back() {
            if pct > last_pct.saturating_add(1) {
                self.samples.clear();
            }
        }
        self.samples.push_back((now, pct));
        while self.samples.len() > 32 {
            self.samples.pop_front();
        }
        self.estimate_hours_left(pct)
    }

    pub fn estimate_hours_left(&self, current_pct: u8) -> Option<f32> {
        let (t0, p0) = *self.samples.front()?;
        let (t1, p1) = *self.samples.back()?;
        let elapsed_secs = t1.saturating_duration_since(t0).as_secs_f32();
        if elapsed_secs < 600.0 || p0 <= p1 {
            return None;
        }
        let drop_pct = (p0 - p1) as f32;
        let pct_per_hour = drop_pct / (elapsed_secs / 3600.0);
        if pct_per_hour <= 0.05 {
            return None;
        }
        let hours = (current_pct as f32 / pct_per_hour).clamp(0.25, 250.0);
        Some(hours)
    }
}

/// Quick volatile (`NOSTORE`) DPI switch triggered directly from the tray menu.
/// Returns the clamped DPI value applied if a device accepted the command.
pub fn quick_set_dpi_nostore(dpi: u16, allow_experimental: bool) -> Option<u16> {
    let Ok(devices) = hid_win::list_razer_devices() else {
        return None;
    };
    for dev in &devices {
        let Some(spec) = lookup_device_spec(dev.vid, dev.pid) else {
            continue;
        };
        if !spec.can_write_dpi(allow_experimental) {
            continue;
        }
        let clamped = spec.clamp_dpi(dpi);
        let req = build_dpi_report(spec.transaction_id, clamped, clamped, NOSTORE);
        if let Ok(r) =
            hid_win::send_razer_report(&dev.id, &req, spec.response_delay_ms, allow_experimental)
        {
            if r.len() >= 10 && r[0] == STATUS_SUCCESS {
                return Some(clamped);
            }
        }
    }
    None
}

/// Quick volatile (`NOSTORE`) Polling Rate switch triggered from the tray menu or Smart Polling.
pub fn quick_set_polling_nostore(hz: u16, allow_experimental: bool) -> bool {
    let Ok(devices) = hid_win::list_razer_devices() else {
        return false;
    };
    apply_polling_rate_nostore(&devices, None, hz, allow_experimental, false)
}

pub fn apply_polling_rate_nostore(
    devices: &[NativeHidDeviceInfo],
    preferred_device_id: Option<&str>,
    hz: u16,
    allow_experimental: bool,
    skip_unchanged_v1: bool,
) -> bool {
    let mut candidates: Vec<&NativeHidDeviceInfo> = Vec::with_capacity(devices.len());
    if let Some(pref_id) = preferred_device_id {
        if let Some(d) = devices.iter().find(|d| d.id == pref_id) {
            candidates.push(d);
        }
    }
    for d in devices {
        if Some(d.id.as_str()) != preferred_device_id {
            candidates.push(d);
        }
    }

    for dev in candidates {
        let Some(spec) = lookup_device_spec(dev.vid, dev.pid) else {
            continue;
        };

        // Rates above 1000 Hz require 8KHz-capable hardware AND experimental write opt-in
        if hz > 1000 {
            if !spec.can_write_polling_v2(allow_experimental) {
                continue;
            }
            if let Some(req2) = build_polling_v2_report(spec.transaction_id, hz, NOSTORE) {
                if let Ok(r) = hid_win::send_razer_report(
                    &dev.id,
                    &req2,
                    spec.response_delay_ms,
                    allow_experimental,
                ) {
                    if r.len() >= 10 && r[0] == STATUS_SUCCESS {
                        LAST_POLLING_V1_HZ.lock().insert(dev.id.clone(), hz);
                        return true;
                    }
                }
            }
            continue;
        }

        if spec.can_write_polling_v2(allow_experimental) {
            if let Some(req2) = build_polling_v2_report(spec.transaction_id, hz, NOSTORE) {
                if let Ok(r) = hid_win::send_razer_report(
                    &dev.id,
                    &req2,
                    spec.response_delay_ms,
                    allow_experimental,
                ) {
                    if r.len() >= 10 && r[0] == STATUS_SUCCESS {
                        LAST_POLLING_V1_HZ.lock().insert(dev.id.clone(), hz);
                        return true;
                    }
                }
            }
        }

        if spec.can_write_polling_v1(allow_experimental) {
            if skip_unchanged_v1 {
                let cached = LAST_POLLING_V1_HZ.lock().get(&dev.id).copied();
                let current_hz = cached.or_else(|| {
                    let live = read_current_polling_v1_hz(dev);
                    if let Some(v) = live {
                        LAST_POLLING_V1_HZ.lock().insert(dev.id.clone(), v);
                    }
                    live
                });
                if current_hz == Some(hz) {
                    return true;
                }
            }

            if let Some(req1) = build_polling_v1_report(spec.transaction_id, hz) {
                if let Ok(r) = hid_win::send_razer_report(
                    &dev.id,
                    &req1,
                    spec.response_delay_ms,
                    allow_experimental,
                ) {
                    if r.len() >= 10 && r[0] == STATUS_SUCCESS {
                        LAST_POLLING_V1_HZ.lock().insert(dev.id.clone(), hz);
                        return true;
                    }
                }
            }
        }
    }
    false
}

/// Computes the effective polling rate for a game profile, respecting Smart Polling's
/// low-battery ceiling whenever the low-battery saver state is active.
pub fn effective_profile_polling_hz(
    profile_hz: u16,
    smart_enabled: bool,
    smart_low_bat_applied: bool,
    low_battery_hz: u16,
) -> u16 {
    if smart_enabled && smart_low_bat_applied {
        profile_hz.min(low_battery_hz)
    } else {
        profile_hz
    }
}

static MONITOR_TX: LazyLock<PlMutex<Option<mpsc::Sender<MonitorEvent>>>> =
    LazyLock::new(|| PlMutex::new(None));

/// Routes tray profile selection (including `"default"` for Default/Desktop) through the
/// monitor event channel so `active_profile_id` and frontend events stay completely in sync.
pub fn request_tray_profile_select(profile_id: String) {
    if let Some(ref tx) = *MONITOR_TX.lock() {
        let _ = tx.send(MonitorEvent::TraySelectProfile(profile_id));
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DpiChangedEvent {
    pub dpi: u16,
}

#[derive(Debug, Clone, Serialize)]
pub struct PollingChangedEvent {
    pub polling_rate: u16,
}

#[derive(Debug, Clone, Serialize)]
pub struct LiveBatteryEvent {
    pub device_id: String,
    pub vid: u16,
    pub pid: u16,
    pub product_name: String,
    pub battery_percent: Option<u8>,
    pub charging: bool,
    pub sleeping: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct LowBatteryEvent {
    pub device_id: String,
    pub vid: u16,
    pub pid: u16,
    pub product_name: String,
    pub battery_percent: u8,
    pub threshold: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActiveGameProfileEvent {
    pub profile: Option<GameProfile>,
    pub process_name: String,
    pub applied: bool,
}

#[derive(Debug)]
enum MonitorEvent {
    UsbChanged,
    ForegroundChanged(isize),
    SystemResumed,
    ThemeChanged,
    TraySelectProfile(String),
}

enum BatteryProbeResult {
    Active { percent: u8, charging: bool },
    Sleeping,
    Unsupported,
}

fn send_with_explicit_tx(
    dev: &NativeHidDeviceInfo,
    cmd_class: u8,
    cmd_id: u8,
    data_size: u8,
    args: &[u8],
) -> Option<Vec<u8>> {
    let spec = lookup_device_spec(dev.vid, dev.pid)?;
    let req = build_razer_report(spec.transaction_id, cmd_class, cmd_id, data_size, args);
    let res = hid_win::send_razer_report(&dev.id, &req, spec.response_delay_ms, false).ok()?;
    if res.len() >= 10 && res[0] == STATUS_SUCCESS {
        Some(res)
    } else {
        None
    }
}

/// Probes battery & charging state on mouse devices only, detecting when a wireless mouse is
/// asleep behind its dongle so Razored displays "Sleeping" instead of a false `0%` alert.
/// Keyboards and headsets are skipped so they never receive mouse DPI wake checks or fake 0%/Sleeping states.
fn read_device_battery(dev: &NativeHidDeviceInfo) -> BatteryProbeResult {
    let Some(spec) = lookup_device_spec(dev.vid, dev.pid) else {
        return BatteryProbeResult::Unsupported;
    };
    if !spec.supports_mouse_battery() {
        return BatteryProbeResult::Unsupported;
    }

    let bat_res = send_with_explicit_tx(dev, 0x07, 0x80, 0x02, &[]);
    let chg_res = send_with_explicit_tx(dev, 0x07, 0x84, 0x02, &[]);

    match (bat_res, chg_res) {
        (Some(b), Some(c)) => {
            let raw_level = b[9];
            let charging = c[9] == 0x01;
            let pct = ((raw_level as f32 / 255.0) * 100.0)
                .round()
                .clamp(0.0, 100.0) as u8;

            // Dongle stays enumerated on USB while wireless mouse sleeps and often replies 0x00.
            // Confirm with a lightweight DPI/firmware read before reporting 0%.
            if spec.wireless && raw_level == 0 && !charging {
                let awake = send_with_explicit_tx(dev, 0x04, 0x85, 0x07, &[NOSTORE])
                    .map(|r| r[9] != 0 || r[10] != 0)
                    .unwrap_or(false);
                if !awake {
                    return BatteryProbeResult::Sleeping;
                }
            }

            BatteryProbeResult::Active {
                percent: pct,
                charging,
            }
        }
        _ => {
            if spec.wireless {
                BatteryProbeResult::Sleeping
            } else {
                BatteryProbeResult::Unsupported
            }
        }
    }
}

/// Applies automatic game profile DPI & Polling Rate using `NOSTORE` (volatile RAM only)
/// to avoid wearing out onboard flash memory on repeated Alt-Tab / app switches.
pub fn apply_game_profile_to_devices(
    devices: &[NativeHidDeviceInfo],
    preferred_device_id: Option<&str>,
    profile: &GameProfile,
    allow_experimental: bool,
    low_battery_cap_hz: Option<u16>,
) -> bool {
    let mut candidates: Vec<&NativeHidDeviceInfo> = Vec::with_capacity(devices.len());
    if let Some(pref_id) = preferred_device_id {
        if let Some(d) = devices.iter().find(|d| d.id == pref_id) {
            candidates.push(d);
        }
    }
    for d in devices {
        if Some(d.id.as_str()) != preferred_device_id {
            candidates.push(d);
        }
    }

    let target_hz = match low_battery_cap_hz {
        Some(cap) => profile.polling_rate.min(cap),
        None => profile.polling_rate,
    };

    for dev in candidates {
        let Some(spec) = lookup_device_spec(dev.vid, dev.pid) else {
            continue;
        };
        let tx = spec.transaction_id;
        let delay = spec.response_delay_ms;

        let dpi_ok = if spec.can_write_dpi(allow_experimental) {
            let dpi = spec.clamp_dpi(profile.dpi);
            let dpi_req = build_dpi_report(tx, dpi, dpi, NOSTORE);
            hid_win::send_razer_report(&dev.id, &dpi_req, delay, allow_experimental)
                .ok()
                .map(|r| r.len() >= 10 && r[0] == STATUS_SUCCESS)
                .unwrap_or(false)
        } else {
            false
        };

        let poll_ok = apply_polling_rate_nostore(
            std::slice::from_ref(dev),
            None,
            target_hz,
            allow_experimental,
            true,
        );

        if dpi_ok || poll_ok {
            return true;
        }
    }

    false
}

fn device_signature(devices: &[NativeHidDeviceInfo]) -> Vec<(String, u16, u16)> {
    let mut sig: Vec<(String, u16, u16)> = devices
        .iter()
        .map(|d| (d.id.clone(), d.vid, d.pid))
        .collect();
    sig.sort();
    sig
}

fn friendly_device_name(dev: &NativeHidDeviceInfo) -> String {
    let trimmed = dev.product_name.trim();
    if trimmed.is_empty() {
        if let Some(spec) = lookup_device_spec(dev.vid, dev.pid) {
            return spec.name.to_string();
        }
        format!("Razer Device (0x{:04X})", dev.pid)
    } else {
        trimmed.to_string()
    }
}

#[derive(Debug, Clone, Default)]
struct ForegroundInfo {
    exe_name: Option<String>,
    window_class: Option<String>,
    window_title: Option<String>,
}

impl ForegroundInfo {
    fn display_name(&self) -> String {
        if let Some(ref exe) = self.exe_name {
            return exe.clone();
        }
        if let Some(ref title) = self.window_title {
            return title.clone();
        }
        self.window_class.clone().unwrap_or_default()
    }
}

fn matches_foreground(fg: &ForegroundInfo, profile_proc: &str) -> bool {
    let target = profile_proc.trim().to_ascii_lowercase();
    if target.is_empty() {
        return false;
    }

    if let Some(ref exe) = fg.exe_name {
        let exe_l = exe.to_ascii_lowercase();
        if exe_l == target {
            return true;
        }
        if let Some(stripped) = exe_l.strip_suffix(".exe") {
            if stripped == target {
                return true;
            }
        }
    }

    // Fallback for anti-cheat / protected processes where QueryFullProcessImageNameW fails
    if fg.exe_name.is_none() {
        let stem = target.strip_suffix(".exe").unwrap_or(&target);
        if let Some(ref cls) = fg.window_class {
            if cls.to_ascii_lowercase().contains(stem) {
                return true;
            }
        }
        if let Some(ref title) = fg.window_title {
            if title.to_ascii_lowercase().contains(stem) {
                return true;
            }
        }
    }

    false
}

const SYNAPSE_PROCESS_NAMES: &[&str] = &[
    "razer synapse 3.exe",
    "razer synapse 4.exe",
    "razer synapse service.exe",
    "razer synapse service process.exe",
    "razercentralservice.exe",
    "razer central.exe",
    "razerappengine.exe",
    "gamemanagerservice.exe",
    "gamemanagerservice3.exe",
];

pub fn detect_synapse_conflicts() -> Vec<String> {
    list_running_processes()
        .into_iter()
        .filter(|p| {
            let l = p.to_ascii_lowercase();
            SYNAPSE_PROCESS_NAMES.iter().any(|&s| s == l)
        })
        .collect()
}

#[cfg(windows)]
mod win_os {
    use super::{ForegroundInfo, MonitorEvent};
    use parking_lot::Mutex;
    use std::collections::BTreeMap;
    use std::ffi::OsStr;
    use std::mem::{size_of, zeroed};
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use std::sync::mpsc::Sender;
    use std::sync::OnceLock;
    use std::thread;
    use std::time::Duration;
    use windows_sys::Win32::Devices::HumanInterfaceDevice::HidD_GetHidGuid;
    use windows_sys::Win32::Foundation::{
        CloseHandle, BOOL, HWND, INVALID_HANDLE_VALUE, LPARAM, LRESULT, WPARAM,
    };
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Power::RegisterSuspendResumeNotification;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows_sys::Win32::UI::Shell::{
        Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_TIP, NIIF_RESPECT_QUIET_TIME, NIIF_WARNING,
        NIM_ADD, NIM_DELETE, NOTIFYICONDATAW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, EnumChildWindows, GetClassNameW,
        GetForegroundWindow, GetMessageW, GetWindowTextW, GetWindowThreadProcessId, LoadIconW,
        RegisterClassW, RegisterDeviceNotificationW, TranslateMessage, DBT_DEVICEARRIVAL,
        DBT_DEVICEREMOVECOMPLETE, DBT_DEVNODES_CHANGED, DBT_DEVTYP_DEVICEINTERFACE,
        DEVICE_NOTIFY_WINDOW_HANDLE, DEV_BROADCAST_DEVICEINTERFACE_W, EVENT_SYSTEM_FOREGROUND,
        IDI_WARNING, MSG, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, WINEVENT_OUTOFCONTEXT,
        WINEVENT_SKIPOWNPROCESS, WM_DEVICECHANGE, WM_POWERBROADCAST, WM_SETTINGCHANGE, WNDCLASSW,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    static EVENT_TX: OnceLock<Mutex<Option<Sender<MonitorEvent>>>> = OnceLock::new();
    static EVENT_HWND: AtomicIsize = AtomicIsize::new(0);
    const BALLOON_ICON_UID: u32 = 0x5241_5A31;
    static BALLOON_ICON_ACTIVE: AtomicBool = AtomicBool::new(false);

    fn emit_event(ev: MonitorEvent) {
        if let Some(cell) = EVENT_TX.get() {
            if let Some(ref tx) = *cell.lock() {
                let _ = tx.send(ev);
            }
        }
    }

    fn pid_to_exe_name(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() || handle == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size);
            CloseHandle(handle);

            if ok == 0 || size == 0 {
                return None;
            }
            let full_path = String::from_utf16_lossy(&buf[..size as usize]);
            let file_name = full_path
                .rsplit(['\\', '/'])
                .next()
                .unwrap_or(&full_path)
                .trim();
            if file_name.is_empty() {
                None
            } else {
                Some(file_name.to_string())
            }
        }
    }

    struct UwpChildSearch {
        host_pid: u32,
        found_pid: u32,
    }

    unsafe extern "system" fn enum_uwp_child_proc(child: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam as *mut UwpChildSearch);
        let mut child_pid = 0u32;
        GetWindowThreadProcessId(child, &mut child_pid);
        if child_pid != 0 && child_pid != state.host_pid {
            state.found_pid = child_pid;
            return 0; // Stop enumeration once real UWP/Xbox CoreWindow process is found
        }
        1
    }

    pub fn resolve_window_info(hwnd_raw: isize) -> ForegroundInfo {
        let hwnd = if hwnd_raw == 0 {
            unsafe { GetForegroundWindow() }
        } else {
            hwnd_raw as HWND
        };

        if hwnd.is_null() {
            return ForegroundInfo::default();
        }

        let mut pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }

        let mut exe_name = pid_to_exe_name(pid);

        // UWP / Xbox / Microsoft Store apps are hosted inside ApplicationFrameHost.exe;
        // inspect child windows to resolve the real game process.
        if let Some(ref exe) = exe_name {
            if exe.eq_ignore_ascii_case("ApplicationFrameHost.exe") {
                let mut search = UwpChildSearch {
                    host_pid: pid,
                    found_pid: 0,
                };
                unsafe {
                    EnumChildWindows(
                        hwnd,
                        Some(enum_uwp_child_proc),
                        (&mut search as *mut UwpChildSearch) as LPARAM,
                    );
                }
                if search.found_pid != 0 {
                    if let Some(real_exe) = pid_to_exe_name(search.found_pid) {
                        exe_name = Some(real_exe);
                    }
                }
            }
        }

        // Read window class & title as safe fallback for anti-cheat protected games
        let (window_class, window_title) = unsafe {
            let mut cls_buf = [0u16; 256];
            let cls_len = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
            let cls = if cls_len > 0 {
                let s = String::from_utf16_lossy(&cls_buf[..cls_len as usize])
                    .trim()
                    .to_string();
                if s.is_empty() { None } else { Some(s) }
            } else {
                None
            };

            let mut title_buf = [0u16; 512];
            let title_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
            let title = if title_len > 0 {
                let s = String::from_utf16_lossy(&title_buf[..title_len as usize])
                    .trim()
                    .to_string();
                if s.is_empty() { None } else { Some(s) }
            } else {
                None
            };
            (cls, title)
        };

        ForegroundInfo {
            exe_name,
            window_class,
            window_title,
        }
    }

    unsafe extern "system" fn win_event_proc(
        _hook: HWINEVENTHOOK,
        event: u32,
        hwnd: HWND,
        _id_object: i32,
        _id_child: i32,
        _event_thread: u32,
        _event_time: u32,
    ) {
        if event == EVENT_SYSTEM_FOREGROUND && !hwnd.is_null() {
            emit_event(MonitorEvent::ForegroundChanged(hwnd as isize));
        }
    }

    unsafe extern "system" fn message_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_DEVICECHANGE => {
                let ev = wparam as u32;
                if ev == DBT_DEVICEARRIVAL
                    || ev == DBT_DEVICEREMOVECOMPLETE
                    || ev == DBT_DEVNODES_CHANGED
                {
                    emit_event(MonitorEvent::UsbChanged);
                }
                1
            }
            WM_POWERBROADCAST => {
                let ev = wparam as u32;
                if ev == PBT_APMRESUMEAUTOMATIC || ev == PBT_APMRESUMESUSPEND {
                    emit_event(MonitorEvent::SystemResumed);
                }
                1
            }
            WM_SETTINGCHANGE => {
                let is_theme_change = if lparam == 0 {
                    true
                } else {
                    let ptr = lparam as *const u16;
                    let mut len = 0usize;
                    while len < 64 && *ptr.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(ptr, len);
                    let section = String::from_utf16_lossy(slice);
                    section.eq_ignore_ascii_case("ImmersiveColorSet")
                };
                if is_theme_change {
                    emit_event(MonitorEvent::ThemeChanged);
                }
                DefWindowProcW(hwnd, msg, wparam, lparam)
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    fn copy_wide_into(dst: &mut [u16], text: &str) {
        dst.fill(0);
        if dst.is_empty() {
            return;
        }
        let max_chars = dst.len() - 1;
        for (slot, ch) in dst.iter_mut().take(max_chars).zip(OsStr::new(text).encode_wide()) {
            *slot = ch;
        }
    }

    /// Removes the temporary `NIF_INFO` balloon tray icon if currently active
    /// (called after timeout and on `RunEvent::Exit` to prevent ghost tray icons).
    pub fn cleanup_notification_icon() {
        if !BALLOON_ICON_ACTIVE.swap(false, Ordering::SeqCst) {
            return;
        }
        let hwnd_raw = EVENT_HWND.load(Ordering::Relaxed);
        if hwnd_raw == 0 {
            return;
        }
        unsafe {
            let mut nid: NOTIFYICONDATAW = zeroed();
            nid.cbSize = size_of::<NOTIFYICONDATAW>() as u32;
            nid.hWnd = hwnd_raw as HWND;
            nid.uID = BALLOON_ICON_UID;
            let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
        }
    }

    /// Shows a native Windows desktop toast/balloon notification via `Shell_NotifyIconW`
    /// so low-battery alerts work even when the WebView2 window is closed to tray.
    pub fn show_low_battery_notification(product_name: &str, percent: u8, threshold: u8) {
        let hwnd_raw = EVENT_HWND.load(Ordering::Relaxed);
        if hwnd_raw == 0 {
            return;
        }
        let title = "Razored — Low Battery".to_string();
        let body = format!(
            "{} battery is at {}% (alert threshold {}%).",
            product_name, percent, threshold
        );
        let tip = format!("Razored: {} {}%", product_name, percent);

        thread::spawn(move || unsafe {
            cleanup_notification_icon();
            let hwnd = hwnd_raw as HWND;
            let mut nid: NOTIFYICONDATAW = zeroed();
            nid.cbSize = size_of::<NOTIFYICONDATAW>() as u32;
            nid.hWnd = hwnd;
            nid.uID = BALLOON_ICON_UID;
            nid.uFlags = NIF_INFO | NIF_TIP | NIF_ICON;
            nid.hIcon = LoadIconW(null_mut(), IDI_WARNING);
            nid.dwInfoFlags = NIIF_WARNING | NIIF_RESPECT_QUIET_TIME;
            copy_wide_into(&mut nid.szTip, &tip);
            copy_wide_into(&mut nid.szInfoTitle, &title);
            copy_wide_into(&mut nid.szInfo, &body);

            if Shell_NotifyIconW(NIM_ADD, &nid) != 0 {
                BALLOON_ICON_ACTIVE.store(true, Ordering::SeqCst);
                thread::sleep(Duration::from_secs(8));
                cleanup_notification_icon();
            }
        });
    }

    /// Spawns a zero-CPU hidden top-level Win32 tool window (never shown, receives top-level
    /// broadcasts unlike `HWND_MESSAGE`) listening for:
    /// - `WM_DEVICECHANGE` (HID USB arrival/removal)
    /// - `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` (instant foreground app changes)
    /// - `WM_POWERBROADCAST` + `RegisterSuspendResumeNotification` (sleep/wake HID recovery)
    /// - `WM_SETTINGCHANGE` (`ImmersiveColorSet` light/dark taskbar theme switches)
    pub fn spawn_win32_event_loop(tx: Sender<MonitorEvent>) {
        let cell = EVENT_TX.get_or_init(|| Mutex::new(None));
        *cell.lock() = Some(tx);

        thread::spawn(move || unsafe {
            let class_name: Vec<u16> = OsStr::new("RazoredEventWindowClass")
                .encode_wide()
                .chain(Some(0))
                .collect();
            let hinstance = GetModuleHandleW(null());

            let wc = WNDCLASSW {
                style: 0,
                lpfnWndProc: Some(message_wnd_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: hinstance,
                hIcon: null_mut(),
                hCursor: null_mut(),
                hbrBackground: null_mut(),
                lpszMenuName: null(),
                lpszClassName: class_name.as_ptr(),
            };
            RegisterClassW(&wc);

            // Hidden top-level tool window (never ShowWindow'd) so Windows delivers
            // broadcast messages (WM_POWERBROADCAST, WM_SETTINGCHANGE) as well as device events.
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_name.as_ptr(),
                class_name.as_ptr(),
                WS_POPUP,
                0,
                0,
                0,
                0,
                null_mut(),
                null_mut(),
                hinstance,
                null(),
            );

            if !hwnd.is_null() {
                EVENT_HWND.store(hwnd as isize, Ordering::Relaxed);

                let mut hid_guid = zeroed();
                HidD_GetHidGuid(&mut hid_guid);

                let mut filter: DEV_BROADCAST_DEVICEINTERFACE_W = zeroed();
                filter.dbcc_size = size_of::<DEV_BROADCAST_DEVICEINTERFACE_W>() as u32;
                filter.dbcc_devicetype = DBT_DEVTYP_DEVICEINTERFACE;
                filter.dbcc_classguid = hid_guid;

                let _dev_notify = RegisterDeviceNotificationW(
                    hwnd as *mut _,
                    &filter as *const _ as *const _,
                    DEVICE_NOTIFY_WINDOW_HANDLE,
                );

                let _power_notify = RegisterSuspendResumeNotification(
                    hwnd as *mut _,
                    DEVICE_NOTIFY_WINDOW_HANDLE,
                );
            }

            let _hook = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                null_mut(),
                Some(win_event_proc),
                0,
                0,
                WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
            );

            let mut msg: MSG = zeroed();
            while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    pub fn list_running_processes() -> Vec<String> {
        let mut unique: BTreeMap<String, String> = BTreeMap::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE || snap.is_null() {
                return Vec::new();
            }

            let mut entry: PROCESSENTRY32W = zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;

            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    let end = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                    let trimmed = name.trim();
                    if !trimmed.is_empty() && trimmed.to_ascii_lowercase().ends_with(".exe") {
                        let key = trimmed.to_ascii_lowercase();
                        unique.entry(key).or_insert_with(|| trimmed.to_string());
                    }

                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }

            CloseHandle(snap);
        }

        unique.into_values().collect()
    }
}

#[cfg(not(windows))]
mod win_os {
    use super::{ForegroundInfo, MonitorEvent};
    use std::sync::mpsc::Sender;

    pub fn resolve_window_info(_hwnd_raw: isize) -> ForegroundInfo {
        ForegroundInfo::default()
    }

    pub fn cleanup_notification_icon() {}

    pub fn show_low_battery_notification(_product_name: &str, _percent: u8, _threshold: u8) {}

    pub fn spawn_win32_event_loop(_tx: Sender<MonitorEvent>) {}

    pub fn list_running_processes() -> Vec<String> {
        Vec::new()
    }
}

pub use win_os::{cleanup_notification_icon, list_running_processes};

pub fn refresh_tray_from_state(app: &AppHandle, state: &AppState) {
    let (show_battery, locale) = state
        .settings
        .read()
        .map(|s| (s.show_tray_battery, s.locale.clone()))
        .unwrap_or_else(|_| (true, "en".to_string()));
    let tray_info = state
        .last_tray_info
        .lock()
        .ok()
        .and_then(|g| g.clone());
    tray::update_tray(app, show_battery, &locale, tray_info.as_ref());
}

pub fn spawn_monitor(app: AppHandle, state: Arc<AppState>) {
    let self_exe_lower = std::env::current_exe()
        .ok()
        .and_then(|p| p.file_name().map(|f| f.to_string_lossy().to_ascii_lowercase()));

    let (tx, rx) = mpsc::channel::<MonitorEvent>();
    *MONITOR_TX.lock() = Some(tx.clone());
    win_os::spawn_win32_event_loop(tx);

    thread::spawn(move || {
        let mut last_devices: Vec<NativeHidDeviceInfo> = Vec::new();
        let mut last_sig: Vec<(String, u16, u16)> = Vec::new();
        let mut battery_device_id: Option<String> = None;

        let mut last_battery_poll = Instant::now() - Duration::from_secs(3600);
        let mut pending_usb_refresh_at: Option<Instant> = Some(Instant::now());
        let mut pending_fg_check: Option<(isize, Instant)> = None;

        let mut low_battery_alerted = false;
        let mut active_profile_id: Option<String> = None;
        let mut active_profile_from_auto = false;
        let mut initialized = false;
        let mut drain_estimator = BatteryDrainEstimator::default();
        let mut smart_low_bat_applied = false;

        loop {
            let settings = state
                .settings
                .read()
                .map(|s| s.clone())
                .unwrap_or_default();

            let now = Instant::now();
            let poll_interval = Duration::from_secs(settings.battery_poll_seconds.clamp(15, 600));
            let next_battery_due = last_battery_poll + poll_interval;

            let mut next_wake = next_battery_due;
            if let Some(t) = pending_usb_refresh_at {
                if t < next_wake {
                    next_wake = t;
                }
            }
            if let Some((_, t)) = pending_fg_check {
                if t < next_wake {
                    next_wake = t;
                }
            }

            let wait_dur = next_wake
                .saturating_duration_since(now)
                .min(Duration::from_secs(5));

            match rx.recv_timeout(wait_dur) {
                Ok(ev) => match ev {
                    MonitorEvent::UsbChanged => {
                        // Coalesce burst of HID interface arrivals/removals
                        pending_usb_refresh_at = Some(Instant::now() + Duration::from_millis(250));
                        continue;
                    }
                    MonitorEvent::SystemResumed => {
                        // Allow USB hubs & 2.4 GHz dongles to finish re-enumerating after sleep
                        battery_device_id = None;
                        pending_usb_refresh_at = Some(Instant::now() + Duration::from_millis(900));
                        continue;
                    }
                    MonitorEvent::ForegroundChanged(hwnd) => {
                        if settings.game_profiles_enabled {
                            // 300ms Alt-Tab debounce before switching NOSTORE game profile
                            pending_fg_check =
                                Some((hwnd, Instant::now() + Duration::from_millis(300)));
                        }
                        continue;
                    }
                    MonitorEvent::ThemeChanged => {
                        refresh_tray_from_state(&app, &state);
                        continue;
                    }
                    MonitorEvent::TraySelectProfile(profile_id) => {
                        if profile_id == "default" {
                            active_profile_id = None;
                            active_profile_from_auto = false;
                            *state.desired_runtime_profile.lock() = None;
                            if settings.smart_polling.enabled && !last_devices.is_empty() {
                                let hz = if smart_low_bat_applied {
                                    settings.smart_polling.low_battery_hz
                                } else {
                                    settings.smart_polling.desktop_hz
                                };
                                if apply_polling_rate_nostore(
                                    &last_devices,
                                    battery_device_id.as_deref(),
                                    hz,
                                    settings.allow_experimental_writes,
                                    true,
                                ) {
                                    let _ = app.emit(
                                        "polling-changed",
                                        &PollingChangedEvent { polling_rate: hz },
                                    );
                                }
                            }
                            let _ = app.emit(
                                "active-game-profile",
                                &ActiveGameProfileEvent {
                                    profile: None,
                                    process_name: "Tray".to_string(),
                                    applied: false,
                                },
                            );
                        } else if let Some(prof) = settings
                            .game_profiles
                            .iter()
                            .find(|p| p.id == profile_id)
                            .cloned()
                        {
                            let low_bat_cap =
                                if settings.smart_polling.enabled && smart_low_bat_applied {
                                    Some(settings.smart_polling.low_battery_hz)
                                } else {
                                    None
                                };
                            let applied = if !last_devices.is_empty() {
                                apply_game_profile_to_devices(
                                    &last_devices,
                                    battery_device_id.as_deref(),
                                    &prof,
                                    settings.allow_experimental_writes,
                                    low_bat_cap,
                                )
                            } else {
                                false
                            };
                            let effective_hz = effective_profile_polling_hz(
                                prof.polling_rate,
                                settings.smart_polling.enabled,
                                smart_low_bat_applied,
                                settings.smart_polling.low_battery_hz,
                            );
                            let mut reported_profile = prof.clone();
                            reported_profile.polling_rate = effective_hz;
                            active_profile_id = Some(prof.id.clone());
                            active_profile_from_auto = false;
                            *state.desired_runtime_profile.lock() = Some(prof);
                            let _ = app.emit(
                                "active-game-profile",
                                &ActiveGameProfileEvent {
                                    profile: Some(reported_profile),
                                    process_name: "Tray".to_string(),
                                    applied,
                                },
                            );
                        }
                        continue;
                    }
                },
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }

            let now = Instant::now();
            let mut force_battery_poll = false;

            // 1. Event-driven USB Hot-Plug / Wake Re-enumeration
            if let Some(due) = pending_usb_refresh_at {
                if now >= due {
                    pending_usb_refresh_at = None;
                    if let Ok(current_devices) = hid_win::list_razer_devices() {
                        let current_sig = device_signature(&current_devices);
                        let changed = !initialized || current_sig != last_sig;
                        let had_change = initialized && current_sig != last_sig;
                        last_sig = current_sig;
                        last_devices = current_devices;
                        if changed {
                            battery_device_id = None;
                            low_battery_alerted = false;
                            LAST_POLLING_V1_HZ.lock().clear();
                        }
                        force_battery_poll = true;

                        if had_change {
                            let _ = app.emit("devices-changed", &last_devices);
                        }

                        // Re-apply volatile NOSTORE runtime profile on reconnect or wake
                        if !last_devices.is_empty() {
                            let active_override = state.desired_runtime_profile.lock().clone();
                            if let Some(ref prof) = active_override {
                                let low_bat_cap =
                                    if settings.smart_polling.enabled && smart_low_bat_applied {
                                        Some(settings.smart_polling.low_battery_hz)
                                    } else {
                                        None
                                    };
                                let _ = apply_game_profile_to_devices(
                                    &last_devices,
                                    None,
                                    prof,
                                    settings.allow_experimental_writes,
                                    low_bat_cap,
                                );
                            }
                        }
                    }
                    initialized = true;
                }
            }

            // 2. Battery Polling (with Wireless Sleep detection)
            if force_battery_poll || now.duration_since(last_battery_poll) >= poll_interval {
                last_battery_poll = now;

                if last_devices.is_empty() {
                    if let Ok(mut g) = state.last_tray_info.lock() {
                        *g = None;
                    }
                    if let Ok(mut g) = state.last_battery.lock() {
                        *g = None;
                    }
                    tray::update_tray(&app, settings.show_tray_battery, &settings.locale, None);
                } else {
                    let mut active_probe: Option<(NativeHidDeviceInfo, u8, bool)> = None;
                    let mut sleeping_dev: Option<NativeHidDeviceInfo> = None;

                    // Try cached battery device first
                    if let Some(ref bat_id) = battery_device_id {
                        if let Some(dev) = last_devices.iter().find(|d| &d.id == bat_id) {
                            match read_device_battery(dev) {
                                BatteryProbeResult::Active { percent, charging } => {
                                    active_probe = Some((dev.clone(), percent, charging));
                                }
                                BatteryProbeResult::Sleeping => {
                                    sleeping_dev = Some(dev.clone());
                                }
                                BatteryProbeResult::Unsupported => {}
                            }
                        }
                    }

                    if active_probe.is_none() && sleeping_dev.is_none() {
                        for dev in &last_devices {
                            if battery_device_id.as_deref() == Some(dev.id.as_str()) {
                                continue;
                            }
                            match read_device_battery(dev) {
                                BatteryProbeResult::Active { percent, charging } => {
                                    battery_device_id = Some(dev.id.clone());
                                    active_probe = Some((dev.clone(), percent, charging));
                                    break;
                                }
                                BatteryProbeResult::Sleeping => {
                                    battery_device_id = Some(dev.id.clone());
                                    sleeping_dev = Some(dev.clone());
                                    break;
                                }
                                BatteryProbeResult::Unsupported => {}
                            }
                        }
                    }

                    if let Some((dev, pct, charging)) = active_probe {
                        let name = friendly_device_name(&dev);
                        let est_hours = drain_estimator.record(now, pct, charging);
                        let tray_info = TrayBatteryInfo {
                            product_name: name.clone(),
                            battery_percent: Some(pct),
                            charging,
                            sleeping: false,
                            estimated_hours_left: est_hours,
                        };
                        let live_event = LiveBatteryEvent {
                            device_id: dev.id.clone(),
                            vid: dev.vid,
                            pid: dev.pid,
                            product_name: name.clone(),
                            battery_percent: Some(pct),
                            charging,
                            sleeping: false,
                        };

                        if let Ok(mut g) = state.last_tray_info.lock() {
                            *g = Some(tray_info.clone());
                        }
                        if let Ok(mut g) = state.last_battery.lock() {
                            *g = Some(live_event.clone());
                        }

                        tray::update_tray(
                            &app,
                            settings.show_tray_battery,
                            &settings.locale,
                            Some(&tray_info),
                        );
                        let _ = app.emit("live-battery", &live_event);

                        // Smart Polling Rate: drop polling rate via NOSTORE when battery falls below threshold
                        if settings.smart_polling.enabled {
                            if !charging && pct <= settings.smart_polling.low_battery_threshold {
                                if !smart_low_bat_applied {
                                    let _ = apply_polling_rate_nostore(
                                        &last_devices,
                                        Some(&dev.id),
                                        settings.smart_polling.low_battery_hz,
                                        settings.allow_experimental_writes,
                                        true,
                                    );
                                    smart_low_bat_applied = true;
                                    state.smart_low_bat_applied.store(true, Ordering::Relaxed);
                                }
                            } else if smart_low_bat_applied {
                                smart_low_bat_applied = false;
                                state.smart_low_bat_applied.store(false, Ordering::Relaxed);
                                let target_hz = state
                                    .desired_runtime_profile
                                    .lock()
                                    .as_ref()
                                    .map(|p| p.polling_rate)
                                    .unwrap_or(settings.smart_polling.desktop_hz);
                                let _ = apply_polling_rate_nostore(
                                    &last_devices,
                                    Some(&dev.id),
                                    target_hz,
                                    settings.allow_experimental_writes,
                                    true,
                                );
                            }
                        } else {
                            smart_low_bat_applied = false;
                            state.smart_low_bat_applied.store(false, Ordering::Relaxed);
                        }

                        if charging || pct > settings.low_battery_threshold.saturating_add(2) {
                            low_battery_alerted = false;
                        } else if settings.low_battery_notify
                            && !low_battery_alerted
                            && pct <= settings.low_battery_threshold
                        {
                            low_battery_alerted = true;
                            win_os::show_low_battery_notification(
                                &name,
                                pct,
                                settings.low_battery_threshold,
                            );
                            let low_ev = LowBatteryEvent {
                                device_id: dev.id,
                                vid: dev.vid,
                                pid: dev.pid,
                                product_name: name,
                                battery_percent: pct,
                                threshold: settings.low_battery_threshold,
                            };
                            let _ = app.emit("low-battery", &low_ev);
                        }
                    } else if let Some(dev) = sleeping_dev {
                        // Mouse is asleep behind its wireless dongle: show "Sleeping" and suppress false low-battery alert
                        let name = friendly_device_name(&dev);
                        let tray_info = TrayBatteryInfo {
                            product_name: name.clone(),
                            battery_percent: None,
                            charging: false,
                            sleeping: true,
                            estimated_hours_left: None,
                        };
                        let live_event = LiveBatteryEvent {
                            device_id: dev.id,
                            vid: dev.vid,
                            pid: dev.pid,
                            product_name: name,
                            battery_percent: None,
                            charging: false,
                            sleeping: true,
                        };
                        if let Ok(mut g) = state.last_tray_info.lock() {
                            *g = Some(tray_info.clone());
                        }
                        if let Ok(mut g) = state.last_battery.lock() {
                            *g = Some(live_event.clone());
                        }
                        tray::update_tray(
                            &app,
                            settings.show_tray_battery,
                            &settings.locale,
                            Some(&tray_info),
                        );
                        let _ = app.emit("live-battery", &live_event);
                    } else {
                        let fallback_name = friendly_device_name(&last_devices[0]);
                        let tray_info = TrayBatteryInfo {
                            product_name: fallback_name,
                            battery_percent: None,
                            charging: false,
                            sleeping: false,
                            estimated_hours_left: None,
                        };
                        if let Ok(mut g) = state.last_tray_info.lock() {
                            *g = Some(tray_info.clone());
                        }
                        if let Ok(mut g) = state.last_battery.lock() {
                            *g = None;
                        }
                        tray::update_tray(
                            &app,
                            settings.show_tray_battery,
                            &settings.locale,
                            Some(&tray_info),
                        );
                    }
                }
            }

            // 3. Debounced Event-Driven Foreground Game Profile Switching (NOSTORE)
            if settings.game_profiles_enabled {
                if let Some((hwnd, due)) = pending_fg_check {
                    if now >= due {
                        pending_fg_check = None;
                        let fg = win_os::resolve_window_info(hwnd);
                        let fg_exe_lower = fg.exe_name.as_deref().map(|s| s.to_ascii_lowercase());
                        // Ignore Razored's own window so inspecting settings doesn't cancel an active profile
                        if self_exe_lower.as_deref() != fg_exe_lower.as_deref() {
                            let matched = settings
                                .game_profiles
                                .iter()
                                .find(|p| p.enabled && matches_foreground(&fg, &p.process_name))
                                .cloned();

                            match matched {
                                Some(profile) => {
                                    if active_profile_id.as_deref() != Some(profile.id.as_str()) {
                                        let low_bat_cap = if settings.smart_polling.enabled
                                            && smart_low_bat_applied
                                        {
                                            Some(settings.smart_polling.low_battery_hz)
                                        } else {
                                            None
                                        };
                                        let applied = if !last_devices.is_empty() {
                                            apply_game_profile_to_devices(
                                                &last_devices,
                                                battery_device_id.as_deref(),
                                                &profile,
                                                settings.allow_experimental_writes,
                                                low_bat_cap,
                                            )
                                        } else {
                                            false
                                        };
                                        let effective_hz = effective_profile_polling_hz(
                                            profile.polling_rate,
                                            settings.smart_polling.enabled,
                                            smart_low_bat_applied,
                                            settings.smart_polling.low_battery_hz,
                                        );
                                        let mut reported_profile = profile.clone();
                                        reported_profile.polling_rate = effective_hz;

                                        *state.desired_runtime_profile.lock() =
                                            Some(profile.clone());
                                        active_profile_id = Some(profile.id.clone());
                                        active_profile_from_auto = true;
                                        let _ = app.emit(
                                            "active-game-profile",
                                            &ActiveGameProfileEvent {
                                                profile: Some(reported_profile),
                                                process_name: fg.display_name(),
                                                applied,
                                            },
                                        );
                                    }
                                }
                                None => {
                                    if active_profile_id.is_some() {
                                        active_profile_id = None;
                                        active_profile_from_auto = false;
                                        *state.desired_runtime_profile.lock() = None;
                                        // Smart Polling Rate: drop back to desktop Hz on exit from game (NOSTORE)
                                        if settings.smart_polling.enabled && !last_devices.is_empty() {
                                            let drop_hz = if smart_low_bat_applied {
                                                settings.smart_polling.low_battery_hz
                                            } else {
                                                settings.smart_polling.desktop_hz
                                            };
                                            let _ = apply_polling_rate_nostore(
                                                &last_devices,
                                                battery_device_id.as_deref(),
                                                drop_hz,
                                                settings.allow_experimental_writes,
                                                true,
                                            );
                                        }
                                        let _ = app.emit(
                                            "active-game-profile",
                                            &ActiveGameProfileEvent {
                                                profile: None,
                                                process_name: fg.display_name(),
                                                applied: false,
                                            },
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                // Critical fix: always clear any pending foreground check when game profiles
                // are disabled, otherwise the stale deadline causes a 100% CPU busy loop.
                pending_fg_check = None;
                if active_profile_from_auto && active_profile_id.is_some() {
                    active_profile_id = None;
                    active_profile_from_auto = false;
                    *state.desired_runtime_profile.lock() = None;
                    let _ = app.emit(
                        "active-game-profile",
                        &ActiveGameProfileEvent {
                            profile: None,
                            process_name: String::new(),
                            applied: false,
                        },
                    );
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_drain_estimator_calculates_hours_left() {
        let mut est = BatteryDrainEstimator::default();
        let t0 = Instant::now();
        assert_eq!(est.record(t0, 80, false), None);
        // 4% drop over 2 hours -> 2%/h -> 76% remaining = ~38h
        let hrs = est
            .record(t0 + Duration::from_secs(7200), 76, false)
            .expect("estimate should exist");
        assert!((hrs - 38.0).abs() < 0.2, "expected ~38h, got {}", hrs);
        // Plugging in resets estimate
        assert_eq!(est.record(t0 + Duration::from_secs(7300), 77, true), None);
    }

    #[test]
    fn game_profile_respects_smart_polling_low_battery_cap() {
        assert_eq!(effective_profile_polling_hz(4000, true, true, 500), 500);
        assert_eq!(effective_profile_polling_hz(250, true, true, 500), 250);
        assert_eq!(effective_profile_polling_hz(4000, true, false, 500), 4000);
        assert_eq!(effective_profile_polling_hz(4000, false, true, 500), 4000);
    }
}
