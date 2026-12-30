import { useEffect, useMemo, useState } from 'react';
import { Search, Mouse, Keyboard, Cpu, Headphones } from 'lucide-react';
import {
  getCachedDeviceRegistry,
  loadDeviceRegistry,
  type DeviceCategory,
  type DeviceDefinition,
} from '@razored/core';
import { useI18n } from '../i18n';

export function CatalogTab() {
  const { t } = useI18n();
  const [devices, setDevices] = useState<DeviceDefinition[]>(() => getCachedDeviceRegistry());
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | DeviceCategory>('all');

  useEffect(() => {
    let active = true;
    void loadDeviceRegistry().then((list) => {
      if (active) setDevices(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const counts = useMemo(() => {
    return {
      all: devices.length,
      mouse: devices.filter((d) => d.category === 'mouse').length,
      keyboard: devices.filter((d) => d.category === 'keyboard').length,
      headset: devices.filter((d) => d.category === 'headset').length,
      accessory: devices.filter((d) => d.category === 'accessory').length,
    };
  }, [devices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices.filter((d) => {
      if (category !== 'all' && d.category !== category) return false;
      if (!q) return true;
      const pidHex = d.pid.toString(16).padStart(4, '0');
      return (
        d.name.toLowerCase().includes(q) ||
        d.model.toLowerCase().includes(q) ||
        pidHex.includes(q.replace('0x', ''))
      );
    });
  }, [category, devices, query]);

  const catButtons: { id: 'all' | DeviceCategory; label: string; count: number }[] = [
    { id: 'all', label: t.catAll, count: counts.all },
    { id: 'mouse', label: t.catMouse, count: counts.mouse },
    { id: 'keyboard', label: t.catKeyboard, count: counts.keyboard },
    { id: 'headset', label: 'Audio / Headsets', count: counts.headset },
    { id: 'accessory', label: t.catAccessory, count: counts.accessory },
  ];

  return (
    <div className="animate-tab space-y-5">
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <h2 className="text-base font-semibold text-white">
          {t.catalogTitle} ({devices.length})
        </h2>
        <p className="mt-1 text-xs text-zinc-400">{t.catalogDesc}</p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pr-3 pl-9 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {catButtons.map((b) => (
              <button
                key={b.id}
                onClick={() => setCategory(b.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  category === b.id
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                    : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
                }`}
              >
                {b.label} <span className="font-mono opacity-60">{b.count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid max-h-[520px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
          {filtered.map((dev) => {
            const Icon =
              dev.category === 'mouse'
                ? Mouse
                : dev.category === 'keyboard'
                ? Keyboard
                : dev.category === 'headset'
                ? Headphones
                : Cpu;
            return (
              <div
                key={dev.pid}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0 text-emerald-400/80" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-zinc-100">{dev.name}</div>
                    <div className="mt-0.5 flex flex-wrap gap-1.5 font-mono text-[10px] text-zinc-500">
                      <span>1532:{dev.pid.toString(16).toUpperCase().padStart(4, '0')}</span>
                      {dev.maxDpi > 0 && <span>• {dev.maxDpi} DPI</span>}
                      {dev.features.includes('audio') && <span>• Audio/EQ</span>}
                      {dev.features.includes('lighting') && <span>• RGB</span>}
                      {dev.wireless && <span>• Wireless</span>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
