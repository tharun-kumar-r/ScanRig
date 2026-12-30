import { ChangeEvent, useRef, useState } from 'react';
import { Download, Play, Plus, Printer, Square, Trash2, Upload } from 'lucide-react';
import { BatchItem, ErrorInjectionMode, Symbology } from '../types/scanner';
import { SYMBOLOGY_META } from '../lib/barcodeEngine';
import { downloadTextFile } from '../lib/osBridgeScripts';
import { BarcodePreview } from './BarcodePreview';

interface BatchRunnerProps {
  items: BatchItem[];
  onChangeItems: (items: BatchItem[]) => void;
  onRunBatch: (interScanDelayMs: number, repeatCount: number) => void;
  onStopBatch: () => void;
  isBatchRunning: boolean;
  batchProgress: { current: number; total: number };
}

export function BatchRunner({
  items,
  onChangeItems,
  onRunBatch,
  onStopBatch,
  isBatchRunning,
  batchProgress,
}: BatchRunnerProps) {
  const [interScanDelayMs, setInterScanDelayMs] = useState(450);
  const [repeatCount, setRepeatCount] = useState(1);
  const [newLabel, setNewLabel] = useState('');
  const [newSym, setNewSym] = useState<Symbology>('CODE128');
  const [newPayload, setNewPayload] = useState('');
  const [showPrintSheet, setShowPrintSheet] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const addItem = () => {
    if (!newPayload.trim()) return;
    onChangeItems([
      ...items,
      {
        id: crypto.randomUUID(),
        label: newLabel.trim() || `Scan ${items.length + 1}`,
        symbology: newSym,
        payload: newPayload.trim(),
        errorMode: 'NONE',
        status: 'IDLE',
      },
    ]);
    setNewLabel('');
    setNewPayload('');
  };

  const handleExportCsv = () => {
    const header = 'label,symbology,payload,errorMode\n';
    const rows = items
      .map(
        (i) =>
          `"${i.label.replace(/"/g, '""')}",${i.symbology},"${i.payload.replace(/"/g, '""')}",${i.errorMode}`
      )
      .join('\n');
    downloadTextFile('scanrig-batch-sequence.csv', header + rows, 'text/csv;charset=utf-8');
  };

  const handleImportCsv = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const start = lines[0]?.toLowerCase().includes('symbology') ? 1 : 0;
      const imported: BatchItem[] = [];
      for (let i = start; i < lines.length; i++) {
        const parts = lines[i].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
        if (parts.length >= 2) {
          const sym = (SYMBOLOGY_META[parts[1] as Symbology] ? parts[1] : 'CODE128') as Symbology;
          imported.push({
            id: crypto.randomUUID(),
            label: parts[0] || `Row ${i}`,
            symbology: sym,
            payload: parts[2] || parts[1],
            errorMode: 'NONE',
            status: 'IDLE',
          });
        }
      }
      if (imported.length > 0) {
        onChangeItems([...items, ...imported]);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="no-print rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Batch Sequence &amp; Stress Runner
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Run automated multi-scan sequences with custom pacing, repeat loops, and fault injection to stress-test ERP receivers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" onChange={handleImportCsv} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setShowPrintSheet((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              {showPrintSheet ? 'Hide Test Sheet' : 'Printable Sheet'}
            </button>
          </div>
        </div>

        {/* Runner controls */}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Inter-scan delay (ms)</span>
              <input
                type="number"
                min={50}
                max={10000}
                step={50}
                value={interScanDelayMs}
                onChange={(e) => setInterScanDelayMs(Math.max(50, Number(e.target.value)))}
                className="h-9 w-32 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Loop cycles</span>
              <input
                type="number"
                min={1}
                max={100}
                value={repeatCount}
                onChange={(e) => setRepeatCount(Math.max(1, Math.min(100, Number(e.target.value))))}
                className="h-9 w-24 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            {isBatchRunning && (
              <span className="pt-4 font-mono text-xs font-medium text-[#0F62FE] tabular-nums">
                Running {batchProgress.current} / {batchProgress.total}
              </span>
            )}
          </div>

          {isBatchRunning ? (
            <button
              type="button"
              onClick={onStopBatch}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop Batch
            </button>
          ) : (
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => onRunBatch(interScanDelayMs, repeatCount)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0F62FE] px-5 text-xs font-semibold text-white hover:bg-[#0B50D0] disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Run Sequence ({items.length * repeatCount})
            </button>
          )}
        </div>

        {/* Add new item row */}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-12 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Step label"
            className="h-9 sm:col-span-3 rounded-md border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <select
            value={newSym}
            onChange={(e) => setNewSym(e.target.value as Symbology)}
            className="h-9 sm:col-span-2 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            {(Object.keys(SYMBOLOGY_META) as Symbology[]).map((k) => (
              <option key={k} value={k}>
                {SYMBOLOGY_META[k].shortLabel}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newPayload}
            onChange={(e) => setNewPayload(e.target.value)}
            placeholder="Barcode / QR payload..."
            className="h-9 sm:col-span-5 rounded-md border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={addItem}
            disabled={!newPayload.trim()}
            className="inline-flex h-9 sm:col-span-2 items-center justify-center gap-1 rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </div>

        {/* Queue table */}
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Label</th>
                <th className="px-3 py-2 font-medium">Symbology</th>
                <th className="px-3 py-2 font-medium">Payload</th>
                <th className="px-3 py-2 font-medium">Fault</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                    Queue is empty. Add items above or from the Simulator Deck.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{item.label}</td>
                    <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                      {SYMBOLOGY_META[item.symbology].shortLabel}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200 max-w-xs truncate">
                      {item.payload}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={item.errorMode}
                        onChange={(e) =>
                          onChangeItems(
                            items.map((row) =>
                              row.id === item.id
                                ? { ...row, errorMode: e.target.value as ErrorInjectionMode }
                                : row
                            )
                          )
                        }
                        className="rounded border border-slate-200 bg-transparent px-1.5 py-1 text-[11px] dark:border-slate-700"
                      >
                        <option value="NONE">Normal</option>
                        <option value="BAD_CHECK_DIGIT">Bad Check</option>
                        <option value="TRUNCATE_TAIL">Truncate</option>
                        <option value="STRAY_PREFIX">Stray Prefix</option>
                        <option value="DOUBLE_CHAR">Double Char</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 font-medium tabular-nums">
                      {item.status === 'SENT' ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Sent {item.lastRunMs ? `(${item.lastRunMs}ms)` : ''}
                        </span>
                      ) : item.status === 'RUNNING' ? (
                        <span className="text-[#0F62FE]">Sending</span>
                      ) : item.status === 'ERROR' ? (
                        <span className="text-red-600">Error</span>
                      ) : (
                        <span className="text-slate-400">Idle</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onChangeItems(items.filter((row) => row.id !== item.id))}
                        className="rounded p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Printable Barcode Test Sheet */}
      {showPrintSheet && items.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="no-print mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Printable Hardware Verification Sheet
              </h3>
              <p className="text-xs text-slate-500">
                Print this sheet to cross-test physical USB/Bluetooth scanners against your simulated queue.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Sheet
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-200 p-3 bg-white">
                <p className="text-xs font-semibold text-slate-900">{item.label}</p>
                <p className="mb-2 font-mono text-[11px] text-slate-500 truncate">{item.symbology}</p>
                <BarcodePreview symbology={item.symbology} payload={item.payload} compact />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
