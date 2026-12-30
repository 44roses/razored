import { findDeviceDefinitionAsync, RAZER_VID } from '../devices';
import {
  BUTTON_FN_TYPE,
  DPI_SWITCH_MODES,
  LED_GAME_MODE,
  LOD_PRESET_ENCODE,
  POLL_RATE_1_DECODE,
  POLL_RATE_1_ENCODE,
  POLL_RATE_2_DECODE,
  POLL_RATE_2_ENCODE,
  REPORT_LENGTH,
  STATUS_SUCCESS,
} from '../protocol';
import type { DiscoveredDevice, DpiStagesConfig, HidTransport } from '../types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class MockTransport implements HidTransport {
  public readonly mode = 'mock' as const;

  private dpiX = 800;
  private dpiY = 800;
  private pollingCode = POLL_RATE_1_ENCODE[1000];
  private polling2Code = POLL_RATE_2_ENCODE[1000];
  private batteryRaw = Math.round(0.84 * 255);
  private charging = false;
  private idleSeconds = 300;
  private lowBatRaw = Math.round(0.15 * 255);
  private brightnessRaw = Math.round(0.8 * 255);
  private scrollMode = 0;
  private scrollAccel = false;
  private scrollSmartReel = false;
  private sensorState = 0;
  private lodBytes: [number, number] = [...LOD_PRESET_ENCODE.sym_1mm];
  private maxProfiles = 5;
  private activeProfile = 1;
  private gameMode = false;
  private buttonMappings = new Map<string, number[]>();
  private stages: DpiStagesConfig = {
    activeStage: 2,
    stages: [
      { x: 400, y: 400 },
      { x: 800, y: 800 },
      { x: 1600, y: 1600 },
      { x: 3200, y: 3200 },
      { x: 6400, y: 6400 },
    ],
  };

  constructor() {
    this.initDefaultButtonMappings();
  }

  private initDefaultButtonMappings(): void {
    const standardButtons = [1, 2, 3, 4, 5, 9, 10];
    for (let profile = 1; profile <= this.maxProfiles; profile++) {
      for (const btn of standardButtons) {
        this.buttonMappings.set(`${profile}:${btn}:0`, [BUTTON_FN_TYPE.MOUSE, 0x01, btn, 0, 0, 0, 0]);
        this.buttonMappings.set(`${profile}:${btn}:1`, [BUTTON_FN_TYPE.DISABLED, 0, 0, 0, 0, 0, 0]);
      }
      // Useful demo defaults on HyperShift layer
      this.buttonMappings.set(`${profile}:4:1`, [
        BUTTON_FN_TYPE.DPI_SWITCH,
        0x01,
        DPI_SWITCH_MODES.CYCLE,
        0,
        0,
        0,
        0,
      ]);
      this.buttonMappings.set(`${profile}:5:1`, [BUTTON_FN_TYPE.MEDIA, 0x02, 0x00, 0xcd, 0, 0, 0]);
      this.buttonMappings.set(`${profile}:9:1`, [BUTTON_FN_TYPE.MEDIA, 0x02, 0x00, 0xe9, 0, 0, 0]);
      this.buttonMappings.set(`${profile}:10:1`, [BUTTON_FN_TYPE.MEDIA, 0x02, 0x00, 0xea, 0, 0, 0]);
    }
  }

  private getButtonMappingBytes(profile: number, buttonId: number, hypershift: number): number[] {
    const key = `${profile}:${buttonId}:${hypershift}`;
    const existing = this.buttonMappings.get(key);
    if (existing) return existing;
    if (hypershift === 0) {
      return [BUTTON_FN_TYPE.MOUSE, 0x01, buttonId & 0xff, 0, 0, 0, 0];
    }
    return [BUTTON_FN_TYPE.DISABLED, 0, 0, 0, 0, 0, 0];
  }

  async listDevices(): Promise<DiscoveredDevice[]> {
    return [
      {
        id: 'mock:viper-v2-pro',
        vid: RAZER_VID,
        pid: 0x00a6,
        productName: 'Razer Viper V2 Pro (Demo)',
        transport: 'mock',
        definition: await findDeviceDefinitionAsync(RAZER_VID, 0x00a6),
        interfaceInfo: 'Virtual device (Demo)',
      },
    ];
  }

  async sendReport(_deviceId: string, req: Uint8Array, _delayMs: number): Promise<Uint8Array> {
    await sleep(25);
    const res = new Uint8Array(REPORT_LENGTH);
    res.set(req);
    res[0] = STATUS_SUCCESS;

    const cmdClass = req[6];
    const cmdId = req[7];

    // Firmware
    if (cmdClass === 0x00 && cmdId === 0x81) {
      res[8] = 2;
      res[9] = 1;
    }
    // Serial
    else if (cmdClass === 0x00 && cmdId === 0x82) {
      const sn = 'DEMO-VIPER-V2PRO';
      for (let i = 0; i < sn.length; i++) res[8 + i] = sn.charCodeAt(i);
    }
    // Battery
    else if (cmdClass === 0x07 && cmdId === 0x80) {
      res[9] = this.batteryRaw;
    }
    // Charging
    else if (cmdClass === 0x07 && cmdId === 0x84) {
      res[9] = this.charging ? 1 : 0;
    }
    // Get DPI
    else if (cmdClass === 0x04 && cmdId === 0x85) {
      res[9] = (this.dpiX >> 8) & 0xff;
      res[10] = this.dpiX & 0xff;
      res[11] = (this.dpiY >> 8) & 0xff;
      res[12] = this.dpiY & 0xff;
    }
    // Set DPI
    else if (cmdClass === 0x04 && cmdId === 0x05) {
      this.dpiX = (req[9] << 8) | req[10];
      this.dpiY = (req[11] << 8) | req[12];
      const idx = this.stages.activeStage - 1;
      if (this.stages.stages[idx]) {
        this.stages.stages[idx] = { x: this.dpiX, y: this.dpiY };
      }
    }
    // Get DPI Stages
    else if (cmdClass === 0x04 && cmdId === 0x86) {
      res[8] = 0x01;
      res[9] = this.stages.activeStage;
      res[10] = this.stages.stages.length;
      this.stages.stages.forEach((st, i) => {
        const base = 11 + i * 7;
        res[base] = i;
        res[base + 1] = (st.x >> 8) & 0xff;
        res[base + 2] = st.x & 0xff;
        res[base + 3] = (st.y >> 8) & 0xff;
        res[base + 4] = st.y & 0xff;
      });
    }
    // Set DPI Stages
    else if (cmdClass === 0x04 && cmdId === 0x06) {
      const active = req[9];
      const count = req[10];
      const next: { x: number; y: number }[] = [];
      for (let i = 0; i < count && i < 5; i++) {
        const base = 11 + i * 7;
        next.push({
          x: (req[base + 1] << 8) | req[base + 2],
          y: (req[base + 3] << 8) | req[base + 4],
        });
      }
      if (next.length > 0) {
        this.stages = { activeStage: active, stages: next };
        const cur = next[Math.min(active - 1, next.length - 1)];
        this.dpiX = cur.x;
        this.dpiY = cur.y;
      }
    }
    // Get Polling Rate (classic)
    else if (cmdClass === 0x00 && cmdId === 0x85) {
      res[8] = this.pollingCode;
    }
    // Set Polling Rate (classic)
    else if (cmdClass === 0x00 && cmdId === 0x05) {
      const hz = POLL_RATE_1_DECODE[req[8]];
      if (hz) {
        this.pollingCode = req[8];
        if (POLL_RATE_2_ENCODE[hz] !== undefined) {
          this.polling2Code = POLL_RATE_2_ENCODE[hz];
        }
      }
    }
    // Get Polling Rate 2 (extended): rate code lives in argument[1] (byte 9)
    else if (cmdClass === 0x00 && cmdId === 0xc0) {
      res[8] = 0x00;
      res[9] = this.polling2Code;
    }
    // Set Polling Rate 2 (extended)
    else if (cmdClass === 0x00 && cmdId === 0x40) {
      const code = req[9];
      const hz = POLL_RATE_2_DECODE[code];
      if (hz) {
        this.polling2Code = code;
        if (POLL_RATE_1_ENCODE[hz] !== undefined) {
          this.pollingCode = POLL_RATE_1_ENCODE[hz];
        }
      }
    }
    // Get Idle Time
    else if (cmdClass === 0x07 && cmdId === 0x83) {
      res[8] = (this.idleSeconds >> 8) & 0xff;
      res[9] = this.idleSeconds & 0xff;
    }
    // Set Idle Time
    else if (cmdClass === 0x07 && cmdId === 0x03) {
      this.idleSeconds = (req[8] << 8) | req[9];
    }
    // Get Low Battery
    else if (cmdClass === 0x07 && cmdId === 0x81) {
      res[8] = this.lowBatRaw;
    }
    // Set Low Battery
    else if (cmdClass === 0x07 && cmdId === 0x01) {
      this.lowBatRaw = req[8];
    }
    // Brightness get/set
    else if (cmdClass === 0x0f && cmdId === 0x84) {
      res[10] = this.brightnessRaw;
    } else if (cmdClass === 0x0f && cmdId === 0x04) {
      this.brightnessRaw = req[10];
    }
    // Scroll mode get/set
    else if (cmdClass === 0x02 && cmdId === 0x94) {
      res[9] = this.scrollMode;
    } else if (cmdClass === 0x02 && cmdId === 0x14) {
      this.scrollMode = req[9];
    } else if (cmdClass === 0x02 && cmdId === 0x96) {
      res[9] = this.scrollAccel ? 1 : 0;
    } else if (cmdClass === 0x02 && cmdId === 0x16) {
      this.scrollAccel = req[9] === 1;
    } else if (cmdClass === 0x02 && cmdId === 0x97) {
      res[9] = this.scrollSmartReel ? 1 : 0;
    } else if (cmdClass === 0x02 && cmdId === 0x17) {
      this.scrollSmartReel = req[9] === 1;
    }
    // Smart Tracking / LOD (0x0B / 0x03, 0x83, 0x0B, 0x8B)
    else if (cmdClass === 0x0b && cmdId === 0x83) {
      res[10] = this.sensorState;
    } else if (cmdClass === 0x0b && cmdId === 0x03) {
      this.sensorState = req[10];
    } else if (cmdClass === 0x0b && cmdId === 0x8b) {
      res[10] = this.lodBytes[0];
      res[11] = this.lodBytes[1];
    } else if (cmdClass === 0x0b && cmdId === 0x0b) {
      this.lodBytes = [req[10], req[11]];
    }
    // Button Mapping & HyperShift (0x02 / 0x8C, 0x0C)
    else if (cmdClass === 0x02 && cmdId === 0x8c) {
      const profile = req[8];
      const buttonId = req[9];
      const hypershift = req[10];
      const fn = this.getButtonMappingBytes(profile, buttonId, hypershift);
      for (let i = 0; i < 7; i++) {
        res[11 + i] = fn[i] ?? 0;
      }
    } else if (cmdClass === 0x02 && cmdId === 0x0c) {
      const profile = req[8];
      const buttonId = req[9];
      const hypershift = req[10];
      const fn = Array.from(req.slice(11, 18));
      this.buttonMappings.set(`${profile}:${buttonId}:${hypershift}`, fn);
    }
    // Onboard Profiles (0x05 / 0x80, 0x8A, 0x84, 0x04)
    else if (cmdClass === 0x05 && cmdId === 0x80) {
      res[8] = this.maxProfiles;
    } else if (cmdClass === 0x05 && cmdId === 0x8a) {
      res[8] = this.maxProfiles;
    } else if (cmdClass === 0x05 && cmdId === 0x84) {
      res[8] = this.activeProfile;
    } else if (cmdClass === 0x05 && cmdId === 0x04) {
      const slot = req[8];
      if (slot >= 1 && slot <= this.maxProfiles) {
        this.activeProfile = slot;
      }
    }
    // Keyboard Game Mode (0x03 / 0x80, 0x00, LED = 0x08)
    else if (cmdClass === 0x03 && cmdId === 0x80 && req[9] === LED_GAME_MODE) {
      res[10] = this.gameMode ? 0x01 : 0x00;
    } else if (cmdClass === 0x03 && cmdId === 0x00 && req[9] === LED_GAME_MODE) {
      this.gameMode = req[10] === 0x01;
    }

    return res;
  }
}
