use serde::{Deserialize, Serialize};

pub const OPTIMAL_POINTER_SPEED: u32 = 10; // Windows "6/11" tick (exact 1:1 scaling)
pub const MIN_POINTER_SPEED: u32 = 1;
pub const MAX_POINTER_SPEED: u32 = 20;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WindowsMouseSettings {
    pub acceleration_enabled: bool,
    pub pointer_speed: u32,
    pub threshold1: i32,
    pub threshold2: i32,
}

impl WindowsMouseSettings {
    pub fn is_optimal(&self) -> bool {
        !self.acceleration_enabled && self.pointer_speed == OPTIMAL_POINTER_SPEED
    }
}

/// Builds the 3-element `[MouseThreshold1, MouseThreshold2, MouseSpeed]` array expected by `SPI_SETMOUSE`.
pub fn mouse_accel_params(enabled: bool) -> [i32; 3] {
    if enabled {
        // Standard Windows defaults when "Enhance pointer precision" is enabled
        [6, 10, 1]
    } else {
        // Standard Windows values when "Enhance pointer precision" is disabled
        [0, 0, 0]
    }
}

pub fn clamp_pointer_speed(speed: u32) -> u32 {
    speed.clamp(MIN_POINTER_SPEED, MAX_POINTER_SPEED)
}

#[cfg(windows)]
mod platform {
    use super::{clamp_pointer_speed, mouse_accel_params, WindowsMouseSettings, OPTIMAL_POINTER_SPEED};
    use core::ffi::c_void;
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_GETMOUSE,
        SPI_GETMOUSESPEED, SPI_SETMOUSE, SPI_SETMOUSESPEED,
    };

    const WRITE_FLAGS: u32 = SPIF_UPDATEINIFILE | SPIF_SENDCHANGE;

    pub fn get_windows_mouse_settings() -> Result<WindowsMouseSettings, String> {
        let mut mouse_params = [0i32; 3];
        let ok_accel = unsafe {
            SystemParametersInfoW(
                SPI_GETMOUSE,
                0,
                mouse_params.as_mut_ptr() as *mut c_void,
                0,
            )
        };
        if ok_accel == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "SystemParametersInfoW(SPI_GETMOUSE) failed (Win32 error {})",
                err
            ));
        }

        let mut speed: u32 = OPTIMAL_POINTER_SPEED;
        let ok_speed = unsafe {
            SystemParametersInfoW(
                SPI_GETMOUSESPEED,
                0,
                (&mut speed as *mut u32) as *mut c_void,
                0,
            )
        };
        if ok_speed == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "SystemParametersInfoW(SPI_GETMOUSESPEED) failed (Win32 error {})",
                err
            ));
        }

        Ok(WindowsMouseSettings {
            acceleration_enabled: mouse_params[2] != 0,
            pointer_speed: clamp_pointer_speed(speed),
            threshold1: mouse_params[0],
            threshold2: mouse_params[1],
        })
    }

    pub fn set_windows_mouse_acceleration(enabled: bool) -> Result<WindowsMouseSettings, String> {
        let mut params = mouse_accel_params(enabled);
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_SETMOUSE,
                0,
                params.as_mut_ptr() as *mut c_void,
                WRITE_FLAGS,
            )
        };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "SystemParametersInfoW(SPI_SETMOUSE) failed (Win32 error {})",
                err
            ));
        }
        get_windows_mouse_settings()
    }

    pub fn set_windows_mouse_speed(speed: u32) -> Result<WindowsMouseSettings, String> {
        let clamped = clamp_pointer_speed(speed);
        // Win32 quirk: SPI_SETMOUSESPEED takes the integer value cast directly to pvParam,
        // NOT a pointer to an integer (unlike SPI_GETMOUSESPEED).
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_SETMOUSESPEED,
                0,
                clamped as usize as *mut c_void,
                WRITE_FLAGS,
            )
        };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "SystemParametersInfoW(SPI_SETMOUSESPEED) failed (Win32 error {})",
                err
            ));
        }
        get_windows_mouse_settings()
    }

    pub fn fix_windows_mouse_settings() -> Result<WindowsMouseSettings, String> {
        let current = get_windows_mouse_settings()?;
        if current.is_optimal() {
            return Ok(current);
        }
        if current.acceleration_enabled {
            let _ = set_windows_mouse_acceleration(false)?;
        }
        if current.pointer_speed != OPTIMAL_POINTER_SPEED {
            let _ = set_windows_mouse_speed(OPTIMAL_POINTER_SPEED)?;
        }
        get_windows_mouse_settings()
    }
}

#[cfg(not(windows))]
mod platform {
    use super::WindowsMouseSettings;

    pub fn get_windows_mouse_settings() -> Result<WindowsMouseSettings, String> {
        Err("Windows mouse settings are only available on Windows.".into())
    }

    pub fn set_windows_mouse_acceleration(_enabled: bool) -> Result<WindowsMouseSettings, String> {
        Err("Windows mouse settings are only available on Windows.".into())
    }

    pub fn set_windows_mouse_speed(_speed: u32) -> Result<WindowsMouseSettings, String> {
        Err("Windows mouse settings are only available on Windows.".into())
    }

    pub fn fix_windows_mouse_settings() -> Result<WindowsMouseSettings, String> {
        Err("Windows mouse settings are only available on Windows.".into())
    }
}

pub use platform::{
    fix_windows_mouse_settings, get_windows_mouse_settings, set_windows_mouse_acceleration,
    set_windows_mouse_speed,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mouse_accel_params_match_windows_defaults() {
        assert_eq!(mouse_accel_params(false), [0, 0, 0]);
        assert_eq!(mouse_accel_params(true), [6, 10, 1]);
    }

    #[test]
    fn pointer_speed_clamps_to_win32_range() {
        assert_eq!(clamp_pointer_speed(0), 1);
        assert_eq!(clamp_pointer_speed(1), 1);
        assert_eq!(clamp_pointer_speed(10), 10);
        assert_eq!(clamp_pointer_speed(20), 20);
        assert_eq!(clamp_pointer_speed(99), 20);
    }

    #[test]
    fn optimality_requires_accel_off_and_6_11_speed() {
        let optimal = WindowsMouseSettings {
            acceleration_enabled: false,
            pointer_speed: 10,
            threshold1: 0,
            threshold2: 0,
        };
        assert!(optimal.is_optimal());

        let accel_on = WindowsMouseSettings {
            acceleration_enabled: true,
            ..optimal.clone()
        };
        assert!(!accel_on.is_optimal());

        let wrong_speed = WindowsMouseSettings {
            pointer_speed: 12,
            ..optimal
        };
        assert!(!wrong_speed.is_optimal());
    }

    #[cfg(windows)]
    #[test]
    fn reads_current_windows_mouse_settings_without_modifying() {
        let cur = get_windows_mouse_settings().expect("SPI_GETMOUSE/SPI_GETMOUSESPEED succeed");
        assert!((MIN_POINTER_SPEED..=MAX_POINTER_SPEED).contains(&cur.pointer_speed));
    }
}
