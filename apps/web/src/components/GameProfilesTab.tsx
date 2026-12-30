import { useEffect, useState } from 'react';
import { Gamepad2, Plus, Trash2, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  listRunningProcesses,
  type AppSettings,
  type GameProfile,
} from '../transports/tauri';
import { ToggleSwitch } from './ToggleSwitch';

interface GameProfilesTabProps {
  settings: AppSettings;
  activeProfileId: string | null;
  inTauri: boolean;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
}

export function GameProfilesTab({
  settings,
  activeProfileId,
  inTauri,
  onUpdateSettings,
}: GameProfilesTabProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [processName, setProcessName] = useState('');
  const [dpi, setDpi] = useState(800);
  const [pollingRate, setPollingRate] = useState(1000);
  const [processes, setProcesses] = useState<string[]>([]);

  const loadProcesses = async () => {
    if (!inTauri) return;
    const list = await listRunningProcesses().catch(() => []);
    setProcesses(list);
  };

  useEffect(() => {
    void loadProcesses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inTauri]);

  const handleAdd = async () => {
    const cleanProc = processName.trim();
    if (!cleanProc) return;
    const cleanName = name.trim() || cleanProc.replace(/\.exe$/i, '');
    const nextProfile: GameProfile = {
      id: `gp-${Date.now()}`,
      name: cleanName,
      process_name: cleanProc,
      dpi: Math.min(35000, Math.max(100, dpi)),
      polling_rate: pollingRate,
      enabled: true,
    };
    await onUpdateSettings({
      ...settings,
      game_profiles: [...settings.game_profiles, nextProfile],
    });
    setName('');
    setProcessName('');
  };

  const handleToggleProfile = async (id: string, enabled: boolean) => {
    await onUpdateSettings({
      ...settings,
      game_profiles: settings.game_profiles.map((p) => (p.id === id ? { ...p, enabled } : p)),
    });
  };

  const handleDelete = async (id: string) => {
    await onUpdateSettings({
      ...settings,
      game_profiles: settings.game_profiles.filter((p) => p.id !== id),
    });
  };

  return (
    <div className="animate-tab space-y-6">
      {/* Master Header */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Gamepad2 className="h-4 w-4 text-emerald-400" />
              {t.gameProfilesTitle}
            </div>
            <p className="mt-1 text-xs text-zinc-400">{t.gameProfilesDesc}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-300">{t.gameProfilesEnable}</span>
            <ToggleSwitch
              checked={settings.game_profiles_enabled}
              onChange={(v) => void onUpdateSettings({ ...settings, game_profiles_enabled: v })}
              disabled={!inTauri}
            />
          </div>
        </div>
      </section>

      {/* Add Profile Form */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">{t.profileName}</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Counter-Strike 2"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">{t.processName}</label>
            <input
              type="text"
              value={processName}
              onChange={(e) => setProcessName(e.target.value)}
              placeholder="cs2.exe"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">DPI</label>
            <input
              type="number"
              min={100}
              max={35000}
              step={50}
              value={dpi}
              onChange={(e) => setDpi(Number(e.target.value))}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">Polling Rate (Hz)</label>
            <select
              value={pollingRate}
              onChange={(e) => setPollingRate(Number(e.target.value))}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
            >
              {[125, 250, 500, 1000, 2000, 4000, 8000].map((hz) => (
                <option key={hz} value={hz}>
                  {hz} Hz
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          {inTauri && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    setProcessName(e.target.value);
                    if (!name) setName(e.target.value.replace(/\.exe$/i, ''));
                  }
                }}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-300 outline-none focus:border-emerald-500"
              >
                <option value="">{t.pickRunningApp}</option>
                {processes.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void loadProcesses()}
                className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 hover:text-white"
                title={t.refresh}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            disabled={!processName.trim()}
            onClick={() => void handleAdd()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.addGameProfile}
          </button>
        </div>
      </section>

      {/* Profiles List */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        {settings.game_profiles.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">{t.noGameProfiles}</div>
        ) : (
          <div className="space-y-2.5">
            {settings.game_profiles.map((prof) => {
              const isActive = activeProfileId === prof.id;
              return (
                <div
                  key={prof.id}
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border px-4 py-3 transition ${
                    isActive
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-zinc-800/80 bg-zinc-950/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{prof.name}</span>
                      {isActive && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          {t.activeProfileBadge}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-zinc-500">
                      {prof.process_name} • {prof.dpi} DPI • {prof.polling_rate} Hz
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <ToggleSwitch
                      checked={prof.enabled}
                      onChange={(v) => void handleToggleProfile(prof.id, v)}
                    />
                    <button
                      onClick={() => void handleDelete(prof.id)}
                      className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-900 hover:text-red-400"
                      title={t.deleteProfile}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
