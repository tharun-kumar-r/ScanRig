import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  RegisteredCode,
  SimpleCodeKind,
  SimulationConfig,
  Symbology,
  TriggerLogEntry,
} from './types/scanner';
import { buildTransmittedPayload, SYMBOLOGY_META } from './lib/barcodeEngine';
import { emitHidKeystrokes } from './lib/hidEmitter';
import { disposeScannerAudio, playScannerBeep } from './lib/hardwareAudio';
import { BUILT_IN_PROFILES } from './lib/scannerPresets';
import { BarcodePreview } from './components/BarcodePreview';
import { VsCodeTitleBar } from './components/VsCodeTitleBar';

const STORAGE_CODES = 'scanrig.simple.codes.v2';
const STORAGE_CONFIG = 'scanrig.simple.config.v3';
const LEGACY_STORAGE_CONFIG = 'scanrig.simple.config.v2';

type EditorTab = 'simulator' | 'json';

interface HardwareSignature {
  chars: number;
  totalMs: number;
  maxGapMs: number;
  terminator: string;
  isHardwareSpeed: boolean;
  value: string;
  at: string;
}

const DEFAULT_CODES: RegisteredCode[] = [
  {
    id: 'c-1',
    label: 'Invoice QR',
    kind: 'QR',
    symbology: 'QR',
    value: 'INV-2026-88412|PO-4490|TOTAL-4680.00',
    enabled: true,
  },
  {
    id: 'c-2',
    label: 'Valve GTIN (EAN-13)',
    kind: 'BARCODE',
    symbology: 'EAN13',
    value: '5901234123457',
    enabled: true,
  },
  {
    id: 'c-3',
    label: 'Warehouse Bin',
    kind: 'BARCODE',
    symbology: 'CODE128',
    value: 'BIN-A04-B2',
    enabled: true,
  },
  {
    id: 'c-4',
    label: 'Asset Tag QR',
    kind: 'QR',
    symbology: 'QR',
    value: 'ASSET-CAL-2026-0412',
    enabled: true,
  },
];

const DEFAULT_CONFIG: SimulationConfig = {
  intervalMs: 1800,
  startCountdownSec: 2,
  interCharDelayMs: 4,
  suffix: 'ENTER',
  prefix: 'NONE',
  includeAimId: false,
  loop: true,
  beep: true,
  soundTone: 'ZEBRA',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function loadConfig(): SimulationConfig {
  const savedConfig = loadJson<Partial<SimulationConfig> | null>(STORAGE_CONFIG, null);
  if (savedConfig) return { ...DEFAULT_CONFIG, ...savedConfig };

  const legacyConfig = loadJson<Partial<SimulationConfig> | null>(LEGACY_STORAGE_CONFIG, null);
  return legacyConfig
    ? { ...DEFAULT_CONFIG, ...legacyConfig, includeAimId: false }
    : DEFAULT_CONFIG;
}

export default function App() {
  const [codes, setCodes] = useState<RegisteredCode[]>(() =>
    loadJson<RegisteredCode[]>(STORAGE_CODES, DEFAULT_CODES)
  );
  const [config, setConfig] = useState<SimulationConfig>(loadConfig);
  const [selectedId, setSelectedId] = useState<string>(() => codes[0]?.id || '');
  const [activeTab, setActiveTab] = useState<EditorTab>('simulator');
  const [showSidebar, setShowSidebar] = useState(true);
  const [showOutput, setShowOutput] = useState(true);

  // Add-item form
  const [newKind, setNewKind] = useState<SimpleCodeKind>('QR');
  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');

  // Simulation engine state
  const [simState, setSimState] = useState<'IDLE' | 'COUNTDOWN' | 'RUNNING' | 'PAUSED'>('IDLE');
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [activeRunningId, setActiveRunningId] = useState<string | null>(null);
  const [runCounter, setRunCounter] = useState({ current: 0, total: 0, sent: 0 });
  const [laserKey, setLaserKey] = useState(0);
  const [logs, setLogs] = useState<TriggerLogEntry[]>([
    {
      id: 'init-1',
      time: new Date().toLocaleTimeString(),
      level: 'INFO',
      message: 'ScanRig ready. Register QR or Barcode items, set interval, and click Start Simulation.',
    },
  ]);

  // Live capture receiver & real hardware-signature detector
  const captureRef = useRef<HTMLInputElement | null>(null);
  const keyTimesRef = useRef<number[]>([]);
  const [captureInput, setCaptureInput] = useState('');
  const [capturedList, setCapturedList] = useState<HardwareSignature[]>([]);
  const [lastSignature, setLastSignature] = useState<HardwareSignature | null>(null);

  // JSON & bulk import tab state
  const [bulkText, setBulkText] = useState('');
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonMsg, setJsonMsg] = useState('');

  // Refs for clean async loop
  const stopRef = useRef(false);
  const pausedRef = useRef(false);
  const scanAbortRef = useRef<AbortController | null>(null);
  const sleepTimerRef = useRef<number | null>(null);
  const sleepResolveRef = useRef<(() => void) | null>(null);
  const logsEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CODES, JSON.stringify(codes));
    } catch {
      // ignore
    }
  }, [codes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG, JSON.stringify(config));
    } catch {
      // ignore
    }
  }, [config]);

  useEffect(() => {
    if (activeTab === 'json') {
      setJsonDraft(JSON.stringify(codes, null, 2));
      setJsonMsg('');
    }
  }, [activeTab, codes]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const appendLog = useCallback((level: TriggerLogEntry['level'], message: string) => {
    setLogs((prev) => [
      ...prev.slice(-149),
      { id: crypto.randomUUID(), time: new Date().toLocaleTimeString(), level, message },
    ]);
  }, []);

  const enabledCodes = useMemo(
    () => codes.filter((c) => c.enabled && c.value.trim()),
    [codes]
  );

  const selectedCode = useMemo(
    () => codes.find((c) => c.id === selectedId) || codes[0] || null,
    [codes, selectedId]
  );

  const recordCompletedCapture = useCallback((value: string, terminator: string) => {
    const times = keyTimesRef.current;
    keyTimesRef.current = [];
    if (!value.trim()) return;

    let maxGap = 0;
    let totalMs = 0;
    if (times.length >= 2) {
      totalMs = Math.round(times[times.length - 1] - times[0]);
      for (let i = 1; i < times.length; i++) {
        const g = times[i] - times[i - 1];
        if (g > maxGap) maxGap = g;
      }
    }
    maxGap = Math.round(maxGap);
    // Standard ERP hardware-scanner heuristic: consistent <= 35ms inter-key gap + Enter/Tab suffix
    const isHardwareSpeed = maxGap <= 35 && (terminator === 'Enter' || terminator === 'Tab');

    const sig: HardwareSignature = {
      chars: value.length,
      totalMs,
      maxGapMs: maxGap,
      terminator,
      isHardwareSpeed,
      value,
      at: new Date().toLocaleTimeString(),
    };
    setLastSignature(sig);
    setCapturedList((prev) => [sig, ...prev.slice(0, 14)]);
  }, []);

  const emitSingleCode = useCallback(
    async (item: RegisteredCode) => {
      const profileTemplate = {
        ...BUILT_IN_PROFILES[0],
        interCharDelayMs: config.interCharDelayMs,
        jitterMs: 0,
        prefixPreset: config.prefix === 'STX' ? ('STX' as const) : ('NONE' as const),
        suffixPreset: config.suffix,
        includeAimId: config.includeAimId,
        beepTone: config.beep ? config.soundTone : ('MUTED' as const),
      };

      const tx = buildTransmittedPayload(item.value, item.symbology, profileTemplate, 'NONE');
      scanAbortRef.current?.abort();
      const ctrl = new AbortController();
      scanAbortRef.current = ctrl;

      setActiveRunningId(item.id);
      setSelectedId(item.id);
      setLaserKey((k) => k + 1);
      keyTimesRef.current = [];

      // Running as compiled Electron desktop .exe/.dmg/.AppImage: emit true OS-level hardware input
      if (window.scanrigDesktop?.isDesktop) {
        const started = performance.now();
        const result = await window.scanrigDesktop.injectScan({
          text: tx.prefix + tx.body,
          delayMs: config.interCharDelayMs,
          suffix: config.suffix,
        });
        const elapsed = Math.round(performance.now() - started);
        if (result.ok) {
          if (config.beep) playScannerBeep(config.soundTone, 'good');
          appendLog(
            'SCAN',
            `[OS-HID ${item.kind}] ${item.label || 'Item'} -> "${item.value}" (${elapsed} ms, suffix: ${config.suffix})`
          );
          setCapturedList((prev) => [
            {
              chars: item.value.length,
              totalMs: elapsed,
              maxGapMs: config.interCharDelayMs,
              terminator: config.suffix === 'TAB' ? 'Tab' : config.suffix === 'NONE' ? 'None' : 'Enter',
              isHardwareSpeed: config.interCharDelayMs <= 35 && config.suffix !== 'NONE',
              value: item.value,
              at: new Date().toLocaleTimeString(),
            },
            ...prev.slice(0, 14),
          ]);
        } else {
          appendLog('WARN', `Native injector error: ${result.error || 'unknown'}`);
        }
        return result.ok;
      }

      const res = await emitHidKeystrokes({
        target: captureRef.current,
        prefix: tx.prefix,
        body: tx.body,
        suffix: tx.suffix,
        interCharDelayMs: config.interCharDelayMs,
        jitterMs: 0,
        signal: ctrl.signal,
      });

      if (!res.aborted) {
        if (config.beep) playScannerBeep(config.soundTone, 'good');
        appendLog(
          'SCAN',
          `[${item.kind}] ${item.label || 'Item'} -> "${item.value}" (${res.totalDurationMs} ms burst, suffix: ${config.suffix}${config.includeAimId ? `, AIM ${tx.aimId}` : ''})`
        );
      }
      return !res.aborted;
    },
    [config, appendLog]
  );

  const clearPendingSleep = useCallback(() => {
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    if (sleepResolveRef.current) {
      const resolve = sleepResolveRef.current;
      sleepResolveRef.current = null;
      resolve();
    }
  }, []);

  const sleepInterruptible = useCallback(async (ms: number): Promise<boolean> => {
    const step = 100;
    let waited = 0;
    const waitMs = (duration: number) =>
      new Promise<void>((resolve) => {
        sleepResolveRef.current = resolve;
        sleepTimerRef.current = window.setTimeout(() => {
          sleepTimerRef.current = null;
          if (sleepResolveRef.current === resolve) sleepResolveRef.current = null;
          resolve();
        }, duration);
      });

    while (waited < ms) {
      if (stopRef.current) return false;
      while (pausedRef.current && !stopRef.current) {
        await waitMs(100);
      }
      if (stopRef.current) return false;
      await waitMs(Math.min(step, ms - waited));
      waited += step;
    }
    return true;
  }, []);

  const stopSimulation = useCallback(() => {
    stopRef.current = true;
    pausedRef.current = false;
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    clearPendingSleep();
    setSimState('IDLE');
    setActiveRunningId(null);
    setCountdownLeft(0);
    appendLog('WARN', 'Simulation stopped.');
  }, [appendLog, clearPendingSleep]);

  const startSimulation = useCallback(async () => {
    if (enabledCodes.length === 0) {
      appendLog('WARN', 'No enabled codes. Register or enable at least one QR or Barcode first.');
      return;
    }

    stopRef.current = false;
    pausedRef.current = false;
    setRunCounter({ current: 0, total: enabledCodes.length, sent: 0 });

    if (config.startCountdownSec > 0) {
      setSimState('COUNTDOWN');
      appendLog('INFO', `Starting in ${config.startCountdownSec}s...`);
      for (let s = config.startCountdownSec; s > 0; s--) {
        if (stopRef.current) return;
        setCountdownLeft(s);
        const ok = await sleepInterruptible(1000);
        if (!ok) return;
      }
      setCountdownLeft(0);
    }

    setSimState('RUNNING');
    let idx = 0;
    let sentCount = 0;

    while (!stopRef.current) {
      while (pausedRef.current && !stopRef.current) {
        await sleepInterruptible(100);
      }
      if (stopRef.current) break;

      if (idx >= enabledCodes.length) {
        if (config.loop) {
          idx = 0;
          appendLog('INFO', 'Looping sequence from item 1.');
        } else {
          appendLog('DONE', `Completed all ${sentCount} scans.`);
          break;
        }
      }

      const item = enabledCodes[idx];
      setRunCounter({ current: idx + 1, total: enabledCodes.length, sent: sentCount + 1 });
      const ok = await emitSingleCode(item);
      if (!ok) break;
      sentCount++;
      idx++;

      const canContinue = await sleepInterruptible(Math.max(100, config.intervalMs));
      if (!canContinue) break;
    }

    setSimState('IDLE');
    setActiveRunningId(null);
  }, [enabledCodes, config.startCountdownSec, config.loop, config.intervalMs, emitSingleCode, appendLog, sleepInterruptible]);

  const togglePause = () => {
    if (simState === 'RUNNING') {
      pausedRef.current = true;
      setSimState('PAUSED');
      appendLog('INFO', 'Simulation paused.');
    } else if (simState === 'PAUSED') {
      pausedRef.current = false;
      setSimState('RUNNING');
      appendLog('INFO', 'Simulation resumed.');
    }
  };

  useEffect(() => {
    const cleanup = window.scanrigDesktop?.onToggleSimulation(() => {
      if (simState === 'IDLE') {
        startSimulation();
      } else {
        stopSimulation();
      }
    });
    return () => {
      cleanup?.();
    };
  }, [simState, startSimulation, stopSimulation]);

  useEffect(() => {
    const releaseAll = () => {
      stopRef.current = true;
      pausedRef.current = false;
      scanAbortRef.current?.abort();
      scanAbortRef.current = null;
      clearPendingSleep();
      disposeScannerAudio();
    };
    const cleanupShutdown = window.scanrigDesktop?.onShutdown?.(releaseAll);
    window.addEventListener('beforeunload', releaseAll);
    window.addEventListener('pagehide', releaseAll);
    return () => {
      cleanupShutdown?.();
      window.removeEventListener('beforeunload', releaseAll);
      window.removeEventListener('pagehide', releaseAll);
      releaseAll();
    };
  }, [clearPendingSleep]);

  const handleAddCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newValue.trim()) return;
    const item: RegisteredCode = {
      id: crypto.randomUUID(),
      label: newLabel.trim() || `${newKind === 'QR' ? 'QR' : 'Barcode'} ${codes.length + 1}`,
      kind: newKind,
      symbology: newKind === 'QR' ? 'QR' : 'CODE128',
      value: newValue.trim(),
      enabled: true,
    };
    setCodes((prev) => [...prev, item]);
    setSelectedId(item.id);
    setNewLabel('');
    setNewValue('');
    appendLog('INFO', `Registered ${item.kind}: ${item.label} (${item.value})`);
  };

  const updateCode = (id: string, patch: Partial<RegisteredCode>) => {
    setCodes((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const deleteCode = (id: string) => {
    setCodes((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id || '');
      return next;
    });
  };

  const handleApplyBulk = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const added: RegisteredCode[] = lines.map((line, i) => {
      const parts = line.split(',').map((p) => p.trim());
      if (parts.length >= 3 && (parts[0].toUpperCase() === 'QR' || parts[0].toUpperCase() === 'BARCODE')) {
        const k: SimpleCodeKind = parts[0].toUpperCase() === 'QR' ? 'QR' : 'BARCODE';
        return {
          id: crypto.randomUUID(),
          kind: k,
          symbology: k === 'QR' ? 'QR' : 'CODE128',
          label: parts[1] || `Item ${codes.length + i + 1}`,
          value: parts.slice(2).join(','),
          enabled: true,
        };
      }
      const looksQr = line.length > 18 || /[:|/{}]/.test(line);
      return {
        id: crypto.randomUUID(),
        kind: looksQr ? 'QR' : 'BARCODE',
        symbology: looksQr ? 'QR' : 'CODE128',
        label: `Imported ${codes.length + i + 1}`,
        value: line,
        enabled: true,
      };
    });
    setCodes((prev) => [...prev, ...added]);
    setBulkText('');
    setActiveTab('simulator');
    appendLog('INFO', `Imported ${added.length} codes.`);
  };

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonDraft);
      if (!Array.isArray(parsed)) throw new Error('JSON must be an array of code objects.');
      const normalized: RegisteredCode[] = parsed
        .filter((x) => x && typeof x.value === 'string')
        .map((x, idx) => {
          const kind: SimpleCodeKind = x.kind === 'QR' ? 'QR' : 'BARCODE';
          return {
            id: x.id || crypto.randomUUID(),
            label: String(x.label || `Code ${idx + 1}`),
            kind,
            symbology: (x.symbology && SYMBOLOGY_META[x.symbology as Symbology]
              ? x.symbology
              : kind === 'QR'
              ? 'QR'
              : 'CODE128') as Symbology,
            value: String(x.value),
            enabled: x.enabled !== false,
          };
        });
      setCodes(normalized);
      setJsonMsg(`Saved ${normalized.length} codes.`);
      appendLog('INFO', `Updated registry from JSON (${normalized.length} codes).`);
    } catch (err) {
      setJsonMsg(err instanceof Error ? err.message : 'Invalid JSON.');
    }
  };

  const statusBarBg =
    simState === 'RUNNING' || simState === 'COUNTDOWN'
      ? 'bg-[#B18000]'
      : simState === 'PAUSED'
      ? 'bg-[#6A4C93]'
      : 'bg-[#0078D4]';

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(codes, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'codes.json';
    a.click();
    URL.revokeObjectURL(url);
    appendLog('INFO', `Exported ${codes.length} codes to codes.json.`);
  };

  const handleClearCodes = () => {
    stopSimulation();
    setCodes([]);
    setSelectedId('');
    appendLog('WARN', 'Cleared all registered codes.');
  };

  const handleShowShortcuts = () => {
    setShowOutput(true);
    appendLog('INFO', 'Shortcuts: F9 Start/Stop Simulation · Ctrl+P Search Codes · Esc Close Menus.');
  };

  const handleQuit = () => {
    window.scanrigDesktop?.quitApp?.();
  };

  const statusText =
    simState === 'COUNTDOWN'
      ? `Starting in ${countdownLeft}s...`
      : simState === 'RUNNING'
      ? `Running ${runCounter.current}/${runCounter.total} · ${runCounter.sent} triggered`
      : simState === 'PAUSED'
      ? `Paused (${runCounter.current}/${runCounter.total})`
      : 'Idle';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#1F1F1F] text-[#CCCCCC] select-none">
      <VsCodeTitleBar
        codes={codes}
        simState={simState}
        showSidebar={showSidebar}
        showOutput={showOutput}
        activeTab={activeTab}
        onSelectCode={setSelectedId}
        onStartSim={startSimulation}
        onStopSim={stopSimulation}
        onTogglePause={togglePause}
        onTriggerSelected={() => {
          if (selectedCode) emitSingleCode(selectedCode);
        }}
        onToggleSidebar={() => setShowSidebar((v) => !v)}
        onToggleOutput={() => setShowOutput((v) => !v)}
        onSetTab={setActiveTab}
        onExportJson={handleExportJson}
        onClearCodes={handleClearCodes}
        onClearOutput={() => setLogs([])}
        onShowShortcuts={handleShowShortcuts}
        onQuit={handleQuit}
      />

      {/* Main Workbench Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Activity Bar (official VS Code Codicons) */}
        <aside className="flex w-12 shrink-0 flex-col items-center justify-between border-r border-[#2B2B2B] bg-[#181818] py-1">
          <div className="flex w-full flex-col items-center gap-0.5">
            {(
              [
                { id: 'simulator', codicon: 'codicon-play', label: 'Simulator' },
                { id: 'json', codicon: 'codicon-file-code', label: 'Bulk Import / JSON' },
              ] as const
            ).map((btn) => {
              const active = activeTab === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setActiveTab(btn.id)}
                  title={btn.label}
                  className={`relative flex h-12 w-full items-center justify-center transition-colors ${
                    active ? 'text-white' : 'text-[#858585] hover:text-[#CCCCCC]'
                  }`}
                >
                  {active && (
                    <span className="absolute inset-y-0 left-0 w-[2px] bg-[#0078D4]" aria-hidden="true" />
                  )}
                  <i className={`codicon ${btn.codicon} !text-[22px]`} aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowOutput((v) => !v)}
            title="Toggle Output Log"
            className={`flex h-12 w-full items-center justify-center transition-colors ${
              showOutput ? 'text-white' : 'text-[#858585] hover:text-[#CCCCCC]'
            }`}
          >
            <i className="codicon codicon-terminal !text-[20px]" aria-hidden="true" />
          </button>
        </aside>

        {/* Explorer Sidebar: Registered Codes */}
        {showSidebar && (
        <aside className="hidden md:flex w-80 shrink-0 flex-col border-r border-[#2B2B2B] bg-[#181818] select-text">
          <div className="flex h-10 items-center justify-between px-3.5 text-[12px] font-semibold text-[#BBBBBB]">
            <span>Registered Codes ({codes.length})</span>
            <span className="font-mono text-[12px] font-normal text-[#9D9D9D] tabular-nums">
              {enabledCodes.length} active
            </span>
          </div>

          <form onSubmit={handleAddCode} className="space-y-2 border-b border-[#2B2B2B] px-3.5 pb-3.5">
            <div className="flex gap-1.5">
              <select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as SimpleCodeKind)}
                className="h-8 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2 text-[13px] text-[#CCCCCC] focus:border-[#0078D4] focus:outline-none"
              >
                <option value="QR">QR</option>
                <option value="BARCODE">Barcode</option>
              </select>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Label (optional)"
                className="h-8 flex-1 min-w-0 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 text-[13px] text-white placeholder-[#9D9D9D] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder={newKind === 'QR' ? 'Enter QR payload...' : 'Enter barcode value...'}
                className="h-8 flex-1 min-w-0 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 font-mono text-[13px] text-white placeholder-[#9D9D9D] focus:border-[#0078D4] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newValue.trim()}
                title="Register code"
                className="inline-flex h-8 w-9 items-center justify-center rounded-[2px] bg-[#0078D4] text-white hover:bg-[#026EC1] disabled:opacity-40 shrink-0"
              >
                <i className="codicon codicon-add !text-[15px]" aria-hidden="true" />
              </button>
            </div>
          </form>

          <div className="flex-1 overflow-y-auto py-1">
            {codes.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-[#9D9D9D]">
                No codes registered yet. Add a QR or Barcode above.
              </p>
            ) : (
              codes.map((item) => {
                const isSelected = selectedCode?.id === item.id;
                const isFiring = activeRunningId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`group flex cursor-pointer items-center gap-2.5 px-3.5 py-2 text-[13px] transition-colors ${
                      isFiring
                        ? 'bg-[#04395E] text-white'
                        : isSelected
                        ? 'bg-[#2A2D2E] text-white'
                        : 'text-[#CCCCCC] hover:bg-[#232323]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateCode(item.id, { enabled: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#0078D4] shrink-0"
                    />
                    {item.kind === 'QR' ? (
                      <QrCode className="h-4 w-4 text-[#4FC1FF] shrink-0" />
                    ) : (
                      <Barcode className="h-4 w-4 text-[#C586C0] shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={`truncate font-normal ${!item.enabled ? 'line-through opacity-50' : ''}`}>
                        {item.label}
                      </p>
                      <p className="truncate font-mono text-[12px] text-[#9D9D9D]">{item.value}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCode(item.id);
                      }}
                      title="Delete code"
                      className="opacity-0 group-hover:opacity-100 rounded-[2px] p-1 text-[#9D9D9D] hover:bg-[#3A3D41] hover:text-[#F48771]"
                    >
                      <i className="codicon codicon-trash !text-[14px]" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>
        )}

        {/* Right Column: Tabs + Active View + Output */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden select-text">
          <div className="flex h-9 shrink-0 items-center border-b border-[#2B2B2B] bg-[#181818] overflow-x-auto">
            {(
              [
                { id: 'simulator', label: 'Simulator' },
                { id: 'json', label: 'Bulk Import & JSON' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative flex h-full items-center border-r border-[#2B2B2B] px-4 text-[13px] font-normal transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1F1F1F] text-white'
                      : 'bg-[#181818] text-[#9D9D9D] hover:bg-[#1F1F1F]/70 hover:text-[#CCCCCC]'
                  }`}
                >
                  {active && (
                    <span className="absolute inset-x-0 top-0 h-[1px] bg-[#0078D4]" aria-hidden="true" />
                  )}
                  {tab.label}
                </button>
              );
            })}
          </div>

          <main className="flex-1 overflow-y-auto bg-[#1F1F1F] p-5">
            {/* TAB 1: SIMULATOR */}
            {activeTab === 'simulator' && (
              <div className="mx-auto flex max-w-5xl flex-col gap-5">
                <section className="rounded-[2px] border border-[#2B2B2B] bg-[#181818] p-4">
                  <div className="flex flex-wrap items-end gap-4">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[12px] font-normal text-[#CCCCCC]">Trigger Interval (ms)</span>
                      <input
                        type="number"
                        min={100}
                        max={60000}
                        step={100}
                        value={config.intervalMs}
                        onChange={(e) => setConfig({ ...config, intervalMs: Math.max(100, Number(e.target.value)) })}
                        className="h-8 w-32 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 font-mono text-[13px] text-white tabular-nums focus:border-[#0078D4] focus:outline-none"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-[12px] font-normal text-[#CCCCCC]">Start Countdown (s)</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={config.startCountdownSec}
                        onChange={(e) => setConfig({ ...config, startCountdownSec: Math.max(0, Number(e.target.value)) })}
                        className="h-8 w-28 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 font-mono text-[13px] text-white tabular-nums focus:border-[#0078D4] focus:outline-none"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-[12px] font-normal text-[#CCCCCC]">Hardware Burst (ms/key)</span>
                      <input
                        type="number"
                        min={0}
                        max={80}
                        value={config.interCharDelayMs}
                        onChange={(e) => setConfig({ ...config, interCharDelayMs: Math.max(0, Number(e.target.value)) })}
                        className="h-8 w-32 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 font-mono text-[13px] text-white tabular-nums focus:border-[#0078D4] focus:outline-none"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-[12px] font-normal text-[#CCCCCC]">Terminator Suffix</span>
                      <select
                        value={config.suffix}
                        onChange={(e) => setConfig({ ...config, suffix: e.target.value as SimulationConfig['suffix'] })}
                        className="h-8 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 text-[13px] text-white focus:border-[#0078D4] focus:outline-none"
                      >
                        <option value="ENTER">Enter (CR)</option>
                        <option value="TAB">Tab</option>
                        <option value="CRLF">CR + LF</option>
                        <option value="NONE">None</option>
                      </select>
                    </label>

                    <div className="flex flex-wrap items-center gap-4 pb-1 text-[13px] text-[#CCCCCC]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.includeAimId}
                          onChange={(e) => setConfig({ ...config, includeAimId: e.target.checked })}
                          className="h-3.5 w-3.5 accent-[#0078D4]"
                        />
                        Optional AIM Prefix (]Q1 / ]C0)
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.loop}
                          onChange={(e) => setConfig({ ...config, loop: e.target.checked })}
                          className="h-3.5 w-3.5 accent-[#0078D4]"
                        />
                        Loop
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.beep}
                          onChange={(e) => setConfig({ ...config, beep: e.target.checked })}
                          className="h-3.5 w-3.5 accent-[#0078D4]"
                        />
                        Beep
                      </label>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#2B2B2B] pt-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {simState === 'IDLE' ? (
                        <button
                          type="button"
                          onClick={startSimulation}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[2px] bg-[#0078D4] px-4 text-[13px] font-normal text-white hover:bg-[#026EC1]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Start Simulation
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={togglePause}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-3.5 text-[13px] font-normal text-white hover:bg-[#3C3C3C]"
                          >
                            {simState === 'PAUSED' ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
                            {simState === 'PAUSED' ? 'Resume' : 'Pause'}
                          </button>
                          <button
                            type="button"
                            onClick={stopSimulation}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[2px] bg-[#C42B1C] px-4 text-[13px] font-normal text-white hover:bg-[#D93829]"
                          >
                            <Square className="h-3.5 w-3.5 fill-current" />
                            Stop
                          </button>
                        </>
                      )}

                      {selectedCode && simState === 'IDLE' && (
                        <button
                          type="button"
                          onClick={() => emitSingleCode(selectedCode)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-3.5 text-[13px] font-normal text-[#CCCCCC] hover:bg-[#3C3C3C] hover:text-white"
                        >
                          Trigger Selected Once
                        </button>
                      )}
                    </div>

                    <span className="font-mono text-[12px] text-[#9D9D9D] tabular-nums">
                      {statusText}
                    </span>
                  </div>
                </section>

                {/* Mobile quick-add */}
                <div className="md:hidden rounded-[2px] border border-[#2B2B2B] bg-[#181818] p-3">
                  <form onSubmit={handleAddCode} className="flex gap-2">
                    <select
                      value={newKind}
                      onChange={(e) => setNewKind(e.target.value as SimpleCodeKind)}
                      className="h-8 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2 text-[13px] text-white"
                    >
                      <option value="QR">QR</option>
                      <option value="BARCODE">Barcode</option>
                    </select>
                    <input
                      type="text"
                      value={newValue}
                      onChange={(e) => setNewValue(e.target.value)}
                      placeholder="Add QR or Barcode value..."
                      className="h-8 flex-1 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 font-mono text-[13px] text-white placeholder-[#9D9D9D]"
                    />
                    <button type="submit" className="h-8 rounded-[2px] bg-[#0078D4] px-3 text-[13px] font-normal text-white hover:bg-[#026EC1]">
                      Add
                    </button>
                  </form>
                </div>

                {/* Split: Symbol Preview | Hardware Detection Verifier */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <section className="lg:col-span-6 flex flex-col gap-4 rounded-[2px] border border-[#2B2B2B] bg-[#181818] p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[13px] font-semibold text-[#CCCCCC]">
                        Selected Symbol Preview
                      </h2>
                      {selectedCode && (
                        <span className="font-mono text-[12px] text-[#9D9D9D]">
                          {selectedCode.kind} · {SYMBOLOGY_META[selectedCode.symbology].shortLabel}
                        </span>
                      )}
                    </div>

                    {selectedCode ? (
                      <>
                        <BarcodePreview
                          symbology={selectedCode.symbology}
                          payload={selectedCode.value}
                          laserTriggerKey={laserKey}
                        />
                        <div className="grid grid-cols-2 gap-3 border-t border-[#2B2B2B] pt-3">
                          <label className="flex flex-col gap-1">
                            <span className="text-[12px] text-[#9D9D9D]">Label</span>
                            <input
                              type="text"
                              value={selectedCode.label}
                              onChange={(e) => updateCode(selectedCode.id, { label: e.target.value })}
                              className="h-8 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 text-[13px] text-white focus:border-[#0078D4] focus:outline-none"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[12px] text-[#9D9D9D]">Format</span>
                            <select
                              value={selectedCode.symbology}
                              onChange={(e) => {
                                const sym = e.target.value as Symbology;
                                updateCode(selectedCode.id, {
                                  symbology: sym,
                                  kind: sym === 'QR' || sym === 'GS1-QR' ? 'QR' : 'BARCODE',
                                });
                              }}
                              className="h-8 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 text-[13px] text-white focus:border-[#0078D4] focus:outline-none"
                            >
                              <option value="QR">QR Code</option>
                              <option value="CODE128">Barcode (Code 128)</option>
                              <option value="EAN13">Barcode (EAN-13)</option>
                              <option value="UPCA">Barcode (UPC-A)</option>
                              <option value="CODE39">Barcode (Code 39)</option>
                              <option value="GS1-128">GS1-128</option>
                            </select>
                          </label>
                          <label className="col-span-2 flex flex-col gap-1">
                            <span className="text-[12px] text-[#9D9D9D]">Payload Value</span>
                            <input
                              type="text"
                              value={selectedCode.value}
                              onChange={(e) => updateCode(selectedCode.id, { value: e.target.value })}
                              className="h-8 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 font-mono text-[13px] text-white focus:border-[#0078D4] focus:outline-none"
                            />
                          </label>
                        </div>
                      </>
                    ) : (
                      <p className="py-12 text-center text-[13px] text-[#9D9D9D]">
                        Select or add a QR / Barcode in the sidebar to preview.
                      </p>
                    )}
                  </section>

                  <section className="lg:col-span-6 flex flex-col gap-3 rounded-[2px] border border-[#2B2B2B] bg-[#181818] p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[13px] font-semibold text-[#CCCCCC]">
                        Live Scan Receiver &amp; Hardware Check
                      </h2>
                      {capturedList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCapturedList([]);
                            setLastSignature(null);
                          }}
                          className="inline-flex items-center gap-1 text-[12px] text-[#9D9D9D] hover:text-white"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Clear
                        </button>
                      )}
                    </div>

                    <input
                      ref={captureRef}
                      type="text"
                      value={captureInput}
                      onChange={(e) => setCaptureInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'Tab') {
                          e.preventDefault();
                          const val = e.currentTarget.value;
                          recordCompletedCapture(val, e.key);
                          setCaptureInput('');
                        } else if (e.key.length === 1) {
                          keyTimesRef.current.push(performance.now());
                        }
                      }}
                      placeholder="Click Start Simulation or scan with a real USB scanner here..."
                      className="h-9 rounded-[2px] border border-[#3C3C3C] bg-[#1F1F1F] px-3 font-mono text-[13px] text-[#4FC1FF] placeholder-[#9D9D9D] focus:border-[#0078D4] focus:outline-none"
                    />

                    {/* Real hardware-scanner detection verdict */}
                    {lastSignature && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[#2B2B2B] bg-[#1F1F1F] px-3 py-2 text-[12px]">
                        <span
                          className={
                            lastSignature.isHardwareSpeed
                              ? 'font-normal text-[#89D185]'
                              : 'font-normal text-[#CCA700]'
                          }
                        >
                          {lastSignature.isHardwareSpeed
                            ? 'Detected as hardware scanner burst'
                            : 'Slow cadence (looks like human typing)'}
                        </span>
                        <span className="font-mono text-[12px] text-[#9D9D9D] tabular-nums">
                          max gap {lastSignature.maxGapMs} ms · total {lastSignature.totalMs} ms · {lastSignature.terminator}
                        </span>
                      </div>
                    )}

                    <div className="flex-1 overflow-y-auto rounded-[2px] border border-[#2B2B2B] bg-[#1F1F1F] divide-y divide-[#2B2B2B] min-h-[160px] max-h-[250px]">
                      {capturedList.length === 0 ? (
                        <p className="px-4 py-10 text-center text-[13px] text-[#9D9D9D]">
                          Verify exact hardware cadence ({config.interCharDelayMs} ms/key + {config.suffix}) here before running against your target app.
                        </p>
                      ) : (
                        capturedList.map((row, idx) => (
                          <div key={`${row.at}-${idx}`} className="flex items-center justify-between gap-2 px-3 py-2 font-mono text-[12.5px]">
                            <span className="truncate text-[#CCCCCC]">{row.value}</span>
                            <span className="text-[12px] text-[#9D9D9D] tabular-nums shrink-0">
                              {row.maxGapMs}ms · {row.terminator} · {row.at}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* TAB 2: BULK IMPORT / JSON */}
            {activeTab === 'json' && (
              <div className="mx-auto grid max-w-5xl grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="flex flex-col gap-3 rounded-[2px] border border-[#2B2B2B] bg-[#181818] p-4">
                  <h2 className="text-[13px] font-semibold text-[#CCCCCC]">Bulk Register (One Per Line)</h2>
                  <p className="text-[13px] text-[#9D9D9D]">
                    Paste raw codes or format lines as <code className="font-mono text-[#4FC1FF]">QR,Label,Value</code> or <code className="font-mono text-[#C586C0]">BARCODE,Label,Value</code>.
                  </p>
                  <textarea
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    rows={12}
                    placeholder={'QR,Invoice 01,INV-2026-0001\nBARCODE,SKU Valve,5901234123457\nBIN-A04-B2'}
                    className="flex-1 rounded-[2px] border border-[#3C3C3C] bg-[#1F1F1F] p-3 font-mono text-[13px] text-[#CCCCCC] placeholder-[#9D9D9D] focus:border-[#0078D4] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyBulk}
                    disabled={!bulkText.trim()}
                    className="inline-flex h-8 items-center justify-center rounded-[2px] bg-[#0078D4] px-4 text-[13px] font-normal text-white hover:bg-[#026EC1] disabled:opacity-40"
                  >
                    Append Lines to Registry
                  </button>
                </section>

                <section className="flex flex-col gap-3 rounded-[2px] border border-[#2B2B2B] bg-[#181818] p-4">
                  <h2 className="text-[13px] font-semibold text-[#CCCCCC]">codes.json (Direct Editor)</h2>
                  <textarea
                    value={jsonDraft}
                    onChange={(e) => setJsonDraft(e.target.value)}
                    rows={14}
                    className="flex-1 rounded-[2px] border border-[#3C3C3C] bg-[#1F1F1F] p-3 font-mono text-[13px] text-[#9CDCFE] focus:border-[#0078D4] focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-[#89D185]">{jsonMsg}</span>
                    <button
                      type="button"
                      onClick={handleApplyJson}
                      className="inline-flex h-8 items-center justify-center rounded-[2px] bg-[#0078D4] px-4 text-[13px] font-normal text-white hover:bg-[#026EC1]"
                    >
                      Save codes.json
                    </button>
                  </div>
                </section>
              </div>
            )}
          </main>

          {/* Collapsible Output Panel */}
          {showOutput && (
            <section className="flex h-40 shrink-0 flex-col border-t border-[#2B2B2B] bg-[#181818]">
              <div className="flex h-8 items-center justify-between border-b border-[#2B2B2B] px-3.5 text-[12px]">
                <span className="font-normal text-white">Output</span>
                <button
                  type="button"
                  onClick={() => setLogs([])}
                  className="text-[#9D9D9D] hover:text-white"
                >
                  Clear
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3.5 py-2 font-mono text-[12.5px] leading-6">
                {logs.length === 0 ? (
                  <span className="text-[#9D9D9D]">No output events yet.</span>
                ) : (
                  logs.map((entry) => (
                    <div key={entry.id} className="flex gap-2.5">
                      <span className="text-[#6E7681] shrink-0 tabular-nums">[{entry.time}]</span>
                      <span
                        className={
                          entry.level === 'SCAN'
                            ? 'text-[#4FC1FF]'
                            : entry.level === 'DONE'
                            ? 'text-[#89D185]'
                            : entry.level === 'WARN'
                            ? 'text-[#CCA700]'
                            : 'text-[#CCCCCC]'
                        }
                      >
                        {entry.message}
                      </span>
                    </div>
                  ))
                )}
                <div ref={logsEndRef} />
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Status Bar */}
      <footer className={`flex h-6 shrink-0 items-center justify-between px-3.5 text-[12px] text-white transition-colors ${statusBarBg}`}>
        <div className="flex items-center gap-4 tabular-nums">
          <span className="font-normal">{statusText}</span>
          <span>{enabledCodes.length} active codes</span>
          <span className="hidden sm:inline">{config.intervalMs} ms interval</span>
          <span className="hidden sm:inline">{config.interCharDelayMs} ms/key</span>
          <span className="hidden sm:inline">Suffix: {config.suffix}</span>
        </div>
        <span className="hidden sm:inline text-white/90 whitespace-nowrap">
          {typeof window !== 'undefined' && window.scanrigDesktop?.isDesktop
            ? 'Native OS Trigger · F9 Start/Stop'
            : 'Hardware Burst Mode'}
        </span>
      </footer>
    </div>
  );
}
