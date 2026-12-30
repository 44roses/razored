import { useEffect, useState } from 'react';
import { Sparkles, Sun, Check, Info, Shield } from 'lucide-react';
import type {
  DeviceDefinition,
  DeviceSnapshot,
  LedZoneId,
  LightingConfig,
  LightingEffect,
  RgbColor,
} from '@razored/core';
import { useI18n } from '../i18n';
import { ToggleSwitch } from './ToggleSwitch';

interface LightingTabProps {
  definition: DeviceDefinition;
  snapshot: DeviceSnapshot;
  busy: boolean;
  onSetBrightness: (percent: number, zone: LedZoneId) => Promise<void>;
  onSetLighting: (cfg: LightingConfig) => Promise<void>;
  onSetGameMode?: (enabled: boolean) => Promise<void>;
}

const SWATCHES = ['#22c55e', '#ef4444', '#3b82f6', '#06b6d4', '#a855f7', '#f59e0b', '#ffffff'];

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

export function LightingTab({
  definition,
  snapshot,
  busy,
  onSetBrightness,
  onSetLighting,
  onSetGameMode,
}: LightingTabProps) {
  const { t } = useI18n();
  const [zone, setZone] = useState<LedZoneId>(0x05);
  const [brightness, setBrightness] = useState(snapshot.brightness ?? 80);
  const [effect, setEffect] = useState<LightingEffect>('static');
  const [color1, setColor1] = useState('#22c55e');
  const [color2, setColor2] = useState('#3b82f6');
  const [direction, setDirection] = useState<1 | 2>(1);
  const [speed, setSpeed] = useState<1 | 2 | 3 | 4>(2);

  useEffect(() => {
    if (snapshot.brightness != null) setBrightness(snapshot.brightness);
  }, [snapshot.brightness]);

  const hasRgb = definition.features.includes('lighting');
  const hasGameMode = definition.features.includes('gameMode');

  const effects: { id: LightingEffect; label: string }[] = [
    { id: 'none', label: t.effectNone },
    { id: 'static', label: t.effectStatic },
    { id: 'spectrum', label: t.effectSpectrum },
    { id: 'breathing_single', label: t.effectBreathingSingle },
    { id: 'breathing_dual', label: t.effectBreathingDual },
    { id: 'breathing_random', label: t.effectBreathingRandom },
    { id: 'wave', label: t.effectWave },
    { id: 'reactive', label: t.effectReactive },
    { id: 'starlight_random', label: t.effectStarlight },
  ];

  const needsColor1 = ['static', 'breathing_single', 'breathing_dual', 'reactive'].includes(effect);
  const needsColor2 = effect === 'breathing_dual';
  const needsDirection = effect === 'wave';
  const needsSpeed = ['reactive', 'starlight_random'].includes(effect);

  const applyEffect = () => {
    void onSetLighting({
      effect,
      zone,
      color1: hexToRgb(color1),
      color2: hexToRgb(color2),
      direction,
      speed,
    });
  };

  return (
    <div className="animate-tab space-y-6">
      {!hasRgb && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{t.lightingNotSupportedNote}</span>
        </div>
      )}

      {/* Keyboard Game Mode (Win Lock) */}
      {hasGameMode && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Shield className="h-4 w-4 text-emerald-400" />
                {t.gameModeTitle}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">{t.gameModeDesc}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-zinc-300">{t.gameModeWinLock}</span>
              <ToggleSwitch
                checked={snapshot.gameMode ?? false}
                disabled={busy}
                onChange={(v) => void onSetGameMode?.(v)}
              />
            </div>
          </div>
        </section>
      )}

      {/* Brightness + Zone */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sun className="h-4 w-4 text-emerald-400" />
            {t.brightness}
          </div>
          <div className="flex items-center gap-3">
            <select
              value={zone}
              onChange={(e) => setZone(Number(e.target.value) as LedZoneId)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-emerald-500"
            >
              <option value={0x05}>{t.zoneAll}</option>
              <option value={0x04}>{t.zoneLogo}</option>
              <option value={0x01}>{t.zoneScroll}</option>
              <option value={0x00}>{t.zoneUnderglow}</option>
            </select>
            <span className="w-12 text-right font-mono text-sm font-semibold text-emerald-300">
              {brightness}%
            </span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={brightness}
          onChange={(e) => setBrightness(Number(e.target.value))}
          onMouseUp={() => void onSetBrightness(brightness, zone)}
          onTouchEnd={() => void onSetBrightness(brightness, zone)}
          className="mt-4 w-full cursor-pointer"
        />
      </section>

      {/* Effects Card */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              {t.lightingTitle}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">{t.lightingDesc}</p>
          </div>
          <button
            disabled={busy}
            onClick={applyEffect}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {t.applyLighting}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {effects.map((ef) => {
            const active = effect === ef.id;
            return (
              <button
                key={ef.id}
                onClick={() => setEffect(ef.id)}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                }`}
              >
                {ef.label}
              </button>
            );
          })}
        </div>

        {(needsColor1 || needsColor2 || needsDirection || needsSpeed) && (
          <div className="mt-5 flex flex-wrap items-center gap-5 border-t border-zinc-800/80 pt-5">
            {needsColor1 && (
              <div className="space-y-2">
                <div className="text-xs text-zinc-400">{t.primaryColor}</div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={color1}
                    onChange={(e) => setColor1(e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-zinc-700 bg-transparent"
                  />
                  <div className="flex gap-1.5">
                    {SWATCHES.map((sw) => (
                      <button
                        key={sw}
                        onClick={() => setColor1(sw)}
                        className={`h-6 w-6 rounded-full ring-2 transition ${
                          color1.toLowerCase() === sw ? 'ring-white' : 'ring-transparent'
                        }`}
                        style={{ backgroundColor: sw }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {needsColor2 && (
              <div className="space-y-2">
                <div className="text-xs text-zinc-400">{t.secondaryColor}</div>
                <input
                  type="color"
                  value={color2}
                  onChange={(e) => setColor2(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-zinc-700 bg-transparent"
                />
              </div>
            )}

            {needsDirection && (
              <div className="space-y-2">
                <div className="text-xs text-zinc-400">{t.direction}</div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setDirection(1)}
                    className={`rounded-lg px-3 py-1.5 text-xs ${
                      direction === 1
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    {t.dirRight}
                  </button>
                  <button
                    onClick={() => setDirection(2)}
                    className={`rounded-lg px-3 py-1.5 text-xs ${
                      direction === 2
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    {t.dirLeft}
                  </button>
                </div>
              </div>
            )}

            {needsSpeed && (
              <div className="space-y-2">
                <div className="text-xs text-zinc-400">
                  {t.speed}: {speed}
                </div>
                <input
                  type="range"
                  min={1}
                  max={effect === 'starlight_random' ? 3 : 4}
                  step={1}
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value) as 1 | 2 | 3 | 4)}
                  className="w-32 cursor-pointer"
                />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
