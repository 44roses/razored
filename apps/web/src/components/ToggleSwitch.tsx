interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}

export function ToggleSwitch({ checked, onChange, disabled }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
        checked
          ? 'border-emerald-500/60 bg-emerald-500/25'
          : 'border-zinc-700/80 bg-zinc-900'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full transition-all duration-200 ease-out ${
          checked
            ? 'translate-x-5 bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.65)]'
            : 'translate-x-1 bg-zinc-400'
        }`}
      />
    </button>
  );
}
