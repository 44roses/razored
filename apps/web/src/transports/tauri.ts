import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { findDeviceDefinitionAsync, type DiscoveredDevice, type HidTransport } from '@razored/core';
import type { Locale } from '../i18n';

export interface NativeHidDeviceInfo {
  id: string;
  vid: number;
  pid: number;
  product_name: string;
  usage_page: number;
  usage: number;
  feature_len: number;
  serial?: string | null;
  is_wireless?: boolean;
}

export interface GameProfile {
  id: string;
  name: string;
  process_name: string;
  dpi: number;
  polling_rate: number;
  enabled: boolean;
}

export interface SmartPollingSettings {
  enabled: boolean;
  desktop_hz: number;
  low_battery_hz: number;
  low_battery_threshold: number;
}

export interface AppSettings {
  schemaVersion: number;
  locale: Locale;
  start_minimized: boolean;
  minimize_to_tray_on_close: boolean;
  show_tray_battery: boolean;
  battery_poll_seconds: number;
  low_battery_notify: boolean;
  low_battery_threshold: number;
  autostart_windows: boolean;
  allow_experimental_writes: boolean;
  smart_polling: SmartPollingSettings;
  game_profiles_enabled: boolean;
  game_profiles: GameProfile[];
}

export interface DeviceBackupSnapshot {
  deviceKey: string;
  deviceName: string;
  capturedAt: string;
  dpi: { x: number; y: number } | null;
  dpiStages: { activeStage: number; stages: Array<{ x: number; y: number }> } | null;
  pollingRate: number | null;
  idleTimeSeconds: number | null;
  lowBatteryPercent: number | null;
  brightness: number | null;
}

export interface LiveBatteryEvent {
  device_id: string;
  vid: number;
  pid: number;
  product_name: string;
  battery_percent: number | null;
  charging: boolean;
  sleeping: boolean;
}

export interface LowBatteryEvent {
  device_id: string;
  vid: number;
  pid: number;
  product_name: string;
  battery_percent: number;
  threshold: number;
}

export interface ActiveGameProfileEvent {
  profile: GameProfile | null;
  process_name: string;
  applied: boolean;
}

export interface DpiChangedEvent {
  dpi: number;
}

export interface PollingChangedEvent {
  polling_rate: number;
}

export interface WindowsMouseSettings {
  acceleration_enabled: boolean;
  pointer_speed: number;
  threshold1: number;
  threshold2: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  schemaVersion: 1,
  locale: 'en',
  start_minimized: false,
  minimize_to_tray_on_close: true,
  show_tray_battery: true,
  battery_poll_seconds: 30,
  low_battery_notify: true,
  low_battery_threshold: 15,
  autostart_windows: false,
  allow_experimental_writes: false,
  smart_polling: {
    enabled: false,
    desktop_hz: 1000,
    low_battery_hz: 500,
    low_battery_threshold: 20,
  },
  game_profiles_enabled: false,
  game_profiles: [],
};

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getAppSettings(): Promise<AppSettings> {
  if (!isTauriRuntime()) return DEFAULT_APP_SETTINGS;
  return invoke<AppSettings>('get_app_settings');
}

export async function saveAppSettings(settings: AppSettings): Promise<AppSettings> {
  if (!isTauriRuntime()) return settings;
  return invoke<AppSettings>('save_app_settings', { settings });
}

export async function listRunningProcesses(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>('list_running_processes');
}

export async function getCachedLiveBattery(): Promise<LiveBatteryEvent | null> {
  if (!isTauriRuntime()) return null;
  return invoke<LiveBatteryEvent | null>('get_live_battery');
}

export async function getActiveGameProfile(): Promise<GameProfile | null> {
  if (!isTauriRuntime()) return null;
  return invoke<GameProfile | null>('get_active_game_profile');
}

export async function detectSynapseConflicts(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>('detect_synapse_conflicts');
}

export async function getWindowsBuildInfo(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>('get_windows_build_info');
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('open_external_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function getWindowsMouseSettings(): Promise<WindowsMouseSettings | null> {
  if (!isTauriRuntime()) return null;
  return invoke<WindowsMouseSettings>('get_windows_mouse_settings');
}

export async function setWindowsMouseAcceleration(
  enabled: boolean
): Promise<WindowsMouseSettings | null> {
  if (!isTauriRuntime()) return null;
  return invoke<WindowsMouseSettings>('set_windows_mouse_acceleration', { enabled });
}

export async function setWindowsMouseSpeed(speed: number): Promise<WindowsMouseSettings | null> {
  if (!isTauriRuntime()) return null;
  return invoke<WindowsMouseSettings>('set_windows_mouse_speed', { speed });
}

export async function fixWindowsMouseSettings(): Promise<WindowsMouseSettings | null> {
  if (!isTauriRuntime()) return null;
  return invoke<WindowsMouseSettings>('fix_windows_mouse_settings');
}

const LOCAL_SNAPSHOTS_KEY = 'razored-device-snapshots';

function isBackupSnapshotEmpty(snapshot: DeviceBackupSnapshot): boolean {
  return (
    snapshot.dpi === null &&
    snapshot.dpiStages === null &&
    snapshot.pollingRate === null
  );
}

export async function saveDeviceSnapshotIfMissing(
  deviceKey: string,
  snapshot: DeviceBackupSnapshot
): Promise<DeviceBackupSnapshot | null> {
  if (isTauriRuntime()) {
    return invoke<DeviceBackupSnapshot>('save_device_snapshot_if_missing', {
      deviceKey,
      snapshot,
    });
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_SNAPSHOTS_KEY);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, DeviceBackupSnapshot>;
    const existing = map[deviceKey];
    if (existing && !isBackupSnapshotEmpty(existing)) {
      return existing;
    }
    if (isBackupSnapshotEmpty(snapshot)) {
      return existing ?? null;
    }
    map[deviceKey] = snapshot;
    window.localStorage.setItem(LOCAL_SNAPSHOTS_KEY, JSON.stringify(map));
    return map[deviceKey];
  } catch {
    return snapshot;
  }
}

export async function getDeviceSnapshot(deviceKey: string): Promise<DeviceBackupSnapshot | null> {
  if (isTauriRuntime()) {
    return invoke<DeviceBackupSnapshot | null>('get_device_snapshot', { deviceKey });
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_SNAPSHOTS_KEY);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, DeviceBackupSnapshot>;
    return map[deviceKey] ?? null;
  } catch {
    return null;
  }
}

export async function subscribeTauriEvents(handlers: {
  onLiveBattery?: (ev: LiveBatteryEvent) => void;
  onLowBattery?: (ev: LowBatteryEvent) => void;
  onDevicesChanged?: (devs: NativeHidDeviceInfo[]) => void;
  onActiveGameProfile?: (ev: ActiveGameProfileEvent) => void;
  onDpiChanged?: (ev: DpiChangedEvent) => void;
  onPollingChanged?: (ev: PollingChangedEvent) => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisteners: UnlistenFn[] = [];
  if (handlers.onLiveBattery) {
    unlisteners.push(
      await listen<LiveBatteryEvent>('live-battery', (e) => handlers.onLiveBattery?.(e.payload))
    );
  }
  if (handlers.onLowBattery) {
    unlisteners.push(
      await listen<LowBatteryEvent>('low-battery', (e) => handlers.onLowBattery?.(e.payload))
    );
  }
  if (handlers.onDevicesChanged) {
    unlisteners.push(
      await listen<NativeHidDeviceInfo[]>('devices-changed', (e) =>
        handlers.onDevicesChanged?.(e.payload)
      )
    );
  }
  if (handlers.onActiveGameProfile) {
    unlisteners.push(
      await listen<ActiveGameProfileEvent>('active-game-profile', (e) =>
        handlers.onActiveGameProfile?.(e.payload)
      )
    );
  }
  if (handlers.onDpiChanged) {
    unlisteners.push(
      await listen<DpiChangedEvent>('dpi-changed', (e) => handlers.onDpiChanged?.(e.payload))
    );
  }
  if (handlers.onPollingChanged) {
    unlisteners.push(
      await listen<PollingChangedEvent>('polling-changed', (e) =>
        handlers.onPollingChanged?.(e.payload)
      )
    );
  }
  return () => {
    unlisteners.forEach((u) => u());
  };
}

export class TauriHidTransport implements HidTransport {
  public readonly mode = 'tauri' as const;

  async listDevices(): Promise<DiscoveredDevice[]> {
    const raw = await invoke<NativeHidDeviceInfo[]>('list_razer_devices');
    return Promise.all(
      raw.map(async (d) => ({
        id: d.id,
        vid: d.vid,
        pid: d.pid,
        productName:
          d.product_name || `Razer Device (0x${d.pid.toString(16).toUpperCase().padStart(4, '0')})`,
        transport: 'tauri' as const,
        definition: await findDeviceDefinitionAsync(d.vid, d.pid),
        interfaceInfo: `Native HID (0x${d.usage_page.toString(16).toUpperCase().padStart(4, '0')}:0x${d.usage.toString(16).toUpperCase().padStart(4, '0')}, ${d.feature_len}B)`,
        usagePage: d.usage_page,
        usage: d.usage,
      }))
    );
  }

  async sendReport(deviceId: string, report90: Uint8Array, delayMs: number): Promise<Uint8Array> {
    const res = await invoke<number[]>('send_razer_report', {
      deviceId,
      report: Array.from(report90),
      delayMs,
    });
    return new Uint8Array(res);
  }
}
