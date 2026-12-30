import type { DeviceCategory, DeviceDefinition, DeviceFeature, FeatureSafety } from './types';

export const RAZER_VID = 0x1532;

const LIVE_VERIFIED_PIDS = new Set<number>([0x00a5, 0x00a6]); // Razer Viper V2 Pro (Wired + Wireless)

export function isLiveVerifiedDevice(vid: number, pid: number): boolean {
  return vid === RAZER_VID && LIVE_VERIFIED_PIDS.has(pid);
}

export const DPI_STAGE_COLORS = [
  { name: 'Red', hex: '#ef4444' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Cyan', hex: '#06b6d4' },
  { name: 'Yellow', hex: '#eab308' },
] as const;

let cachedRegistry: DeviceDefinition[] | null = null;
let registryLoadPromise: Promise<DeviceDefinition[]> | null = null;

/**
 * Lazily loads the shared 291-device JSON registry into its own Vite chunk.
 * Keeps the main application bundle small while sharing one source of truth with Rust.
 */
export async function loadDeviceRegistry(): Promise<DeviceDefinition[]> {
  if (cachedRegistry) return cachedRegistry;
  if (!registryLoadPromise) {
    registryLoadPromise = import('../data/devices.json').then((mod) => {
      const list = (mod.default ?? mod) as DeviceDefinition[];
      cachedRegistry = list.map((d) => ({ ...d, isKnown: true }));
      return cachedRegistry;
    });
  }
  return registryLoadPromise;
}

export function getCachedDeviceRegistry(): DeviceDefinition[] {
  return cachedRegistry ?? [];
}

export function findDeviceDefinition(vid: number, pid: number): DeviceDefinition | null {
  if (!cachedRegistry) return null;
  return cachedRegistry.find((d) => d.vid === vid && d.pid === pid) ?? null;
}

export async function findDeviceDefinitionAsync(
  vid: number,
  pid: number
): Promise<DeviceDefinition | null> {
  const list = await loadDeviceRegistry();
  return list.find((d) => d.vid === vid && d.pid === pid) ?? null;
}

export function getFeatureSafety(
  def: DeviceDefinition,
  feature: DeviceFeature
): FeatureSafety {
  const explicit = def.featureSafety?.[feature];
  if (explicit === 'readonly') {
    return 'readonly';
  }
  // Keyboards, headsets, and accessories (docks, mats, base stations) require opt-in before any write
  if (
    def.category === 'keyboard' ||
    def.category === 'headset' ||
    def.category === 'accessory'
  ) {
    return 'experimental';
  }
  if (explicit) {
    return explicit;
  }
  if (def.isKnown === false) {
    return 'experimental';
  }
  if (
    feature === 'dpi' ||
    feature === 'dpiStages' ||
    feature === 'pollingRate' ||
    feature === 'battery' ||
    feature === 'idleTime' ||
    feature === 'lowBatteryThreshold' ||
    feature === 'lighting' ||
    feature === 'profiles'
  ) {
    return 'verified';
  }
  return 'experimental';
}

export function isFeatureExperimental(def: DeviceDefinition, feature: DeviceFeature): boolean {
  return getFeatureSafety(def, feature) !== 'verified';
}

export function inferFallbackCategory(hidCaps?: {
  usagePage?: number;
  usage?: number;
}): DeviceCategory {
  if (hidCaps?.usagePage === 0x01 && hidCaps?.usage === 0x02) {
    return 'mouse';
  }
  if (hidCaps?.usagePage === 0x01 && hidCaps?.usage === 0x06) {
    return 'keyboard';
  }
  return 'accessory';
}

export function fallbackDefinition(
  vid: number,
  pid: number,
  name: string,
  hidCaps?: { usagePage?: number; usage?: number }
): DeviceDefinition {
  const category = inferFallbackCategory(hidCaps);
  const features: DeviceFeature[] =
    category === 'mouse'
      ? ['dpi', 'dpiStages', 'pollingRate', 'battery', 'lighting', 'lod', 'buttons', 'profiles']
      : category === 'keyboard'
        ? ['lighting', 'gameMode']
        : ['lighting'];
  const featureSafety: Partial<Record<DeviceFeature, FeatureSafety>> = {};
  for (const f of features) {
    featureSafety[f] = 'experimental';
  }
  return {
    vid,
    pid,
    name: name || `Razer Device (0x${pid.toString(16).toUpperCase().padStart(4, '0')})`,
    model: name || 'Generic Razer Device',
    category,
    wireless: false,
    transactionId: 0x1f,
    responseDelayMs: 55,
    minDpi: category === 'mouse' ? 100 : 0,
    maxDpi: category === 'mouse' ? 30000 : 0,
    dpiStep: category === 'mouse' ? 50 : 0,
    pollingRates: category === 'mouse' ? [125, 500, 1000] : [],
    features,
    featureSafety,
    isKnown: false,
  };
}
