import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sliders,
  Plus,
  Trash2,
  Check,
  Zap,
  Disc,
  ArrowUpDown,
  Activity,
  Gauge,
  Monitor,
  AlertTriangle,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import {
  DPI_STAGE_COLORS,
  type DeviceDefinition,
  type DeviceSnapshot,
  type DpiStagesConfig,
  type LodPreset,
  type ScrollConfig,
} from '@razored/core';
import {
  fixWindowsMouseSettings,
  getWindowsMouseSettings,
  setWindowsMouseAcceleration,
  setWindowsMouseSpeed,
  type WindowsMouseSettings,
} from '../transports/tauri';
import { useI18n } from '../i18n';
import { ToggleSwitch } from './ToggleSwitch';

interface PerformanceTabProps {
  definition: DeviceDefinition;
  snapshot: DeviceSnapshot;
  busy: boolean;
  inTauri?: boolean;
  onSetDpi: (x: number, y: number) => Promise<void>;
  onSetDpiStages: (config: DpiStagesConfig) => Promise<void>;
  onSetPollingRate: (hz: number) => Promise<void>;
  onSetLod?: (preset: LodPreset) => Promise<void>;
  onSetScrollMode?: (mode: ScrollConfig['mode']) => Promise<void>;
  onSetScrollAccel?: (enabled: boolean) => Promise<void>;
  onSetScrollSmartReel?: (enabled: boolean) => Promise<void>;
  onSetRapidTrigger?: (downMm: number, upMm: number) => Promise<void>;
}

const QUICK_DPI = [400, 800, 1200, 1600, 2400, 3200];
const OPTIMAL_WIN_SPEED = 10;

function formatWindowsPointerSpeed(speed: number, optimalLabel: string): string {
  if (speed === OPTIMAL_WIN_SPEED) return optimalLabel;
  if (speed === 1) return `1/11 (1/20)`;
  if (speed >= 2 && speed <= 20 && speed % 2 === 0) {
    return `${speed / 2 + 1}/11 (${speed}/20)`;
  }
  return `${speed}/20`;
}

export function PerformanceTab({
  definition,
  snapshot,
  busy,
  inTauri = false,
  onSetDpi,
  onSetDpiStages,
  onSetPollingRate,
  onSetLod,
  onSetScrollMode,
  onSetScrollAccel,
  onSetScrollSmartReel,
  onSetRapidTrigger,
}: PerformanceTabProps) {
  const { t } = useI18n();

  const stageColorNames = [
    t.colorRed,
    t.colorGreen,
    t.colorBlue,
    t.colorCyan,
    t.colorYellow,
  ];

  const [dpiX, setDpiX] = useState(snapshot.dpi?.x ?? 800);
  const [dpiY, setDpiY] = useState(snapshot.dpi?.y ?? 800);
  const [splitXY, setSplitXY] = useState(
    snapshot.dpi ? snapshot.dpi.x !== snapshot.dpi.y : false
  );
  const [stages, setStages] = useState<DpiStagesConfig>(
    snapshot.dpiStages ?? {
      activeStage: 2,
      stages: [
        { x: 400, y: 400 },
        { x: 800, y: 800 },
        { x: 1600, y: 1600 },
        { x: 3200, y: 3200 },
        { x: 6400, y: 6400 },
      ],
    }
  );
  const [stagesDirty, setStagesDirty] = useState(false);
  const [asymLod, setAsymLod] = useState(
    snapshot.lod ? snapshot.lod.startsWith('asym_') : false
  );

  // Analog/Magnetic keyboard Rapid Trigger state
  const [rtDown, setRtDown] = useState(0.3);
  const [rtUp, setRtUp] = useState(0.3);

  // Windows OS pointer settings (acceleration & 6/11 pointer speed — separate from mouse memory)
  const [winMouse, setWinMouse] = useState<WindowsMouseSettings | null>(null);
  const [winSpeedDraft, setWinSpeedDraft] = useState(OPTIMAL_WIN_SPEED);
  const [winBusy, setWinBusy] = useState(false);
  const [winError, setWinError] = useState<string | null>(null);

  const loadWinMouse = useCallback(async () => {
    if (!inTauri) return;
    try {
      const next = await getWindowsMouseSettings();
      if (next) {
        setWinMouse(next);
        setWinSpeedDraft(next.pointer_speed);
        setWinError(null);
      }
    } catch (err) {
      setWinError(err instanceof Error ? err.message : String(err));
    }
  }, [inTauri]);

  useEffect(() => {
    if (!inTauri) return;
    void loadWinMouse();
    const onFocus = () => {
      void loadWinMouse();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [inTauri, loadWinMouse]);

  const handleToggleWinAccel = async (nextEnabled: boolean) => {
    if (!inTauri) return;
    setWinBusy(true);
    setWinError(null);
    try {
      const updated = await setWindowsMouseAcceleration(nextEnabled);
      if (updated) {
        setWinMouse(updated);
        setWinSpeedDraft(updated.pointer_speed);
      }
    } catch (err) {
      setWinError(err instanceof Error ? err.message : String(err));
    } finally {
      setWinBusy(false);
    }
  };

  const handleSetWinSpeed = async (speed: number) => {
    if (!inTauri) return;
    const clamped = Math.min(20, Math.max(1, Math.round(speed)));
    setWinSpeedDraft(clamped);
    setWinBusy(true);
    setWinError(null);
    try {
      const updated = await setWindowsMouseSpeed(clamped);
      if (updated) {
        setWinMouse(updated);
        setWinSpeedDraft(updated.pointer_speed);
      }
    } catch (err) {
      setWinError(err instanceof Error ? err.message : String(err));
    } finally {
      setWinBusy(false);
    }
  };

  const handleFixWinMouse = async () => {
    if (!inTauri) return;
    setWinBusy(true);
    setWinError(null);
    try {
      const updated = await fixWindowsMouseSettings();
      if (updated) {
        setWinMouse(updated);
        setWinSpeedDraft(updated.pointer_speed);
      }
    } catch (err) {
      setWinError(err instanceof Error ? err.message : String(err));
    } finally {
      setWinBusy(false);
    }
  };

  const winAccelOn = winMouse?.acceleration_enabled ?? false;
  const winSpeedNotOptimal = winMouse !== null && winMouse.pointer_speed !== OPTIMAL_WIN_SPEED;
  const winNeedsFix = winAccelOn || winSpeedNotOptimal;
  const winIssues: string[] = [];
  if (winAccelOn) winIssues.push(t.winPointerWarnAccel);
  if (winSpeedNotOptimal && winMouse) {
    winIssues.push(
      `${t.winPointerWarnSpeed} (${formatWindowsPointerSpeed(winMouse.pointer_speed, t.winSpeedOptimal)})`
    );
  }

  // Full-window Live Polling Rate Checker state
  const [testing, setTesting] = useState(false);
  const [curHz, setCurHz] = useState(0);
  const [peakHz, setPeakHz] = useState(0);
  const timestampsRef = useRef<number[]>([]);

  useEffect(() => {
    if (!testing) return;
    const onMove = (e: PointerEvent) => {
      const coalesced =
        typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const now = performance.now();
      const list = timestampsRef.current;
      for (const ev of coalesced) {
        list.push(ev.timeStamp || now);
      }
      const cutoff = now - 1000;
      while (list.length > 0 && list[0] < cutoff) list.shift();
      const hz = list.length;
      setCurHz(hz);
      setPeakHz((prev) => (hz > prev ? hz : prev));
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    const decay = window.setInterval(() => {
      const cutoff = performance.now() - 1000;
      const list = timestampsRef.current;
      while (list.length > 0 && list[0] < cutoff) list.shift();
      setCurHz(list.length);
    }, 250);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.clearInterval(decay);
    };
  }, [testing]);

  const togglePollingTest = () => {
    if (!testing) {
      timestampsRef.current = [];
      setCurHz(0);
      setPeakHz(0);
      setTesting(true);
    } else {
      setTesting(false);
    }
  };

  useEffect(() => {
    if (snapshot.dpi) {
      setDpiX(snapshot.dpi.x);
      setDpiY(snapshot.dpi.y);
      setSplitXY(snapshot.dpi.x !== snapshot.dpi.y);
    }
  }, [snapshot.dpi]);

  useEffect(() => {
    if (snapshot.dpiStages) {
      setStages(snapshot.dpiStages);
      setStagesDirty(false);
    }
  }, [snapshot.dpiStages]);

  useEffect(() => {
    if (snapshot.lod) {
      setAsymLod(snapshot.lod.startsWith('asym_'));
    }
  }, [snapshot.lod]);

  const handleDpiXChange = (val: number) => {
    setDpiX(val);
    if (!splitXY) setDpiY(val);
  };

  const applyDpi = () => {
    void onSetDpi(dpiX, splitXY ? dpiY : dpiX);
  };

  const updateStageVal = (index: number, val: number) => {
    const clamped = Math.min(definition.maxDpi, Math.max(definition.minDpi, val));
    setStages((prev) => ({
      ...prev,
      stages: prev.stages.map((st, i) => (i === index ? { x: clamped, y: clamped } : st)),
    }));
    setStagesDirty(true);
  };

  const selectStage = (stageNum: number) => {
    setStages((prev) => ({ ...prev, activeStage: stageNum }));
    setStagesDirty(true);
  };

  const addStage = () => {
    if (stages.stages.length >= 5) return;
    const last = stages.stages[stages.stages.length - 1]?.x ?? 800;
    const nextVal = Math.min(definition.maxDpi, last + 400);
    setStages((prev) => ({
      ...prev,
      stages: [...prev.stages, { x: nextVal, y: nextVal }],
    }));
    setStagesDirty(true);
  };

  const removeStage = (index: number) => {
    if (stages.stages.length <= 1) return;
    setStages((prev) => {
      const filtered = prev.stages.filter((_, i) => i !== index);
      return {
        activeStage: Math.min(prev.activeStage, filtered.length),
        stages: filtered,
      };
    });
    setStagesDirty(true);
  };

  const activeStageColor =
    DPI_STAGE_COLORS[Math.min(stages.activeStage - 1, DPI_STAGE_COLORS.length - 1)]?.hex ??
    '#22c55e';

  const symPresets: { id: LodPreset; label: string }[] = [
    { id: 'sym_1mm', label: '1 mm' },
    { id: 'sym_2mm', label: '2 mm' },
    { id: 'sym_3mm', label: '3 mm' },
  ];

  const asymPresets: { id: LodPreset; label: string }[] = [
    { id: 'asym_1_2mm', label: '1–2 mm' },
    { id: 'asym_1_3mm', label: '1–3 mm' },
    { id: 'asym_2_3mm', label: '2–3 mm' },
  ];

  return (
    <div className="animate-tab space-y-6">
      {/* Live DPI Card */}
      {definition.maxDpi > 0 && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6 transition-colors duration-200 hover:border-zinc-700/80">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                <Sliders className="h-3.5 w-3.5 text-emerald-400" />
                {t.sensorSensitivity}
              </div>
              <div className="mt-2 flex items-baseline gap-2.5 font-mono">
                <span
                  className="h-3 w-3 shrink-0 rounded-full transition-colors duration-200"
                  style={{
                    backgroundColor: activeStageColor,
                    boxShadow: `0 0 10px ${activeStageColor}`,
                  }}
                />
                <span className="text-4xl font-semibold tracking-tight text-white tabular-nums">
                  {dpiX}
                </span>
                {splitXY && (
                  <span className="text-2xl font-medium text-zinc-400 tabular-nums">× {dpiY}</span>
                )}
                <span className="text-sm text-zinc-500">DPI</span>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs text-zinc-300 select-none transition hover:border-zinc-700">
              <input
                type="checkbox"
                checked={splitXY}
                onChange={(e) => {
                  setSplitXY(e.target.checked);
                  if (!e.target.checked) setDpiY(dpiX);
                }}
                className="rounded border-zinc-700 bg-zinc-800 accent-emerald-500"
              />
              {t.splitXY}
            </label>
          </div>

          <div className="mt-6 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>{splitXY ? t.axisX : 'DPI'}</span>
                <span className="font-mono text-zinc-300">
                  {definition.minDpi} — {definition.maxDpi}
                </span>
              </div>
              <input
                type="range"
                min={definition.minDpi}
                max={definition.maxDpi}
                step={definition.dpiStep}
                value={dpiX}
                onChange={(e) => handleDpiXChange(Number(e.target.value))}
                onMouseUp={applyDpi}
                onTouchEnd={applyDpi}
                className="w-full cursor-pointer"
              />
            </div>

            {splitXY && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>{t.axisY}</span>
                  <span className="font-mono text-zinc-300">{dpiY} DPI</span>
                </div>
                <input
                  type="range"
                  min={definition.minDpi}
                  max={definition.maxDpi}
                  step={definition.dpiStep}
                  value={dpiY}
                  onChange={(e) => setDpiY(Number(e.target.value))}
                  onMouseUp={applyDpi}
                  onTouchEnd={applyDpi}
                  className="w-full cursor-pointer"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_DPI.filter((v) => v <= definition.maxDpi).map((preset) => {
                  const active = dpiX === preset && (!splitXY || dpiY === preset);
                  return (
                    <button
                      key={preset}
                      disabled={busy}
                      onClick={() => {
                        setDpiX(preset);
                        setDpiY(preset);
                        void onSetDpi(preset, preset);
                      }}
                      className={`rounded-lg px-3 py-1.5 font-mono text-xs transition-all duration-150 ${
                        active
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                          : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white hover:ring-zinc-700'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={definition.minDpi}
                  max={definition.maxDpi}
                  step={definition.dpiStep}
                  value={dpiX}
                  onChange={(e) => handleDpiXChange(Number(e.target.value))}
                  className="w-24 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none transition focus:border-emerald-500"
                />
                <button
                  disabled={busy}
                  onClick={applyDpi}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {t.apply}
                </button>
              </div>
            </div>
          </div>

          {/* Windows OS Pointer Settings (clearly labeled as OS-level, not mouse onboard memory) */}
          {inTauri && (
            <div className="mt-6 border-t border-zinc-800/80 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Monitor className="h-3.5 w-3.5 text-sky-400" />
                  <span className="text-xs font-semibold text-zinc-200">
                    {t.winPointerTitle}
                  </span>
                  <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300 ring-1 ring-sky-500/25">
                    {t.winPointerBadge}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={winBusy}
                  onClick={() => void loadWinMouse()}
                  title={t.refresh}
                  aria-label={t.refresh}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-1.5 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3 w-3 ${winBusy ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {winError && (
                <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">
                  {winError}
                </div>
              )}

              {winMouse && winNeedsFix && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5">
                  <div className="flex items-start gap-2.5 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <div className="font-semibold text-amber-100">{t.winPointerWarnTitle}</div>
                      <div className="mt-0.5 text-[11px] text-amber-200/85">
                        {winIssues.join(' • ')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={winBusy}
                    onClick={() => void handleFixWinMouse()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 active:scale-[0.98] disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    {t.winPointerFixBtn}
                  </button>
                </div>
              )}

              {winMouse && !winNeedsFix && (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2 text-[11px] text-emerald-300">
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{t.winPointerOptimalOk}</span>
                </div>
              )}

              {winMouse && (
                <div className="mt-3 divide-y divide-zinc-800/70 rounded-xl border border-zinc-800/80 bg-zinc-950/50">
                  {/* Enhance Pointer Precision (Windows Mouse Acceleration) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-zinc-100">
                          {t.winAccelTitle}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            winMouse.acceleration_enabled
                              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                              : 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                          }`}
                        >
                          {winMouse.acceleration_enabled ? t.winAccelOn : t.winAccelOff}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-500">{t.winAccelDesc}</p>
                    </div>
                    <button
                      type="button"
                      disabled={winBusy}
                      onClick={() => void handleToggleWinAccel(!winMouse.acceleration_enabled)}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
                        winMouse.acceleration_enabled
                          ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/50 hover:bg-amber-500/30'
                          : 'border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      {winMouse.acceleration_enabled ? t.winAccelDisableBtn : t.winAccelEnableBtn}
                    </button>
                  </div>

                  {/* Windows Pointer Speed (1..20, where 10 == 6/11 1:1) */}
                  <div className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-zinc-100">
                          {t.winSpeedTitle}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            winSpeedDraft === OPTIMAL_WIN_SPEED
                              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                          }`}
                        >
                          {formatWindowsPointerSpeed(winSpeedDraft, t.winSpeedOptimal)}
                        </span>
                      </div>
                      {winMouse.pointer_speed !== OPTIMAL_WIN_SPEED && (
                        <button
                          type="button"
                          disabled={winBusy}
                          onClick={() => void handleSetWinSpeed(OPTIMAL_WIN_SPEED)}
                          className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-500/40 transition hover:bg-amber-500/30 disabled:opacity-50"
                        >
                          {t.winSpeedResetBtn}
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={20}
                      step={1}
                      disabled={winBusy}
                      value={winSpeedDraft}
                      onChange={(e) => setWinSpeedDraft(Number(e.target.value))}
                      onPointerUp={(e) => {
                        const val = Number(e.currentTarget.value);
                        if (val !== winMouse.pointer_speed) {
                          void handleSetWinSpeed(val);
                        }
                      }}
                      onKeyUp={(e) => {
                        const val = Number(e.currentTarget.value);
                        if (val !== winMouse.pointer_speed) {
                          void handleSetWinSpeed(val);
                        }
                      }}
                      aria-label={t.winSpeedTitle}
                      className="mt-2.5 w-full cursor-pointer disabled:opacity-50"
                    />
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
                      <span>1/11</span>
                      <span className="text-emerald-400/90">6/11 (10)</span>
                      <span>11/11</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* DPI Stages Card with Physical LED Indicator Colors */}
      {definition.features.includes('dpiStages') && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6 transition-colors duration-200 hover:border-zinc-700/80">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">{t.dpiStagesTitle}</h3>
              <p className="mt-0.5 text-xs text-zinc-400">{t.dpiStagesDesc}</p>
            </div>
            <div className="flex items-center gap-2">
              {stages.stages.length < 5 && (
                <button
                  disabled={busy}
                  onClick={addStage}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t.addStage}
                </button>
              )}
              <button
                disabled={busy || !stagesDirty}
                onClick={() => void onSetDpiStages(stages)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                {t.saveToMemory}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {stages.stages.map((st, idx) => {
              const stageNum = idx + 1;
              const isActive = stages.activeStage === stageNum;
              const ledColor = DPI_STAGE_COLORS[idx]?.hex ?? '#22c55e';
              const ledName = stageColorNames[idx] ?? '';
              return (
                <div
                  key={stageNum}
                  onClick={() => selectStage(stageNum)}
                  style={{
                    borderColor: isActive ? ledColor : undefined,
                    boxShadow: isActive ? `0 0 22px -10px ${ledColor}` : undefined,
                  }}
                  className={`cursor-pointer rounded-xl border p-3 transition-all duration-200 ${
                    isActive
                      ? 'bg-zinc-900/90'
                      : 'border-zinc-800 bg-zinc-900/45 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full transition-shadow duration-200"
                        style={{
                          backgroundColor: ledColor,
                          boxShadow: isActive ? `0 0 8px ${ledColor}` : 'none',
                        }}
                        title={ledName}
                      />
                      <span
                        className="text-[11px] font-semibold"
                        style={{ color: isActive ? ledColor : '#a1a1aa' }}
                      >
                        {t.stageLabel} {stageNum}
                      </span>
                    </div>
                    {stages.stages.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeStage(idx);
                        }}
                        className="rounded p-0.5 text-zinc-600 transition hover:text-red-400"
                        title={t.removeStage}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-500">{ledName}</div>
                  <input
                    type="number"
                    min={definition.minDpi}
                    max={definition.maxDpi}
                    step={definition.dpiStep}
                    value={st.x}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => updateStageVal(idx, Number(e.target.value))}
                    className="mt-2 w-full rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-1 font-mono text-sm font-semibold text-white outline-none transition focus:border-emerald-500"
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Analog / Magnetic Keyboard Actuation & Rapid Trigger */}
      {definition.features.includes('rapidTrigger') && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Gauge className="h-4 w-4 text-emerald-400" />
                Rapid Trigger & Actuation
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Huntsman V3 Pro / Analog optical switch sensitivity (0.1 – 1.0 mm).
              </p>
            </div>
            <button
              disabled={busy}
              onClick={() => void onSetRapidTrigger?.(rtDown, rtUp)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {t.apply}
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-xs text-zinc-400">
                <span>Press Sensitivity (Downstroke)</span>
                <span className="font-mono text-emerald-300">{rtDown.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.1}
                value={rtDown}
                onChange={(e) => setRtDown(Number(e.target.value))}
                className="mt-2 w-full cursor-pointer"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs text-zinc-400">
                <span>Release Sensitivity (Upstroke)</span>
                <span className="font-mono text-emerald-300">{rtUp.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.1}
                value={rtUp}
                onChange={(e) => setRtUp(Number(e.target.value))}
                className="mt-2 w-full cursor-pointer"
              />
            </div>
          </div>
        </section>
      )}

      {/* Pixel-Aligned Polling Rate & Smart Tracking LOD Row */}
      {(definition.pollingRates.length > 0 || definition.features.includes('lod')) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {definition.pollingRates.length > 0 && (
            <section className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6 transition-colors duration-200 hover:border-zinc-700/80">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Zap className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="truncate">{t.pollingRateTitle}</span>
                  </div>
                  {snapshot.pollingRate && (
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                      {snapshot.pollingRate} Hz
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 min-h-[32px] text-xs text-zinc-400">
                  {t.pollingRateDesc}
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  {definition.pollingRates.map((hz) => {
                    const active = snapshot.pollingRate === hz;
                    return (
                      <button
                        key={hz}
                        disabled={busy}
                        onClick={() => void onSetPollingRate(hz)}
                        className={`min-w-[74px] flex-1 whitespace-nowrap rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold transition-all duration-150 ${
                          active
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-[0_0_20px_-6px_rgba(34,197,94,0.45)]'
                            : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                        }`}
                      >
                        {hz} <span className="text-xs font-normal opacity-70">Hz</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="mt-4 border-t border-zinc-800/60 pt-3 font-mono text-[11px] text-zinc-500">
                {snapshot.pollingRate
                  ? `Latency: ${(1000 / snapshot.pollingRate).toFixed(2)} ms`
                  : 'USB HID Report Rate'}
              </div>
            </section>
          )}

          {/* Smart Tracking / Lift-Off Distance (LOD) — Aligned with Polling Rate */}
          {definition.features.includes('lod') && (
            <section className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6 transition-colors duration-200 hover:border-zinc-700/80">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <ArrowUpDown className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="truncate">{t.lodTitle}</span>
                  </div>
                  {snapshot.lod && (
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                      {[...symPresets, ...asymPresets].find((x) => x.id === snapshot.lod)?.label}
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 min-h-[32px] text-xs text-zinc-400">
                  {t.lodDesc}
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  {(asymLod ? asymPresets : symPresets).map((p) => {
                    const active = snapshot.lod === p.id;
                    return (
                      <button
                        key={p.id}
                        disabled={busy}
                        onClick={() => void onSetLod?.(p.id)}
                        className={`min-w-[74px] flex-1 whitespace-nowrap rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold transition-all duration-150 ${
                          active
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-[0_0_20px_-6px_rgba(34,197,94,0.45)]'
                            : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Asymmetric Cut-Off Toggle moved cleanly to the bottom */}
              <div className="mt-4 flex items-center justify-between border-t border-zinc-800/60 pt-3">
                <span className="text-xs text-zinc-400">{t.lodAsymmetric}</span>
                <ToggleSwitch checked={asymLod} onChange={setAsymLod} disabled={busy} />
              </div>
            </section>
          )}
        </div>
      )}

      {/* Full-Window Live Polling Rate Checker (Directly under Polling Rate & LOD) */}
      {definition.category === 'mouse' && (
        <section
          className={`rounded-2xl border p-5 transition-all duration-200 ${
            testing
              ? 'border-emerald-500/50 bg-emerald-500/[0.05]'
              : 'border-zinc-800/80 bg-[#11151c] hover:border-zinc-700/80'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Activity className="h-4 w-4 text-emerald-400" />
                {t.pollingCheckerTitle}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {testing
                  ? '● ' + t.pollingCheckerDesc
                  : t.pollingCheckerDesc}
              </p>
            </div>

            <div className="flex items-center gap-6">
              <div className="flex items-baseline gap-6 font-mono">
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    {t.pollingCurrent}
                  </div>
                  <div className="text-2xl font-semibold text-white tabular-nums">
                    {curHz} <span className="text-xs font-normal text-zinc-500">Hz</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    {t.pollingPeak}
                  </div>
                  <div className="text-2xl font-semibold text-emerald-300 tabular-nums">
                    {peakHz} <span className="text-xs font-normal text-zinc-500">Hz</span>
                  </div>
                </div>
              </div>

              <button
                onClick={togglePollingTest}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition active:scale-[0.98] ${
                  testing
                    ? 'bg-red-500/20 text-red-300 ring-1 ring-red-500/40 hover:bg-red-500/30'
                    : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                }`}
              >
                {testing ? t.pollingCheckerStop : t.pollingCheckerStart}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Smart Scroll Wheel (Basilisk V3 / Naga V2 Pro) */}
      {definition.features.includes('scrollMode') && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6 transition-colors duration-200 hover:border-zinc-700/80">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Disc className="h-4 w-4 text-emerald-400" />
            {t.scrollWheelTitle}
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">{t.scrollWheelDesc}</p>

          <div className="mt-4 flex flex-wrap gap-2">
            {(['tactile', 'freespin'] as const).map((m) => {
              const active = (snapshot.scroll?.mode ?? 'tactile') === m;
              return (
                <button
                  key={m}
                  disabled={busy}
                  onClick={() => void onSetScrollMode?.(m)}
                  className={`flex-1 rounded-xl border px-4 py-2.5 text-xs font-semibold transition-all duration-150 ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  {m === 'tactile' ? t.scrollTactile : t.scrollFreespin}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-6">
            <div className="flex items-center gap-2.5 text-xs text-zinc-300">
              <ToggleSwitch
                checked={snapshot.scroll?.smartReel ?? false}
                onChange={(v) => void onSetScrollSmartReel?.(v)}
                disabled={busy}
              />
              <span>{t.scrollSmartReel}</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-zinc-300">
              <ToggleSwitch
                checked={snapshot.scroll?.acceleration ?? false}
                onChange={(v) => void onSetScrollAccel?.(v)}
                disabled={busy}
              />
              <span>{t.scrollAcceleration}</span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
