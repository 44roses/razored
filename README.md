# Razored

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-green.svg)](./LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%20x64-00d26a.svg)](#)
[![Release: v1.0.0-beta.1](https://img.shields.io/badge/Release-v1.0.0--beta.1-f59e0b.svg)](https://github.com/44roses/razored/releases)

**EN:** **100% offline native Windows** open-source configurator for Razer peripherals. **Zero network requests, zero open ports, zero telemetry**. Lightweight **~3.2 MB** native executable, **~4-5 MB RAM & 0% CPU in tray** (WebView2 is destroyed when minimized), **zero-resident onboard storage** by default, no forced autostart, and no background cloud services.  
**RU:** **Полностью офлайн нативный Windows-конфигуратор** с открытым исходным кодом для периферии Razer - **ноль сетевых запросов, ноль открытых портов, ноль телеметрии**. Нативный бинарник **~3.2 МБ**, **~4-5 МБ ОЗУ и 0% CPU в трее** (WebView2 выгружается при сворачивании), запись настроек напрямую во встроенную память мыши без обязательного фонового процесса.

## Download

Grab the latest build from **[GitHub Releases](https://github.com/44roses/razored/releases/tag/v1.0.0-beta.1)**:

- **[`Razored-portable-x64.exe`](https://github.com/44roses/razored/releases/download/v1.0.0-beta.1/Razored-portable-x64.exe)** (~3.2 MB) — standalone single executable, no installation required.
- **[`Razored-setup-x64.exe`](https://github.com/44roses/razored/releases/download/v1.0.0-beta.1/Razored-setup-x64.exe)** (~1.3 MB) — standard Windows NSIS installer.
- **[`SHA256SUMS.txt`](https://github.com/44roses/razored/releases/download/v1.0.0-beta.1/SHA256SUMS.txt)** — checksums for verification.

> *Requires Windows 10/11 x64 with Microsoft Edge WebView2 Runtime (pre-installed on almost all modern Windows systems).*
## Screenshots

<p align="center">
  <img src="https://github.com/user-attachments/assets/0db17804-8428-4b21-96ef-370baaf314ca" alt="Razored Performance Tab" width="800" />
</p>
<p align="center">
  <img src="https://github.com/user-attachments/assets/7cde10a9-2345-42a0-9b1d-0fe7aecf90df" alt="Razored in Windows Task Manager — 4.5 MB RAM, 0% CPU in tray" width="750" />
</p>
<p align="center">
  <img src="https://github.com/user-attachments/assets/d83ad296-8bc8-4ec5-bd5d-b8b969ba275b" alt="Razored battery icon in tray" />
</p>
---

## Hardware Support Matrix

Razored ships with a built-in 291-PID USB registry sourced from OpenRazer plus a generic fallback for unknown `VID 0x1532` devices (which infers device category from Win32 HID capabilities instead of assuming a mouse). Because Razer firmware varies across generations, Razored enforces strict hardware safety tiers:

| Device Class | Support Tier | What Works Today |
| :--- | :--- | :--- |
| **Razer Viper V2 Pro** (`0x00A5` wired, `0x00A6` wireless dongle) | **Live-verified** | Detection, wired+wireless merge, firmware/serial read, live battery & charging, wireless sleep detection, DPI (X/Y) & 5 onboard stages, 125-1000 Hz polling, Windows pointer acceleration / 6/11 check, tray quick actions, game profiles, Smart Polling. |
| **Other Razer mice** (119 PIDs in registry + HID mouse fallback) | **Core supported / Experimental writes gated** | Read snapshot + core onboard settings (`DPI`, stages, classic polling, sleep/low-battery, lighting). Higher-risk writes (8 kHz HyperPolling V2, LOD, button remapping, smart scroll) require opting in to **Settings → Experimental hardware writes**. |
| **Keyboards, headsets & accessories** (126 keyboards, 14 headsets, 30 accessories) | **Early experimental / read-only by default** | Metadata/diagnostics read safely without triggering mouse commands or bogus 0%/Sleeping battery states. All writes (Rapid Trigger, key remaps, Game Mode, headset EQ/sidetone, dock/mat lighting) are gated behind **Experimental** mode in both TypeScript and Rust. **Help us verify them** via Diagnostics JSON reports or USBPcap dumps! |

> **Have a different Razer mouse, keyboard, headset, or accessory?** Click **Report this device** inside Razored (or open a [Device Verification Report](https://github.com/44roses/razored/issues/new?template=device-verification.yml)) and attach the privacy-safe JSON from **Diagnostics → Export Diagnostics** (your device serial number is automatically redacted).

---

## Key Features

- **100% Offline Native Windows App:** Pure native Tauri v2 + Win32 HID desktop application with zero network requests, zero open local ports, zero telemetry, and a strict CSP.
- **Zero-Resident Onboard Mode:** DPI, stages, polling rate, sleep timer, and lighting write directly to onboard memory (`VARSTORE`) and persist even after closing Razored completely.
- **Ultra-Light Tray Mode (Optional):** Closing to tray destroys WebView2 (~80-150 MB freed), leaving only a ~4-5 MB Rust process with 0% idle CPU, event-driven Win32 USB/foreground/sleep hooks, native DPI-scaled tray battery icon, and native Windows low-battery notifications.
- **Performance & Windows Pointer Hygiene:** Independent X/Y DPI, 1-5 onboard stages with physical LED colors, polling rate + live USB polling checker, plus built-in **Windows Pointer Settings** (one-click disable for Enhance Pointer Precision and check/reset for 6/11 `1:1` pointer speed).
- **Game Profiles & Smart Polling:** Automatic per-`.exe` DPI/polling switching and low-battery polling rate drop. DPI switches use volatile RAM writes (`NOSTORE`), extended 8 kHz V2 polling (`0x00/0x40`) supports volatile `NOSTORE` writes, and classic polling (`0x00/0x05`) is non-volatile in Razer firmware and automatically skipped when unchanged.
- **First-Connection Onboard Backup:** Captures an automatic read-only snapshot of your device's initial settings (once real values are read) so you can restore them anytime from **Diagnostics**.
- **11 Languages:** EN, RU, UK, KK, ES, FR, DE, PL, PT, TR, ZH with automatic Windows UI language detection.

---

## Windows SmartScreen & Verification

During the `v1.0.0-beta.1` phase (until our **SignPath Foundation** open-source code signing approval is granted), `Razored-portable-x64.exe` and `Razored-setup-x64.exe` are **unsigned**, so Windows Defender SmartScreen may display *"Windows protected your PC"*.

- Every official release binary is built from public source on GitHub-hosted runners (`.github/workflows/release.yml`) - never uploaded from a local machine.
- Once SignPath Foundation approval is active, `Razored-portable-x64.exe` will be signed via SignPath Foundation (`Razored-setup-x64.exe` remains unsigned unless added to the signing policy).
- Verify your download against `SHA256SUMS.txt` attached to the release:
  ```powershell
  Get-FileHash .\Razored-portable-x64.exe -Algorithm SHA256
  ```
- See [CODE_SIGNING_POLICY.md](./CODE_SIGNING_POLICY.md) for our SignPath Foundation signing policy and zero-telemetry commitment.

---

## Development & Build

```bash
npm install
npm run test:core              # Verify shared TypeScript protocol test vectors & safety guards
npm -w @razored/web run build  # Build desktop UI frontend bundle
npm run dev:tauri              # Run native Tauri Windows desktop app
npm run build:tauri            # Build release portable binary + NSIS installer
cargo test --locked --manifest-path apps/web/src-tauri/Cargo.toml
```

---

## Publishing Releases

Push a version tag matching `tauri.conf.json`, `Cargo.toml`, and workspace `package.json` (`git tag v1.0.0-beta.1 && git push origin v1.0.0-beta.1`). `.github/workflows/release.yml` verifies tag/version consistency, runs unit tests, builds `Razored-portable-x64.exe`, `Razored-setup-x64.exe` (NSIS), and `SHA256SUMS.txt`, and publishes a GitHub Release (automatically marked as Pre-release for `-beta` tags).

---

## License

Licensed under the **GNU General Public License v3.0** - see [LICENSE](./LICENSE).

> *Disclaimer: Razored is an independent, unofficial open-source project licensed under GPL-3.0. Not affiliated with or endorsed by Razer Inc.*
