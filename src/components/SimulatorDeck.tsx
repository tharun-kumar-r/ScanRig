import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ListPlus,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BeepTone,
  ErrorInjectionMode,
  KeyboardLayout,
  KeystrokeEventRecord,
  PrefixPreset,
  ScanPreset,
  ScannerProfile,
  SuffixPreset,
  Symbology,
} from '../types/scanner';
import {
  buildTransmittedPayload,
  formatDisplayStream,
  parseGs1HumanOrRaw,
  SYMBOLOGY_META,
  toHexDump,
  validateSymbology,
} from '../lib/barcodeEngine';
import { BarcodePreview } from './BarcodePreview';
import { QrImportButton } from './QrImportButton';

interface SimulatorDeckProps {
  profiles: ScannerProfile[];
  activeProfile: ScannerProfile;
  onSelectProfile: (id: string) => void;
  onUpdateActiveProfile: (patch: Partial<ScannerProfile>) => void;
  presets: ScanPreset[];
  symbology: Symbology;
  onChangeSymbology: (sym: Symbology) => void;
  payload: string;
  onChangePayload: (val: string) => void;
  errorMode: ErrorInjectionMode;
  onChangeErrorMode: (mode: ErrorInjectionMode) => void;
  isScanning: boolean;
  ledState: 'IDLE' | 'SCANNING' | 'GOOD' | 'ERROR';
  laserTriggerKey: number;
  lastRecords: KeystrokeEventRecord[];
  lastDurationMs: number;
  bridgeConnected: boolean;
  sendToBridgeEnabled: boolean;
  onToggleSendToBridge: (val: boolean) => void;
  onTriggerScan: (targetEl: HTMLInputElement | HTMLTextAreaElement | null, targetLabel: string) => void;
  onStopScan: () => void;
  onAddToBatch: () => void;
  onTestBeep: () => void;
  onOpenSandbox: () => void;
}

const ERROR_OPTIONS: Array<{ value: ErrorInjectionMode; label: string }> = [
  { value: 'NONE', label: 'None (Normal scan)' },
  { value: 'BAD_CHECK_DIGIT', label: 'Corrupt check digit' },
  { value: 'TRUNCATE_TAIL', label: 'Truncate trailing chars' },
  { value: 'STRAY_PREFIX', label: 'Stray prefix noise (??)' },
  { value: 'CASE_FLIP', label: 'Invert Caps-Lock case' },
  { value: 'DOUBLE_CHAR', label: 'Duplicate middle char' },
  { value: 'DROP_GS', label: 'Drop GS (0x1D) separators' },
  { value: 'SLOW_BURST', label: 'Slow burst (110ms timeout)' },
];

export function SimulatorDeck({
  profiles,
  activeProfile,
  onSelectProfile,
  onUpdateActiveProfile,
  presets,
  symbology,
  onChangeSymbology,
  payload,
  onChangePayload,
  errorMode,
  onChangeErrorMode,
  isScanning,
  ledState,
  laserTriggerKey,
  lastRecords,
  lastDurationMs,
  bridgeConnected,
  sendToBridgeEnabled,
  onToggleSendToBridge,
  onTriggerScan,
  onStopScan,
  onAddToBatch,
  onTestBeep,
  onOpenSandbox,
}: SimulatorDeckProps) {
  const captureInputRef = useRef<HTMLInputElement | null>(null);
  const [captureBuffer, setCaptureBuffer] = useState('');
  const [captureHistory, setCaptureHistory] = useState<Array<{ value: string; terminator: string; at: string }>>([]);
  const [copiedKey, setCopiedKey] = useState<'stream' | 'hex' | null>(null);
  const [presetCategory, setPresetCategory] = useState<string>('All');
  const [streamViewMode, setStreamViewMode] = useState<'events' | 'hex'>('events');

  const validation = useMemo(() => validateSymbology(symbology, payload), [symbology, payload]);
  const built = useMemo(
    () => buildTransmittedPayload(payload, symbology, activeProfile, errorMode),
    [payload, symbology, activeProfile, errorMode]
  );

  const gs1Parsed = useMemo(() => {
    if (symbology !== 'GS1-128' && symbology !== 'GS1-QR') return [];
    return parseGs1HumanOrRaw(payload);
  }, [symbology, payload]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(presets.map((p) => p.category)))], [presets]);
  const filteredPresets = useMemo(
    () => (presetCategory === 'All' ? presets : presets.filter((p) => p.category === presetCategory)),
    [presets, presetCategory]
  );

  const copyText = (text: string, which: 'stream' | 'hex') => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(which);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleCaptureKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const val = e.currentTarget.value;
      if (val.trim()) {
        setCaptureHistory((prev) => [
          { value: val, terminator: e.key, at: new Date().toLocaleTimeString() },
          ...prev.slice(0, 5),
        ]);
        setCaptureBuffer('');
      }
    }
  };

  const ledLabel =
    ledState === 'GOOD'
      ? 'Good Read'
      : ledState === 'ERROR'
      ? 'Fault / Bad Check'
      : ledState === 'SCANNING'
      ? 'Transmitting'
      : 'Ready';

  const ledColorClass =
    ledState === 'GOOD'
      ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.75)]'
      : ledState === 'ERROR'
      ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.75)]'
      : ledState === 'SCANNING'
      ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.75)]'
      : 'bg-slate-600';

  return (
    <div className="flex flex-col gap-6">
      {/* Main 12-column workbench split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left column: Payload & Barcode Composer */}
        <section className="lg:col-span-7 flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Scan Payload &amp; Symbology
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Configure symbol data, check digits, and preview the physical barcode.
              </p>
            </div>
            <QrImportButton
              onDecoded={(decoded) => {
                onChangeSymbology('QR');
                onChangePayload(decoded);
              }}
            />
          </div>

          {/* Symbology + Hardware Profile row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Hardware Profile</span>
              <select
                value={activeProfile.id}
                onChange={(e) => onSelectProfile(e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Symbology</span>
              <select
                value={symbology}
                onChange={(e) => onChangeSymbology(e.target.value as Symbology)}
                className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {(Object.keys(SYMBOLOGY_META) as Symbology[]).map((key) => (
                  <option key={key} value={key}>
                    {SYMBOLOGY_META[key].label} ({SYMBOLOGY_META[key].aimId})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Payload editor */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="scan-payload-input" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Raw Barcode / QR Data
              </label>
              <span
                className={`text-xs font-medium ${
                  validation.valid
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {validation.message}
              </span>
            </div>
            <div className="flex items-stretch gap-2">
              <input
                id="scan-payload-input"
                type="text"
                value={payload}
                onChange={(e) => onChangePayload(e.target.value)}
                placeholder="Enter SKU, EAN-13, GS1-128 (01)...(10)..., or QR JSON"
                className="h-11 flex-1 rounded-lg border border-slate-200 bg-white px-3.5 font-mono text-sm text-slate-900 focus:border-[#0F62FE] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {validation.normalized && validation.normalized !== payload && (
                <button
                  type="button"
                  onClick={() => onChangePayload(validation.normalized)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  Apply Fix
                </button>
              )}
              <button
                type="button"
                onClick={onAddToBatch}
                title="Add current payload to Batch Queue"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <ListPlus className="h-4 w-4" />
                Queue
              </button>
            </div>
          </div>

          {/* Live Barcode / QR visual preview */}
          <BarcodePreview
            symbology={symbology}
            payload={validation.normalized || payload}
            laserTriggerKey={laserTriggerKey}
          />

          {/* GS1 parsed inline strip when applicable */}
          {gs1Parsed.length > 0 && (
            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                Decoded GS1 Elements
              </p>
              <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {gs1Parsed.map((el, i) => (
                  <div key={`${el.ai}-${i}`} className="flex items-baseline justify-between gap-2 border-b border-slate-100 py-1 text-xs dark:border-slate-800/80">
                    <span className="truncate text-slate-500 dark:text-slate-400">
                      ({el.ai}) {el.label}
                    </span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                      {el.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quick presets shelf */}
          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Quick ERP Test Labels
              </span>
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPresetCategory(cat)}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      presetCategory === cat
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filteredPresets.slice(0, 6).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onChangeSymbology(preset.symbology);
                    onChangePayload(preset.payload);
                  }}
                  className="flex flex-col items-start gap-0.5 rounded-lg border border-slate-200 px-3 py-2 text-left transition-colors hover:border-[#0F62FE]/50 hover:bg-slate-50 dark:border-slate-800 dark:hover:border-[#0F62FE]/60 dark:hover:bg-slate-800/60"
                >
                  <span className="w-full truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {preset.label}
                  </span>
                  <span className="w-full truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {SYMBOLOGY_META[preset.symbology].shortLabel} · {preset.payload}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right column: Hardware Trigger Unit & Timing/Framing Controls */}
        <section className="lg:col-span-5 flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {/* Realistic dark hardware trigger panel */}
          <div className="rounded-lg bg-[#111827] p-4 text-slate-100">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-white">
                  {activeProfile.manufacturer} {activeProfile.model}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {activeProfile.interfaceType}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`h-2.5 w-2.5 rounded-full transition-colors ${ledColorClass}`} />
                <span className="text-xs font-medium text-slate-300">{ledLabel}</span>
              </div>
            </div>

            <div className="mt-3 flex flex-col gap-2">
              <div className="flex items-baseline justify-between text-xs text-slate-400">
                <span>Transmitted Wire Stream</span>
                <span className="font-mono tabular-nums">
                  {built.fullStream.length} bytes · {activeProfile.interCharDelayMs}ms/char
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-sky-300">
                <span className="truncate">{formatDisplayStream(built.fullStream) || '—'}</span>
                <button
                  type="button"
                  onClick={() => copyText(built.fullStream, 'stream')}
                  className="text-slate-400 transition-colors hover:text-white shrink-0"
                  title="Copy transmitted string"
                >
                  {copiedKey === 'stream' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2.5">
              {isScanning ? (
                <button
                  type="button"
                  onClick={onStopScan}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 whitespace-nowrap"
                >
                  <Square className="h-4 w-4 fill-current" />
                  Stop Scan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onTriggerScan(captureInputRef.current, 'Capture Pad')}
                  disabled={!payload.trim()}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0F62FE] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0B50D0] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Trigger Hardware Scan
                </button>
              )}

              <button
                type="button"
                onClick={onTestBeep}
                title="Test scanner beep tone"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 transition-colors hover:bg-slate-700 shrink-0"
              >
                {activeProfile.beepTone === 'MUTED' ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendToBridgeEnabled}
                  onChange={(e) => onToggleSendToBridge(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0F62FE]"
                />
                <span>
                  Relay to OS Bridge ({bridgeConnected ? 'Connected' : 'Offline'})
                </span>
              </label>
              <button
                type="button"
                onClick={onOpenSandbox}
                className="font-medium text-sky-400 hover:text-sky-300 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
              >
                Scan into ERP Sandbox →
              </button>
            </div>
          </div>

          {/* Timing & Framing Options */}
          <div className="flex flex-col gap-3.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hardware Emulation Parameters
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">Inter-char delay</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProfile.interCharDelayMs} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={1}
                  value={activeProfile.interCharDelayMs}
                  onChange={(e) => onUpdateActiveProfile({ interCharDelayMs: Number(e.target.value) })}
                  className="accent-[#0F62FE]"
                />
              </label>

              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">Timing jitter</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    ±{activeProfile.jitterMs} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={1}
                  value={activeProfile.jitterMs}
                  onChange={(e) => onUpdateActiveProfile({ jitterMs: Number(e.target.value) })}
                  className="accent-[#0F62FE]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Prefix</span>
                <select
                  value={activeProfile.prefixPreset}
                  onChange={(e) => onUpdateActiveProfile({ prefixPreset: e.target.value as PrefixPreset })}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="NONE">None</option>
                  <option value="STX">STX (0x02)</option>
                  <option value="F2">Function F2</option>
                  <option value="F9">Function F9</option>
                  <option value="AIM_ID">AIM Symbology ID</option>
                  <option value="CUSTOM">Custom escape</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Suffix</span>
                <select
                  value={activeProfile.suffixPreset}
                  onChange={(e) => onUpdateActiveProfile({ suffixPreset: e.target.value as SuffixPreset })}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="ENTER">Enter (CR)</option>
                  <option value="TAB">Tab</option>
                  <option value="CRLF">CR + LF</option>
                  <option value="TAB_ENTER">Tab + Enter</option>
                  <option value="ETX">ETX (0x03)</option>
                  <option value="NONE">None</option>
                  <option value="CUSTOM">Custom escape</option>
                </select>
              </label>
            </div>

            {(activeProfile.prefixPreset === 'CUSTOM' || activeProfile.suffixPreset === 'CUSTOM') && (
              <div className="grid grid-cols-2 gap-3">
                {activeProfile.prefixPreset === 'CUSTOM' && (
                  <input
                    type="text"
                    value={activeProfile.customPrefix}
                    onChange={(e) => onUpdateActiveProfile({ customPrefix: e.target.value })}
                    placeholder="e.g. <STX> or #"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
                {activeProfile.suffixPreset === 'CUSTOM' && (
                  <input
                    type="text"
                    value={activeProfile.customSuffix}
                    onChange={(e) => onUpdateActiveProfile({ customSuffix: e.target.value })}
                    placeholder="e.g. <TAB><CR>"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Keyboard Layout</span>
                <select
                  value={activeProfile.keyboardLayout}
                  onChange={(e) => onUpdateActiveProfile({ keyboardLayout: e.target.value as KeyboardLayout })}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="US_QWERTY">US QWERTY (Nominal)</option>
                  <option value="UK_QWERTY">UK QWERTY (@ / " swap)</option>
                  <option value="DE_QWERTZ">DE QWERTZ (Y/Z &amp; -/ß)</option>
                  <option value="FR_AZERTY">FR AZERTY (Shift digits)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Beep Tone</span>
                <select
                  value={activeProfile.beepTone}
                  onChange={(e) => onUpdateActiveProfile({ beepTone: e.target.value as BeepTone })}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="ZEBRA">Zebra Dual Chirp</option>
                  <option value="HONEYWELL">Honeywell Single</option>
                  <option value="DATALOGIC">Datalogic Industrial</option>
                  <option value="SYMBOL">Symbol Retail</option>
                  <option value="MUTED">Muted</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">GS1 Separator (FNC1)</span>
                <select
                  value={activeProfile.gsRepresentation}
                  onChange={(e) =>
                    onUpdateActiveProfile({
                      gsRepresentation: e.target.value as ScannerProfile['gsRepresentation'],
                    })
                  }
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="ASCII_1D">ASCII 0x1D (Real GS)</option>
                  <option value="BRACKET_GS">&lt;GS&gt; Literal Token</option>
                  <option value="CARET_GS">^] Caret Notation</option>
                  <option value="PIPE">Pipe (|)</option>
                  <option value="FNC1_TOKEN">{'{FNC1}'} Token</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Fault Injection</span>
                <select
                  value={errorMode}
                  onChange={(e) => onChangeErrorMode(e.target.value as ErrorInjectionMode)}
                  className={`h-9 rounded-lg border px-2.5 text-xs ${
                    errorMode === 'NONE'
                      ? 'border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                      : 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/50 dark:text-amber-200'
                  }`}
                >
                  {ERROR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeProfile.includeAimId}
                  onChange={(e) => onUpdateActiveProfile({ includeAimId: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#0F62FE]"
                />
                Include AIM ID ({SYMBOLOGY_META[symbology].aimId})
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeProfile.uppercaseForce}
                  onChange={(e) => onUpdateActiveProfile({ uppercaseForce: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#0F62FE]"
                />
                Force uppercase
              </label>
            </div>
          </div>

          {/* Local HID Capture Input Pad */}
          <div className="mt-auto border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="hid-capture-pad" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                HID Capture Pad (also accepts real hardware scanners)
              </label>
              {captureHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCaptureHistory([])}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  Clear
                </button>
              )}
            </div>
            <input
              id="hid-capture-pad"
              ref={captureInputRef}
              type="text"
              value={captureBuffer}
              onChange={(e) => setCaptureBuffer(e.target.value)}
              onKeyDown={handleCaptureKeyDown}
              placeholder="Click Trigger Hardware Scan or scan with a physical USB scanner..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 focus:border-[#0F62FE] focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {captureHistory.length > 0 && (
              <div className="mt-2 max-h-24 overflow-y-auto divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {captureHistory.map((item, idx) => (
                  <div key={`${item.at}-${idx}`} className="flex items-center justify-between gap-2 py-1">
                    <span className="truncate font-mono text-slate-800 dark:text-slate-200">{item.value}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {item.terminator} · {item.at}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom: HID Keystroke Timing & Hex Byte Inspector */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Keystroke Timing &amp; Byte Inspector
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {lastRecords.length > 0
                ? `${lastRecords.length} key events emitted in ${lastDurationMs} ms · Avg ${Math.round(lastDurationMs / Math.max(1, lastRecords.length - 1))} ms/key`
                : 'Trigger a scan to inspect exact DOM keydown/keypress/keyup deltas, scancodes, and raw hex bytes.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setStreamViewMode('events')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  streamViewMode === 'events'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Event Log
              </button>
              <button
                type="button"
                onClick={() => setStreamViewMode('hex')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  streamViewMode === 'hex'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Hex Frame
              </button>
            </div>
            <button
              type="button"
              onClick={() => copyText(toHexDump(built.fullStream), 'hex')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copiedKey === 'hex' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              Copy Hex
            </button>
          </div>
        </div>

        {streamViewMode === 'hex' ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 break-all">
            {toHexDump(built.fullStream) || 'Empty buffer'}
          </div>
        ) : lastRecords.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No keystroke capture yet. Press <strong className="font-semibold text-slate-700 dark:text-slate-200">Trigger Hardware Scan</strong> above to record live timing.
          </div>
        ) : (
          <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Char / Control</th>
                  <th className="px-3 py-2 font-medium">Event Code</th>
                  <th className="px-3 py-2 font-medium text-right">KeyCode</th>
                  <th className="px-3 py-2 font-medium text-right">Hex</th>
                  <th className="px-3 py-2 font-medium">Shift</th>
                  <th className="px-3 py-2 font-medium text-right">Delta (ms)</th>
                  <th className="px-3 py-2 font-medium">Segment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800">
                {lastRecords.map((rec) => (
                  <tr key={rec.index} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-1.5 text-slate-400 tabular-nums">{rec.index}</td>
                    <td className="px-3 py-1.5 font-semibold text-slate-900 dark:text-slate-100">{rec.charLabel}</td>
                    <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{rec.code}</td>
                    <td className="px-3 py-1.5 text-right text-slate-600 tabular-nums dark:text-slate-300">{rec.keyCode}</td>
                    <td className="px-3 py-1.5 text-right text-slate-700 tabular-nums dark:text-slate-200">{rec.hexByte}</td>
                    <td className="px-3 py-1.5 text-slate-500">{rec.shiftKey ? 'Yes' : '—'}</td>
                    <td className="px-3 py-1.5 text-right text-slate-700 tabular-nums dark:text-slate-200">
                      {rec.index === 1 ? '0' : `+${rec.deltaMs}`}
                    </td>
                    <td className="px-3 py-1.5 font-sans text-slate-500 capitalize">{rec.kind}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
