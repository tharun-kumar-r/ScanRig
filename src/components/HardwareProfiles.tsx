import { useMemo, useState } from 'react';
import { Copy, Download, Play, Search, Trash2 } from 'lucide-react';
import { ScanHistoryEntry, ScannerProfile, Symbology } from '../types/scanner';
import { SYMBOLOGY_META } from '../lib/barcodeEngine';
import { downloadTextFile } from '../lib/osBridgeScripts';

interface HardwareProfilesProps {
  profiles: ScannerProfile[];
  activeProfileId: string;
  history: ScanHistoryEntry[];
  onSelectProfile: (id: string) => void;
  onDuplicateProfile: (profile: ScannerProfile) => void;
  onDeleteProfile: (id: string) => void;
  onReplayHistory: (payload: string, symbology: Symbology) => void;
  onClearHistory: () => void;
}

export function HardwareProfiles({
  profiles,
  activeProfileId,
  history,
  onSelectProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onReplayHistory,
  onClearHistory,
}: HardwareProfilesProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'GOOD_READ' | 'ERROR_INJECTED'>('ALL');

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        item.rawPayload.toLowerCase().includes(q) ||
        item.profileName.toLowerCase().includes(q) ||
        item.symbology.toLowerCase().includes(q) ||
        item.target.toLowerCase().includes(q)
      );
    });
  }, [history, search, statusFilter]);

  const exportHistoryJson = () => {
    downloadTextFile('scanrig-history.json', JSON.stringify(history, null, 2), 'application/json');
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Hardware Profiles Grid */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Hardware Scanner Profiles
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Saved locally in your browser. Duplicate any hardware template to customize timing, prefix/suffix, or serial framing.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {profiles.map((p) => {
            const active = p.id === activeProfileId;
            return (
              <div
                key={p.id}
                className={`flex flex-col justify-between rounded-lg border p-4 transition-colors ${
                  active
                    ? 'border-[#0F62FE] bg-[#0F62FE]/[0.03] dark:border-[#0F62FE]'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{p.name}</h3>
                    {active && <span className="text-[11px] font-semibold text-[#0F62FE] shrink-0">Active</span>}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{p.interfaceType}</p>
                  <p className="mt-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    {p.interCharDelayMs}ms ±{p.jitterMs}ms · {p.suffixPreset} · {p.keyboardLayout}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{p.notes}</p>
                </div>

                <div className="mt-4 flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onSelectProfile(p.id)}
                    className="flex-1 rounded-md border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {active ? 'Selected' : 'Use Profile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateProfile(p)}
                    title="Duplicate profile"
                    className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  {!p.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(p.id)}
                      title="Delete custom profile"
                      className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:text-red-600 dark:border-slate-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Scan Audit History */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Scan History Log ({filteredHistory.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Replay any historical scan back into the Simulator Deck or export as JSON for QA evidence.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter scans..."
                className="h-8.5 w-48 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-8.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ALL">All results</option>
              <option value="GOOD_READ">Good reads</option>
              <option value="ERROR_INJECTED">Fault injected</option>
            </select>
            <button
              type="button"
              disabled={history.length === 0}
              onClick={exportHistoryJson}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:text-red-600 dark:border-slate-700 dark:text-slate-300"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">Time</th>
                <th className="px-3 py-2 font-medium">Symbology</th>
                <th className="px-3 py-2 font-medium">Payload</th>
                <th className="px-3 py-2 font-medium">Target</th>
                <th className="px-3 py-2 font-medium text-right">Duration</th>
                <th className="px-3 py-2 font-medium">Result</th>
                <th className="px-3 py-2 font-medium text-right">Replay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                    No matching scan logs yet.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {SYMBOLOGY_META[entry.symbology].shortLabel}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-900 dark:text-slate-100 max-w-xs truncate">
                      {entry.rawPayload}
                    </td>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{entry.target}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums dark:text-slate-300">
                      {entry.durationMs} ms
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={
                          entry.status === 'GOOD_READ'
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : 'font-medium text-amber-600 dark:text-amber-400'
                        }
                      >
                        {entry.status === 'GOOD_READ' ? 'Good read' : entry.statusNote}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onReplayHistory(entry.rawPayload, entry.symbology)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Load
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
