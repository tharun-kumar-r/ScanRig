import { useMemo, useState } from 'react';
import { ArrowRight, ListPlus, Plus, Trash2 } from 'lucide-react';
import { Gs1Element, ScannerProfile, Symbology } from '../types/scanner';
import { buildGs1String, GS1_AI_CATALOG, toHexDump } from '../lib/barcodeEngine';
import { BarcodePreview } from './BarcodePreview';

interface Gs1BuilderProps {
  profile: ScannerProfile;
  onSendToSimulator: (payload: string, symbology: Symbology) => void;
  onAddToBatch: (payload: string, symbology: Symbology, label: string) => void;
}

export function Gs1Builder({ profile, onSendToSimulator, onAddToBatch }: Gs1BuilderProps) {
  const [targetSymbology, setTargetSymbology] = useState<'GS1-128' | 'GS1-QR'>('GS1-128');
  const [elements, setElements] = useState<Gs1Element[]>([
    { id: 'gs1-1', ai: '01', value: '09506000134352' },
    { id: 'gs1-2', ai: '10', value: 'LOT26-A09' },
    { id: 'gs1-3', ai: '17', value: '280630' },
    { id: 'gs1-4', ai: '21', value: 'SN88420911' },
  ]);

  const built = useMemo(
    () => buildGs1String(elements, profile.gsRepresentation),
    [elements, profile.gsRepresentation]
  );

  const addElement = () => {
    const used = new Set(elements.map((e) => e.ai));
    const nextDef = GS1_AI_CATALOG.find((d) => !used.has(d.ai)) || GS1_AI_CATALOG[2];
    setElements((prev) => [
      ...prev,
      { id: crypto.randomUUID(), ai: nextDef.ai, value: nextDef.example },
    ]);
  };

  const updateElement = (id: string, patch: Partial<Gs1Element>) => {
    setElements((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeElement = (id: string) => {
    setElements((prev) => prev.filter((e) => e.id !== id));
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              GS1-128 &amp; GS1-QR Composer
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Automatically inserts Group Separator (0x1D) tokens after variable-length Application Identifiers.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(['GS1-128', 'GS1-QR'] as const).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setTargetSymbology(sym)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  targetSymbology === sym
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {sym}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          {elements.map((el) => {
            const def = GS1_AI_CATALOG.find((item) => item.ai === el.ai);
            const lengthWarn =
              def?.fixedLength && el.value.length > 0 && el.value.length !== def.fixedLength;
            return (
              <div
                key={el.id}
                className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-start border-b border-slate-100 pb-3 dark:border-slate-800"
              >
                <div className="sm:col-span-5">
                  <select
                    value={el.ai}
                    onChange={(e) => {
                      const next = GS1_AI_CATALOG.find((item) => item.ai === e.target.value);
                      updateElement(el.id, { ai: e.target.value, value: next?.example || el.value });
                    }}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {GS1_AI_CATALOG.map((item) => (
                      <option key={item.ai} value={item.ai}>
                        ({item.ai}) {item.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <input
                    type="text"
                    value={el.value}
                    maxLength={def?.maxLength || 30}
                    onChange={(e) => updateElement(el.id, { value: e.target.value })}
                    placeholder={def?.example}
                    className={`h-10 w-full rounded-lg border px-3 font-mono text-xs text-slate-900 dark:bg-slate-950 dark:text-slate-100 ${
                      lengthWarn
                        ? 'border-amber-400 bg-amber-50/40 dark:border-amber-500/60'
                        : 'border-slate-200 bg-white dark:border-slate-700'
                    }`}
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {lengthWarn
                      ? `Expected exactly ${def?.fixedLength} chars (currently ${el.value.length}).`
                      : def?.hint}
                  </p>
                </div>

                <div className="sm:col-span-1 flex sm:justify-end pt-1.5">
                  <button
                    type="button"
                    onClick={() => removeElement(el.id)}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800"
                    title="Remove AI"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={addElement}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Identifier
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!built.humanReadable}
              onClick={() => onAddToBatch(built.humanReadable, targetSymbology, `GS1 ${elements.map((e) => `(${e.ai})`).join('')}`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ListPlus className="h-3.5 w-3.5" />
              Add to Batch
            </button>
            <button
              type="button"
              disabled={!built.humanReadable}
              onClick={() => onSendToSimulator(built.humanReadable, targetSymbology)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F62FE] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B50D0] disabled:opacity-40 whitespace-nowrap"
            >
              Load in Simulator
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      <section className="lg:col-span-5 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Encoded Output Preview
        </h3>

        <BarcodePreview symbology={targetSymbology} payload={built.humanReadable} />

        <div className="space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
          <div>
            <p className="mb-1 font-medium text-slate-600 dark:text-slate-300">Human-Readable Label Text</p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-slate-900 break-all dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
              {built.humanReadable || '—'}
            </div>
          </div>

          <div>
            <p className="mb-1 font-medium text-slate-600 dark:text-slate-300">
              Scanner Wire Stream ({profile.gsRepresentation})
            </p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-sky-700 break-all dark:border-slate-700 dark:bg-slate-950 dark:text-sky-300">
              {built.displayStream || '—'}
            </div>
          </div>

          <div>
            <p className="mb-1 font-medium text-slate-600 dark:text-slate-300">Raw Hex Bytes</p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] leading-5 text-slate-700 break-all dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
              {toHexDump(built.machineRaw) || '—'}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
