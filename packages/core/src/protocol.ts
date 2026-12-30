import type {
  ButtonAction,
  DpiStagesConfig,
  DpiXY,
  HidKeyOption,
  LightingConfig,
  LodPreset,
  MediaUsageOption,
  MouseButtonInfo,
  ScrollConfig,
} from './types';

export const REPORT_LENGTH = 90;

export const STATUS_NEW = 0x00;
export const STATUS_BUSY = 0x01;
export const STATUS_SUCCESS = 0x02;
export const STATUS_FAIL = 0x03;
export const STATUS_TIMEOUT = 0x04;
export const STATUS_UNSUPPORTED = 0x05;

export const NOSTORE = 0x00;
export const VARSTORE = 0x01;

export const LED_GAME_MODE = 0x08;

export const POLL_RATE_1_DECODE: Record<number, number> = {
  0x01: 1000,
  0x02: 500,
  0x04: 250,
  0x08: 125,
};
export const POLL_RATE_1_ENCODE: Record<number, number> = {
  1000: 0x01,
  500: 0x02,
  250: 0x04,
  125: 0x08,
};

export const POLL_RATE_2_DECODE: Record<number, number> = {
  0x01: 8000,
  0x02: 4000,
  0x04: 2000,
  0x08: 1000,
  0x10: 500,
  0x20: 250,
  0x40: 125,
};
export const POLL_RATE_2_ENCODE: Record<number, number> = {
  8000: 0x01,
  4000: 0x02,
  2000: 0x04,
  1000: 0x08,
  500: 0x10,
  250: 0x20,
  125: 0x40,
};

export const LOD_PRESET_ENCODE: Record<LodPreset, [number, number]> = {
  sym_1mm: [0x01, 0x00],
  sym_2mm: [0x01, 0x01],
  sym_3mm: [0x01, 0x02],
  asym_1_2mm: [0x02, 0x00],
  asym_1_3mm: [0x02, 0x01],
  asym_2_3mm: [0x02, 0x02],
};

export const LOD_PRESET_DECODE: Record<number, LodPreset> = {
  0x0100: 'sym_1mm',
  0x0101: 'sym_2mm',
  0x0102: 'sym_3mm',
  0x0200: 'asym_1_2mm',
  0x0201: 'asym_1_3mm',
  0x0202: 'asym_2_3mm',
};

export const STANDARD_MOUSE_BUTTONS: readonly MouseButtonInfo[] = [
  { id: 1, name: 'Left Click', shortName: 'LMB' },
  { id: 2, name: 'Right Click', shortName: 'RMB' },
  { id: 3, name: 'Middle Click', shortName: 'MMB' },
  { id: 4, name: 'Back (Side 1)', shortName: 'Back' },
  { id: 5, name: 'Forward (Side 2)', shortName: 'Forward' },
  { id: 9, name: 'Scroll Up', shortName: 'Scroll Up' },
  { id: 10, name: 'Scroll Down', shortName: 'Scroll Down' },
] as const;

export const HID_MODIFIERS = {
  NONE: 0x00,
  LCTRL: 0x01,
  LSHIFT: 0x02,
  LALT: 0x04,
  LGUI: 0x08,
  RCTRL: 0x10,
  RSHIFT: 0x20,
  RALT: 0x40,
  RGUI: 0x80,
} as const;

export const DPI_SWITCH_MODES = {
  UP: 1,
  DOWN: 2,
  CYCLE: 6,
  CYCLE_DOWN: 7,
} as const;

export const PROFILE_SWITCH_MODES = {
  UP: 1,
  DOWN: 2,
  CYCLE: 3,
} as const;

export const BUTTON_FN_TYPE = {
  DISABLED: 0x00,
  MOUSE: 0x01,
  KEYBOARD: 0x02,
  DPI_SWITCH: 0x06,
  PROFILE_SWITCH: 0x07,
  MEDIA: 0x0a,
  DOUBLE_CLICK: 0x0b,
  HYPERSHIFT: 0x0c,
} as const;

export const COMMON_HID_KEYS: readonly HidKeyOption[] = [
  // Letters A-Z (0x04..0x1D)
  { code: 0x04, label: 'A', category: 'letter' },
  { code: 0x05, label: 'B', category: 'letter' },
  { code: 0x06, label: 'C', category: 'letter' },
  { code: 0x07, label: 'D', category: 'letter' },
  { code: 0x08, label: 'E', category: 'letter' },
  { code: 0x09, label: 'F', category: 'letter' },
  { code: 0x0a, label: 'G', category: 'letter' },
  { code: 0x0b, label: 'H', category: 'letter' },
  { code: 0x0c, label: 'I', category: 'letter' },
  { code: 0x0d, label: 'J', category: 'letter' },
  { code: 0x0e, label: 'K', category: 'letter' },
  { code: 0x0f, label: 'L', category: 'letter' },
  { code: 0x10, label: 'M', category: 'letter' },
  { code: 0x11, label: 'N', category: 'letter' },
  { code: 0x12, label: 'O', category: 'letter' },
  { code: 0x13, label: 'P', category: 'letter' },
  { code: 0x14, label: 'Q', category: 'letter' },
  { code: 0x15, label: 'R', category: 'letter' },
  { code: 0x16, label: 'S', category: 'letter' },
  { code: 0x17, label: 'T', category: 'letter' },
  { code: 0x18, label: 'U', category: 'letter' },
  { code: 0x19, label: 'V', category: 'letter' },
  { code: 0x1a, label: 'W', category: 'letter' },
  { code: 0x1b, label: 'X', category: 'letter' },
  { code: 0x1c, label: 'Y', category: 'letter' },
  { code: 0x1d, label: 'Z', category: 'letter' },
  // Numbers 1-9, 0 (0x1E..0x27)
  { code: 0x1e, label: '1', category: 'number' },
  { code: 0x1f, label: '2', category: 'number' },
  { code: 0x20, label: '3', category: 'number' },
  { code: 0x21, label: '4', category: 'number' },
  { code: 0x22, label: '5', category: 'number' },
  { code: 0x23, label: '6', category: 'number' },
  { code: 0x24, label: '7', category: 'number' },
  { code: 0x25, label: '8', category: 'number' },
  { code: 0x26, label: '9', category: 'number' },
  { code: 0x27, label: '0', category: 'number' },
  // Editing & Control
  { code: 0x28, label: 'Enter', category: 'editing' },
  { code: 0x29, label: 'Escape', category: 'editing' },
  { code: 0x2a, label: 'Backspace', category: 'editing' },
  { code: 0x2b, label: 'Tab', category: 'editing' },
  { code: 0x2c, label: 'Space', category: 'editing' },
  { code: 0x39, label: 'Caps Lock', category: 'editing' },
  // Punctuation
  { code: 0x2d, label: '-', category: 'punctuation' },
  { code: 0x2e, label: '=', category: 'punctuation' },
  { code: 0x2f, label: '[', category: 'punctuation' },
  { code: 0x30, label: ']', category: 'punctuation' },
  { code: 0x31, label: '\\', category: 'punctuation' },
  { code: 0x33, label: ';', category: 'punctuation' },
  { code: 0x34, label: "'", category: 'punctuation' },
  { code: 0x35, label: '`', category: 'punctuation' },
  { code: 0x36, label: ',', category: 'punctuation' },
  { code: 0x37, label: '.', category: 'punctuation' },
  { code: 0x38, label: '/', category: 'punctuation' },
  // Function keys F1-F12 (0x3A..0x45)
  { code: 0x3a, label: 'F1', category: 'function' },
  { code: 0x3b, label: 'F2', category: 'function' },
  { code: 0x3c, label: 'F3', category: 'function' },
  { code: 0x3d, label: 'F4', category: 'function' },
  { code: 0x3e, label: 'F5', category: 'function' },
  { code: 0x3f, label: 'F6', category: 'function' },
  { code: 0x40, label: 'F7', category: 'function' },
  { code: 0x41, label: 'F8', category: 'function' },
  { code: 0x42, label: 'F9', category: 'function' },
  { code: 0x43, label: 'F10', category: 'function' },
  { code: 0x44, label: 'F11', category: 'function' },
  { code: 0x45, label: 'F12', category: 'function' },
  // Navigation
  { code: 0x46, label: 'Print Screen', category: 'navigation' },
  { code: 0x48, label: 'Pause', category: 'navigation' },
  { code: 0x49, label: 'Insert', category: 'navigation' },
  { code: 0x4a, label: 'Home', category: 'navigation' },
  { code: 0x4b, label: 'Page Up', category: 'navigation' },
  { code: 0x4c, label: 'Delete', category: 'navigation' },
  { code: 0x4d, label: 'End', category: 'navigation' },
  { code: 0x4e, label: 'Page Down', category: 'navigation' },
  { code: 0x4f, label: 'Right Arrow', category: 'navigation' },
  { code: 0x50, label: 'Left Arrow', category: 'navigation' },
  { code: 0x51, label: 'Down Arrow', category: 'navigation' },
  { code: 0x52, label: 'Up Arrow', category: 'navigation' },
  // Numpad
  { code: 0x59, label: 'Numpad 1', category: 'numpad' },
  { code: 0x5a, label: 'Numpad 2', category: 'numpad' },
  { code: 0x5b, label: 'Numpad 3', category: 'numpad' },
  { code: 0x5c, label: 'Numpad 4', category: 'numpad' },
  { code: 0x5d, label: 'Numpad 5', category: 'numpad' },
  { code: 0x5e, label: 'Numpad 6', category: 'numpad' },
  { code: 0x5f, label: 'Numpad 7', category: 'numpad' },
  { code: 0x60, label: 'Numpad 8', category: 'numpad' },
  { code: 0x61, label: 'Numpad 9', category: 'numpad' },
  { code: 0x62, label: 'Numpad 0', category: 'numpad' },
  { code: 0x58, label: 'Numpad Enter', category: 'numpad' },
] as const;

export const COMMON_MEDIA_USAGES: readonly MediaUsageOption[] = [
  { usageHi: 0x00, usageLo: 0xcd, label: 'Play / Pause' },
  { usageHi: 0x00, usageLo: 0xb5, label: 'Next Track' },
  { usageHi: 0x00, usageLo: 0xb6, label: 'Previous Track' },
  { usageHi: 0x00, usageLo: 0xb7, label: 'Stop' },
  { usageHi: 0x00, usageLo: 0xe2, label: 'Mute' },
  { usageHi: 0x00, usageLo: 0xe9, label: 'Volume Up' },
  { usageHi: 0x00, usageLo: 0xea, label: 'Volume Down' },
  { usageHi: 0x02, usageLo: 0x23, label: 'Browser Home' },
  { usageHi: 0x02, usageLo: 0x24, label: 'Browser Back' },
  { usageHi: 0x02, usageLo: 0x25, label: 'Browser Forward' },
  { usageHi: 0x01, usageLo: 0x92, label: 'Calculator' },
  { usageHi: 0x01, usageLo: 0x8a, label: 'Mail' },
  { usageHi: 0x01, usageLo: 0x83, label: 'Media Player' },
  { usageHi: 0x00, usageLo: 0x6f, label: 'Brightness Up' },
  { usageHi: 0x00, usageLo: 0x70, label: 'Brightness Down' },
] as const;

export function buildRazerReport(
  transactionId: number,
  commandClass: number,
  commandId: number,
  dataSize: number,
  args: number[] = []
): Uint8Array {
  const buf = new Uint8Array(REPORT_LENGTH);
  buf[0] = STATUS_NEW;
  buf[1] = transactionId & 0xff;
  buf[2] = 0x00;
  buf[3] = 0x00;
  buf[4] = 0x00;
  buf[5] = dataSize & 0xff;
  buf[6] = commandClass & 0xff;
  buf[7] = commandId & 0xff;
  for (let i = 0; i < args.length && i < 80; i++) {
    buf[8 + i] = args[i] & 0xff;
  }
  let crc = 0;
  for (let i = 2; i < 88; i++) {
    crc ^= buf[i];
  }
  buf[88] = crc;
  buf[89] = 0x00;
  return buf;
}

export function normalizeResponse(raw: Uint8Array): Uint8Array {
  if (raw.length === 91 && raw[0] === 0x00) {
    return raw.slice(1);
  }
  return raw;
}

export function toHex(bytes: Uint8Array, limit = 20): string {
  const slice = bytes.slice(0, limit);
  const str = Array.from(slice)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
  return bytes.length > limit ? `${str} …` : str;
}

export function parseFirmware(res: Uint8Array): string | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return `v${res[8]}.${String(res[9]).padStart(2, '0')}`;
}

export function parseSerial(res: Uint8Array): string | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  let out = '';
  for (let i = 8; i < 30 && res[i] !== 0; i++) {
    out += String.fromCharCode(res[i]);
  }
  return out || null;
}

export function parseBattery(res: Uint8Array): number | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return Math.min(100, Math.max(0, Math.round((res[9] / 255) * 100)));
}

export function parseCharging(res: Uint8Array): boolean | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return res[9] === 0x01;
}

export function parseDpiXY(res: Uint8Array): DpiXY | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  const x = (res[9] << 8) | res[10];
  const y = (res[11] << 8) | res[12];
  if (x === 0 && y === 0) return null;
  return { x, y };
}

export function parseDpiStages(res: Uint8Array): DpiStagesConfig | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  const activeStage = res[9];
  const count = res[10];
  if (count < 1 || count > 5) return null;
  const stages: DpiXY[] = [];
  for (let i = 0; i < count; i++) {
    const base = 11 + i * 7;
    const x = (res[base + 1] << 8) | res[base + 2];
    const y = (res[base + 3] << 8) | res[base + 4];
    stages.push({ x, y });
  }
  return {
    activeStage: Math.min(Math.max(1, activeStage), count),
    stages,
  };
}

export function encodeDpiStagesArgs(config: DpiStagesConfig): number[] {
  const count = Math.min(Math.max(1, config.stages.length), 5);
  const active = Math.min(Math.max(1, config.activeStage), count);
  const args = new Array<number>(38).fill(0);
  args[0] = VARSTORE;
  args[1] = active;
  args[2] = count;
  for (let i = 0; i < count; i++) {
    const base = 3 + i * 7;
    const { x, y } = config.stages[i];
    args[base] = i;
    args[base + 1] = (x >> 8) & 0xff;
    args[base + 2] = x & 0xff;
    args[base + 3] = (y >> 8) & 0xff;
    args[base + 4] = y & 0xff;
    args[base + 5] = 0x00;
    args[base + 6] = 0x00;
  }
  return args;
}

export function parseIdleTime(res: Uint8Array): number | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return (res[8] << 8) | res[9];
}

export function parseLowBattery(res: Uint8Array): number | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return Math.min(100, Math.max(0, Math.round((res[8] / 255) * 100)));
}

export function parseBrightness(res: Uint8Array): number | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return Math.min(100, Math.max(0, Math.round((res[10] / 255) * 100)));
}

export function buildExtendedMatrixLightingArgs(cfg: LightingConfig): { dataSize: number; args: number[] } {
  const { effect, zone, color1, color2, direction = 1, speed = 2 } = cfg;
  switch (effect) {
    case 'none':
      return { dataSize: 0x06, args: [VARSTORE, zone, 0x00, 0x00, 0x00, 0x00] };
    case 'static':
      return {
        dataSize: 0x09,
        args: [VARSTORE, zone, 0x01, 0x00, 0x00, 0x01, color1.r, color1.g, color1.b],
      };
    case 'breathing_random':
      return { dataSize: 0x06, args: [VARSTORE, zone, 0x02, 0x00, 0x00, 0x00] };
    case 'breathing_single':
      return {
        dataSize: 0x09,
        args: [VARSTORE, zone, 0x02, 0x01, 0x00, 0x01, color1.r, color1.g, color1.b],
      };
    case 'breathing_dual':
      return {
        dataSize: 0x0c,
        args: [
          VARSTORE,
          zone,
          0x02,
          0x02,
          0x00,
          0x02,
          color1.r,
          color1.g,
          color1.b,
          color2.r,
          color2.g,
          color2.b,
        ],
      };
    case 'spectrum':
      return { dataSize: 0x06, args: [VARSTORE, zone, 0x03, 0x00, 0x00, 0x00] };
    case 'wave':
      return { dataSize: 0x06, args: [VARSTORE, zone, 0x04, direction, 0x28, 0x00] };
    case 'reactive':
      return {
        dataSize: 0x09,
        args: [VARSTORE, zone, 0x05, 0x00, speed, 0x01, color1.r, color1.g, color1.b],
      };
    case 'starlight_random':
      return { dataSize: 0x06, args: [VARSTORE, zone, 0x07, 0x00, Math.min(3, speed), 0x00] };
  }
}

export function parseScrollMode(res: Uint8Array): ScrollConfig['mode'] | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return res[9] === 0x01 ? 'freespin' : 'tactile';
}

export function parseScrollBool(res: Uint8Array): boolean | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return res[9] === 0x01;
}

export function encodeLodPreset(preset: LodPreset): [number, number] {
  return LOD_PRESET_ENCODE[preset];
}

export function parseLod(res: Uint8Array): LodPreset | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  const code = ((res[10] & 0xff) << 8) | (res[11] & 0xff);
  return LOD_PRESET_DECODE[code] ?? null;
}

export function encodeButtonAction(action: ButtonAction): number[] {
  switch (action.type) {
    case 'disabled':
      return [BUTTON_FN_TYPE.DISABLED, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    case 'mouse':
      return [BUTTON_FN_TYPE.MOUSE, 0x01, action.buttonId & 0xff, 0x00, 0x00, 0x00, 0x00];
    case 'keyboard':
      return [
        BUTTON_FN_TYPE.KEYBOARD,
        0x02,
        action.modifierMask & 0xff,
        action.hidKeycode & 0xff,
        0x00,
        0x00,
        0x00,
      ];
    case 'dpi_switch':
      return [BUTTON_FN_TYPE.DPI_SWITCH, 0x01, action.mode & 0xff, 0x00, 0x00, 0x00, 0x00];
    case 'profile_switch':
      return [BUTTON_FN_TYPE.PROFILE_SWITCH, 0x01, action.mode & 0xff, 0x00, 0x00, 0x00, 0x00];
    case 'media':
      return [
        BUTTON_FN_TYPE.MEDIA,
        0x02,
        action.usageHi & 0xff,
        action.usageLo & 0xff,
        0x00,
        0x00,
        0x00,
      ];
    case 'double_click':
      return [BUTTON_FN_TYPE.DOUBLE_CLICK, 0x01, action.buttonId & 0xff, 0x00, 0x00, 0x00, 0x00];
    case 'hypershift':
      return [BUTTON_FN_TYPE.HYPERSHIFT, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    case 'raw': {
      const out = new Array<number>(7).fill(0);
      for (let i = 0; i < 7 && i < action.bytes.length; i++) {
        out[i] = action.bytes[i] & 0xff;
      }
      return out;
    }
  }
}

export function decodeButtonAction(bytes: Uint8Array | number[]): ButtonAction {
  const b = Array.from({ length: 7 }, (_, i) => (bytes[i] ?? 0) & 0xff);
  const [fnType, _len, d0, d1] = b;
  switch (fnType) {
    case BUTTON_FN_TYPE.DISABLED:
      return { type: 'disabled' };
    case BUTTON_FN_TYPE.MOUSE:
      return { type: 'mouse', buttonId: d0 };
    case BUTTON_FN_TYPE.KEYBOARD:
      return { type: 'keyboard', modifierMask: d0, hidKeycode: d1 };
    case BUTTON_FN_TYPE.DPI_SWITCH:
      return { type: 'dpi_switch', mode: d0 };
    case BUTTON_FN_TYPE.PROFILE_SWITCH:
      return { type: 'profile_switch', mode: d0 };
    case BUTTON_FN_TYPE.MEDIA:
      return { type: 'media', usageHi: d0, usageLo: d1 };
    case BUTTON_FN_TYPE.DOUBLE_CLICK:
      return { type: 'double_click', buttonId: d0 };
    case BUTTON_FN_TYPE.HYPERSHIFT:
      return { type: 'hypershift' };
    default:
      return { type: 'raw', bytes: b };
  }
}

export function parseButtonMapping(res: Uint8Array): ButtonAction | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return decodeButtonAction(res.slice(11, 18));
}

export function parseProfileByte(res: Uint8Array): number | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return res[8] & 0xff;
}

export function parseGameMode(res: Uint8Array): boolean | null {
  if (res[0] !== STATUS_SUCCESS) return null;
  return res[10] === 0x01;
}
