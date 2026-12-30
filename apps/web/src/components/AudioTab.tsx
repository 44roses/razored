import { useState } from 'react';
import { Headphones, Mic, Sliders, Check, FlaskConical } from 'lucide-react';
import { useI18n } from '../i18n';

interface AudioTabProps {
  busy: boolean;
  onSetSidetone: (percent: number) => Promise<void>;
  onSetEq: (bandsDb: number[]) => Promise<void>;
}

const EQ_LABELS = ['31', '63', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];

const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Game: [3, 2, 1, 0, -1, 1, 3, 4, 3, 2],
  FPS: [-2, -2, -1, 0, 2, 4, 5, 5, 3, 1],
  Music: [4, 3, 1, 0, 0, 1, 2, 3, 4, 3],
  Movie: [4, 4, 2, 1, 0, 1, 2, 2, 3, 2],
};

export function AudioTab({ busy, onSetSidetone, onSetEq }: AudioTabProps) {
  const { t } = useI18n();
  const [sidetone, setSidetone] = useState(0);
  const [preset, setPreset] = useState<string>('Flat');
  const [bands, setBands] = useState<number[]>([...EQ_PRESETS.Flat]);

  const selectPreset = (name: string) => {
    setPreset(name);
    const next = [...EQ_PRESETS[name]];
    setBands(next);
    void onSetEq(next);
  };

  const updateBand = (index: number, val: number) => {
    setPreset('Custom');
    setBands((prev) => prev.map((v, i) => (i === index ? val : v)));
  };

  return (
    <div className="animate-tab space-y-6">
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <span>
          <strong className="font-semibold">Early Experimental:</strong> Headset HID audio &amp; EQ
          writes are not yet hardware-verified. Enable <em>Experimental hardware writes</em> in
          Settings to test, or export a Diagnostics report to help us verify your model.
        </span>
      </div>

      {/* Sidetone (Mic Monitoring) */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Mic className="h-4 w-4 text-emerald-400" />
              Sidetone (Mic Monitoring)
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Hardware microphone self-monitoring level directly on the headset.
            </p>
          </div>
          <span className="font-mono text-sm font-semibold text-emerald-300">{sidetone}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={sidetone}
          onChange={(e) => setSidetone(Number(e.target.value))}
          onMouseUp={() => void onSetSidetone(sidetone)}
          onTouchEnd={() => void onSetSidetone(sidetone)}
          className="mt-4 w-full cursor-pointer"
        />
      </section>

      {/* 10-Band Equalizer */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sliders className="h-4 w-4 text-emerald-400" />
              10-Band Hardware Equalizer
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Presets and custom frequency gain (-12 dB to +12 dB) for BlackShark / Kraken headsets.
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() => void onSetEq(bands)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {t.apply}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {Object.keys(EQ_PRESETS).map((name) => (
            <button
              key={name}
              disabled={busy}
              onClick={() => selectPreset(name)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                preset === name
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                  : 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 hover:text-white'
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-5 gap-3 sm:grid-cols-10">
          {bands.map((db, i) => (
            <div
              key={EQ_LABELS[i]}
              className="flex flex-col items-center rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-2 py-3"
            >
              <span className="font-mono text-[10px] text-emerald-300">
                {db > 0 ? `+${db}` : db}
              </span>
              <input
                type="range"
                min={-12}
                max={12}
                step={1}
                value={db}
                onChange={(e) => updateBand(i, Number(e.target.value))}
                className="my-3 h-24 w-4 cursor-pointer [writing-mode:vertical-lr] [direction:rtl]"
              />
              <span className="font-mono text-[10px] text-zinc-500">{EQ_LABELS[i]}</span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2.5 text-[11px] text-zinc-400">
          <Headphones className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>
            Spatial Audio (Windows Sonic / Dolby Atmos) is configured in Windows Sound settings without needing Synapse background audio drivers.
          </span>
        </div>
      </section>
    </div>
  );
}
