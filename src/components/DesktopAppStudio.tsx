import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderArchive,
  Laptop,
  Play,
  Terminal,
} from 'lucide-react';
import {
  BatchItem,
  DesktopAppConfig,
  PlatformTarget,
  ScannerProfile,
  Symbology,
} from '../types/scanner';
import {
  downloadElectronDesktopZip,
  generateAutoStartSnippet,
  generateStandalonePythonDesktopApp,
} from '../lib/desktopAppGenerator';
import { downloadTextFile } from '../lib/osBridgeScripts';
import { SYMBOLOGY_META } from '../lib/barcodeEngine';

interface DesktopAppStudioProps {
  config: DesktopAppConfig;
  onChangeConfig: (patch: Partial<DesktopAppConfig>) => void;
  profile: ScannerProfile;
  symbology: Symbology;
  payload: string;
  batchItems: BatchItem[];
  onOpenSimulator: () => void;
}

const HOTKEY_PRESETS = ['F9', 'F8', 'F10', 'F7', 'Ctrl+Alt+S', 'Ctrl+Alt+N', 'Ctrl+Alt+R', 'Ctrl+Alt+M', 'Ctrl+Shift+B'];

export function DesktopAppStudio({
  config,
  onChangeConfig,
  profile,
  symbology,
  payload,
  batchItems,
  onOpenSimulator,
}: DesktopAppStudioProps) {
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [codeTab, setCodeTab] = useState<'python' | 'autostart' | 'build'>('python');

  const pythonSource = useMemo(
    () => generateStandalonePythonDesktopApp(config, profile, symbology, payload, batchItems),
    [config, profile, symbology, payload, batchItems]
  );

  const autoStart = useMemo(
    () => generateAutoStartSnippet(config.targetOs),
    [config.targetOs]
  );

  const buildCommands = useMemo(() => {
    if (config.targetOs === 'WINDOWS') {
      return `# Option 1: Build Windows .exe from the Electron ZIP bundle
npm install
npm run dist:win
# Output: dist\\ScanRig Desktop Setup 1.0.0.exe (and Portable .exe)

# Option 2: Run the standalone Python tray app immediately
pip install pynput pystray pillow
python scanrig_desktop.py

# Optional: Compile Python tray app into a single silent .exe
pip install pyinstaller
pyinstaller --onefile --windowed --name ScanRigDesktop scanrig_desktop.py`;
    }
    if (config.targetOs === 'MACOS') {
      return `# Option 1: Build macOS .dmg from the Electron ZIP bundle
npm install
npm run dist:mac
# Output: dist/ScanRig Desktop-1.0.0.dmg

# Option 2: Run the standalone Python menu-bar app immediately
pip3 install pynput pystray pillow
python3 scanrig_desktop.py

# Note: Grant Accessibility permission in
# System Settings -> Privacy & Security -> Accessibility
# so background global hotkeys can type into SAP, Odoo, or NetSuite.`;
    }
    return `# Option 1: Build Linux .AppImage / .deb from the Electron ZIP bundle
npm install
npm run dist:linux
# Output: dist/ScanRig Desktop-1.0.0.AppImage

# Option 2: Run the standalone Python tray app immediately
sudo apt install xdotool python3-tk   # or ydotool on Wayland
pip3 install pynput pystray pillow
python3 scanrig_desktop.py

# Optional: Compile standalone Linux binary
pip3 install pyinstaller
pyinstaller --onefile --name scanrig-desktop scanrig_desktop.py`;
  }, [config.targetOs]);

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(id);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      await downloadElectronDesktopZip(config, profile, symbology, payload, batchItems);
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Primary Native Desktop Download Hero */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 flex flex-col gap-3">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Download the Native Background Desktop App
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              A web browser cannot capture global hotkeys or type into other desktop windows while minimized. Download a complete, pre-configured native desktop app for Windows, macOS, or Linux that lives in your system tray and injects real hardware-speed keystrokes into SAP GUI, Odoo, Tally, NetSuite, Dynamics 365, Excel, or any focused ERP field.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={downloadingZip}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#0F62FE] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0B50D0] disabled:opacity-50 whitespace-nowrap"
              >
                <FolderArchive className="h-4 w-4" />
                {downloadingZip ? 'Packaging Bundle...' : 'Download Desktop App Bundle (.zip)'}
              </button>

              <button
                type="button"
                onClick={() => downloadTextFile('scanrig_desktop.py', pythonSource, 'text/x-python')}
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                Single-File App (.py)
              </button>
            </div>

            <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">
              Pre-loaded with {profile.model} · {profile.interCharDelayMs} ms delay · {profile.suffixPreset} suffix · {SYMBOLOGY_META[symbology].shortLabel} payload · {batchItems.length} queued scan{batchItems.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="lg:col-span-5 rounded-lg bg-[#111827] p-5 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="font-display text-sm font-semibold text-white flex items-center gap-2">
                <Laptop className="h-4 w-4 text-sky-400" />
                Background Tray Behavior
              </span>
              <span className="text-xs text-slate-400">{config.targetOs}</span>
            </div>

            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Trigger Active Scan</dt>
                <dd className="font-mono font-semibold text-sky-300">{config.triggerHotkey}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Send Next in Queue</dt>
                <dd className="font-mono font-semibold text-sky-300">{config.nextBatchHotkey}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Repeat Last Scan</dt>
                <dd className="font-mono font-semibold text-sky-300">{config.repeatLastHotkey}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Mute Hardware Beep</dt>
                <dd className="font-mono font-semibold text-sky-300">{config.toggleMuteHotkey}</dd>
              </div>
              <div className="flex items-center justify-between border-t border-slate-800 pt-2">
                <dt className="text-slate-400">Start in System Tray</dt>
                <dd className="text-slate-200">{config.startMinimizedToTray ? 'Yes' : 'Open window first'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Launch at OS Login</dt>
                <dd className="text-slate-200">{config.launchAtBoot ? 'Enabled' : 'Manual launch'}</dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={onOpenSimulator}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Edit Payload &amp; Timing in Simulator
            </button>
          </div>
        </div>
      </section>

      {/* Configuration Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Global Hotkeys &amp; Background Options
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Changes here are baked directly into both the downloadable Electron project ZIP and the standalone Python desktop app.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(['WINDOWS', 'MACOS', 'LINUX'] as PlatformTarget[]).map((os) => (
              <button
                key={os}
                type="button"
                onClick={() => onChangeConfig({ targetOs: os })}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  config.targetOs === os
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {os === 'WINDOWS' ? 'Windows' : os === 'MACOS' ? 'macOS' : 'Linux'}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Trigger Active Scan</span>
            <select
              value={config.triggerHotkey}
              onChange={(e) => onChangeConfig({ triggerHotkey: e.target.value })}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              {HOTKEY_PRESETS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Next in Batch Queue</span>
            <select
              value={config.nextBatchHotkey}
              onChange={(e) => onChangeConfig({ nextBatchHotkey: e.target.value })}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              {HOTKEY_PRESETS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Repeat Last Scan</span>
            <select
              value={config.repeatLastHotkey}
              onChange={(e) => onChangeConfig({ repeatLastHotkey: e.target.value })}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              {HOTKEY_PRESETS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Pre-scan Delay (ms)</span>
            <input
              type="number"
              min={0}
              max={5000}
              step={50}
              value={config.focusDelayMs}
              onChange={(e) => onChangeConfig({ focusDelayMs: Math.max(0, Number(e.target.value)) })}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs text-slate-700 dark:text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.startMinimizedToTray}
              onChange={(e) => onChangeConfig({ startMinimizedToTray: e.target.checked })}
              className="h-4 w-4 accent-[#0F62FE]"
            />
            Start hidden in system tray
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.launchAtBoot}
              onChange={(e) => onChangeConfig({ launchAtBoot: e.target.checked })}
              className="h-4 w-4 accent-[#0F62FE]"
            />
            Launch automatically at OS login
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.desktopBeep}
              onChange={(e) => onChangeConfig({ desktopBeep: e.target.checked })}
              className="h-4 w-4 accent-[#0F62FE]"
            />
            Play native OS beep on scan
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoAdvanceBatch}
              onChange={(e) => onChangeConfig({ autoAdvanceBatch: e.target.checked })}
              className="h-4 w-4 accent-[#0F62FE]"
            />
            Auto-advance queue after each trigger
          </label>
        </div>
      </section>

      {/* Code & Packaging Instructions */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setCodeTab('build')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                codeTab === 'build'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Build &amp; Run Commands
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('autostart')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                codeTab === 'autostart'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Auto-Start Service ({config.targetOs === 'WINDOWS' ? 'Startup' : config.targetOs === 'MACOS' ? 'launchd' : 'systemd'})
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('python')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                codeTab === 'python'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              scanrig_desktop.py Source
            </button>
          </div>

          <div className="flex items-center gap-2">
            {codeTab === 'autostart' && (
              <button
                type="button"
                onClick={() => downloadTextFile(autoStart.filename, autoStart.code)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                {autoStart.filename}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                copyText(
                  codeTab,
                  codeTab === 'build' ? buildCommands : codeTab === 'autostart' ? autoStart.code : pythonSource
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              {copiedKey === codeTab ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
          </div>
        </div>

        {codeTab === 'autostart' && (
          <p className="mb-2.5 text-xs text-slate-500 dark:text-slate-400">{autoStart.instructions}</p>
        )}

        <pre className="max-h-96 overflow-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-4 font-mono text-xs leading-5 text-slate-200">
          <code>
            {codeTab === 'build'
              ? buildCommands
              : codeTab === 'autostart'
              ? autoStart.code
              : pythonSource}
          </code>
        </pre>
      </section>
    </div>
  );
}
