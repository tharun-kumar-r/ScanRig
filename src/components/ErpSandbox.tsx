import { useRef, useState } from 'react';
import { Play, RotateCcw, Trash2 } from 'lucide-react';
import {
  ErpGoodsReceiptLine,
  ErpPosCartRow,
  ErpTransferLog,
  Symbology,
} from '../types/scanner';
import { ERP_POS_CATALOG, INITIAL_PO_LINES } from '../lib/scannerPresets';
import { parseGs1HumanOrRaw } from '../lib/barcodeEngine';

interface ErpSandboxProps {
  currentSymbology: Symbology;
  currentPayload: string;
  isScanning: boolean;
  onTriggerScanInto: (targetEl: HTMLInputElement | null, label: string, overridePayload?: string, overrideSym?: Symbology) => void;
}

type ErpModule = 'receiving' | 'pos' | 'transfer';

export function ErpSandbox({
  currentSymbology,
  currentPayload,
  isScanning,
  onTriggerScanInto,
}: ErpSandboxProps) {
  const [moduleTab, setModuleTab] = useState<ErpModule>('receiving');

  // Receiving (PO Goods Receipt)
  const [poLines, setPoLines] = useState<ErpGoodsReceiptLine[]>(INITIAL_PO_LINES);
  const [poScanValue, setPoScanValue] = useState('');
  const [poFeedback, setPoFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const poInputRef = useRef<HTMLInputElement | null>(null);

  // POS Checkout
  const [cart, setCart] = useState<ErpPosCartRow[]>([]);
  const [posScanValue, setPosScanValue] = useState('');
  const [posFeedback, setPosFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const posInputRef = useRef<HTMLInputElement | null>(null);

  // Bin Transfer
  const [fromBin, setFromBin] = useState('');
  const [toBin, setToBin] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [transferQty, setTransferQty] = useState(1);
  const [transfers, setTransfers] = useState<ErpTransferLog[]>([]);
  const [transferFeedback, setTransferFeedback] = useState<string>('');
  const fromBinRef = useRef<HTMLInputElement | null>(null);
  const itemRef = useRef<HTMLInputElement | null>(null);
  const toBinRef = useRef<HTMLInputElement | null>(null);

  const processPoScan = (raw: string) => {
    const clean = raw.replace(/^\]C1|^\]Q3|^\]E0|\x02|\x03/g, '').trim();
    if (!clean) return;

    const parsed = parseGs1HumanOrRaw(clean);
    const gtin = parsed.find((p) => p.ai === '01')?.value || clean;
    const lot = parsed.find((p) => p.ai === '10')?.value || '';
    const serial = parsed.find((p) => p.ai === '21')?.value || '';
    const expiryRaw = parsed.find((p) => p.ai === '17')?.value || '';
    const formattedExpiry =
      expiryRaw.length === 6
        ? `20${expiryRaw.slice(0, 2)}-${expiryRaw.slice(2, 4)}-${expiryRaw.slice(4, 6)}`
        : '';

    const matchIndex = poLines.findIndex(
      (line) =>
        line.gtin === gtin ||
        line.sku.toLowerCase() === gtin.toLowerCase() ||
        clean.includes(line.gtin)
    );

    if (matchIndex === -1) {
      setPoFeedback({ kind: 'err', text: `Rejected: "${clean}" does not match any open PO line.` });
      setPoScanValue('');
      return;
    }

    const line = poLines[matchIndex];
    if (serial && line.serials.includes(serial)) {
      setPoFeedback({ kind: 'err', text: `Duplicate serial ${serial} blocked on ${line.sku}.` });
      setPoScanValue('');
      return;
    }

    setPoLines((prev) =>
      prev.map((row, idx) =>
        idx === matchIndex
          ? {
              ...row,
              receivedQty: row.receivedQty + 1,
              lot: lot || row.lot,
              expiry: formattedExpiry || row.expiry,
              serials: serial ? [...row.serials, serial] : row.serials,
            }
          : row
      )
    );
    setPoFeedback({
      kind: 'ok',
      text: `Received +1 ${line.sku}${lot ? ` · Lot ${lot}` : ''}${serial ? ` · SN ${serial}` : ''}`,
    });
    setPoScanValue('');
  };

  const processPosScan = (raw: string) => {
    const clean = raw.replace(/^\]E0|^\]E4|^\]C0|\x02|\x03/g, '').trim();
    if (!clean) return;
    const item = ERP_POS_CATALOG.find((c) => c.barcode === clean || c.sku.toLowerCase() === clean.toLowerCase());
    if (!item) {
      setPosFeedback({ kind: 'err', text: `Barcode "${clean}" not found in POS catalog.` });
      setPosScanValue('');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((r) => r.item.sku === item.sku);
      if (existing) {
        return prev.map((r) =>
          r.item.sku === item.sku
            ? { ...r, qty: r.qty + 1, lastScannedAt: new Date().toLocaleTimeString() }
            : r
        );
      }
      return [{ item, qty: 1, lastScannedAt: new Date().toLocaleTimeString() }, ...prev];
    });
    setPosFeedback({ kind: 'ok', text: `Added ${item.name} ($${item.unitPrice.toFixed(2)})` });
    setPosScanValue('');
  };

  const handleTransferSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!fromBin.trim() || !itemCode.trim() || !toBin.trim()) {
      setTransferFeedback('Fill Source Bin, Item Code, and Destination Bin to post movement.');
      return;
    }
    setTransfers((prev) => [
      {
        id: crypto.randomUUID(),
        timestamp: new Date().toLocaleTimeString(),
        fromBin: fromBin.trim(),
        toBin: toBin.trim(),
        itemCode: itemCode.trim(),
        qty: transferQty,
        lot: 'STD',
      },
      ...prev,
    ]);
    setTransferFeedback(`Moved ${transferQty} × ${itemCode.trim()} from ${fromBin.trim()} to ${toBin.trim()}.`);
    setFromBin('');
    setItemCode('');
    setToBin('');
    fromBinRef.current?.focus();
  };

  const subtotal = cart.reduce((sum, row) => sum + row.item.unitPrice * row.qty, 0);
  const tax = cart.reduce((sum, row) => sum + row.item.unitPrice * row.qty * row.item.taxRate, 0);
  const total = subtotal + tax;

  return (
    <div className="flex flex-col gap-6">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Target ERP Test Sandbox
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Validate Enter/Tab focus advance, GS1 parsing, duplicate serial rejection, and check-digit failures directly in simulated ERP forms.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'receiving', label: 'PO Goods Receipt' },
              { id: 'pos', label: 'POS Checkout' },
              { id: 'transfer', label: 'Bin Transfer' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModuleTab(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                moduleTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* PO Goods Receipt Module */}
      {moduleTab === 'receiving' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex-1 min-w-[260px]">
              <label htmlFor="po-scan-field" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Receiving Scan Field · PO-2026-88412
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="po-scan-field"
                  ref={poInputRef}
                  type="text"
                  value={poScanValue}
                  onChange={(e) => setPoScanValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      processPoScan(e.currentTarget.value);
                    }
                  }}
                  placeholder="Scan GTIN, SKU, or GS1-128 label..."
                  className="h-10 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => onTriggerScanInto(poInputRef.current, 'ERP PO Receipt')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0F62FE] px-4 text-xs font-semibold text-white hover:bg-[#0B50D0] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Scan Active Payload
                </button>
              </div>
              {poFeedback && (
                <p
                  className={`mt-2 text-xs font-medium ${
                    poFeedback.kind === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {poFeedback.text}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setPoLines(INITIAL_PO_LINES);
                setPoFeedback(null);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset PO
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-3 font-medium">SKU / Item</th>
                  <th className="px-3 py-2.5 font-medium">Expected Barcode</th>
                  <th className="px-3 py-2.5 font-medium">Lot / Expiry</th>
                  <th className="px-3 py-2.5 font-medium">Bin</th>
                  <th className="px-3 py-2.5 font-medium text-right">Received</th>
                  <th className="pl-3 py-2.5 font-medium text-right">Quick Test</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {poLines.map((line) => {
                  const complete = line.receivedQty >= line.expectedQty;
                  const sample =
                    line.sku === 'VLV-200-SS'
                      ? `(01)${line.gtin}(10)LOT26-A09(17)280630(21)SN${Math.floor(100000 + Math.random() * 899999)}`
                      : line.gtin;
                  return (
                    <tr key={line.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{line.sku}</p>
                        <p className="text-slate-500 dark:text-slate-400">{line.description}</p>
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        {line.gtin}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                        {line.lot || '—'}
                        {line.expiry ? ` / ${line.expiry}` : ''}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-600 dark:text-slate-300">{line.bin}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            complete
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : 'font-semibold text-slate-900 dark:text-slate-100'
                          }
                        >
                          {line.receivedQty} / {line.expectedQty}
                        </span>
                      </td>
                      <td className="pl-3 py-3 text-right">
                        <button
                          type="button"
                          disabled={isScanning}
                          onClick={() =>
                            onTriggerScanInto(
                              poInputRef.current,
                              `ERP PO ${line.sku}`,
                              sample,
                              line.sku === 'VLV-200-SS' ? 'GS1-128' : 'CODE128'
                            )
                          }
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Simulate Scan
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Active payload from Simulator: <span className="font-mono text-slate-700 dark:text-slate-200">{currentSymbology} · {currentPayload || '—'}</span>
          </p>
        </section>
      )}

      {/* POS Checkout Module */}
      {moduleTab === 'pos' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <label htmlFor="pos-scan-field" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              POS Barcode Lookup (EAN-13 / UPC-A / ITF-14 / SKU)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="pos-scan-field"
                ref={posInputRef}
                type="text"
                value={posScanValue}
                onChange={(e) => setPosScanValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    processPosScan(e.currentTarget.value);
                  }
                }}
                placeholder="Scan item barcode..."
                className="h-10 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={isScanning}
                onClick={() => onTriggerScanInto(posInputRef.current, 'ERP POS')}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0F62FE] px-4 text-xs font-semibold text-white hover:bg-[#0B50D0] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Scan Active
              </button>
            </div>
            {posFeedback && (
              <p
                className={`mt-2 text-xs font-medium ${
                  posFeedback.kind === 'ok'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {posFeedback.text}
              </p>
            )}

            <div className="mt-5">
              <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Catalog Items (Click to simulate scan)</p>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {ERP_POS_CATALOG.map((item) => (
                  <div key={item.sku} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{item.name}</p>
                      <p className="font-mono text-slate-500 tabular-nums">{item.barcode}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                        ${item.unitPrice.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        disabled={isScanning}
                        onClick={() =>
                          onTriggerScanInto(posInputRef.current, `POS ${item.sku}`, item.barcode, 'EAN13')
                        }
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Scan
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Active Receipt</h3>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Void
                  </button>
                )}
              </div>
              {cart.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">No items scanned yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cart.map((row) => (
                    <div key={row.item.sku} className="flex items-center justify-between py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900 dark:text-slate-100">{row.item.name}</p>
                        <p className="text-slate-500 tabular-nums">
                          {row.qty} × ${row.item.unitPrice.toFixed(2)} · {row.lastScannedAt}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                        ${(row.qty * row.item.unitPrice).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 space-y-1.5 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
              <div className="flex justify-between text-slate-500 tabular-nums">
                <span>Subtotal</span>
                <span className="font-mono">${subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500 tabular-nums">
                <span>Tax (8%)</span>
                <span className="font-mono">${tax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-2 text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                <span>Total</span>
                <span className="font-mono">${total.toFixed(2)}</span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Bin Transfer Module */}
      {moduleTab === 'transfer' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleTransferSubmit} className="grid grid-cols-1 gap-4 md:grid-cols-4 items-end">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">1. Source Bin</span>
              <input
                ref={fromBinRef}
                type="text"
                value={fromBin}
                onChange={(e) => setFromBin(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    itemRef.current?.focus();
                  }
                }}
                placeholder="BIN-A04-B2"
                className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={isScanning}
                onClick={() => onTriggerScanInto(fromBinRef.current, 'Transfer Source Bin', 'BIN-A04-B2', 'CODE128')}
                className="text-left text-xs font-medium text-[#0F62FE] hover:underline"
              >
                Scan BIN-A04-B2
              </button>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">2. Item / SKU</span>
              <input
                ref={itemRef}
                type="text"
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    toBinRef.current?.focus();
                  }
                }}
                placeholder="MTR-440-IND"
                className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={isScanning}
                onClick={() => onTriggerScanInto(itemRef.current, 'Transfer SKU', 'MTR-440-IND', 'CODE39')}
                className="text-left text-xs font-medium text-[#0F62FE] hover:underline"
              >
                Scan MTR-440-IND
              </button>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">3. Destination Bin</span>
              <input
                ref={toBinRef}
                type="text"
                value={toBin}
                onChange={(e) => setToBin(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleTransferSubmit();
                  }
                }}
                placeholder="BIN-Z09-A1"
                className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={isScanning}
                onClick={() => onTriggerScanInto(toBinRef.current, 'Transfer Dest Bin', 'BIN-Z09-A1', 'CODE128')}
                className="text-left text-xs font-medium text-[#0F62FE] hover:underline"
              >
                Scan BIN-Z09-A1
              </button>
            </label>

            <div className="flex items-center gap-2 pb-5">
              <input
                type="number"
                min={1}
                value={transferQty}
                onChange={(e) => setTransferQty(Math.max(1, Number(e.target.value)))}
                className="h-10 w-20 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                className="h-10 flex-1 rounded-lg bg-[#0F62FE] px-4 text-xs font-semibold text-white hover:bg-[#0B50D0] whitespace-nowrap"
              >
                Post Move
              </button>
            </div>
          </form>

          {transferFeedback && (
            <p className="mt-3 text-xs font-medium text-emerald-600 dark:text-emerald-400">{transferFeedback}</p>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Posted Stock Movements ({transfers.length})
            </h3>
            {transfers.length === 0 ? (
              <p className="text-xs text-slate-400">Complete the 3-step bin scan sequence to verify auto-focus chaining.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {transfers.map((tr) => (
                  <div key={tr.id} className="flex flex-wrap items-center justify-between gap-2 py-2 font-mono">
                    <span className="text-slate-900 dark:text-slate-100">
                      {tr.itemCode} × {tr.qty} · {tr.fromBin} → {tr.toBin}
                    </span>
                    <span className="text-slate-400 tabular-nums">{tr.timestamp}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
