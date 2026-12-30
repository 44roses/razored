export type ConnectionMode = 'tauri' | 'mock';

export type DeviceCategory = 'mouse' | 'keyboard' | 'headset' | 'accessory';

export type DeviceFeature =
  | 'dpi'
  | 'dpiStages'
  | 'pollingRate'
  | 'pollingRate2'
  | 'battery'
  | 'idleTime'
  | 'lowBatteryThreshold'
  | 'lighting'
  | 'scrollMode'
  | 'dongleLed'
  | 'lod'
  | 'buttons'
  | 'profiles'
  | 'gameMode'
  | 'actuation'
  | 'rapidTrigger'
  | 'audio';

export type FeatureSafety = 'verified' | 'experimental' | 'readonly';
export type StorageMode = 'varstore' | 'nostore';

export interface DeviceDefinition {
  vid: number;
  pid: number;
  name: string;
  model: string;
  category: DeviceCategory;
  wireless: boolean;
  transactionId: number;
  responseDelayMs: number;
  maxDpi: number;
  minDpi: number;
  dpiStep: number;
  pollingRates: number[];
  features: DeviceFeature[];
  featureSafety?: Partial<Record<DeviceFeature, FeatureSafety>>;
  isKnown?: boolean;
}

export interface DiscoveredDevice {
  id: string;
  vid: number;
  pid: number;
  productName: string;
  transport: ConnectionMode;
  definition: DeviceDefinition | null;
  interfaceInfo?: string;
  usagePage?: number;
  usage?: number;
}

export interface DpiXY {
  x: number;
  y: number;
}

export interface DpiStagesConfig {
  activeStage: number; // 1-based index (1..stages.length)
  stages: DpiXY[];
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type LightingEffect =
  | 'none'
  | 'static'
  | 'spectrum'
  | 'breathing_single'
  | 'breathing_dual'
  | 'breathing_random'
  | 'wave'
  | 'reactive'
  | 'starlight_random';

export type LedZoneId = 0x00 | 0x01 | 0x04 | 0x05;

export interface LightingConfig {
  effect: LightingEffect;
  zone: LedZoneId;
  color1: RgbColor;
  color2: RgbColor;
  direction?: 1 | 2;
  speed?: 1 | 2 | 3 | 4;
}

export interface ScrollConfig {
  mode: 'tactile' | 'freespin';
  acceleration: boolean;
  smartReel: boolean;
}

export type LodPreset =
  | 'sym_1mm'
  | 'sym_2mm'
  | 'sym_3mm'
  | 'asym_1_2mm'
  | 'asym_1_3mm'
  | 'asym_2_3mm';

export type StandardMouseButtonId = 1 | 2 | 3 | 4 | 5 | 9 | 10;

export interface MouseButtonInfo {
  id: StandardMouseButtonId;
  name: string;
  shortName: string;
}

export type ButtonAction =
  | { type: 'disabled' }
  | { type: 'mouse'; buttonId: number }
  | { type: 'keyboard'; modifierMask: number; hidKeycode: number }
  | { type: 'dpi_switch'; mode: number }
  | { type: 'profile_switch'; mode: number }
  | { type: 'media'; usageHi: number; usageLo: number }
  | { type: 'double_click'; buttonId: number }
  | { type: 'hypershift' }
  | { type: 'raw'; bytes: number[] };

export interface HidKeyOption {
  code: number;
  label: string;
  category: 'letter' | 'number' | 'function' | 'navigation' | 'editing' | 'punctuation' | 'numpad';
}

export interface MediaUsageOption {
  usageHi: number;
  usageLo: number;
  label: string;
}

export interface DeviceSnapshot {
  firmware: string | null;
  serial: string | null;
  batteryPercent: number | null;
  charging: boolean | null;
  dpi: DpiXY | null;
  dpiStages: DpiStagesConfig | null;
  pollingRate: number | null;
  idleTimeSeconds: number | null;
  lowBatteryPercent: number | null;
  brightness: number | null;
  scroll: ScrollConfig | null;
  lod: LodPreset | null;
  activeProfile: number | null;
  maxProfiles: number | null;
  gameMode: boolean | null;
}

export interface PacketLogEntry {
  timestamp: string;
  label: string;
  txHex: string;
  rxHex?: string;
  status?: number;
  error?: string;
}

export interface HidTransport {
  readonly mode: ConnectionMode;
  listDevices(): Promise<DiscoveredDevice[]>;
  sendReport(deviceId: string, report90: Uint8Array, delayMs: number): Promise<Uint8Array>;
}
