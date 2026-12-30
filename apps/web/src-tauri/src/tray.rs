use crate::monitor::{DpiChangedEvent, PollingChangedEvent};
use crate::settings::GameProfile;
use std::sync::atomic::Ordering;
use tauri::image::Image;
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub const TRAY_ID: &str = "main-tray";

#[derive(Debug, Clone)]
pub struct TrayBatteryInfo {
    pub product_name: String,
    pub battery_percent: Option<u8>,
    pub charging: bool,
    pub sleeping: bool,
    pub estimated_hours_left: Option<f32>,
}

/// Queries the exact Windows small-icon pixel metric (`SM_CXSMICON`) for razor-sharp
/// DPI-native rendering with zero OS downscale blur.
#[cfg(windows)]
pub fn native_tray_icon_size() -> u32 {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSMICON};
    let raw = unsafe { GetSystemMetrics(SM_CXSMICON) };
    (raw.clamp(16, 128)) as u32
}

#[cfg(not(windows))]
pub fn native_tray_icon_size() -> u32 {
    32
}

/// Reads `HKCU\...\Themes\Personalize\SystemUsesLightTheme` (1 = light taskbar, 0 = dark).
#[cfg(windows)]
pub fn system_uses_light_taskbar() -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE,
        REG_DWORD,
    };

    let subkey: Vec<u16> = OsStr::new(
        r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
    )
    .encode_wide()
    .chain(Some(0))
    .collect();
    let val: Vec<u16> = OsStr::new("SystemUsesLightTheme")
        .encode_wide()
        .chain(Some(0))
        .collect();

    unsafe {
        let mut hkey: HKEY = null_mut();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            KEY_QUERY_VALUE,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return false;
        }
        let mut reg_type = 0u32;
        let mut value = 0u32;
        let mut len = std::mem::size_of::<u32>() as u32;
        let ok = RegQueryValueExW(
            hkey,
            val.as_ptr(),
            null_mut(),
            &mut reg_type,
            &mut value as *mut u32 as *mut u8,
            &mut len,
        );
        RegCloseKey(hkey);
        ok == ERROR_SUCCESS && reg_type == REG_DWORD && value == 1
    }
}

#[cfg(not(windows))]
pub fn system_uses_light_taskbar() -> bool {
    false
}

#[inline]
fn dist_segment(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let pax = px - ax;
    let pay = py - ay;
    let bax = bx - ax;
    let bay = by - ay;
    let denom = (bax * bax + bay * bay).max(1e-6);
    let h = ((pax * bax + pay * bay) / denom).clamp(0.0, 1.0);
    let dx = pax - bax * h;
    let dy = pay - bay * h;
    (dx * dx + dy * dy).sqrt()
}

/// Signed distance to a rounded box (negative inside, positive outside).
#[inline]
fn sdf_rounded_box(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, r: f32) -> f32 {
    let cx = (x0 + x1) * 0.5;
    let cy = (y0 + y1) * 0.5;
    let hx = (x1 - x0) * 0.5 - r;
    let hy = (y1 - y0) * 0.5 - r;
    let dx = (px - cx).abs() - hx;
    let dy = (py - cy).abs() - hy;
    let out = (dx.max(0.0).powi(2) + dy.max(0.0).powi(2)).sqrt();
    let inside = dx.max(dy).min(0.0);
    out + inside - r
}

/// Distance in actual pixel space to an elliptical arc inside glyph box `(x0, y0, w, h)`.
#[allow(clippy::too_many_arguments)]
fn dist_arc_px(
    px: f32,
    py: f32,
    x0: f32,
    y0: f32,
    w: f32,
    h: f32,
    cx: f32,
    cy: f32,
    rx: f32,
    ry: f32,
    start_deg: f32,
    end_deg: f32,
    steps: usize,
) -> f32 {
    let mut best = f32::MAX;
    let s0 = start_deg.to_radians();
    let s1 = end_deg.to_radians();
    let mut prev_x = x0 + (cx + rx * s0.cos()) * w;
    let mut prev_y = y0 + (cy + ry * s0.sin()) * h;
    for i in 1..=steps {
        let t = i as f32 / steps as f32;
        let ang = s0 + (s1 - s0) * t;
        let nx = x0 + (cx + rx * ang.cos()) * w;
        let ny = y0 + (cy + ry * ang.sin()) * h;
        let d = dist_segment(px, py, prev_x, prev_y, nx, ny);
        if d < best {
            best = d;
        }
        prev_x = nx;
        prev_y = ny;
    }
    best
}

/// Distance in actual pixel space to a line segment inside glyph box `(x0, y0, w, h)`.
#[allow(clippy::too_many_arguments)]
#[inline]
fn dist_seg_px(
    px: f32,
    py: f32,
    x0: f32,
    y0: f32,
    w: f32,
    h: f32,
    ax: f32,
    ay: f32,
    bx: f32,
    by: f32,
) -> f32 {
    dist_segment(px, py, x0 + ax * w, y0 + ay * h, x0 + bx * w, y0 + by * h)
}

/// Isotropic SDF digit sampler in real pixel units so horizontal & vertical strokes match
/// perfectly and inner counters stay crisp and open at 16–24px Windows tray sizes.
fn sample_digit_px(d: u8, px: f32, py: f32, x0: f32, y0: f32, w: f32, h: f32, half_stroke: f32) -> bool {
    let seg = |ax, ay, bx, by| dist_seg_px(px, py, x0, y0, w, h, ax, ay, bx, by);
    let arc = |cx, cy, rx, ry, s, e, n| dist_arc_px(px, py, x0, y0, w, h, cx, cy, rx, ry, s, e, n);

    let dist = match d {
        0 => {
            let top = arc(0.50, 0.30, 0.35, 0.21, 180.0, 360.0, 12);
            let bot = arc(0.50, 0.70, 0.35, 0.21, 0.0, 180.0, 12);
            let left = seg(0.15, 0.30, 0.15, 0.70);
            let right = seg(0.85, 0.30, 0.85, 0.70);
            top.min(bot).min(left).min(right)
        }
        1 => {
            let stem = seg(0.58, 0.10, 0.58, 0.90);
            let tick = seg(0.56, 0.10, 0.22, 0.29);
            stem.min(tick)
        }
        2 => {
            let top = arc(0.50, 0.28, 0.34, 0.19, 195.0, 376.0, 14);
            let diag = seg(0.82, 0.35, 0.16, 0.90);
            let base = seg(0.16, 0.90, 0.85, 0.90);
            top.min(diag).min(base)
        }
        3 => {
            let top = arc(0.49, 0.27, 0.33, 0.18, 200.0, 448.0, 14);
            let mid = seg(0.40, 0.47, 0.52, 0.47);
            let bot = arc(0.50, 0.69, 0.35, 0.21, -88.0, 162.0, 14);
            top.min(mid).min(bot)
        }
        4 => {
            let stem = seg(0.68, 0.10, 0.68, 0.90);
            let diag = seg(0.65, 0.10, 0.12, 0.67);
            let bar = seg(0.12, 0.67, 0.89, 0.67);
            stem.min(diag).min(bar)
        }
        5 => {
            let top = seg(0.81, 0.10, 0.21, 0.10);
            let left = seg(0.21, 0.10, 0.18, 0.46);
            let bowl = arc(0.50, 0.66, 0.35, 0.24, -135.0, 154.0, 16);
            top.min(left).min(bowl)
        }
        6 => {
            let top = arc(0.53, 0.29, 0.33, 0.20, 180.0, 330.0, 12);
            let spine = seg(0.20, 0.29, 0.17, 0.65);
            let bowl = arc(0.51, 0.66, 0.34, 0.24, 0.0, 360.0, 18);
            top.min(spine).min(bowl)
        }
        7 => {
            let top = seg(0.12, 0.10, 0.88, 0.10);
            let diag = seg(0.86, 0.12, 0.34, 0.90);
            top.min(diag)
        }
        8 => {
            let top = arc(0.50, 0.28, 0.31, 0.19, 0.0, 360.0, 18);
            let bot = arc(0.50, 0.69, 0.35, 0.21, 0.0, 360.0, 18);
            top.min(bot)
        }
        9 => {
            let top = arc(0.49, 0.34, 0.34, 0.24, 0.0, 360.0, 18);
            let spine = seg(0.83, 0.35, 0.80, 0.71);
            let tail = arc(0.48, 0.71, 0.32, 0.19, 0.0, 150.0, 12);
            top.min(spine).min(tail)
        }
        _ => f32::MAX,
    };
    dist <= half_stroke
}

#[inline]
fn point_in_triangle(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32, cx: f32, cy: f32) -> bool {
    let s1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
    let s2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
    let s3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
    let has_neg = (s1 < 0.0) || (s2 < 0.0) || (s3 < 0.0);
    let has_pos = (s1 > 0.0) || (s2 > 0.0) || (s3 > 0.0);
    !(has_neg && has_pos)
}

/// Exact iOS-style slanted two-triangle charging bolt inside `[0..1] x [0..1]`.
#[inline]
fn sample_bolt(u: f32, v: f32) -> bool {
    let upper = point_in_triangle(u, v, 0.65, 0.00, 0.02, 0.56, 0.52, 0.56);
    let lower = point_in_triangle(u, v, 0.48, 0.44, 0.98, 0.44, 0.35, 1.00);
    upper || lower
}

#[inline]
fn blend_over(dst: [f32; 4], src: [f32; 4]) -> [f32; 4] {
    let sa = src[3];
    let da = dst[3];
    let out_a = sa + da * (1.0 - sa);
    if out_a <= 1e-6 {
        return [0.0, 0.0, 0.0, 0.0];
    }
    let r = (src[0] * sa + dst[0] * da * (1.0 - sa)) / out_a;
    let g = (src[1] * sa + dst[1] * da * (1.0 - sa)) / out_a;
    let b = (src[2] * sa + dst[2] * da * (1.0 - sa)) / out_a;
    [r, g, b, out_a]
}

/// Renders an oversized, super-legible iPhone-style horizontal pill battery icon directly at
/// the target DPI size (`icon_size x icon_size` RGBA, 4x4 supersampled), adapting outline/contrast
/// dynamically for Windows Light vs Dark taskbars (`light_taskbar`).
pub fn render_battery_icon_rgba(
    percent: u8,
    charging: bool,
    icon_size: u32,
    light_taskbar: bool,
) -> Vec<u8> {
    let size = icon_size.clamp(16, 128) as usize;
    let scale = 64.0_f32 / size as f32;
    let pct = percent.min(100);
    let mut buf = vec![0u8; size * size * 4];

    // Maximized pill body filling 52px of the 64px height so tray digits are ~2x bigger & crystal clear
    let body_x0 = 0.5_f32;
    let body_y0 = 6.0_f32;
    let body_x1 = 57.5_f32;
    let body_y1 = 58.0_f32;
    let body_r = 12.5_f32;
    let body_w = body_x1 - body_x0;
    let fill_x = if pct >= 100 {
        body_x1 + 1.0
    } else if pct == 0 {
        body_x0 - 1.0
    } else {
        body_x0 + body_w * (pct as f32 / 100.0)
    };

    // Right terminal nub (iOS rounded positive cap)
    let nub_x0 = 59.4_f32;
    let nub_y0 = 20.5_f32;
    let nub_x1 = 63.6_f32;
    let nub_y1 = 43.5_f32;
    let nub_r = 3.0_f32;

    let col_fill: [f32; 4] = if charging {
        [0x30 as f32 / 255.0, 0xd1 as f32 / 255.0, 0x58 as f32 / 255.0, 1.0] // #30D158
    } else if pct <= 20 {
        [0xff as f32 / 255.0, 0x3b as f32 / 255.0, 0x30 as f32 / 255.0, 1.0] // #FF3B30
    } else if light_taskbar {
        // Dark crisp pill on light taskbar so battery & digits stay ultra-readable
        [0x1c as f32 / 255.0, 0x1c as f32 / 255.0, 0x20 as f32 / 255.0, 1.0]
    } else {
        [1.0, 1.0, 1.0, 1.0] // #FFFFFF on dark taskbar
    };

    let col_empty: [f32; 4] = if charging {
        [0x3c as f32 / 255.0, 0x60 as f32 / 255.0, 0x47 as f32 / 255.0, 0.88]
    } else if light_taskbar {
        [0x8e as f32 / 255.0, 0x8e as f32 / 255.0, 0x94 as f32 / 255.0, 0.88]
    } else {
        [0x72 as f32 / 255.0, 0x72 as f32 / 255.0, 0x78 as f32 / 255.0, 0.86]
    };

    let col_nub = if pct >= 100 {
        col_fill
    } else if charging {
        [0x62 as f32 / 255.0, 0x78 as f32 / 255.0, 0x68 as f32 / 255.0, 0.86]
    } else if light_taskbar {
        [0x52 as f32 / 255.0, 0x52 as f32 / 255.0, 0x58 as f32 / 255.0, 0.90]
    } else {
        [0x76 as f32 / 255.0, 0x76 as f32 / 255.0, 0x7c as f32 / 255.0, 0.86]
    };

    let col_white: [f32; 4] = [1.0, 1.0, 1.0, 1.0];
    let col_dark_glyph: [f32; 4] = [0x0c as f32 / 255.0, 0x0c as f32 / 255.0, 0x0f as f32 / 255.0, 1.0];

    let digits: Vec<u8> = if pct >= 100 {
        vec![1, 0, 0]
    } else if pct >= 10 {
        vec![pct / 10, pct % 10]
    } else {
        vec![pct]
    };

    struct GlyphBox {
        digit: u8,
        x0: f32,
        y0: f32,
        w: f32,
        h: f32,
        half_stroke: f32,
    }

    let mut glyph_boxes: Vec<GlyphBox> = Vec::with_capacity(3);
    let bolt_box: Option<(f32, f32, f32, f32)>;

    let body_cx = (body_x0 + body_x1) * 0.5;
    let body_cy = (body_y0 + body_y1) * 0.5;

    if charging {
        let (gw, gh, gap, bw, bh, bgap, hs) = match digits.len() {
            3 => (12.8_f32, 30.0_f32, 2.0_f32, 11.4_f32, 32.0_f32, 1.6_f32, 2.15_f32),
            2 => (16.8_f32, 34.0_f32, 3.0_f32, 13.0_f32, 36.0_f32, 2.0_f32, 2.65_f32),
            _ => (20.5_f32, 36.0_f32, 0.0_f32, 14.5_f32, 37.5_f32, 3.2_f32, 2.85_f32),
        };
        let mut total_digits_w = 0.0_f32;
        for (i, &d) in digits.iter().enumerate() {
            total_digits_w += if d == 1 && digits.len() == 3 {
                gw * 0.72
            } else {
                gw
            };
            if i + 1 < digits.len() {
                total_digits_w += gap;
            }
        }
        let total_w = total_digits_w + bgap + bw;
        let mut cursor_x = body_cx - total_w * 0.5;
        let gy = body_cy - gh * 0.5;

        for &d in &digits {
            let this_w = if d == 1 && digits.len() == 3 {
                gw * 0.72
            } else {
                gw
            };
            glyph_boxes.push(GlyphBox {
                digit: d,
                x0: cursor_x,
                y0: gy,
                w: this_w,
                h: gh,
                half_stroke: hs,
            });
            cursor_x += this_w + gap;
        }
        let bx = cursor_x - gap + bgap;
        let by = body_cy - bh * 0.5;
        bolt_box = Some((bx, by, bw, bh));
    } else {
        let (gw, gh, gap, hs) = match digits.len() {
            3 => (16.2_f32, 34.0_f32, 2.4_f32, 2.55_f32),
            2 => (21.6_f32, 38.0_f32, 4.0_f32, 3.10_f32),
            _ => (25.0_f32, 40.0_f32, 0.0_f32, 3.30_f32),
        };
        let mut total_w = 0.0_f32;
        for (i, &d) in digits.iter().enumerate() {
            total_w += if d == 1 && digits.len() == 3 {
                gw * 0.72
            } else {
                gw
            };
            if i + 1 < digits.len() {
                total_w += gap;
            }
        }
        let mut cursor_x = body_cx - total_w * 0.5;
        let gy = body_cy - gh * 0.5;
        for &d in &digits {
            let this_w = if d == 1 && digits.len() == 3 {
                gw * 0.72
            } else {
                gw
            };
            glyph_boxes.push(GlyphBox {
                digit: d,
                x0: cursor_x,
                y0: gy,
                w: this_w,
                h: gh,
                half_stroke: hs,
            });
            cursor_x += this_w + gap;
        }
        bolt_box = None;
    }

    // 4x4 supersampling per pixel for silky anti-aliased edges
    const SUB: usize = 4;
    let inv_sub = 1.0_f32 / SUB as f32;
    let inv_samples = 1.0_f32 / (SUB * SUB) as f32;

    for y in 0..size {
        for x in 0..size {
            let mut sum_pr = 0.0_f32;
            let mut sum_pg = 0.0_f32;
            let mut sum_pb = 0.0_f32;
            let mut sum_a = 0.0_f32;

            for sy in 0..SUB {
                let py = (y as f32 + (sy as f32 + 0.5) * inv_sub) * scale;
                for sx in 0..SUB {
                    let px = (x as f32 + (sx as f32 + 0.5) * inv_sub) * scale;
                    let mut sample = [0.0_f32; 4];

                    if sdf_rounded_box(px, py, body_x0, body_y0, body_x1, body_y1, body_r) <= 0.0 {
                        let is_filled = px < fill_x;
                        sample = if is_filled { col_fill } else { col_empty };

                        let mut hit_fg = false;
                        for gb in &glyph_boxes {
                            let pad = gb.half_stroke + 0.5;
                            if px >= gb.x0 - pad
                                && px <= gb.x0 + gb.w + pad
                                && py >= gb.y0 - pad
                                && py <= gb.y0 + gb.h + pad
                                && sample_digit_px(
                                    gb.digit,
                                    px,
                                    py,
                                    gb.x0,
                                    gb.y0,
                                    gb.w,
                                    gb.h,
                                    gb.half_stroke,
                                )
                            {
                                hit_fg = true;
                                break;
                            }
                        }

                        if !hit_fg {
                            if let Some((bx, by, bw, bh)) = bolt_box {
                                if px >= bx && px <= bx + bw && py >= by && py <= by + bh {
                                    let u = (px - bx) / bw;
                                    let v = (py - by) / bh;
                                    if sample_bolt(u, v) {
                                        hit_fg = true;
                                    }
                                }
                            }
                        }

                        if hit_fg {
                            let fg = if charging || pct <= 20 || light_taskbar || !is_filled {
                                col_white
                            } else {
                                col_dark_glyph
                            };
                            sample = blend_over(sample, fg);
                        }
                    } else if px >= nub_x0 - 0.4
                        && sdf_rounded_box(px, py, nub_x0 - 3.0, nub_y0, nub_x1, nub_y1, nub_r) <= 0.0
                    {
                        sample = col_nub;
                    }

                    sum_pr += sample[0] * sample[3];
                    sum_pg += sample[1] * sample[3];
                    sum_pb += sample[2] * sample[3];
                    sum_a += sample[3];
                }
            }

            let out_a = sum_a * inv_samples;
            let idx = (y * size + x) * 4;
            if out_a > 1e-4 {
                let r = (sum_pr * inv_samples / out_a).clamp(0.0, 1.0);
                let g = (sum_pg * inv_samples / out_a).clamp(0.0, 1.0);
                let b = (sum_pb * inv_samples / out_a).clamp(0.0, 1.0);
                buf[idx] = (r * 255.0).round() as u8;
                buf[idx + 1] = (g * 255.0).round() as u8;
                buf[idx + 2] = (b * 255.0).round() as u8;
                buf[idx + 3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
            }
        }
    }

    buf
}

pub fn show_main_window(app: &AppHandle) {
    crate::spawn_open_or_create_main_window(app);
}

pub struct TrayLocaleStrings {
    pub open_label: &'static str,
    pub quit_label: &'static str,
    pub no_device: &'static str,
    pub sleeping: &'static str,
}

pub fn tray_strings(locale: &str) -> TrayLocaleStrings {
    match locale {
        "ru" => TrayLocaleStrings {
            open_label: "Открыть Razored",
            quit_label: "Выйти",
            no_device: "Нет устройства",
            sleeping: "Спит",
        },
        "uk" => TrayLocaleStrings {
            open_label: "Відкрити Razored",
            quit_label: "Вийти",
            no_device: "Немає пристрою",
            sleeping: "Спить",
        },
        "kk" => TrayLocaleStrings {
            open_label: "Razored ашу",
            quit_label: "Шығу",
            no_device: "Құрылғы жоқ",
            sleeping: "Ұйқыда",
        },
        "es" => TrayLocaleStrings {
            open_label: "Abrir Razored",
            quit_label: "Salir",
            no_device: "Sin dispositivo",
            sleeping: "En reposo",
        },
        "fr" => TrayLocaleStrings {
            open_label: "Ouvrir Razored",
            quit_label: "Quitter",
            no_device: "Aucun périphérique",
            sleeping: "En veille",
        },
        "de" => TrayLocaleStrings {
            open_label: "Razored öffnen",
            quit_label: "Beenden",
            no_device: "Kein Gerät",
            sleeping: "Ruhezustand",
        },
        "pl" => TrayLocaleStrings {
            open_label: "Otwórz Razored",
            quit_label: "Zakończ",
            no_device: "Brak urządzenia",
            sleeping: "Uśpiona",
        },
        "pt" => TrayLocaleStrings {
            open_label: "Abrir Razored",
            quit_label: "Sair",
            no_device: "Sem dispositivo",
            sleeping: "Em suspensão",
        },
        "tr" => TrayLocaleStrings {
            open_label: "Razored'ı Aç",
            quit_label: "Çıkış",
            no_device: "Cihaz yok",
            sleeping: "Uyku modunda",
        },
        "zh" => TrayLocaleStrings {
            open_label: "打开 Razored",
            quit_label: "退出",
            no_device: "未连接设备",
            sleeping: "休眠中",
        },
        _ => TrayLocaleStrings {
            open_label: "Open Razored",
            quit_label: "Quit",
            no_device: "No device",
            sleeping: "Sleeping",
        },
    }
}

fn build_tray_menu(
    app: &AppHandle,
    locale: &str,
    profiles: &[GameProfile],
    allow_experimental: bool,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let s = tray_strings(locale);
    let open_item = MenuItemBuilder::with_id("open", s.open_label).build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", s.quit_label).build(app)?;

    // Quick DPI (NOSTORE) submenu
    let mut dpi_sub = SubmenuBuilder::new(app, "DPI");
    for &dpi in &[400u16, 800, 1200, 1600, 3200] {
        let item = MenuItemBuilder::with_id(format!("dpi:{}", dpi), format!("{} DPI", dpi))
            .build(app)?;
        dpi_sub = dpi_sub.item(&item);
    }
    let dpi_menu = dpi_sub.build()?;

    // Quick Polling Rate (NOSTORE) submenu — hide >1000 Hz unless experimental writes are enabled
    let mut poll_sub = SubmenuBuilder::new(app, "Polling Rate");
    let rates: &[u16] = if allow_experimental {
        &[125, 500, 1000, 2000, 4000, 8000]
    } else {
        &[125, 500, 1000]
    };
    for &hz in rates {
        let item = MenuItemBuilder::with_id(format!("poll:{}", hz), format!("{} Hz", hz))
            .build(app)?;
        poll_sub = poll_sub.item(&item);
    }
    let poll_menu = poll_sub.build()?;

    let mut menu = MenuBuilder::new(app)
        .item(&open_item)
        .separator()
        .item(&dpi_menu)
        .item(&poll_menu);

    if !profiles.is_empty() {
        let mut prof_sub = SubmenuBuilder::new(app, "Profiles");
        let clear_item = MenuItemBuilder::with_id("profile:default", "Default (Desktop)").build(app)?;
        prof_sub = prof_sub.item(&clear_item).separator();
        for p in profiles {
            let label = format!("{} ({} DPI / {} Hz)", p.name, p.dpi, p.polling_rate);
            let item = MenuItemBuilder::with_id(format!("profile:{}", p.id), label).build(app)?;
            prof_sub = prof_sub.item(&item);
        }
        menu = menu.item(&prof_sub.build()?);
    }

    menu.separator().item(&quit_item).build()
}

pub fn init_tray(
    app: &AppHandle,
    locale: &str,
    profiles: &[GameProfile],
    allow_experimental: bool,
) -> tauri::Result<()> {
    let s = tray_strings(locale);
    let menu = build_tray_menu(app, locale, profiles, allow_experimental)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip(format!("Razored • {}", s.no_device))
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "open" {
                show_main_window(app);
            } else if id == "quit" {
                if let Some(state) = app.try_state::<std::sync::Arc<crate::AppState>>() {
                    state.explicit_quit.store(true, Ordering::SeqCst);
                }
                app.exit(0);
            } else if let Some(dpi_str) = id.strip_prefix("dpi:") {
                if let Ok(dpi) = dpi_str.parse::<u16>() {
                    let allow_exp = app
                        .try_state::<std::sync::Arc<crate::AppState>>()
                        .and_then(|st| st.settings.read().ok().map(|s| s.allow_experimental_writes))
                        .unwrap_or(false);
                    let app_handle = app.clone();
                    std::thread::spawn(move || {
                        if let Some(applied_dpi) =
                            crate::monitor::quick_set_dpi_nostore(dpi, allow_exp)
                        {
                            let _ =
                                app_handle.emit("dpi-changed", &DpiChangedEvent { dpi: applied_dpi });
                        }
                    });
                }
            } else if let Some(hz_str) = id.strip_prefix("poll:") {
                if let Ok(hz) = hz_str.parse::<u16>() {
                    let allow_exp = app
                        .try_state::<std::sync::Arc<crate::AppState>>()
                        .and_then(|st| st.settings.read().ok().map(|s| s.allow_experimental_writes))
                        .unwrap_or(false);
                    let app_handle = app.clone();
                    std::thread::spawn(move || {
                        if crate::monitor::quick_set_polling_nostore(hz, allow_exp) {
                            let _ = app_handle.emit(
                                "polling-changed",
                                &PollingChangedEvent { polling_rate: hz },
                            );
                        }
                    });
                }
            } else if let Some(prof_id) = id.strip_prefix("profile:") {
                crate::monitor::request_tray_profile_select(prof_id.to_string());
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let _tray = builder.build(app)?;
    Ok(())
}

pub fn update_tray_menu(
    app: &AppHandle,
    locale: &str,
    profiles: &[GameProfile],
    allow_experimental: bool,
) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, locale, profiles, allow_experimental) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

pub fn update_tray(
    app: &AppHandle,
    show_tray_battery: bool,
    locale: &str,
    info: Option<&TrayBatteryInfo>,
) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };

    let s = tray_strings(locale);
    let tooltip = match info {
        Some(i) => {
            let name = if i.product_name.trim().is_empty() {
                "Razer Device"
            } else {
                i.product_name.trim()
            };
            if i.sleeping {
                format!("Razored • {} • {}", name, s.sleeping)
            } else {
                match i.battery_percent {
                    Some(pct) if i.charging => format!("Razored • {}: {}% ⚡", name, pct),
                    Some(pct) => {
                        if let Some(hrs) = i.estimated_hours_left {
                            if hrs >= 1.0 {
                                format!("Razored • {}: {}% (~{}h left)", name, pct, hrs.round() as u32)
                            } else {
                                format!("Razored • {}: {}% (<1h left)", name, pct)
                            }
                        } else {
                            format!("Razored • {}: {}%", name, pct)
                        }
                    }
                    None => format!("Razored • {}", name),
                }
            }
        }
        None => format!("Razored • {}", s.no_device),
    };
    let _ = tray.set_tooltip(Some(tooltip));

    if show_tray_battery {
        if let Some(i) = info {
            if !i.sleeping {
                if let Some(pct) = i.battery_percent {
                    let size = native_tray_icon_size();
                    let light = system_uses_light_taskbar();
                    let rgba = render_battery_icon_rgba(pct, i.charging, size, light);
                    let img = Image::new_owned(rgba, size, size);
                    let _ = tray.set_icon(Some(img));
                    return;
                }
            }
        }
    }

    if let Some(default_icon) = app.default_window_icon() {
        let _ = tray.set_icon(Some(default_icon.clone()));
    }
}
