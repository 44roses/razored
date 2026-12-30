import {
  buildExtendedMatrixLightingArgs,
  buildRazerReport,
  encodeButtonAction,
  encodeDpiStagesArgs,
  encodeLodPreset,
  LED_GAME_MODE,
  normalizeResponse,
  NOSTORE,
  parseBattery,
  parseBrightness,
  parseButtonMapping,
  parseCharging,
  parseDpiStages,
  parseDpiXY,
  parseFirmware,
  parseGameMode,
  parseIdleTime,
  parseLod,
  parseLowBattery,
  parseProfileByte,
  parseScrollBool,
  parseScrollMode,
  parseSerial,
  POLL_RATE_1_DECODE,
  POLL_RATE_1_ENCODE,
  POLL_RATE_2_DECODE,
  POLL_RATE_2_ENCODE,
  STATUS_SUCCESS,
  toHex,
  VARSTORE,
} from './protocol';
import { fallbackDefinition, getFeatureSafety } from './devices';
import type {
  ButtonAction,
  DeviceDefinition,
  DeviceFeature,
  DeviceSnapshot,
  DiscoveredDevice,
  DpiStagesConfig,
  DpiXY,
  HidTransport,
  LedZoneId,
  LightingConfig,
  LodPreset,
  PacketLogEntry,
  ScrollConfig,
  StorageMode,
} from './types';

export class RazerDeviceClient {
  public readonly device: DiscoveredDevice;
  public readonly definition: DeviceDefinition;
  private readonly transport: HidTransport;
  private readonly onLog?: (entry: PacketLogEntry) => void;
  private allowExperimentalWrites: boolean;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    transport: HidTransport,
    device: DiscoveredDevice,
    onLog?: (entry: PacketLogEntry) => void,
    options?: { allowExperimentalWrites?: boolean }
  ) {
    this.transport = transport;
    this.device = device;
    this.definition =
      device.definition ??
      fallbackDefinition(device.vid, device.pid, device.productName, {
        usagePage: device.usagePage,
        usage: device.usage,
      });
    this.onLog = onLog;
    this.allowExperimentalWrites = options?.allowExperimentalWrites ?? false;
  }

  public setAllowExperimentalWrites(enabled: boolean): void {
    this.allowExperimentalWrites = enabled;
  }

  private assertWritable(feature: DeviceFeature): void {
    // Virtual Demo device is always safe to write
    if (this.transport.mode === 'mock') return;
    const safety = getFeatureSafety(this.definition, feature);
    if (safety === 'readonly') {
      throw new Error(`Feature "${feature}" is marked read-only for ${this.definition.name}.`);
    }
    if (safety === 'experimental' && !this.allowExperimentalWrites) {
      throw new Error(
        `Feature "${feature}" is experimental on ${this.definition.name}. Enable "Experimental hardware writes" in Settings to opt in.`
      );
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  public sendCommand(
    label: string,
    commandClass: number,
    commandId: number,
    dataSize: number,
    args: number[] = []
  ): Promise<Uint8Array> {
    return this.enqueue(async () => {
      const req = buildRazerReport(
        this.definition.transactionId,
        commandClass,
        commandId,
        dataSize,
        args
      );
      const timestamp = new Date().toLocaleTimeString('ru-RU', { hour12: false });
      try {
        const rawRes = await this.transport.sendReport(
          this.device.id,
          req,
          this.definition.responseDelayMs
        );
        const res = normalizeResponse(rawRes);
        this.onLog?.({
          timestamp,
          label,
          txHex: toHex(req, 16),
          rxHex: toHex(res, 20),
          status: res[0],
        });
        return res;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.onLog?.({
          timestamp,
          label,
          txHex: toHex(req, 16),
          error: message,
        });
        throw err;
      }
    });
  }

  async getFirmware(): Promise<string | null> {
    const res = await this.sendCommand('GET_FIRMWARE', 0x00, 0x81, 0x02);
    return parseFirmware(res);
  }

  async getSerial(): Promise<string | null> {
    const res = await this.sendCommand('GET_SERIAL', 0x00, 0x82, 0x16);
    return parseSerial(res);
  }

  async getBattery(): Promise<{ percent: number | null; charging: boolean | null }> {
    const [batRes, chgRes] = await Promise.all([
      this.sendCommand('GET_BATTERY', 0x07, 0x80, 0x02),
      this.sendCommand('GET_CHARGING', 0x07, 0x84, 0x02),
    ]);
    return {
      percent: parseBattery(batRes),
      charging: parseCharging(chgRes),
    };
  }

  async getDpi(): Promise<DpiXY | null> {
    let res = await this.sendCommand('GET_DPI_XY', 0x04, 0x85, 0x07, [VARSTORE]);
    if (res[0] !== STATUS_SUCCESS) {
      res = await this.sendCommand('GET_DPI_XY(NOSTORE)', 0x04, 0x85, 0x07, [NOSTORE]);
    }
    return parseDpiXY(res);
  }

  async setDpi(x: number, y: number = x, store: StorageMode = 'varstore'): Promise<boolean> {
    this.assertWritable('dpi');
    const clampedX = Math.min(this.definition.maxDpi, Math.max(this.definition.minDpi, Math.round(x)));
    const clampedY = Math.min(this.definition.maxDpi, Math.max(this.definition.minDpi, Math.round(y)));
    const storeByte = store === 'varstore' ? VARSTORE : NOSTORE;
    const res = await this.sendCommand(`SET_DPI(${clampedX}x${clampedY},${store})`, 0x04, 0x05, 0x07, [
      storeByte,
      (clampedX >> 8) & 0xff,
      clampedX & 0xff,
      (clampedY >> 8) & 0xff,
      clampedY & 0xff,
      0x00,
      0x00,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  async getDpiStages(): Promise<DpiStagesConfig | null> {
    const res = await this.sendCommand('GET_DPI_STAGES', 0x04, 0x86, 0x26, [VARSTORE]);
    return parseDpiStages(res);
  }

  async setDpiStages(config: DpiStagesConfig): Promise<boolean> {
    this.assertWritable('dpiStages');
    const clampedConfig: DpiStagesConfig = {
      activeStage: config.activeStage,
      stages: config.stages.map((st) => ({
        x: Math.min(this.definition.maxDpi, Math.max(this.definition.minDpi, Math.round(st.x))),
        y: Math.min(this.definition.maxDpi, Math.max(this.definition.minDpi, Math.round(st.y))),
      })),
    };
    const args = encodeDpiStagesArgs(clampedConfig);
    const res = await this.sendCommand(
      `SET_DPI_STAGES(active=${clampedConfig.activeStage},count=${clampedConfig.stages.length})`,
      0x04,
      0x06,
      0x26,
      args
    );
    return res[0] === STATUS_SUCCESS;
  }

  async getPollingRate(): Promise<number | null> {
    if (this.definition.features.includes('pollingRate2')) {
      const r2 = await this.sendCommand('GET_POLLING_RATE2', 0x00, 0xc0, 0x01);
      if (r2[0] === STATUS_SUCCESS) {
        // Extended 8KHz GET_POLLING_RATE2 returns the rate code in argument[1] (byte 9);
        // byte 8 can echo 0x01 (VARSTORE) which must not be mis-decoded as 8000 Hz.
        const hz = POLL_RATE_2_DECODE[r2[9]];
        if (hz) return hz;
      }
    }
    const r1 = await this.sendCommand('GET_POLLING_RATE', 0x00, 0x85, 0x01);
    if (r1[0] === STATUS_SUCCESS && POLL_RATE_1_DECODE[r1[8]]) {
      return POLL_RATE_1_DECODE[r1[8]];
    }
    return null;
  }

  async setPollingRate(hz: number, store: StorageMode = 'varstore'): Promise<boolean> {
    if (this.definition.features.includes('pollingRate2') && POLL_RATE_2_ENCODE[hz] !== undefined) {
      this.assertWritable('pollingRate2');
      const code = POLL_RATE_2_ENCODE[hz];
      const r2a = await this.sendCommand(`SET_POLLING_RATE2(${hz}Hz,nostore)`, 0x00, 0x40, 0x02, [
        NOSTORE,
        code,
      ]);
      if (store === 'varstore') {
        const r2b = await this.sendCommand(`SET_POLLING_RATE2(${hz}Hz,varstore)`, 0x00, 0x40, 0x02, [
          VARSTORE,
          code,
        ]);
        if (r2a[0] === STATUS_SUCCESS || r2b[0] === STATUS_SUCCESS) return true;
      } else if (r2a[0] === STATUS_SUCCESS) {
        return true;
      }
    }
    if (POLL_RATE_1_ENCODE[hz] !== undefined) {
      this.assertWritable('pollingRate');
      const code = POLL_RATE_1_ENCODE[hz];
      const r1 = await this.sendCommand(`SET_POLLING_RATE(${hz}Hz)`, 0x00, 0x05, 0x01, [code]);
      return r1[0] === STATUS_SUCCESS;
    }
    return false;
  }

  async getIdleTime(): Promise<number | null> {
    const res = await this.sendCommand('GET_IDLE_TIME', 0x07, 0x83, 0x02);
    return parseIdleTime(res);
  }

  async setIdleTime(seconds: number): Promise<boolean> {
    this.assertWritable('idleTime');
    const clamped = Math.min(900, Math.max(60, Math.round(seconds)));
    const res = await this.sendCommand(`SET_IDLE_TIME(${clamped}s)`, 0x07, 0x03, 0x02, [
      (clamped >> 8) & 0xff,
      clamped & 0xff,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  async getLowBatteryThreshold(): Promise<number | null> {
    const res = await this.sendCommand('GET_LOW_BAT_THRESHOLD', 0x07, 0x81, 0x01);
    return parseLowBattery(res);
  }

  async setLowBatteryThreshold(percent: number): Promise<boolean> {
    this.assertWritable('lowBatteryThreshold');
    // OpenRazer clamps low battery threshold to 0x0C (5%) .. 0x3F (25%)
    const clamped = Math.min(25, Math.max(5, Math.round(percent)));
    const raw = Math.min(0x3f, Math.max(0x0c, Math.round((clamped / 100) * 255)));
    const res = await this.sendCommand(`SET_LOW_BAT(${clamped}%)`, 0x07, 0x01, 0x01, [raw]);
    return res[0] === STATUS_SUCCESS;
  }

  // --- Chroma Extended Matrix Lighting ---
  async getBrightness(zone: LedZoneId = 0x05): Promise<number | null> {
    const res = await this.sendCommand('GET_BRIGHTNESS', 0x0f, 0x84, 0x03, [VARSTORE, zone]);
    return parseBrightness(res);
  }

  async setBrightness(percent: number, zone: LedZoneId = 0x05): Promise<boolean> {
    this.assertWritable('lighting');
    const raw = Math.min(255, Math.max(0, Math.round((percent / 100) * 255)));
    const res = await this.sendCommand(`SET_BRIGHTNESS(${percent}%)`, 0x0f, 0x04, 0x03, [
      VARSTORE,
      zone,
      raw,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  async setLightingEffect(cfg: LightingConfig): Promise<boolean> {
    this.assertWritable('lighting');
    const { dataSize, args } = buildExtendedMatrixLightingArgs(cfg);
    const res = await this.sendCommand(`SET_LIGHTING(${cfg.effect})`, 0x0f, 0x02, dataSize, args);
    return res[0] === STATUS_SUCCESS;
  }

  // --- Smart Scroll Wheel (Basilisk V3 / Naga V2 Pro) ---
  async getScrollConfig(): Promise<ScrollConfig | null> {
    const [mRes, aRes, sRes] = await Promise.all([
      this.sendCommand('GET_SCROLL_MODE', 0x02, 0x94, 0x02, [VARSTORE]),
      this.sendCommand('GET_SCROLL_ACCEL', 0x02, 0x96, 0x02, [VARSTORE]),
      this.sendCommand('GET_SCROLL_SMART_REEL', 0x02, 0x97, 0x02, [VARSTORE]),
    ]);
    const mode = parseScrollMode(mRes);
    if (!mode) return null;
    return {
      mode,
      acceleration: parseScrollBool(aRes) ?? false,
      smartReel: parseScrollBool(sRes) ?? false,
    };
  }

  async setScrollMode(mode: ScrollConfig['mode']): Promise<boolean> {
    this.assertWritable('scrollMode');
    const res = await this.sendCommand(`SET_SCROLL_MODE(${mode})`, 0x02, 0x14, 0x02, [
      VARSTORE,
      mode === 'freespin' ? 0x01 : 0x00,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  async setScrollAcceleration(enabled: boolean): Promise<boolean> {
    this.assertWritable('scrollMode');
    const res = await this.sendCommand(`SET_SCROLL_ACCEL(${enabled})`, 0x02, 0x16, 0x02, [
      VARSTORE,
      enabled ? 0x01 : 0x00,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  async setScrollSmartReel(enabled: boolean): Promise<boolean> {
    this.assertWritable('scrollMode');
    const res = await this.sendCommand(`SET_SCROLL_SMART_REEL(${enabled})`, 0x02, 0x17, 0x02, [
      VARSTORE,
      enabled ? 0x01 : 0x00,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  // --- Smart Tracking / Lift-Off Distance (LOD) & Asymmetric Cut-off ---
  async getLod(): Promise<LodPreset | null> {
    const res = await this.sendCommand('GET_LOD', 0x0b, 0x8b, 0x04, [0x00, 0x04, 0x00, 0x00]);
    return parseLod(res);
  }

  async setLod(preset: LodPreset): Promise<boolean> {
    this.assertWritable('lod');
    const [hi, lo] = encodeLodPreset(preset);
    await this.sendCommand('SET_SENSOR_STATE(fixed)', 0x0b, 0x03, 0x03, [0x00, 0x04, 0x00]);
    const res = await this.sendCommand(`SET_LOD(${preset})`, 0x0b, 0x0b, 0x04, [
      0x00,
      0x04,
      hi,
      lo,
    ]);
    if (res[0] !== STATUS_SUCCESS) return false;
    // Read-back verification for experimental LOD write
    const verified = await this.getLod().catch(() => null);
    return verified === null || verified === preset;
  }

  // --- Mouse Button Remapping & HyperShift (0x02 / 0x0C, 0x8C) ---
  async getButtonMapping(
    buttonId: number,
    hypershift = false,
    profile = 1
  ): Promise<ButtonAction | null> {
    const res = await this.sendCommand(
      `GET_BUTTON(p=${profile},b=${buttonId},hs=${hypershift ? 1 : 0})`,
      0x02,
      0x8c,
      0x0a,
      [profile & 0xff, buttonId & 0xff, hypershift ? 0x01 : 0x00]
    );
    return parseButtonMapping(res);
  }

  async setButtonMapping(
    buttonId: number,
    hypershift: boolean,
    action: ButtonAction,
    profile = 1
  ): Promise<boolean> {
    this.assertWritable('buttons');
    const fnBytes = encodeButtonAction(action);
    const res = await this.sendCommand(
      `SET_BUTTON(p=${profile},b=${buttonId},hs=${hypershift ? 1 : 0},${action.type})`,
      0x02,
      0x0c,
      0x0a,
      [profile & 0xff, buttonId & 0xff, hypershift ? 0x01 : 0x00, ...fnBytes]
    );
    if (res[0] !== STATUS_SUCCESS) return false;
    // Read-back verification for experimental button remap
    const readback = await this.getButtonMapping(buttonId, hypershift, profile).catch(() => null);
    return readback === null || readback.type === action.type;
  }

  // --- Keyboard Key Remapping (0x02 / 0x0D, 0x8D) & Rapid Trigger (0x02 / 0x1A) ---
  async setKeyboardKeyMapping(
    keyId: number,
    hypershift: boolean,
    action: ButtonAction,
    profile = 1
  ): Promise<boolean> {
    this.assertWritable('buttons');
    const fnBytes = encodeButtonAction(action);
    const res = await this.sendCommand(
      `SET_KEY(p=${profile},k=0x${keyId.toString(16)},hs=${hypershift ? 1 : 0})`,
      0x02,
      0x0d,
      0x0a,
      [profile & 0xff, keyId & 0xff, hypershift ? 0x01 : 0x00, ...fnBytes]
    );
    return res[0] === STATUS_SUCCESS;
  }

  async setKeyboardRapidTrigger(
    downMm: number,
    upMm: number = downMm,
    keyId = 0xff
  ): Promise<boolean> {
    this.assertWritable('rapidTrigger');
    // Huntsman V3 Pro Rapid Trigger (0x02 / 0x1A): scaled ~1638 units per 0.1 mm
    const downRaw = Math.min(65535, Math.max(1638, Math.round(downMm * 10 * 1638)));
    const upRaw = Math.min(65535, Math.max(1638, Math.round(upMm * 10 * 1638)));
    const res = await this.sendCommand(
      `SET_RAPID_TRIGGER(${downMm.toFixed(1)}/${upMm.toFixed(1)}mm)`,
      0x02,
      0x1a,
      0x08,
      [
        0x00, // RAM profile 0
        keyId & 0xff,
        0x01, // enabled
        (downRaw >> 8) & 0xff,
        downRaw & 0xff,
        (upRaw >> 8) & 0xff,
        upRaw & 0xff,
        0x00,
      ]
    );
    return res[0] === STATUS_SUCCESS;
  }

  // --- Headset Audio Controls (Sidetone & 10-band EQ over Razer HID) ---
  async setHeadsetSidetone(percent: number): Promise<boolean> {
    this.assertWritable('audio');
    const clamped = Math.min(100, Math.max(0, Math.round(percent)));
    const raw = Math.round((clamped / 100) * 128);
    const res = await this.sendCommand(`SET_SIDETONE(${clamped}%)`, 0x08, 0x01, 0x02, [
      clamped > 0 ? 0x01 : 0x00,
      raw,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  async setHeadsetEq(bandsDb: number[]): Promise<boolean> {
    this.assertWritable('audio');
    // 10 bands (-12..+12 dB encoded as signed int8)
    const encoded = bandsDb.slice(0, 10).map((db) => {
      const clamped = Math.min(12, Math.max(-12, Math.round(db)));
      return clamped < 0 ? 256 + clamped : clamped;
    });
    const res = await this.sendCommand('SET_HEADSET_EQ', 0x08, 0x04, encoded.length + 1, [
      0x01,
      ...encoded,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  // --- Onboard Profile Management (0x05 / 0x80, 0x8A, 0x84, 0x04) ---
  async getProfileCount(): Promise<number | null> {
    const res = await this.sendCommand('GET_PROFILE_COUNT', 0x05, 0x80, 0x01);
    return parseProfileByte(res);
  }

  async getMaxProfiles(): Promise<number | null> {
    const res = await this.sendCommand('GET_MAX_PROFILES', 0x05, 0x8a, 0x01);
    const max = parseProfileByte(res);
    if (max !== null && max > 0) return max;
    return this.getProfileCount();
  }

  async getActiveProfile(): Promise<number | null> {
    const res = await this.sendCommand('GET_ACTIVE_PROFILE', 0x05, 0x84, 0x01);
    return parseProfileByte(res);
  }

  async setActiveProfile(slot: number): Promise<boolean> {
    this.assertWritable('profiles');
    const res = await this.sendCommand(`SET_ACTIVE_PROFILE(${slot})`, 0x05, 0x04, 0x01, [
      slot & 0xff,
    ]);
    return res[0] === STATUS_SUCCESS;
  }

  // --- Keyboard Game Mode (Win Lock, 0x03 / 0x00, 0x80, LED = 0x08) ---
  async getGameMode(): Promise<boolean | null> {
    let res = await this.sendCommand('GET_GAME_MODE', 0x03, 0x80, 0x03, [
      VARSTORE,
      LED_GAME_MODE,
      0x00,
    ]);
    if (res[0] !== STATUS_SUCCESS) {
      res = await this.sendCommand('GET_GAME_MODE(NOSTORE)', 0x03, 0x80, 0x03, [
        NOSTORE,
        LED_GAME_MODE,
        0x00,
      ]);
    }
    return parseGameMode(res);
  }

  async setGameMode(enabled: boolean): Promise<boolean> {
    this.assertWritable('gameMode');
    const val = enabled ? 0x01 : 0x00;
    let res = await this.sendCommand(`SET_GAME_MODE(${enabled})`, 0x03, 0x00, 0x03, [
      VARSTORE,
      LED_GAME_MODE,
      val,
    ]);
    if (res[0] !== STATUS_SUCCESS) {
      res = await this.sendCommand(`SET_GAME_MODE(${enabled},NOSTORE)`, 0x03, 0x00, 0x03, [
        NOSTORE,
        LED_GAME_MODE,
        val,
      ]);
    }
    return res[0] === STATUS_SUCCESS;
  }

  async readSnapshot(): Promise<DeviceSnapshot> {
    const isMouse = this.definition.category === 'mouse';
    const firmware = await this.getFirmware().catch(() => null);
    const serial = await this.getSerial().catch(() => null);
    const battery =
      isMouse && this.definition.features.includes('battery')
        ? await this.getBattery().catch(() => ({ percent: null, charging: null }))
        : { percent: null, charging: null };
    const dpi =
      isMouse && this.definition.features.includes('dpi')
        ? await this.getDpi().catch(() => null)
        : null;
    const dpiStages =
      isMouse && this.definition.features.includes('dpiStages')
        ? await this.getDpiStages().catch(() => null)
        : null;
    const pollingRate =
      isMouse &&
      (this.definition.features.includes('pollingRate') ||
        this.definition.features.includes('pollingRate2'))
        ? await this.getPollingRate().catch(() => null)
        : null;
    const idleTimeSeconds =
      isMouse && this.definition.features.includes('idleTime')
        ? await this.getIdleTime().catch(() => null)
        : null;
    const lowBatteryPercent =
      isMouse && this.definition.features.includes('lowBatteryThreshold')
        ? await this.getLowBatteryThreshold().catch(() => null)
        : null;
    const brightness = this.definition.features.includes('lighting')
      ? await this.getBrightness().catch(() => null)
      : null;
    const scroll =
      isMouse && this.definition.features.includes('scrollMode')
        ? await this.getScrollConfig().catch(() => null)
        : null;
    const lod =
      isMouse && this.definition.features.includes('lod')
        ? await this.getLod().catch(() => null)
        : null;
    const supportsProfiles =
      this.definition.features.includes('profiles') ||
      (isMouse && this.definition.features.includes('buttons'));
    const maxProfiles = supportsProfiles
      ? await this.getMaxProfiles().catch(() => null)
      : null;
    const activeProfile = supportsProfiles
      ? await this.getActiveProfile().catch(() => null)
      : null;
    const gameMode =
      this.definition.features.includes('gameMode') || this.definition.category === 'keyboard'
        ? await this.getGameMode().catch(() => null)
        : null;

    return {
      firmware,
      serial,
      batteryPercent: battery.percent,
      charging: battery.charging,
      dpi,
      dpiStages,
      pollingRate,
      idleTimeSeconds,
      lowBatteryPercent,
      brightness,
      scroll,
      lod,
      activeProfile,
      maxProfiles,
      gameMode,
    };
  }
}
