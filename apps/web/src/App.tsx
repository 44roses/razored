import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import {
  AlertTriangle,
  Battery,
  BatteryCharging,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FlaskConical,
  Gamepad2,
  Gauge,
  Globe,
  Headphones,
  HelpCircle,
  List,
  Moon,
  MousePointerClick,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  Terminal,
  Usb,
  X,
} from 'lucide-react';
import {
  isLiveVerifiedDevice,
  MockTransport,
  RazerDeviceClient,
  type ConnectionMode,
  type DeviceSnapshot,
  type DiscoveredDevice,
  type DpiStagesConfig,
  type HidTransport,
  type LedZoneId,
  type LightingConfig,
  type LodPreset,
  type PacketLogEntry,
  type ScrollConfig,
} from '@razored/core';
import {
  DEFAULT_APP_SETTINGS,
  detectSynapseConflicts,
  getActiveGameProfile,
  getAppSettings,
  getCachedLiveBattery,
  getDeviceSnapshot,
  getWindowsBuildInfo,
  isTauriRuntime,
  openExternalUrl,
  saveAppSettings,
  saveDeviceSnapshotIfMissing,
  subscribeTauriEvents,
  TauriHidTransport,
  type AppSettings,
  type DeviceBackupSnapshot,
  type LowBatteryEvent,
} from './transports/tauri';
import { LOCALE_NAMES, useI18n, type Locale } from './i18n';
import { PerformanceTab } from './components/PerformanceTab';
import { ButtonsTab } from './components/ButtonsTab';
import { AudioTab } from './components/AudioTab';
import { LightingTab } from './components/LightingTab';
import { PowerTab } from './components/PowerTab';
import { GameProfilesTab } from './components/GameProfilesTab';
import { SettingsTab } from './components/SettingsTab';
import { DiagnosticsTab } from './components/DiagnosticsTab';
import { CatalogTab } from './components/CatalogTab';

type TabId =
  | 'performance'
  | 'buttons'
  | 'audio'
  | 'lighting'
  | 'power'
  | 'profiles'
  | 'settings'
  | 'diagnostics'
  | 'catalog';

type ToastVariant = 'error' | 'experimental' | 'success';

interface AppToast {
  id: number;
  variant: ToastVariant;
  message: string;
}

function isExperimentalGateError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('experimental hardware writes') ||
    lower.includes('is experimental on')
  );
}

const GITHUB_REPO_URL = 'https://github.com/44roses/razored';
const FALLBACK_APP_VERSION = '1.0.0-beta.1';

const EMPTY_SNAPSHOT: DeviceSnapshot = {
  firmware: null,
  serial: null,
  batteryPercent: null,
  charging: null,
  dpi: null,
  dpiStages: null,
  pollingRate: null,
  idleTimeSeconds: null,
  lowBatteryPercent: null,
  brightness: null,
  scroll: null,
  lod: null,
  activeProfile: null,
  maxProfiles: null,
  gameMode: null,
};

export default function App() {
  const { locale, setLocale, t } = useI18n();
  const inTauri = useMemo(() => isTauriRuntime(), []);
  const [mode, setMode] = useState<ConnectionMode>(inTauri ? 'tauri' : 'mock');
  const [appVersion, setAppVersion] = useState<string>(FALLBACK_APP_VERSION);
  const [windowsBuild, setWindowsBuild] = useState<string | null>(null);
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [client, setClient] = useState<RazerDeviceClient | null>(null);
  const [snapshot, setSnapshot] = useState<DeviceSnapshot>(EMPTY_SNAPSHOT);
  const [tab, setTab] = useState<TabId>('performance');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<AppToast | null>(null);
  const [toastHovered, setToastHovered] = useState(false);
  const [logs, setLogs] = useState<PacketLogEntry[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [activeGameProfileId, setActiveGameProfileId] = useState<string | null>(null);
  const [deviceSleeping, setDeviceSleeping] = useState(false);
  const [synapseConflicts, setSynapseConflicts] = useState<string[]>([]);
  const [synapseBannerDismissed, setSynapseBannerDismissed] = useState(false);
  const [synapseConfirmPending, setSynapseConfirmPending] = useState<{
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const synapseWriteConfirmedRef = useRef(false);
  const [lowBatteryAlert, setLowBatteryAlert] = useState<LowBatteryEvent | null>(null);
  const [backupSnapshot, setBackupSnapshot] = useState<DeviceBackupSnapshot | null>(null);

  const setErrorMsg = useCallback((msg: string | null) => {
    if (!msg) {
      setToast((prev) => (prev && prev.variant !== 'success' ? null : prev));
      return;
    }
    const variant: ToastVariant = isExperimentalGateError(msg) ? 'experimental' : 'error';
    setToast({ id: Date.now() + Math.random(), variant, message: msg });
  }, []);

  const showSuccessToast = useCallback((message: string) => {
    setToast({ id: Date.now() + Math.random(), variant: 'success', message });
  }, []);

  useEffect(() => {
    if (!toast || toastHovered) return;
    const durationMs =
      toast.variant === 'experimental' ? 6000 : toast.variant === 'success' ? 2800 : 4500;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast, toastHovered]);

  const appendLog = useCallback((entry: PacketLogEntry) => {
    setLogs((prev) => [entry, ...prev].slice(0, 120));
  }, []);

  const createTransport = useCallback((targetMode: ConnectionMode): HidTransport => {
    switch (targetMode) {
      case 'tauri':
        return new TauriHidTransport();
      case 'mock':
        return new MockTransport();
    }
  }, []);

  const confirmOnboardWrite = useCallback(async (): Promise<boolean> => {
    if (!client || client.device.transport === 'mock') return true;
    if (synapseConflicts.length === 0 || synapseWriteConfirmedRef.current) return true;
    return new Promise<boolean>((resolve) => {
      setSynapseConfirmPending({ resolve });
    });
  }, [client, synapseConflicts.length]);

  const resolveSynapseConfirm = (confirmed: boolean) => {
    if (confirmed) {
      synapseWriteConfirmedRef.current = true;
    }
    const pending = synapseConfirmPending;
    setSynapseConfirmPending(null);
    pending?.resolve(confirmed);
  };

  const connectToDevice = useCallback(
    async (transport: HidTransport, dev: DiscoveredDevice) => {
      setBusy(true);
      setErrorMsg(null);
      setStatusMsg(`${t.connectingTo} ${dev.definition?.name ?? dev.productName}...`);
      try {
        const nextClient = new RazerDeviceClient(transport, dev, appendLog, {
          allowExperimentalWrites: appSettings.allow_experimental_writes,
        });
        const snap = await nextClient.readSnapshot();
        setClient(nextClient);
        setSnapshot(snap);
        setStatusMsg(null);

        // Capture first-connection read-only onboard snapshot backup only once real values are read
        const snapKey =
          snap.serial && snap.serial.trim().length >= 4
            ? `sn:${snap.serial.trim().toUpperCase()}`
            : `pid:${dev.vid.toString(16)}:${dev.pid.toString(16)}`;
        const hasRealValues =
          snap.dpi !== null || snap.dpiStages !== null || snap.pollingRate !== null;
        if (hasRealValues) {
          const candidate: DeviceBackupSnapshot = {
            deviceKey: snapKey,
            deviceName: nextClient.definition.name,
            capturedAt: new Date().toISOString(),
            dpi: snap.dpi,
            dpiStages: snap.dpiStages,
            pollingRate: snap.pollingRate,
            idleTimeSeconds: snap.idleTimeSeconds,
            lowBatteryPercent: snap.lowBatteryPercent,
            brightness: snap.brightness,
          };
          void saveDeviceSnapshotIfMissing(snapKey, candidate)
            .then(setBackupSnapshot)
            .catch(() => setBackupSnapshot(null));
        } else {
          void getDeviceSnapshot(snapKey)
            .then((existing) => {
              if (
                existing &&
                (existing.dpi !== null ||
                  existing.dpiStages !== null ||
                  existing.pollingRate !== null)
              ) {
                setBackupSnapshot(existing);
              } else {
                setBackupSnapshot(null);
              }
            })
            .catch(() => setBackupSnapshot(null));
        }
        if (nextClient.definition.category === 'headset') {
          setTab('audio');
        } else if (nextClient.definition.category !== 'mouse') {
          setTab('lighting');
        } else {
          setTab((prev) => (prev === 'audio' ? 'performance' : prev));
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatusMsg(null);
      } finally {
        setBusy(false);
      }
    },
    [appendLog, appSettings.allow_experimental_writes, t.connectingTo]
  );

  const scanDevices = useCallback(
    async (targetMode: ConnectionMode) => {
      setMode(targetMode);
      setBusy(true);
      setErrorMsg(null);
      setStatusMsg(t.scanningDevices);
      try {
        const transport = createTransport(targetMode);
        const found = await transport.listDevices();
        setDevices(found);
        if (found.length > 0) {
          await connectToDevice(transport, found[0]);
        } else {
          setClient(null);
          setSnapshot(EMPTY_SNAPSHOT);
          setStatusMsg(null);
          if (targetMode === 'tauri') {
            setErrorMsg(t.noDevicesFound);
          }
        }
      } catch (err) {
        setClient(null);
        setSnapshot(EMPTY_SNAPSHOT);
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatusMsg(null);
      } finally {
        setBusy(false);
      }
    },
    [connectToDevice, createTransport, t.noDevicesFound, t.scanningDevices]
  );

  // Keep scanDevices in a ref and sync allow_experimental_writes so hot-plug/startup never lose opt-in state
  const scanDevicesRef = useRef(scanDevices);
  useEffect(() => {
    scanDevicesRef.current = scanDevices;
  }, [scanDevices]);

  useEffect(() => {
    client?.setAllowExperimentalWrites(appSettings.allow_experimental_writes);
  }, [client, appSettings.allow_experimental_writes]);

  // Initial Tauri load: version, OS build, settings, cached battery, scan devices, live events
  useEffect(() => {
    if (!inTauri) return;

    void getVersion()
      .then((v) => {
        if (v) setAppVersion(v);
      })
      .catch(() => {});
    void getWindowsBuildInfo().then(setWindowsBuild).catch(() => {});

    void getAppSettings()
      .then((loaded) => {
        setAppSettings(loaded);
        if (loaded.locale) {
          setLocale(loaded.locale, false);
        }
      })
      .catch(() => {});
    void getCachedLiveBattery()
      .then((b) => {
        if (b) {
          setDeviceSleeping(Boolean(b.sleeping));
          setSnapshot((s) => ({
            ...s,
            batteryPercent: b.sleeping ? null : b.battery_percent,
            charging: b.sleeping ? false : b.charging,
          }));
        }
      })
      .catch(() => {});
    void getActiveGameProfile()
      .then((prof) => {
        setActiveGameProfileId(prof?.id ?? null);
      })
      .catch(() => {});
    void detectSynapseConflicts().then(setSynapseConflicts).catch(() => {});
    void scanDevicesRef.current('tauri');

    let cleanup = () => {};
    void subscribeTauriEvents({
      onLiveBattery: (ev) => {
        setDeviceSleeping(Boolean(ev.sleeping));
        if (ev.charging) {
          setLowBatteryAlert(null);
        }
        setSnapshot((s) => ({
          ...s,
          batteryPercent: ev.sleeping ? null : ev.battery_percent,
          charging: ev.sleeping ? false : ev.charging,
        }));
      },
      onLowBattery: (ev) => {
        setLowBatteryAlert(ev);
      },
      onDevicesChanged: () => {
        void scanDevicesRef.current('tauri');
      },
      onActiveGameProfile: (ev) => {
        setActiveGameProfileId(ev.profile?.id ?? null);
        if (ev.profile && ev.applied) {
          setSnapshot((s) => ({
            ...s,
            dpi: { x: ev.profile!.dpi, y: ev.profile!.dpi },
            pollingRate: ev.profile!.polling_rate,
          }));
        }
      },
      onDpiChanged: (ev) => {
        setSnapshot((s) => ({
          ...s,
          dpi: { x: ev.dpi, y: ev.dpi },
        }));
      },
      onPollingChanged: (ev) => {
        setSnapshot((s) => ({
          ...s,
          pollingRate: ev.polling_rate,
        }));
      },
    }).then((unlisten) => {
      cleanup = unlisten;
    });

    return () => cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inTauri]);

  const handleUpdateSettings = async (next: AppSettings) => {
    setErrorMsg(null);
    try {
      const saved = await saveAppSettings(next);
      setAppSettings(saved);
      if (saved.locale) {
        setLocale(saved.locale, false);
      }
      client?.setAllowExperimentalWrites(saved.allow_experimental_writes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const handleEnableExperimentalFromToast = async () => {
    try {
      await handleUpdateSettings({ ...appSettings, allow_experimental_writes: true });
      setToastHovered(false);
      showSuccessToast('Experimental hardware writes enabled. You can now apply this setting.');
    } catch {
      // Error toast is already surfaced by handleUpdateSettings
    }
  };

  const handleChangeLocale = (next: Locale) => {
    if (inTauri) {
      setLocale(next, false);
      void handleUpdateSettings({ ...appSettings, locale: next });
    } else {
      setLocale(next, true);
    }
  };

  const handleSetDpi = async (x: number, y: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setDpi(x, y);
      if (ok) {
        const dpi = await client.getDpi();
        setSnapshot((s) => ({ ...s, dpi: dpi ?? { x, y } }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetDpiStages = async (config: DpiStagesConfig) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setDpiStages(config);
      if (ok) {
        const [dpiStages, dpi] = await Promise.all([client.getDpiStages(), client.getDpi()]);
        setSnapshot((s) => ({
          ...s,
          dpiStages: dpiStages ?? config,
          dpi: dpi ?? s.dpi,
        }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetPollingRate = async (hz: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setPollingRate(hz);
      if (ok) {
        const pollingRate = await client.getPollingRate();
        setSnapshot((s) => ({ ...s, pollingRate: pollingRate ?? hz }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetLod = async (preset: LodPreset) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setLod(preset);
      if (ok) setSnapshot((s) => ({ ...s, lod: preset }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectProfile = async (slot: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setActiveProfile(slot);
      if (ok) {
        const snap = await client.readSnapshot();
        setSnapshot({ ...snap, activeProfile: slot });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetGameMode = async (enabled: boolean) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setGameMode(enabled);
      if (ok) setSnapshot((s) => ({ ...s, gameMode: enabled }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetRapidTrigger = async (downMm: number, upMm: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await client.setKeyboardRapidTrigger(downMm, upMm);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetSidetone = async (percent: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await client.setHeadsetSidetone(percent);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetEq = async (bands: number[]) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await client.setHeadsetEq(bands);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetBrightness = async (percent: number, zone: LedZoneId) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setBrightness(percent, zone);
      if (ok) setSnapshot((s) => ({ ...s, brightness: percent }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetLighting = async (cfg: LightingConfig) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await client.setLightingEffect(cfg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetScrollMode = async (m: ScrollConfig['mode']) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setScrollMode(m);
      if (ok) {
        setSnapshot((s) => ({
          ...s,
          scroll: {
            mode: m,
            acceleration: s.scroll?.acceleration ?? false,
            smartReel: s.scroll?.smartReel ?? false,
          },
        }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetScrollAccel = async (enabled: boolean) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setScrollAcceleration(enabled);
      if (ok) {
        setSnapshot((s) => ({
          ...s,
          scroll: {
            mode: s.scroll?.mode ?? 'tactile',
            acceleration: enabled,
            smartReel: s.scroll?.smartReel ?? false,
          },
        }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetScrollSmartReel = async (enabled: boolean) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setScrollSmartReel(enabled);
      if (ok) {
        setSnapshot((s) => ({
          ...s,
          scroll: {
            mode: s.scroll?.mode ?? 'tactile',
            acceleration: s.scroll?.acceleration ?? false,
            smartReel: enabled,
          },
        }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshBattery = async () => {
    if (!client) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const bat = await client.getBattery();
      setSnapshot((s) => ({ ...s, batteryPercent: bat.percent, charging: bat.charging }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetIdleTime = async (seconds: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setIdleTime(seconds);
      if (ok) setSnapshot((s) => ({ ...s, idleTimeSeconds: seconds }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetLowBattery = async (percent: number) => {
    if (!client) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await client.setLowBatteryThreshold(percent);
      if (ok) setSnapshot((s) => ({ ...s, lowBatteryPercent: percent }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReportDevice = () => {
    if (!client) return;
    const hex4 = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;
    const pidHex = hex4(client.device.pid);
    const categoryOption =
      client.definition.category === 'mouse'
        ? 'Mouse'
        : client.definition.category === 'keyboard'
          ? 'Keyboard'
          : client.definition.category === 'headset'
            ? 'Headset'
            : 'Accessory / Dock';
    const connectionOption = client.definition.wireless
      ? '2.4 GHz Wireless Dongle'
      : 'Wired USB';
    const versionText = windowsBuild ? `v${appVersion} on ${windowsBuild}` : `v${appVersion}`;
    const params = new URLSearchParams({
      template: 'device-verification.yml',
      title: `[Device] ${client.definition.name} (PID ${pidHex})`,
      model: `${client.definition.name} (${hex4(client.device.vid)} : ${pidHex})`,
      pid: pidHex,
      category: categoryOption,
      connection: connectionOption,
      version: versionText,
    });
    const url = `${GITHUB_REPO_URL}/issues/new?${params.toString()}`;
    void openExternalUrl(url).catch((err) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    });
  };

  const handleExportDiagnostics = () => {
    if (!client) return;
    const hex4 = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;
    const sanitizedLogs = logs.map((entry) =>
      entry.label.toUpperCase().includes('SERIAL')
        ? { ...entry, rxHex: entry.rxHex ? '<redacted>' : undefined }
        : entry
    );
    const payload = {
      app: 'Razored',
      appVersion,
      windowsBuild,
      synapseDetected: synapseConflicts.length > 0,
      synapseProcesses: synapseConflicts,
      allowExperimentalWrites: appSettings.allow_experimental_writes,
      reportType: 'device-diagnostics',
      exportedAt: new Date().toISOString(),
      privacyNote: 'Device serial number is omitted/redacted for safe public sharing.',
      device: {
        name: client.definition.name,
        model: client.definition.model,
        category: client.definition.category,
        vid: hex4(client.device.vid),
        pid: hex4(client.device.pid),
        usagePage:
          client.device.usagePage !== undefined ? hex4(client.device.usagePage) : null,
        usage: client.device.usage !== undefined ? hex4(client.device.usage) : null,
        wireless: client.definition.wireless,
        isKnown: client.definition.isKnown ?? true,
        verified: isLiveVerifiedDevice(client.device.vid, client.device.pid),
        transport: client.device.transport,
        interfaceInfo: client.device.interfaceInfo ?? null,
        transactionId: `0x${client.definition.transactionId.toString(16).toUpperCase().padStart(2, '0')}`,
        responseDelayMs: client.definition.responseDelayMs,
        features: client.definition.features,
      },
      snapshot: {
        firmware: snapshot.firmware,
        serial: snapshot.serial ? '<redacted>' : null,
        batteryPercent: snapshot.batteryPercent,
        charging: snapshot.charging,
        dpi: snapshot.dpi,
        dpiStagesCount: snapshot.dpiStages?.stages.length ?? null,
        pollingRate: snapshot.pollingRate,
        idleTimeSeconds: snapshot.idleTimeSeconds,
        lowBatteryPercent: snapshot.lowBatteryPercent,
        brightness: snapshot.brightness,
        lod: snapshot.lod,
        activeProfile: snapshot.activeProfile,
        maxProfiles: snapshot.maxProfiles,
        gameMode: snapshot.gameMode,
      },
      packetLogs: sanitizedLogs.slice(0, 60),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${client.definition.model.toLowerCase().replace(/\s+/g, '-')}-diagnostics.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportProfile = () => {
    if (!client) return;
    const payload = {
      app: 'Razored',
      device: client.definition.name,
      pid: client.device.pid,
      exportedAt: new Date().toISOString(),
      settings: {
        dpi: snapshot.dpi,
        dpiStages: snapshot.dpiStages,
        pollingRate: snapshot.pollingRate,
        lod: snapshot.lod,
        idleTimeSeconds: snapshot.idleTimeSeconds,
        lowBatteryPercent: snapshot.lowBatteryPercent,
        brightness: snapshot.brightness,
        scroll: snapshot.scroll,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${client.definition.model.toLowerCase().replace(/\s+/g, '-')}-profile.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreSnapshot = async () => {
    if (!client || !backupSnapshot) return;
    if (!(await confirmOnboardWrite())) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (backupSnapshot.dpiStages) {
        await client.setDpiStages(backupSnapshot.dpiStages);
      } else if (backupSnapshot.dpi) {
        await client.setDpi(backupSnapshot.dpi.x, backupSnapshot.dpi.y, 'varstore');
      }
      if (backupSnapshot.pollingRate) {
        await client.setPollingRate(backupSnapshot.pollingRate, 'varstore');
      }
      if (backupSnapshot.idleTimeSeconds) {
        await client.setIdleTime(backupSnapshot.idleTimeSeconds);
      }
      if (backupSnapshot.lowBatteryPercent) {
        await client.setLowBatteryThreshold(backupSnapshot.lowBatteryPercent);
      }
      if (typeof backupSnapshot.brightness === 'number') {
        await client.setBrightness(backupSnapshot.brightness, 0x05);
      }
      const fresh = await client.readSnapshot();
      setSnapshot(fresh);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportProfile = async (file: File) => {
    if (!client) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const s = parsed?.settings;
      if (!s) return;
      if (s.dpiStages) await handleSetDpiStages(s.dpiStages);
      else if (s.dpi) await handleSetDpi(s.dpi.x, s.dpi.y);
      if (s.pollingRate) await handleSetPollingRate(s.pollingRate);
      if (s.lod) await handleSetLod(s.lod);
      if (s.idleTimeSeconds) await handleSetIdleTime(s.idleTimeSeconds);
      if (s.lowBatteryPercent) await handleSetLowBattery(s.lowBatteryPercent);
      if (typeof s.brightness === 'number') await handleSetBrightness(s.brightness, 0x05);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const showPerformanceTab =
    !client ||
    client.definition.category === 'mouse' ||
    client.definition.features.includes('rapidTrigger');
  const showButtonsTab = !client || client.definition.features.includes('buttons');
  const showPowerTab =
    !client ||
    (client.definition.category === 'mouse' &&
      (client.definition.features.includes('battery') ||
        client.definition.features.includes('idleTime') ||
        client.definition.features.includes('lowBatteryThreshold')));

  const navItems: { id: TabId; label: string; icon: typeof Gauge; needsDevice: boolean }[] = [
    ...(showPerformanceTab
      ? [{ id: 'performance' as TabId, label: t.navPerformance, icon: Gauge, needsDevice: true }]
      : []),
    ...(showButtonsTab
      ? [{ id: 'buttons' as TabId, label: t.navButtons, icon: MousePointerClick, needsDevice: true }]
      : []),
    ...(client?.definition.category === 'headset'
      ? [{ id: 'audio' as TabId, label: 'Audio & EQ', icon: Headphones, needsDevice: true }]
      : []),
    { id: 'lighting', label: t.navLighting, icon: Sparkles, needsDevice: true },
    ...(showPowerTab
      ? [{ id: 'power' as TabId, label: t.navPower, icon: Battery, needsDevice: true }]
      : []),
    { id: 'profiles', label: t.navProfiles, icon: Gamepad2, needsDevice: false },
    { id: 'settings', label: t.navSettings, icon: Settings, needsDevice: false },
    { id: 'diagnostics', label: t.navDiagnostics, icon: Terminal, needsDevice: true },
    { id: 'catalog', label: t.navCatalog, icon: List, needsDevice: false },
  ];

  const standaloneTab = tab === 'catalog' || tab === 'profiles' || tab === 'settings';

  return (
    <div className="flex h-screen overflow-hidden bg-[#090b0f] text-zinc-100">
      {/* Fixed Sidebar (gracefully scrolls internally on compact 1366x768 @ 150% screens) */}
      <aside className="flex h-full w-56 shrink-0 flex-col overflow-y-auto border-r border-zinc-800/80 bg-[#0d1016] px-3 py-2.5 lg:w-64 lg:px-3.5 lg:py-3">
        <div className="flex shrink-0 items-center gap-2.5 px-1.5 py-0.5">
          <img
            src="./icon.png"
            alt="Razored"
            className="h-8 w-8 shrink-0 object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]"
          />
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">Razored</div>
            <div className="text-[11px] text-zinc-500">
              {t.appDesktop} • v{appVersion}
            </div>
          </div>
        </div>

        {/* Connected Device Summary */}
        <div className="mt-3 shrink-0 rounded-xl border border-zinc-800/80 bg-[#11151c] p-2.5">
          {client ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-white">
                  {client.definition.model}
                </span>
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_#22c55e]" />
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-400">
                <span>{client.definition.wireless ? t.wirelessDongle : t.wired}</span>
                {deviceSleeping ? (
                  <span className="inline-flex items-center gap-1 font-mono text-zinc-400">
                    <Moon className="h-3 w-3" />
                    Sleeping
                  </span>
                ) : (
                  snapshot.batteryPercent !== null && (
                    <span className="inline-flex items-center gap-1 font-mono text-emerald-300">
                      {snapshot.charging ? (
                        <BatteryCharging className="h-3 w-3" />
                      ) : (
                        <Battery className="h-3 w-3" />
                      )}
                      {snapshot.batteryPercent}%
                    </span>
                  )
                )}
              </div>
              {snapshot.firmware && (
                <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5 font-mono text-[10px] text-zinc-500">
                  <span>FW {snapshot.firmware}</span>
                  {isLiveVerifiedDevice(client.device.vid, client.device.pid) ? (
                    <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-sans text-[9px] font-semibold text-emerald-300">
                      Live-verified
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 font-sans text-[9px] font-semibold text-amber-300">
                      Unverified
                    </span>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-zinc-500">{t.notConnected}</div>
          )}
        </div>

        {/* Language & USB Connection Controls (pinned high for visibility) */}
        <div className="mt-2.5 shrink-0 space-y-1.5">
          <div className="flex items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-1.5">
            <Globe className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <select
              value={locale}
              onChange={(e) => handleChangeLocale(e.target.value as Locale)}
              aria-label="Language"
              className="w-full bg-transparent text-xs text-zinc-200 outline-none"
            >
              {(Object.keys(LOCALE_NAMES) as Locale[]).map((code) => (
                <option key={code} value={code} className="bg-zinc-950 text-zinc-100">
                  {LOCALE_NAMES[code]}
                </option>
              ))}
            </select>
          </div>

          {inTauri && (
            <button
              disabled={busy}
              onClick={() => void scanDevices('tauri')}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800 transition hover:ring-zinc-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              {t.rescanUsb}
            </button>
          )}
        </div>

        {/* Navigation (scrolls independently only if window is very short) */}
        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto border-t border-zinc-800/80 pt-2.5 pr-0.5">
          {navItems.map(({ id, label, icon: Icon, needsDevice }) => {
            const active = tab === id;
            const disabled = needsDevice && !client;
            return (
              <button
                key={id}
                disabled={disabled}
                onClick={() => setTab(id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-left text-xs font-medium transition-all duration-150 disabled:opacity-35 ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {active && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_#22c55e]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Demo Mode */}
        <div className="mt-2 shrink-0 border-t border-zinc-800/80 pt-2">
          <button
            disabled={busy}
            onClick={() => void scanDevices('mock')}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] text-zinc-500 transition hover:bg-zinc-900/60 hover:text-zinc-300"
          >
            <Cpu className="h-3 w-3 shrink-0" />
            <span className="truncate">{t.demoMode}</span>
          </button>
        </div>
      </aside>

      {/* Main Content (scrolls independently, responsive padding for 1366x768 @ 150%) */}
      <main className="h-full min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-4xl space-y-6">
          {synapseConflicts.length > 0 && !synapseBannerDismissed && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <span className="font-semibold">Razer Synapse detected:</span>{' '}
                  {synapseConflicts.slice(0, 3).join(', ')}. Running Synapse alongside Razored may
                  cause HID command conflicts or overwrite onboard profiles.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSynapseBannerDismissed(true)}
                aria-label="Dismiss warning"
                className="rounded-md p-0.5 text-amber-300/70 transition hover:bg-amber-500/20 hover:text-amber-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {lowBatteryAlert && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
              <div className="flex items-start gap-2.5">
                <Battery className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div>
                  <span className="font-semibold">Low battery:</span> {lowBatteryAlert.product_name}{' '}
                  is at {lowBatteryAlert.battery_percent}% (threshold {lowBatteryAlert.threshold}%).
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLowBatteryAlert(null)}
                aria-label="Dismiss low battery alert"
                className="rounded-md p-0.5 text-red-300/70 transition hover:bg-red-500/20 hover:text-red-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {statusMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              {statusMsg}
            </div>
          )}

          {devices.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">{t.foundDevices}</span>
              {devices.map((d) => (
                <button
                  key={d.id}
                  onClick={() => void connectToDevice(createTransport(mode), d)}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    client?.device.id === d.id
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
                  }`}
                >
                  {d.definition?.name ?? d.productName}
                </button>
              ))}
            </div>
          )}

          {tab === 'catalog' ? (
            <CatalogTab />
          ) : tab === 'profiles' ? (
            <GameProfilesTab
              settings={appSettings}
              activeProfileId={activeGameProfileId}
              inTauri={inTauri}
              onUpdateSettings={handleUpdateSettings}
            />
          ) : tab === 'settings' ? (
            <SettingsTab
              settings={appSettings}
              inTauri={inTauri}
              onUpdateSettings={handleUpdateSettings}
            />
          ) : !client && !standaloneTab ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-zinc-800 bg-[#11151c]/60 px-6 py-20 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 ring-1 ring-emerald-500/30">
                <Radio className="h-7 w-7 text-emerald-400" />
              </div>
              <h1 className="mt-5 text-xl font-semibold text-white">{t.connectTitle}</h1>
              <p className="mt-2 max-w-md text-sm text-zinc-400">{t.connectDesc}</p>

              <div className="mt-7 flex flex-wrap justify-center gap-3">
                {inTauri && (
                  <button
                    onClick={() => void scanDevices('tauri')}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    <Usb className="h-4 w-4" />
                    {t.findDevices}
                  </button>
                )}
                <button
                  onClick={() => void scanDevices('mock')}
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-5 py-2.5 text-sm font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
                >
                  {t.tryDemo}
                </button>
              </div>
            </div>
          ) : (
            client && (
              <>
                <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h1 className="text-xl font-semibold tracking-tight text-white">
                        {client.definition.name}
                      </h1>
                      {isLiveVerifiedDevice(client.device.vid, client.device.pid) ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/35">
                          <CheckCircle2 className="h-3 w-3" />
                          Live-verified
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/35">
                          <HelpCircle className="h-3 w-3" />
                          Unverified
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {client.device.interfaceInfo ?? ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={handleReportDevice}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Report this device
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => void connectToDevice(createTransport(mode), client.device)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                      {t.refreshDevice}
                    </button>
                  </div>
                </header>

                {tab === 'performance' && (
                  <PerformanceTab
                    definition={client.definition}
                    snapshot={snapshot}
                    busy={busy}
                    inTauri={inTauri}
                    onSetDpi={handleSetDpi}
                    onSetDpiStages={handleSetDpiStages}
                    onSetPollingRate={handleSetPollingRate}
                    onSetLod={handleSetLod}
                    onSetScrollMode={handleSetScrollMode}
                    onSetScrollAccel={handleSetScrollAccel}
                    onSetScrollSmartReel={handleSetScrollSmartReel}
                    onSetRapidTrigger={handleSetRapidTrigger}
                  />
                )}
                {tab === 'buttons' && (
                  <ButtonsTab
                    client={client}
                    snapshot={snapshot}
                    busy={busy}
                    onSelectProfile={handleSelectProfile}
                    onBeforeWrite={confirmOnboardWrite}
                    onError={setErrorMsg}
                  />
                )}
                {tab === 'audio' && (
                  <AudioTab
                    busy={busy}
                    onSetSidetone={handleSetSidetone}
                    onSetEq={handleSetEq}
                  />
                )}
                {tab === 'lighting' && (
                  <LightingTab
                    definition={client.definition}
                    snapshot={snapshot}
                    busy={busy}
                    onSetBrightness={handleSetBrightness}
                    onSetLighting={handleSetLighting}
                    onSetGameMode={handleSetGameMode}
                  />
                )}
                {tab === 'power' && (
                  <PowerTab
                    snapshot={snapshot}
                    busy={busy}
                    onRefreshBattery={handleRefreshBattery}
                    onSetIdleTime={handleSetIdleTime}
                    onSetLowBattery={handleSetLowBattery}
                  />
                )}
                {tab === 'diagnostics' && (
                  <DiagnosticsTab
                    device={client.device}
                    definition={client.definition}
                    snapshot={snapshot}
                    backupSnapshot={backupSnapshot}
                    busy={busy}
                    logs={logs}
                    onClearLogs={() => setLogs([])}
                    onExportDiagnostics={handleExportDiagnostics}
                    onReportDevice={handleReportDevice}
                    onExportProfile={handleExportProfile}
                    onImportProfile={handleImportProfile}
                    onRestoreSnapshot={handleRestoreSnapshot}
                  />
                )}
              </>
            )
          )}
        </div>
      </main>

      {/* Floating viewport-fixed toast notification (always visible regardless of scroll) */}
      {toast && (
        <div
          key={toast.id}
          role="alert"
          onMouseEnter={() => setToastHovered(true)}
          onMouseLeave={() => setToastHovered(false)}
          className={`animate-toast fixed right-5 bottom-5 z-50 w-[min(28rem,calc(100vw-2.5rem))] rounded-2xl border p-4 shadow-2xl shadow-black/70 backdrop-blur-md ${
            toast.variant === 'experimental'
              ? 'border-amber-500/50 bg-[#17130d]/95 text-amber-100'
              : toast.variant === 'success'
                ? 'border-emerald-500/45 bg-[#0e1914]/95 text-emerald-100'
                : 'border-red-500/50 bg-[#1b1012]/95 text-red-100'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                toast.variant === 'experimental'
                  ? 'bg-amber-500/15 text-amber-400'
                  : toast.variant === 'success'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-red-500/15 text-red-400'
              }`}
            >
              {toast.variant === 'experimental' ? (
                <FlaskConical className="h-4 w-4" />
              ) : toast.variant === 'success' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold">
                {toast.variant === 'experimental'
                  ? 'Experimental feature locked'
                  : toast.variant === 'success'
                    ? 'Experimental writes enabled'
                    : 'Action failed'}
              </div>
              <p className="mt-1 text-xs leading-relaxed opacity-90">{toast.message}</p>

              {toast.variant === 'experimental' && !appSettings.allow_experimental_writes && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleEnableExperimentalFromToast()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 active:scale-[0.98]"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    Enable Experimental
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('settings');
                      setToast(null);
                      setToastHovered(false);
                    }}
                    className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20"
                  >
                    Open Settings
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setToast(null);
                setToastHovered(false);
              }}
              aria-label="Dismiss notification"
              className="rounded-lg p-1 opacity-70 transition hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* One-time Synapse-aware confirmation dialog before the first onboard (VARSTORE) write */}
      {synapseConfirmPending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="synapse-confirm-title"
            className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#11151c] p-6 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 id="synapse-confirm-title" className="text-sm font-semibold text-white">
                  Razer Synapse is running
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                  Detected active Synapse processes:{' '}
                  <span className="font-mono text-amber-200">
                    {synapseConflicts.slice(0, 3).join(', ')}
                  </span>
                  . Writing onboard (<code className="text-zinc-200">VARSTORE</code>) settings while
                  Synapse is running may cause Synapse to overwrite your changes or conflict over
                  USB HID.
                </p>
                <p className="mt-2 text-[11px] text-zinc-400">
                  Recommended: exit Razer Synapse from the system tray before writing onboard
                  settings, or continue anyway for this session.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => resolveSynapseConfirm(false)}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-600 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => resolveSynapseConfirm(true)}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300"
              >
                Write anyway (this session)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
