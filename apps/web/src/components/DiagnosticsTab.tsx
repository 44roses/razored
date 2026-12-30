import {
  Terminal,
  Trash2,
  Download,
  Upload,
  History,
  RotateCcw,
  FileText,
  ShieldCheck,
  ExternalLink,
  CheckCircle2,
  HelpCircle,
} from 'lucide-react';
import {
  isLiveVerifiedDevice,
  type DeviceDefinition,
  type DeviceSnapshot,
  type DiscoveredDevice,
  type PacketLogEntry,
} from '@razored/core';
import { useI18n } from '../i18n';
import type { DeviceBackupSnapshot } from '../transports/tauri';

interface DiagnosticsTabProps {
  device: DiscoveredDevice;
  definition: DeviceDefinition;
  snapshot: DeviceSnapshot;
  backupSnapshot: DeviceBackupSnapshot | null;
  busy: boolean;
  logs: PacketLogEntry[];
  onClearLogs: () => void;
  onExportDiagnostics: () => void;
  onReportDevice: () => void;
  onExportProfile: () => void;
  onImportProfile: (file: File) => void;
  onRestoreSnapshot: () => Promise<void>;
}

const STATUS_BADGE: Record<number, { label: string; cls: string }> = {
  0x02: { label: 'OK', cls: 'bg-emerald-500/15 text-emerald-300' },
  0x01: { label: 'BUSY', cls: 'bg-amber-500/15 text-amber-300' },
  0x03: { label: 'FAIL', cls: 'bg-red-500/15 text-red-300' },
  0x04: { label: 'TIMEOUT', cls: 'bg-red-500/15 text-red-300' },
  0x05: { label: 'UNSUPPORTED', cls: 'bg-zinc-700/60 text-zinc-300' },
};

export function DiagnosticsTab({
  device,
  definition,
  snapshot,
  backupSnapshot,
  busy,
  logs,
  onClearLogs,
  onExportDiagnostics,
  onReportDevice,
  onExportProfile,
  onImportProfile,
  onRestoreSnapshot,
}: DiagnosticsTabProps) {
  const { t } = useI18n();
  const hex4 = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;
  const verified = isLiveVerifiedDevice(device.vid, device.pid);

  return (
    <div className="animate-tab space-y-6">
      {/* Device Metadata */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-white">{t.deviceInfo}</h3>
            {verified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/35">
                <CheckCircle2 className="h-3 w-3" />
                Live-verified
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/35">
                <HelpCircle className="h-3 w-3" />
                Unverified
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onReportDevice}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Report this device
            </button>
            <button
              onClick={onExportDiagnostics}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <FileText className="h-3.5 w-3.5" />
              Export Diagnostics
            </button>
            <button
              onClick={onExportProfile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white"
            >
              <Download className="h-3.5 w-3.5" />
              {t.exportJson}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white">
              <Upload className="h-3.5 w-3.5" />
              {t.importJson}
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportProfile(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2 text-[11px] text-zinc-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>
            Exported profile &amp; diagnostics JSON files automatically omit/redact your device
            serial number so they can be attached safely to GitHub device verification issues.
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            [t.model, definition.name],
            ['USB ID', `${hex4(device.vid)} : ${hex4(device.pid)}`],
            [t.firmware, snapshot.firmware ?? '—'],
            [t.serialNumber, snapshot.serial ?? '—'],
            [t.transport, device.interfaceInfo ?? device.transport],
            ['Tx ID / Delay', `0x${definition.transactionId.toString(16).toUpperCase()} / ${definition.responseDelayMs} ms`],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2.5"
            >
              <div className="text-[11px] text-zinc-500">{label}</div>
              <div className="mt-0.5 truncate font-mono text-xs text-zinc-200" title={value}>
                {value}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Initial Onboard Snapshot Backup */}
      {backupSnapshot && (
        <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <History className="h-4 w-4 text-emerald-400" />
                On-Device Initial Snapshot Backup
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Captured automatically on first connection (
                {new Date(backupSnapshot.capturedAt).toLocaleString()}).
              </p>
            </div>
            <button
              disabled={busy}
              onClick={() => void onRestoreSnapshot()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Snapshot
            </button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
              <div className="text-[11px] text-zinc-500">DPI</div>
              <div className="mt-0.5 font-mono text-xs text-zinc-200">
                {backupSnapshot.dpi ? `${backupSnapshot.dpi.x} × ${backupSnapshot.dpi.y}` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
              <div className="text-[11px] text-zinc-500">Polling Rate</div>
              <div className="mt-0.5 font-mono text-xs text-zinc-200">
                {backupSnapshot.pollingRate ? `${backupSnapshot.pollingRate} Hz` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
              <div className="text-[11px] text-zinc-500">DPI Stages</div>
              <div className="mt-0.5 font-mono text-xs text-zinc-200">
                {backupSnapshot.dpiStages ? `${backupSnapshot.dpiStages.stages.length} stages` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2">
              <div className="text-[11px] text-zinc-500">Sleep Timer</div>
              <div className="mt-0.5 font-mono text-xs text-zinc-200">
                {backupSnapshot.idleTimeSeconds
                  ? `${Math.round(backupSnapshot.idleTimeSeconds / 60)} min`
                  : '—'}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Packet Monitor */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#11151c] p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="h-4 w-4 text-emerald-400" />
            {t.packetMonitor} ({logs.length})
          </div>
          <button
            onClick={onClearLogs}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-400 hover:text-white"
          >
            <Trash2 className="h-3 w-3" />
            {t.clear}
          </button>
        </div>

        <div className="mt-4 max-h-96 space-y-1.5 overflow-auto rounded-xl border border-zinc-800 bg-[#07090d] p-3 font-mono text-[11px]">
          {logs.length === 0 ? (
            <div className="text-zinc-600">{t.noPackets}</div>
          ) : (
            logs.map((entry, idx) => {
              const badge =
                entry.status !== undefined
                  ? STATUS_BADGE[entry.status] ?? {
                      label: `0x${entry.status.toString(16).toUpperCase()}`,
                      cls: 'bg-zinc-800 text-zinc-300',
                    }
                  : null;
              return (
                <div key={idx} className="border-b border-zinc-900 pb-1.5 last:border-0">
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-600">{entry.timestamp}</span>
                    <span className="font-semibold text-zinc-200">{entry.label}</span>
                    {badge && (
                      <span className={`rounded px-1.5 py-0.5 text-[10px] ${badge.cls}`}>
                        {badge.label}
                      </span>
                    )}
                    {entry.error && (
                      <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300">
                        {entry.error}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-zinc-500">TX: {entry.txHex}</div>
                  {entry.rxHex && <div className="text-zinc-400">RX: {entry.rxHex}</div>}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
