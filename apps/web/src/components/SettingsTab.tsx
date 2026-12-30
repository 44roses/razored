import { useState } from 'react';
import { Settings, Check, FlaskConical, ShieldCheck, Zap } from 'lucide-react';
import { useI18n } from '../i18n';
import { type AppSettings, type SmartPollingSettings } from '../transports/tauri';
import { ToggleSwitch } from './ToggleSwitch';

interface SettingsTabProps {
  settings: AppSettings;
  inTauri: boolean;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
}

export function SettingsTab({ settings, inTauri, onUpdateSettings }: SettingsTabProps) {
  const { t } = useI18n();
  const [savedNotice, setSavedNotice] = useState(false);

  const patch = async (partial: Partial<AppSettings>) => {
    try {
      await onUpdateSettings({ ...settings, ...partial });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } catch {
      // Error banner is displayed by App
    }
  };

  const patchSmartPolling = async (partial: Partial<SmartPollingSettings>) => {
    await patch({
      smart_polling: {
        ...settings.smart_polling,
        ...partial,
      },
    });
  };

  const rows: {
    key: keyof AppSettings;
    title: string;
    desc: string;
    checked: boolean;
  }[] = [
    {
      key: 'start_minimized',
      title: t.settingStartMin,
      desc: t.settingStartMinDesc,
      checked: settings.start_minimized,
    },
    {
      key: 'minimize_to_tray_on_close',
      title: t.settingCloseTray,
      desc: t.settingCloseTrayDesc,
      checked: settings.minimize_to_tray_on_close,
    },
    {
      key: 'show_tray_battery',
      title: t.settingTrayBat,
      desc: t.settingTrayBatDesc,
      checked: settings.show_tray_battery,
    },
    {
      key: 'low_battery_notify',
      title: t.settingLowBatNotify,
      desc: t.settingLowBatNotifyDesc,
      checked: settings.low_battery_notify,
    },
    {
      key: 'autostart_windows',
      title: t.settingAutostart,
      desc: t.settingAutostartDesc,
      checked: settings.autostart_windows,
    },
  ];

  return (
    <div className="animate-tab space-y-5">
      {/* Zero-resident clarity banner */}
      <section className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div className="text-xs leading-relaxed text-zinc-300">
            <span className="font-semibold text-emerald-300">
              100% offline &amp; zero-resident onboard storage:
            </span>{' '}
            Razored makes zero network requests and opens zero ports. DPI, stages, polling rate,
            and sleep settings are written directly to your device&apos;s onboard memory and persist
            even when Razored is completely closed. Background tray mode is strictly optional — only
            needed for the live battery tray icon, automatic game profiles, or Smart Polling.
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Settings className="h-4 w-4 text-emerald-400" />
              {t.settingsTitle}
            </div>
            <p className="mt-1 text-xs text-zinc-400">{t.settingsDesc}</p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              {t.settingsSaved}
            </span>
          )}
        </div>

        <div className="mt-6 divide-y divide-zinc-800/70">
          {rows.map((r) => (
            <div
              key={r.key}
              className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
            >
              <div>
                <div className="text-xs font-medium text-zinc-100">{r.title}</div>
                <div className="mt-0.5 text-[11px] text-zinc-500">{r.desc}</div>
              </div>
              <ToggleSwitch
                checked={r.checked}
                disabled={!inTauri}
                onChange={(val) => void patch({ [r.key]: val } as Partial<AppSettings>)}
              />
            </div>
          ))}

          {/* Experimental hardware writes opt-in gate */}
          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-200">
                <FlaskConical className="h-3.5 w-3.5 text-amber-400" />
                Experimental hardware writes
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Unlock unverified device writes (LOD, button remap, Rapid Trigger, keyboards,
                headsets, accessories, 8KHz) with read-back verification.
              </div>
            </div>
            <ToggleSwitch
              checked={settings.allow_experimental_writes}
              onChange={(val) => void patch({ allow_experimental_writes: val })}
            />
          </div>

          {/* Battery Poll Interval */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-4">
            <div>
              <div className="text-xs font-medium text-zinc-100">{t.settingPollInterval}</div>
            </div>
            <div className="flex gap-1.5">
              {[
                { sec: 15, label: '15s' },
                { sec: 30, label: '30s' },
                { sec: 60, label: '1m' },
                { sec: 300, label: '5m' },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  disabled={!inTauri}
                  onClick={() => void patch({ battery_poll_seconds: opt.sec })}
                  className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                    settings.battery_poll_seconds === opt.sec
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                      : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Smart Polling Rate */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Zap className="h-4 w-4 text-emerald-400" />
              Smart Polling Rate
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Automatically drop polling rate on desktop or below a battery threshold. Extended
              8KHz V2 polling uses volatile RAM writes (NOSTORE), while classic polling
              (0x00/0x05) is non-volatile in Razer firmware and skipped when unchanged.
            </p>
          </div>
          <ToggleSwitch
            checked={settings.smart_polling.enabled}
            disabled={!inTauri}
            onChange={(val) => void patchSmartPolling({ enabled: val })}
          />
        </div>

        {settings.smart_polling.enabled && (
          <div className="mt-5 space-y-4 border-t border-zinc-800/70 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-zinc-300">Desktop polling rate</span>
              <div className="flex gap-1.5">
                {[125, 500, 1000].map((hz) => (
                  <button
                    key={hz}
                    disabled={!inTauri}
                    onClick={() => void patchSmartPolling({ desktop_hz: hz })}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                      settings.smart_polling.desktop_hz === hz
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
                    }`}
                  >
                    {hz} Hz
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-zinc-300">Low-battery polling rate</span>
              <div className="flex gap-1.5">
                {[125, 500, 1000].map((hz) => (
                  <button
                    key={hz}
                    disabled={!inTauri}
                    onClick={() => void patchSmartPolling({ low_battery_hz: hz })}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                      settings.smart_polling.low_battery_hz === hz
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
                    }`}
                  >
                    {hz} Hz
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-zinc-300">Drop below battery level</span>
              <div className="flex gap-1.5">
                {[10, 15, 20, 30].map((pct) => (
                  <button
                    key={pct}
                    disabled={!inTauri}
                    onClick={() => void patchSmartPolling({ low_battery_threshold: pct })}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                      settings.smart_polling.low_battery_threshold === pct
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
