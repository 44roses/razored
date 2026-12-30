import { useState, useEffect } from 'react';
import { Battery, BatteryCharging, Moon, AlertTriangle, RefreshCw } from 'lucide-react';
import type { DeviceSnapshot } from '@razored/core';
import { useI18n } from '../i18n';

interface PowerTabProps {
  snapshot: DeviceSnapshot;
  busy: boolean;
  onRefreshBattery: () => Promise<void>;
  onSetIdleTime: (seconds: number) => Promise<void>;
  onSetLowBattery: (percent: number) => Promise<void>;
}

export function PowerTab({
  snapshot,
  busy,
  onRefreshBattery,
  onSetIdleTime,
  onSetLowBattery,
}: PowerTabProps) {
  const { t } = useI18n();
  const [idleMin, setIdleMin] = useState(
    snapshot.idleTimeSeconds ? Math.max(1, Math.round(snapshot.idleTimeSeconds / 60)) : 5
  );
  const [lowBat, setLowBat] = useState(
    snapshot.lowBatteryPercent ? Math.min(25, Math.max(5, snapshot.lowBatteryPercent)) : 15
  );

  useEffect(() => {
    if (snapshot.idleTimeSeconds != null) {
      setIdleMin(Math.max(1, Math.round(snapshot.idleTimeSeconds / 60)));
    }
  }, [snapshot.idleTimeSeconds]);

  useEffect(() => {
    if (snapshot.lowBatteryPercent != null) {
      setLowBat(Math.min(25, Math.max(5, snapshot.lowBatteryPercent)));
    }
  }, [snapshot.lowBatteryPercent]);

  const pct = snapshot.batteryPercent ?? 0;
  const barColor =
    pct <= 15 ? 'bg-red-500' : pct <= 35 ? 'bg-amber-400' : 'bg-emerald-500';

  return (
    <div className="animate-tab space-y-6">
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
              {snapshot.charging ? (
                <BatteryCharging className="h-4 w-4 text-emerald-400" />
              ) : (
                <Battery className="h-4 w-4 text-emerald-400" />
              )}
              {t.batteryCharge}
            </div>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="font-mono text-4xl font-semibold text-white tabular-nums">
                {snapshot.batteryPercent !== null ? `${snapshot.batteryPercent}%` : '—'}
              </span>
              {snapshot.charging && (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  {t.charging}
                </span>
              )}
            </div>
          </div>

          <button
            disabled={busy}
            onClick={() => void onRefreshBattery()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            {t.refresh}
          </button>
        </div>

        <div className="mt-5 h-3 w-full overflow-hidden rounded-full bg-zinc-900 ring-1 ring-zinc-800">
          <div
            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Moon className="h-4 w-4 text-emerald-400" />
              {t.sleepMode}
            </div>
            <span className="font-mono text-sm font-semibold text-emerald-300">
              {idleMin} {t.minUnit}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">{t.sleepModeDesc}</p>
          <input
            type="range"
            min={1}
            max={15}
            step={1}
            value={idleMin}
            onChange={(e) => setIdleMin(Number(e.target.value))}
            onMouseUp={() => void onSetIdleTime(idleMin * 60)}
            onTouchEnd={() => void onSetIdleTime(idleMin * 60)}
            className="mt-5 w-full cursor-pointer"
          />
          <div className="mt-1 flex justify-between font-mono text-[11px] text-zinc-500">
            <span>1 {t.minUnit}</span>
            <span>5 {t.minUnit}</span>
            <span>10 {t.minUnit}</span>
            <span>15 {t.minUnit}</span>
          </div>
        </section>

        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              {t.powerSaving}
            </div>
            <span className="font-mono text-sm font-semibold text-amber-300">{lowBat}%</span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">{t.powerSavingDesc}</p>
          <input
            type="range"
            min={5}
            max={25}
            step={5}
            value={lowBat}
            onChange={(e) => setLowBat(Number(e.target.value))}
            onMouseUp={() => void onSetLowBattery(lowBat)}
            onTouchEnd={() => void onSetLowBattery(lowBat)}
            className="mt-5 w-full cursor-pointer"
          />
          <div className="mt-1 flex justify-between font-mono text-[11px] text-zinc-500">
            <span>5%</span>
            <span>10%</span>
            <span>15%</span>
            <span>20%</span>
            <span>25%</span>
          </div>
        </section>
      </div>
    </div>
  );
}
