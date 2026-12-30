use crate::protocol::{lookup_device_spec, STATUS_BUSY, STATUS_NEW};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NativeHidDeviceInfo {
    pub id: String,
    pub vid: u16,
    pub pid: u16,
    pub product_name: String,
    pub usage_page: u16,
    pub usage: u16,
    pub feature_len: u16,
    #[serde(default)]
    pub serial: Option<String>,
    #[serde(default)]
    pub is_wireless: bool,
}

/// Per-device-path non-poisoning mutexes (`parking_lot::Mutex`) so transactions on
/// independent devices run concurrently while commands on the same HID interface stay atomic.
static DEVICE_LOCKS: LazyLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn lock_for_device(device_id: &str) -> Arc<Mutex<()>> {
    let key = device_id.trim().to_ascii_lowercase();
    let mut map = DEVICE_LOCKS.lock();
    Arc::clone(map.entry(key).or_insert_with(|| Arc::new(Mutex::new(()))))
}

/// Merges wired and wireless HID endpoints belonging to the same physical mouse
/// (identified by a shared non-empty serial string, e.g. Viper V2 Pro 0x00A5 + 0x00A6).
/// Prefers the wired interface when both are attached simultaneously to prevent list flicker.
pub fn merge_logical_devices(devices: Vec<NativeHidDeviceInfo>) -> Vec<NativeHidDeviceInfo> {
    let mut out: Vec<NativeHidDeviceInfo> = Vec::with_capacity(devices.len());
    let mut serial_to_idx: HashMap<String, usize> = HashMap::new();

    for dev in devices {
        let norm_serial = dev
            .serial
            .as_deref()
            .map(str::trim)
            .filter(|s| s.len() >= 4 && !s.chars().all(|c| c == '0'))
            .map(|s| s.to_ascii_uppercase());

        if let Some(key) = norm_serial {
            if let Some(&existing_idx) = serial_to_idx.get(&key) {
                let existing = &out[existing_idx];
                // Prefer wired over wireless dongle when both PIDs of the same mouse are connected
                let replace = existing.is_wireless && !dev.is_wireless;
                if replace {
                    out[existing_idx] = dev;
                }
                continue;
            }
            serial_to_idx.insert(key, out.len());
        }
        out.push(dev);
    }

    out
}

/// Cache mapping normalized HID device paths to their hardware-reported `(VID, PID)`.
static DEVICE_VID_PID_CACHE: LazyLock<Mutex<HashMap<String, (u16, u16)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn cache_device_vid_pid(device_id: &str, vid: u16, pid: u16) {
    let key = device_id.trim().to_ascii_lowercase();
    DEVICE_VID_PID_CACHE.lock().insert(key, (vid, pid));
}

/// Extracts `(vid, pid)` from a Windows HID device path (e.g. `\\?\hid#vid_1532&pid_00a5#...`).
pub fn parse_vid_pid_from_path(device_id: &str) -> Option<(u16, u16)> {
    let lower = device_id.to_ascii_lowercase();
    let parse_hex4 = |prefix: &str| -> Option<u16> {
        let idx = lower.find(prefix)?;
        let hex = lower.get(idx + prefix.len()..idx + prefix.len() + 4)?;
        u16::from_str_radix(hex, 16).ok()
    };
    Some((parse_hex4("vid_")?, parse_hex4("pid_")?))
}

fn resolve_device_vid_pid(device_id: &str) -> Option<(u16, u16)> {
    let key = device_id.trim().to_ascii_lowercase();
    if let Some(&vp) = DEVICE_VID_PID_CACHE.lock().get(&key) {
        return Some(vp);
    }
    parse_vid_pid_from_path(device_id)
}

/// Enforces hard command safety rules in Rust before any HID report is sent:
/// 1. Hard denylist: blocks dangerous commands (`0x00/0x04` set device/driver mode) and
///    firmware/bootloader classes (`0x01`, `0x0e`, `>= 0x10`), even when experimental writes are enabled.
/// 2. Unknown or non-mouse PIDs: allows ONLY read commands (`cmd_id >= 0x80`) unless
///    `allow_experimental_writes` is explicitly enabled in app settings.
pub fn validate_report_command(
    vid: Option<u16>,
    pid: Option<u16>,
    report90: &[u8],
    allow_experimental_writes: bool,
) -> Result<(), String> {
    if report90.len() != 90 {
        return Err(format!("Expected 90-byte report, got {}", report90.len()));
    }

    let cmd_class = report90[6];
    let cmd_id = report90[7];

    // Hard denylist: never allow setting device/driver/bootloader mode or firmware/bootloader classes
    if (cmd_class == 0x00 && cmd_id == 0x04)
        || cmd_class == 0x01
        || cmd_class == 0x0e
        || cmd_class >= 0x10
    {
        return Err(format!(
            "Blocked dangerous Razer HID command (class 0x{:02X}, id 0x{:02X})",
            cmd_class, cmd_id
        ));
    }

    let is_known_mouse = match (vid, pid) {
        (Some(v), Some(p)) => lookup_device_spec(v, p).map(|s| s.is_mouse).unwrap_or(false),
        _ => false,
    };
    let is_read = cmd_id >= 0x80;

    if !is_known_mouse && !is_read && !allow_experimental_writes {
        return Err(format!(
            "Blocked write command (0x{:02X}/0x{:02X}) for unknown or non-mouse device; enable Experimental hardware writes in Settings to opt in",
            cmd_class, cmd_id
        ));
    }

    Ok(())
}

/// Verifies that a 90-byte Razer HID response corresponds to the in-flight request
/// by checking `remaining_packets` (`[2..4]`), Command Class (`[6]`), and Command ID (`[7]`)
/// without requiring firmware to echo `transaction_id` (matching OpenRazer behavior).
pub fn response_matches_request(req90: &[u8], res90: &[u8]) -> bool {
    if req90.len() < 8 || res90.len() < 8 {
        return false;
    }
    res90[2..4] == req90[2..4] && res90[6] == req90[6] && res90[7] == req90[7]
}

#[cfg(windows)]
mod platform {
    use super::{
        cache_device_vid_pid, lock_for_device, lookup_device_spec, merge_logical_devices,
        resolve_device_vid_pid, response_matches_request, validate_report_command,
        NativeHidDeviceInfo, STATUS_BUSY, STATUS_NEW,
    };
    use std::ffi::OsStr;
    use std::mem::{size_of, zeroed};
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use std::thread;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
        SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
        SetupDiGetDeviceInterfaceDetailW, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
        SP_DEVICE_INTERFACE_DATA, SP_DEVICE_INTERFACE_DETAIL_DATA_W,
    };
    use windows_sys::Win32::Devices::HumanInterfaceDevice::{
        HidD_FreePreparsedData, HidD_GetAttributes, HidD_GetHidGuid, HidD_GetPreparsedData,
        HidD_GetProductString, HidD_GetSerialNumberString, HidP_GetCaps, HIDD_ATTRIBUTES,
        HIDP_CAPS,
    };
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_IO_PENDING, HANDLE, INVALID_HANDLE_VALUE, WAIT_OBJECT_0,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, FILE_FLAG_OVERLAPPED, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows_sys::Win32::System::IO::{
        CancelIoEx, DeviceIoControl, GetOverlappedResult, OVERLAPPED,
    };
    use windows_sys::Win32::System::Threading::{CreateEventW, ResetEvent, WaitForSingleObject};

    const RAZER_VID: u16 = 0x1532;
    const TRANSACTION_TIMEOUT: Duration = Duration::from_millis(1500);
    const BUSY_RETRY_DELAYS_MS: [u64; 4] = [25, 45, 70, 100];
    // CTL_CODE(FILE_DEVICE_KEYBOARD=0x0b, 100, METHOD_IN_DIRECT=1, FILE_ANY_ACCESS=0)
    const IOCTL_HID_SET_FEATURE: u32 = 0x000B_0191;
    // CTL_CODE(FILE_DEVICE_KEYBOARD=0x0b, 100, METHOD_OUT_DIRECT=2, FILE_ANY_ACCESS=0)
    const IOCTL_HID_GET_FEATURE: u32 = 0x000B_0192;

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    fn open_hid(path: &str, overlapped: bool) -> Result<HANDLE, String> {
        let wide = to_wide(path);
        let flags = if overlapped { FILE_FLAG_OVERLAPPED } else { 0 };
        let handle = unsafe {
            CreateFileW(
                wide.as_ptr(),
                0, // Zero desired access allows HidD_* / IOCTL_HID_*_FEATURE even on locked mice
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                null(),
                OPEN_EXISTING,
                flags,
                null_mut(),
            )
        };
        if handle == INVALID_HANDLE_VALUE || handle.is_null() {
            let err = unsafe { GetLastError() };
            return Err(format!("CreateFileW failed (Win32 error {})", err));
        }
        Ok(handle)
    }

    /// Executes an overlapped `DeviceIoControl` bounded strictly by `deadline`,
    /// cancelling in-flight kernel I/O with `CancelIoEx` if the device stops responding.
    unsafe fn ioctl_with_deadline(
        handle: HANDLE,
        event: HANDLE,
        ioctl: u32,
        in_buf: *const core::ffi::c_void,
        in_len: u32,
        out_buf: *mut core::ffi::c_void,
        out_len: u32,
        deadline: Instant,
        op_name: &str,
    ) -> Result<(), String> {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(format!("{} timed out before submission", op_name));
        }

        ResetEvent(event);
        let mut overlapped: OVERLAPPED = zeroed();
        overlapped.hEvent = event;
        let mut bytes_returned = 0u32;

        let ok = DeviceIoControl(
            handle,
            ioctl,
            in_buf,
            in_len,
            out_buf,
            out_len,
            &mut bytes_returned,
            &mut overlapped,
        );
        if ok != 0 {
            return Ok(());
        }

        let err = GetLastError();
        if err != ERROR_IO_PENDING {
            return Err(format!("{} failed (Win32 error {})", op_name, err));
        }

        let wait_ms = remaining.as_millis().clamp(1, u32::MAX as u128) as u32;
        let wait_res = WaitForSingleObject(event, wait_ms);
        if wait_res == WAIT_OBJECT_0 {
            let mut transferred = 0u32;
            if GetOverlappedResult(handle, &overlapped, &mut transferred, 0) != 0 {
                return Ok(());
            }
            let io_err = GetLastError();
            return Err(format!("{} failed (Win32 error {})", op_name, io_err));
        }

        // Cancel pending I/O and wait for completion so kernel never writes into freed stack memory
        let _ = CancelIoEx(handle, &overlapped);
        let mut transferred = 0u32;
        let _ = GetOverlappedResult(handle, &overlapped, &mut transferred, 1);
        Err(format!("{} timed out (device unresponsive)", op_name))
    }

    pub fn list_razer_devices() -> Result<Vec<NativeHidDeviceInfo>, String> {
        let mut devices = Vec::new();
        unsafe {
            let mut hid_guid = zeroed();
            HidD_GetHidGuid(&mut hid_guid);

            let info_set = SetupDiGetClassDevsW(
                &hid_guid,
                null(),
                null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if info_set == INVALID_HANDLE_VALUE as isize {
                return Err(format!("SetupDiGetClassDevsW failed ({})", GetLastError()));
            }

            let mut idx = 0u32;
            loop {
                let mut if_data: SP_DEVICE_INTERFACE_DATA = zeroed();
                if_data.cbSize = size_of::<SP_DEVICE_INTERFACE_DATA>() as u32;
                let ok = SetupDiEnumDeviceInterfaces(
                    info_set,
                    null(),
                    &hid_guid,
                    idx,
                    &mut if_data,
                );
                if ok == 0 {
                    break;
                }
                idx += 1;

                let mut req_size = 0u32;
                SetupDiGetDeviceInterfaceDetailW(
                    info_set,
                    &if_data,
                    null_mut(),
                    0,
                    &mut req_size,
                    null_mut(),
                );
                if (req_size as usize) < size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() {
                    continue;
                }

                // Allocate u32-aligned backing storage to satisfy SP_DEVICE_INTERFACE_DETAIL_DATA_W alignment
                let word_len = (req_size as usize + 3) / 4;
                let mut buf = vec![0u32; word_len];
                let detail = buf.as_mut_ptr() as *mut SP_DEVICE_INTERFACE_DETAIL_DATA_W;
                (*detail).cbSize = size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as u32;

                let ok_detail = SetupDiGetDeviceInterfaceDetailW(
                    info_set,
                    &if_data,
                    detail,
                    req_size,
                    &mut req_size,
                    null_mut(),
                );
                if ok_detail == 0 {
                    continue;
                }

                let byte_len = (req_size as usize).min(buf.len() * 4);
                let max_u16 = byte_len.saturating_sub(4) / 2;
                let path_ptr = (buf.as_ptr() as *const u8).add(4) as *const u16;
                let path_slice_full = std::slice::from_raw_parts(path_ptr, max_u16);
                let len = path_slice_full
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(max_u16);
                let path = String::from_utf16_lossy(&path_slice_full[..len]);

                if !path.to_ascii_lowercase().contains("vid_1532") {
                    continue;
                }

                if let Ok(handle) = open_hid(&path, false) {
                    let mut attrs: HIDD_ATTRIBUTES = zeroed();
                    attrs.Size = size_of::<HIDD_ATTRIBUTES>() as u32;
                    let got_attrs = HidD_GetAttributes(handle, &mut attrs) != 0;

                    let mut caps: HIDP_CAPS = zeroed();
                    let mut ppd: isize = 0;
                    if HidD_GetPreparsedData(handle, &mut ppd) != 0 {
                        HidP_GetCaps(ppd, &mut caps);
                        HidD_FreePreparsedData(ppd);
                    }

                    let mut name_buf = [0u16; 128];
                    let product_name = if HidD_GetProductString(
                        handle,
                        name_buf.as_mut_ptr() as *mut _,
                        (name_buf.len() * 2) as u32,
                    ) != 0
                    {
                        let end = name_buf
                            .iter()
                            .position(|&c| c == 0)
                            .unwrap_or(name_buf.len());
                        String::from_utf16_lossy(&name_buf[..end])
                    } else {
                        String::new()
                    };

                    let mut ser_buf = [0u16; 128];
                    let serial = if HidD_GetSerialNumberString(
                        handle,
                        ser_buf.as_mut_ptr() as *mut _,
                        (ser_buf.len() * 2) as u32,
                    ) != 0
                    {
                        let end = ser_buf
                            .iter()
                            .position(|&c| c == 0)
                            .unwrap_or(ser_buf.len());
                        let s = String::from_utf16_lossy(&ser_buf[..end]).trim().to_string();
                        if s.is_empty() { None } else { Some(s) }
                    } else {
                        None
                    };

                    CloseHandle(handle);

                    if got_attrs && attrs.VendorID == RAZER_VID && caps.FeatureReportByteLength >= 90
                    {
                        cache_device_vid_pid(&path, attrs.VendorID, attrs.ProductID);
                        let is_wireless = lookup_device_spec(attrs.VendorID, attrs.ProductID)
                            .map(|s| s.wireless)
                            .unwrap_or(false);
                        devices.push(NativeHidDeviceInfo {
                            id: path,
                            vid: attrs.VendorID,
                            pid: attrs.ProductID,
                            product_name,
                            usage_page: caps.UsagePage,
                            usage: caps.Usage,
                            feature_len: caps.FeatureReportByteLength,
                            serial,
                            is_wireless,
                        });
                    }
                }
            }

            SetupDiDestroyDeviceInfoList(info_set);
        }
        Ok(merge_logical_devices(devices))
    }

    /// Atomic overlapped `IOCTL_HID_SET_FEATURE + delay + IOCTL_HID_GET_FEATURE` transaction
    /// serialized per device path, enforcing command safety validation, a hard deadline
    /// (via `CancelIoEx`), OpenRazer-compatible reply matching (`[2..4]`, `[6]`, `[7]`), and
    /// retrying when firmware reports BUSY (`0x01`) or NEW (`0x00`).
    pub fn send_razer_report(
        device_id: &str,
        report90: &[u8],
        delay_ms: u64,
        allow_experimental: bool,
    ) -> Result<Vec<u8>, String> {
        let (vid, pid) = match resolve_device_vid_pid(device_id) {
            Some((v, p)) => (Some(v), Some(p)),
            None => (None, None),
        };
        validate_report_command(vid, pid, report90, allow_experimental)?;

        let dev_lock = lock_for_device(device_id);
        let _guard = dev_lock.lock();

        let deadline = Instant::now() + TRANSACTION_TIMEOUT;
        let handle = open_hid(device_id, true)?;
        let event = unsafe { CreateEventW(null(), 1, 0, null()) };
        if event.is_null() {
            let err = unsafe { GetLastError() };
            unsafe { CloseHandle(handle) };
            return Err(format!("CreateEventW failed (Win32 error {})", err));
        }

        struct HandleGuard(HANDLE, HANDLE);
        impl Drop for HandleGuard {
            fn drop(&mut self) {
                unsafe {
                    CloseHandle(self.1);
                    CloseHandle(self.0);
                }
            }
        }
        let _handles = HandleGuard(handle, event);

        let mut req = [0u8; 91];
        req[0] = 0x00; // Report ID 0x00
        req[1..91].copy_from_slice(report90);

        unsafe {
            ioctl_with_deadline(
                handle,
                event,
                IOCTL_HID_SET_FEATURE,
                req.as_ptr() as *const _,
                req.len() as u32,
                null_mut(),
                0,
                deadline,
                "IOCTL_HID_SET_FEATURE",
            )?;

            let initial_delay = Duration::from_millis(delay_ms.clamp(10, 500));
            let sleep_cap = deadline.saturating_duration_since(Instant::now());
            if !sleep_cap.is_zero() {
                thread::sleep(initial_delay.min(sleep_cap));
            }

            let mut last_res = [0u8; 91];
            let mut attempt = 0usize;
            let mut saw_mismatch = false;
            loop {
                last_res.fill(0);
                last_res[0] = 0x00;
                ioctl_with_deadline(
                    handle,
                    event,
                    IOCTL_HID_GET_FEATURE,
                    null(),
                    0,
                    last_res.as_mut_ptr() as *mut _,
                    last_res.len() as u32,
                    deadline,
                    "IOCTL_HID_GET_FEATURE",
                )?;

                let payload = &last_res[1..91];
                let status = payload[0];
                let matched = response_matches_request(report90, payload);
                let retryable_status = status == STATUS_BUSY || status == STATUS_NEW;

                if !retryable_status && matched {
                    return Ok(payload.to_vec());
                }
                if !retryable_status && !matched {
                    saw_mismatch = true;
                }

                if attempt >= BUSY_RETRY_DELAYS_MS.len() || Instant::now() >= deadline {
                    if saw_mismatch {
                        return Err(
                            "Razer HID reply did not match request (possible concurrent driver/Synapse traffic)"
                                .into(),
                        );
                    }
                    return Err(
                        "Razer HID transaction timed out while device reported BUSY (0x01) / NEW (0x00)".into(),
                    );
                }

                let backoff = Duration::from_millis(BUSY_RETRY_DELAYS_MS[attempt]);
                attempt += 1;
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    return Err("Razer HID transaction timed out".into());
                }
                thread::sleep(backoff.min(remaining));
            }
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{
        lock_for_device, resolve_device_vid_pid, validate_report_command, NativeHidDeviceInfo,
    };

    pub fn list_razer_devices() -> Result<Vec<NativeHidDeviceInfo>, String> {
        Err("Native HID backend currently implemented for Windows.".into())
    }

    pub fn send_razer_report(
        device_id: &str,
        report90: &[u8],
        _delay_ms: u64,
        allow_experimental: bool,
    ) -> Result<Vec<u8>, String> {
        let (vid, pid) = match resolve_device_vid_pid(device_id) {
            Some((v, p)) => (Some(v), Some(p)),
            None => (None, None),
        };
        validate_report_command(vid, pid, report90, allow_experimental)?;
        let dev_lock = lock_for_device(device_id);
        let _guard = dev_lock.lock();
        Err("Unsupported platform".into())
    }
}

pub use platform::{list_razer_devices, send_razer_report};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_wired_and_wireless_by_serial_preferring_wired() {
        let wireless = NativeHidDeviceInfo {
            id: "hid\\vid_1532&pid_00a6".into(),
            vid: 0x1532,
            pid: 0x00a6,
            product_name: "Razer Viper V2 Pro Wireless".into(),
            usage_page: 0x0001,
            usage: 0x0002,
            feature_len: 91,
            serial: Some("PM2233445566".into()),
            is_wireless: true,
        };
        let wired = NativeHidDeviceInfo {
            id: "hid\\vid_1532&pid_00a5".into(),
            vid: 0x1532,
            pid: 0x00a5,
            product_name: "Razer Viper V2 Pro".into(),
            usage_page: 0x0001,
            usage: 0x0002,
            feature_len: 91,
            serial: Some("pm2233445566".into()),
            is_wireless: false,
        };

        let merged = merge_logical_devices(vec![wireless, wired]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].pid, 0x00a5);
        assert!(!merged[0].is_wireless);
    }

    #[test]
    fn response_matching_ignores_tx_id_and_checks_remaining_class_id() {
        let mut req = [0u8; 90];
        req[1] = 0x1f;
        req[2] = 0x00;
        req[3] = 0x00;
        req[6] = 0x07;
        req[7] = 0x80;

        let mut ok_res = [0u8; 90];
        ok_res[0] = 0x02;
        ok_res[1] = 0x1f;
        ok_res[6] = 0x07;
        ok_res[7] = 0x80;
        assert!(response_matches_request(&req, &ok_res));

        // Non-Viper firmware may not echo transaction_id (byte 1)
        let mut diff_tx = ok_res;
        diff_tx[1] = 0xff;
        assert!(response_matches_request(&req, &diff_tx));

        let mut wrong_remaining = ok_res;
        wrong_remaining[3] = 0x01;
        assert!(!response_matches_request(&req, &wrong_remaining));

        let mut wrong_class = ok_res;
        wrong_class[6] = 0x04;
        assert!(!response_matches_request(&req, &wrong_class));

        let mut wrong_id = ok_res;
        wrong_id[7] = 0x85;
        assert!(!response_matches_request(&req, &wrong_id));
    }

    #[test]
    fn parse_vid_pid_extracts_hex_ids_from_windows_hid_path() {
        let p = r"\\?\hid#vid_1532&pid_00a6&mi_00#7&123456&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}";
        assert_eq!(parse_vid_pid_from_path(p), Some((0x1532, 0x00a6)));
        assert_eq!(parse_vid_pid_from_path("invalid-path"), None);
    }

    #[test]
    fn command_validation_blocks_denylist_and_gates_non_mouse_writes() {
        let make_report = |class: u8, id: u8| {
            let mut r = [0u8; 90];
            r[6] = class;
            r[7] = id;
            r
        };

        // Hard denylist: 0x00/0x04 (set device/driver mode) & firmware/bootloader classes always blocked
        let set_mode = make_report(0x00, 0x04);
        assert!(validate_report_command(Some(0x1532), Some(0x00A5), &set_mode, true).is_err());
        let fw_class = make_report(0x01, 0x80);
        assert!(validate_report_command(Some(0x1532), Some(0x00A5), &fw_class, true).is_err());
        let bl_class = make_report(0x0e, 0x01);
        assert!(validate_report_command(Some(0x1532), Some(0x00A5), &bl_class, true).is_err());
        let high_class = make_report(0x10, 0x01);
        assert!(validate_report_command(Some(0x1532), Some(0x00A5), &high_class, true).is_err());

        // Known mouse allows normal DPI write even without experimental writes
        let set_dpi = make_report(0x04, 0x05);
        assert!(validate_report_command(Some(0x1532), Some(0x00A5), &set_dpi, false).is_ok());

        // Unknown PID: reads (>= 0x80) allowed, writes (< 0x80) require allow_experimental_writes
        let read_fw = make_report(0x00, 0x81);
        assert!(validate_report_command(Some(0x1532), Some(0x9999), &read_fw, false).is_ok());
        assert!(validate_report_command(Some(0x1532), Some(0x9999), &set_dpi, false).is_err());
        assert!(validate_report_command(Some(0x1532), Some(0x9999), &set_dpi, true).is_ok());

        // Non-mouse PID (e.g. BlackWidow keyboard 0x0221): reads allowed, writes gated
        let set_led = make_report(0x0f, 0x02);
        assert!(validate_report_command(Some(0x1532), Some(0x0221), &read_fw, false).is_ok());
        assert!(validate_report_command(Some(0x1532), Some(0x0221), &set_led, false).is_err());
        assert!(validate_report_command(Some(0x1532), Some(0x0221), &set_led, true).is_ok());
    }
}
