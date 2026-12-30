import { useEffect, useState } from 'react';
import { MousePointerClick, Check, Layers, RefreshCw, Keyboard, HelpCircle } from 'lucide-react';
import {
  COMMON_HID_KEYS,
  COMMON_MEDIA_USAGES,
  DPI_STAGE_COLORS,
  DPI_SWITCH_MODES,
  HID_MODIFIERS,
  PROFILE_SWITCH_MODES,
  STANDARD_MOUSE_BUTTONS,
  type ButtonAction,
  type DeviceSnapshot,
  type RazerDeviceClient,
  type StandardMouseButtonId,
} from '@razored/core';
import { useI18n } from '../i18n';
import { detectMouseShell, MouseDiagram } from './MouseDiagram';

interface ButtonsTabProps {
  client: RazerDeviceClient;
  snapshot: DeviceSnapshot;
  busy: boolean;
  onSelectProfile: (slot: number) => Promise<void>;
  onBeforeWrite?: () => Promise<boolean>;
  onError?: (msg: string | null) => void;
}

type ActionKind = ButtonAction['type'];

// Compact ANSI keyboard rows for visual key selection (HID usage code + label)
const KEYBOARD_ROWS: Array<Array<{ label: string; code: number; w?: string }>> = [
  [
    { label: 'ESC', code: 0x29 },
    { label: 'F1', code: 0x3a },
    { label: 'F2', code: 0x3b },
    { label: 'F3', code: 0x3c },
    { label: 'F4', code: 0x3d },
    { label: 'F5', code: 0x3e },
    { label: 'F6', code: 0x3f },
    { label: 'F7', code: 0x40 },
    { label: 'F8', code: 0x41 },
    { label: 'F9', code: 0x42 },
    { label: 'F10', code: 0x43 },
    { label: 'F11', code: 0x44 },
    { label: 'F12', code: 0x45 },
  ],
  [
    { label: '1', code: 0x1e },
    { label: '2', code: 0x1f },
    { label: '3', code: 0x20 },
    { label: '4', code: 0x21 },
    { label: '5', code: 0x22 },
    { label: '6', code: 0x23 },
    { label: '7', code: 0x24 },
    { label: '8', code: 0x25 },
    { label: '9', code: 0x26 },
    { label: '0', code: 0x27 },
    { label: 'BKSP', code: 0x2a, w: 'col-span-2' },
  ],
  [
    { label: 'TAB', code: 0x2b },
    { label: 'Q', code: 0x14 },
    { label: 'W', code: 0x1a },
    { label: 'E', code: 0x08 },
    { label: 'R', code: 0x15 },
    { label: 'T', code: 0x17 },
    { label: 'Y', code: 0x1c },
    { label: 'U', code: 0x18 },
    { label: 'I', code: 0x0c },
    { label: 'O', code: 0x12 },
    { label: 'P', code: 0x13 },
  ],
  [
    { label: 'CAPS', code: 0x39 },
    { label: 'A', code: 0x04 },
    { label: 'S', code: 0x16 },
    { label: 'D', code: 0x07 },
    { label: 'F', code: 0x09 },
    { label: 'G', code: 0x0a },
    { label: 'H', code: 0x0b },
    { label: 'J', code: 0x0d },
    { label: 'K', code: 0x0e },
    { label: 'L', code: 0x0f },
    { label: 'ENTER', code: 0x28 },
  ],
  [
    { label: 'Z', code: 0x1d },
    { label: 'X', code: 0x1b },
    { label: 'C', code: 0x06 },
    { label: 'V', code: 0x19 },
    { label: 'B', code: 0x05 },
    { label: 'N', code: 0x11 },
    { label: 'M', code: 0x10 },
    { label: 'SPACE', code: 0x2c, w: 'flex-[2]' },
  ],
];

function formatModifierPrefix(mask: number): string {
  const parts: string[] = [];
  if (mask & HID_MODIFIERS.LCTRL) parts.push('Ctrl');
  if (mask & HID_MODIFIERS.LSHIFT) parts.push('Shift');
  if (mask & HID_MODIFIERS.LALT) parts.push('Alt');
  if (mask & HID_MODIFIERS.LGUI) parts.push('Win');
  return parts.length > 0 ? `${parts.join(' + ')} + ` : '';
}

export function ButtonsTab({
  client,
  snapshot,
  busy,
  onSelectProfile,
  onBeforeWrite,
  onError,
}: ButtonsTabProps) {
  const { t } = useI18n();
  const isKeyboard = client.definition.category === 'keyboard';
  const shell = detectMouseShell(client.definition.name);

  const [hypershift, setHypershift] = useState(false);
  const [selectedBtn, setSelectedBtn] = useState<StandardMouseButtonId>(1);
  const [selectedKeyCode, setSelectedKeyCode] = useState<number>(0x1a); // W
  const [selectedKeyLabel, setSelectedKeyLabel] = useState<string>('W');
  const [mappings, setMappings] = useState<Record<number, ButtonAction | null>>({});
  const [loading, setLoading] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const [kind, setKind] = useState<ActionKind>('mouse');
  const [mouseTarget, setMouseTarget] = useState<number>(1);
  const [hidKey, setHidKey] = useState<number>(0x04);
  const [modMask, setModMask] = useState<number>(0);
  const [dpiMode, setDpiMode] = useState<number>(DPI_SWITCH_MODES.CYCLE);
  const [profileMode, setProfileMode] = useState<number>(PROFILE_SWITCH_MODES.UP);
  const [mediaIdx, setMediaIdx] = useState<number>(0);

  const activeProfile = snapshot.activeProfile ?? 1;
  const maxProfiles = snapshot.maxProfiles ?? 1;

  const activeStageIdx = (snapshot.dpiStages?.activeStage ?? 2) - 1;
  const ledColor = DPI_STAGE_COLORS[Math.max(0, Math.min(4, activeStageIdx))]?.hex ?? '#22c55e';

  const btnLabel = (id: StandardMouseButtonId): string => {
    switch (id) {
      case 1: return t.btnLmb;
      case 2: return t.btnRmb;
      case 3: return t.btnMmb;
      case 4: return t.btnBack;
      case 5: return t.btnForward;
      case 9: return t.btnScrollUp;
      case 10: return t.btnScrollDown;
    }
  };

  const btnTag = (id: StandardMouseButtonId): string => {
    switch (id) {
      case 1: return 'M1';
      case 2: return 'M2';
      case 3: return 'M3';
      case 4: return 'M4';
      case 5: return 'M5';
      case 9: return 'Scroll ↑';
      case 10: return 'Scroll ↓';
    }
  };

  const describeAction = (id: StandardMouseButtonId, a: ButtonAction | null | undefined): string => {
    if (!a) return btnLabel(id);
    switch (a.type) {
      case 'disabled': return t.actionDisabled;
      case 'mouse':
        return btnLabel(a.buttonId as StandardMouseButtonId) ?? `Button ${a.buttonId}`;
      case 'keyboard': {
        const k =
          COMMON_HID_KEYS.find((x) => x.code === a.hidKeycode)?.label ??
          `0x${a.hidKeycode.toString(16).toUpperCase()}`;
        return `${formatModifierPrefix(a.modifierMask)}${k}`;
      }
      case 'dpi_switch':
        if (a.mode === DPI_SWITCH_MODES.UP) return `${t.actionDpi} ↑`;
        if (a.mode === DPI_SWITCH_MODES.DOWN) return `${t.actionDpi} ↓`;
        return t.actionDpi;
      case 'profile_switch':
        if (a.mode === PROFILE_SWITCH_MODES.UP) return `${t.actionProfile} ↑`;
        if (a.mode === PROFILE_SWITCH_MODES.DOWN) return `${t.actionProfile} ↓`;
        return t.actionProfile;
      case 'media': {
        const m =
          COMMON_MEDIA_USAGES.find((x) => x.usageHi === a.usageHi && x.usageLo === a.usageLo)?.label ??
          t.actionMedia;
        return m;
      }
      case 'double_click':
        return `2× ${btnTag(a.buttonId as StandardMouseButtonId) ?? `M${a.buttonId}`}`;
      case 'hypershift':
        return 'Razer HyperShift';
      case 'raw':
        return 'Custom';
    }
  };

  const isButtonModified = (id: StandardMouseButtonId): boolean => {
    const a = mappings[id];
    if (!a) return false;
    return !(a.type === 'mouse' && a.buttonId === id);
  };

  const syncEditorFromAction = (id: StandardMouseButtonId, a: ButtonAction | null | undefined) => {
    if (!a || a.type === 'raw') {
      setKind('mouse');
      setMouseTarget(id);
      return;
    }
    setKind(a.type);
    if (a.type === 'mouse' || a.type === 'double_click') setMouseTarget(a.buttonId);
    if (a.type === 'keyboard') {
      setHidKey(a.hidKeycode);
      setModMask(a.modifierMask);
    }
    if (a.type === 'dpi_switch') setDpiMode(a.mode);
    if (a.type === 'profile_switch') setProfileMode(a.mode);
    if (a.type === 'media') {
      const idx = COMMON_MEDIA_USAGES.findIndex(
        (m) => m.usageHi === a.usageHi && m.usageLo === a.usageLo
      );
      if (idx >= 0) setMediaIdx(idx);
    }
  };

  const loadMappings = async () => {
    if (
      isKeyboard ||
      client.definition.category !== 'mouse' ||
      !client.definition.features.includes('buttons')
    ) {
      return;
    }
    setLoading(true);
    try {
      const next: Record<number, ButtonAction | null> = {};
      for (const b of STANDARD_MOUSE_BUTTONS) {
        next[b.id] = await client.getButtonMapping(b.id, hypershift, activeProfile).catch(() => null);
      }
      setMappings(next);
      syncEditorFromAction(selectedBtn, next[selectedBtn]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMappings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, hypershift, activeProfile, isKeyboard]);

  const handleSelectButton = (id: StandardMouseButtonId) => {
    setSelectedBtn(id);
    syncEditorFromAction(id, mappings[id]);
  };

  const buildAction = (): ButtonAction => {
    switch (kind) {
      case 'disabled': return { type: 'disabled' };
      case 'mouse': return { type: 'mouse', buttonId: mouseTarget };
      case 'keyboard': return { type: 'keyboard', modifierMask: modMask, hidKeycode: hidKey };
      case 'dpi_switch': return { type: 'dpi_switch', mode: dpiMode };
      case 'profile_switch': return { type: 'profile_switch', mode: profileMode };
      case 'media': {
        const m = COMMON_MEDIA_USAGES[mediaIdx] ?? COMMON_MEDIA_USAGES[0];
        return { type: 'media', usageHi: m.usageHi, usageLo: m.usageLo };
      }
      case 'double_click': return { type: 'double_click', buttonId: mouseTarget };
      case 'hypershift': return { type: 'hypershift' };
      default: return { type: 'disabled' };
    }
  };

  const handleApply = async () => {
    if (onBeforeWrite && !(await onBeforeWrite())) {
      return;
    }
    setLoading(true);
    onError?.(null);
    try {
      const action = buildAction();
      if (isKeyboard) {
        await client.setKeyboardKeyMapping(selectedKeyCode, hypershift, action, activeProfile);
      } else {
        const ok = await client.setButtonMapping(selectedBtn, hypershift, action, activeProfile);
        if (ok) {
          const fresh = await client.getButtonMapping(selectedBtn, hypershift, activeProfile).catch(() => action);
          setMappings((prev) => ({ ...prev, [selectedBtn]: fresh ?? action }));
        }
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const toggleMod = (bit: number) => {
    setModMask((m) => (m & bit ? m & ~bit : m | bit));
  };

  const actionTypes: { id: ActionKind; label: string }[] = [
    { id: 'mouse', label: t.actionMouse },
    { id: 'keyboard', label: t.actionKeyboard },
    { id: 'dpi_switch', label: t.actionDpi },
    { id: 'media', label: t.actionMedia },
    { id: 'double_click', label: t.actionDoubleClick },
    { id: 'hypershift', label: t.actionHypershift },
    { id: 'profile_switch', label: t.actionProfile },
    { id: 'disabled', label: t.actionDisabled },
  ];

  // Shared Normal / HyperShift layer switcher + circular '?' tooltip
  const layerSwitcher = (
    <div className="inline-flex items-center gap-2">
      <div className="flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950/90 p-1">
        <button
          type="button"
          onClick={() => setHypershift(false)}
          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
            !hypershift
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/35'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          {t.layerNormal}
        </button>
        <button
          type="button"
          onClick={() => setHypershift(true)}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
            hypershift
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/35'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          {t.layerHypershift}
        </button>
      </div>

      {/* Circular '?' icon with hover/focus/click explanation popover */}
      <div
        className="relative"
        onMouseEnter={() => setHelpOpen(true)}
        onMouseLeave={() => setHelpOpen(false)}
      >
        <button
          type="button"
          onClick={() => setHelpOpen((v) => !v)}
          onFocus={() => setHelpOpen(true)}
          onBlur={() => setHelpOpen(false)}
          aria-label={t.layerHypershift}
          className="flex h-6 w-6 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-400 transition hover:border-emerald-500/60 hover:text-emerald-300 focus:border-emerald-500/60 focus:text-emerald-300 focus:outline-none"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>

        {helpOpen && (
          <div
            role="tooltip"
            className="absolute bottom-full left-1/2 z-50 mb-2.5 w-72 -translate-x-1/2 rounded-xl border border-zinc-700/80 bg-[#151a24] p-3 text-left text-xs leading-relaxed text-zinc-200 shadow-2xl shadow-black/70"
          >
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
              <Layers className="h-3.5 w-3.5" />
              {t.layerHypershift}
            </div>
            <p className="text-[11.5px] text-zinc-300">{t.hypershiftTooltip}</p>
            <div className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r border-zinc-700/80 bg-[#151a24]" />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="animate-tab space-y-5">
      {/* Compact Header Card */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              {isKeyboard ? (
                <Keyboard className="h-4 w-4 text-emerald-400" />
              ) : (
                <MousePointerClick className="h-4 w-4 text-emerald-400" />
              )}
              {t.buttonsTitle}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">{t.buttonsDesc}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {maxProfiles > 1 && (
              <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
                <span className="px-2 text-[11px] text-zinc-500">{t.onboardProfile}:</span>
                {Array.from({ length: maxProfiles }, (_, i) => i + 1).map((slot) => (
                  <button
                    key={slot}
                    disabled={busy || loading}
                    onClick={() => void onSelectProfile(slot)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition ${
                      activeProfile === slot
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    #{slot}
                  </button>
                ))}
              </div>
            )}

            {isKeyboard && layerSwitcher}

            {!isKeyboard && (
              <button
                disabled={busy || loading}
                onClick={() => void loadMappings()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                {t.refresh}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Keyboard visual grid when a Keyboard is connected */}
      {isKeyboard && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-5">
          <div className="space-y-1.5">
            {KEYBOARD_ROWS.map((row, rIdx) => (
              <div key={rIdx} className="flex gap-1.5">
                {row.map((k) => {
                  const active = selectedKeyCode === k.code;
                  return (
                    <button
                      key={k.code}
                      onClick={() => {
                        setSelectedKeyCode(k.code);
                        setSelectedKeyLabel(k.label);
                      }}
                      className={`flex-1 rounded-lg border px-1.5 py-2.5 font-mono text-[11px] font-semibold transition ${
                        active
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300 shadow-[0_0_16px_-6px_rgba(34,197,94,0.6)]'
                          : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-zinc-600 hover:text-white'
                      }`}
                    >
                      {k.label}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Full-Width Synapse-Style Interactive Mouse Stage */}
      {!isKeyboard && (
        <section
          className="relative rounded-2xl border border-zinc-800/80 bg-[#11151c] px-4 py-6 sm:px-6"
          style={{
            backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          <MouseDiagram
            shell={shell}
            selectedButton={selectedBtn}
            onSelect={handleSelectButton}
            ledColor={ledColor}
            getButtonTitle={btnTag}
            getButtonAction={(id) => describeAction(id, mappings[id])}
            isButtonModified={isButtonModified}
            footer={layerSwitcher}
          />
        </section>
      )}

      {/* Action Editor (full-width clean v0.2 card below the diagram) */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div>
            <div className="text-xs text-zinc-500">
              {hypershift ? t.layerHypershift : t.layerNormal}
            </div>
            <h3 className="mt-0.5 text-base font-semibold text-white">
              {isKeyboard ? `Key: ${selectedKeyLabel}` : `${btnTag(selectedBtn)} • ${btnLabel(selectedBtn)}`}
            </h3>
          </div>
          <button
            disabled={busy || loading}
            onClick={() => void handleApply()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {t.apply}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {actionTypes.map((at) => (
            <button
              key={at.id}
              onClick={() => setKind(at.id)}
              className={`rounded-xl border px-3 py-2.5 text-center text-xs font-medium leading-tight transition ${
                kind === at.id
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
              }`}
            >
              {at.label}
            </button>
          ))}
        </div>

        {/* Sub-options per action kind */}
        <div className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
          {(kind === 'mouse' || kind === 'double_click') && (
            <div className="flex flex-wrap gap-2">
              {STANDARD_MOUSE_BUTTONS.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setMouseTarget(b.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs transition ${
                    mouseTarget === b.id
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white'
                  }`}
                >
                  {btnLabel(b.id)}
                </button>
              ))}
            </div>
          )}

          {kind === 'keyboard' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {[
                  ['Ctrl', HID_MODIFIERS.LCTRL],
                  ['Shift', HID_MODIFIERS.LSHIFT],
                  ['Alt', HID_MODIFIERS.LALT],
                  ['Win', HID_MODIFIERS.LGUI],
                ].map(([lbl, bit]) => {
                  const on = (modMask & (bit as number)) !== 0;
                  return (
                    <button
                      key={lbl as string}
                      onClick={() => toggleMod(bit as number)}
                      className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                        on
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                          : 'bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {lbl as string}
                    </button>
                  );
                })}
              </div>
              <select
                value={hidKey}
                onChange={(e) => setHidKey(Number(e.target.value))}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
              >
                {COMMON_HID_KEYS.map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.label} (0x{k.code.toString(16).toUpperCase().padStart(2, '0')})
                  </option>
                ))}
              </select>
            </div>
          )}

          {kind === 'dpi_switch' && (
            <div className="flex flex-wrap gap-2">
              {[
                ['Stage Up', DPI_SWITCH_MODES.UP],
                ['Stage Down', DPI_SWITCH_MODES.DOWN],
                ['Cycle Stages', DPI_SWITCH_MODES.CYCLE],
              ].map(([lbl, val]) => (
                <button
                  key={lbl as string}
                  onClick={() => setDpiMode(val as number)}
                  className={`rounded-lg px-3 py-1.5 text-xs transition ${
                    dpiMode === val
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white'
                  }`}
                >
                  {lbl as string}
                </button>
              ))}
            </div>
          )}

          {kind === 'profile_switch' && (
            <div className="flex flex-wrap gap-2">
              {[
                ['Profile Up', PROFILE_SWITCH_MODES.UP],
                ['Profile Down', PROFILE_SWITCH_MODES.DOWN],
                ['Profile Cycle', PROFILE_SWITCH_MODES.CYCLE],
              ].map(([lbl, val]) => (
                <button
                  key={lbl as string}
                  onClick={() => setProfileMode(val as number)}
                  className={`rounded-lg px-3 py-1.5 text-xs transition ${
                    profileMode === val
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white'
                  }`}
                >
                  {lbl as string}
                </button>
              ))}
            </div>
          )}

          {kind === 'media' && (
            <select
              value={mediaIdx}
              onChange={(e) => setMediaIdx(Number(e.target.value))}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
            >
              {COMMON_MEDIA_USAGES.map((m, i) => (
                <option key={m.label} value={i}>
                  {m.label}
                </option>
              ))}
            </select>
          )}

          {(kind === 'disabled' || kind === 'hypershift') && (
            <div className="text-xs text-zinc-400">
              {kind === 'hypershift' ? t.hypershiftTooltip : t.actionDisabled}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
