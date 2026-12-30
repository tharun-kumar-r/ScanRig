const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, session } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
let splashWindow = null;
let tray = null;
let winWorker = null;
let isCleaningUp = false;
let isQuitting = false;
let forceExitTimer = null;

// Track all active child processes & pending worker callbacks so nothing leaks on exit
const activeChildProcs = new Set();
const pendingWorkerResolvers = new Set();

function getAppIconPath() {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(__dirname, 'build', 'icon.ico'),
          path.join(__dirname, 'build', 'icon.png'),
          path.join(__dirname, 'dist', 'icon.png'),
        ]
      : [
          path.join(__dirname, 'build', 'icon.png'),
          path.join(__dirname, 'dist', 'icon.png'),
        ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function createAppIcon() {
  const iconPath = getAppIconPath();
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  }
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect x="2" y="2" width="60" height="60" rx="14" fill="#181818" stroke="#3B4D5E" stroke-width="2"/>' +
    '<path d="M16 24V16h8M40 16h8v8M16 40v8h8M40 48h8v-8" fill="none" stroke="#E6EDF3" stroke-width="3"/>' +
    '<rect x="21" y="22" width="3" height="20" fill="#E6EDF3"/>' +
    '<rect x="26" y="22" width="2" height="20" fill="#E6EDF3"/>' +
    '<rect x="30" y="22" width="3" height="20" fill="#E6EDF3"/>' +
    '<rect x="36" y="22" width="8" height="8" fill="none" stroke="#E6EDF3" stroke-width="2"/>' +
    '<rect x="36" y="34" width="8" height="8" fill="none" stroke="#E6EDF3" stroke-width="2"/>' +
    '<rect x="6" y="30.5" width="52" height="3" rx="1.5" fill="#0078D4"/>' +
    '</svg>';
  return nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
}

function createTrayIcon() {
  const trayPath = path.join(__dirname, 'build', 'tray-icon.png');
  if (fs.existsSync(trayPath)) {
    const img = nativeImage.createFromPath(trayPath);
    if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
  }
  return createAppIcon().resize({ width: 16, height: 16 });
}

/**
 * Forcefully terminate a spawned process and any descendants it created.
 */
function killProcessTree(proc) {
  if (!proc) return;
  try {
    proc.stdin?.end();
  } catch {
    // ignore
  }
  try {
    proc.stdin?.destroy();
    proc.stdout?.removeAllListeners();
    proc.stdout?.destroy();
    proc.stderr?.removeAllListeners();
    proc.stderr?.destroy();
  } catch {
    // ignore
  }

  const pid = proc.pid;
  if (!pid || proc.killed) return;

  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 2500,
      });
    } catch {
      try {
        proc.kill('SIGKILL');
      } catch {
        // already exited
      }
    }
    return;
  }

  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      proc.kill('SIGKILL');
    } catch {
      // already exited
    }
  }
}

function resolvePendingWorkers(reason) {
  for (const fn of pendingWorkerResolvers) {
    try {
      fn({ ok: false, error: reason });
    } catch {
      // ignore
    }
  }
  pendingWorkerResolvers.clear();
}

/**
 * Release every resource owned by ScanRig: global shortcuts, IPC handlers,
 * native input workers, spawned child processes, splash window, and system tray.
 */
function cleanupAllResources() {
  if (isCleaningUp) return;
  isCleaningUp = true;
  isQuitting = true;

  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }

  try {
    ipcMain.removeHandler('scanrig:inject');
    ipcMain.removeHandler('scanrig:hide-to-tray');
    ipcMain.removeHandler('scanrig:quit');
  } catch {
    // ignore
  }

  resolvePendingWorkers('Application closing.');

  if (winWorker) {
    const worker = winWorker;
    winWorker = null;
    killProcessTree(worker);
  }

  for (const child of Array.from(activeChildProcs)) {
    activeChildProcs.delete(child);
    killProcessTree(child);
  }

  if (splashWindow) {
    try {
      if (!splashWindow.isDestroyed()) splashWindow.destroy();
    } catch {
      // ignore
    }
    splashWindow = null;
  }

  if (tray) {
    try {
      tray.removeAllListeners();
      tray.destroy();
    } catch {
      // ignore
    }
    tray = null;
  }

  try {
    session.defaultSession?.flushStorageData();
  } catch {
    // ignore
  }
}

function fullQuit() {
  isQuitting = true;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scanrig:shutdown');
    }
  } catch {
    // ignore
  }
  cleanupAllResources();
  app.quit();
  // Safety net: ensure no orphaned Chromium helper or worker can keep the process alive
  if (!forceExitTimer) {
    forceExitTimer = setTimeout(() => {
      app.exit(0);
    }, 1200);
    if (typeof forceExitTimer.unref === 'function') {
      forceExitTimer.unref();
    }
  }
}

/**
 * Persistent Windows PowerShell worker using real Win32 SendInput
 * (KEYEVENTF_SCANCODE + MapVirtualKeyW + KEYEVENTF_UNICODE fallback).
 */
function ensureWindowsWorker() {
  if (process.platform !== 'win32' || isCleaningUp || isQuitting) return null;
  if (winWorker && !winWorker.killed) return winWorker;

  const bootstrap = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class HardwareHid {
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public InputUnion u; }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion {
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public MOUSEINPUT mi;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
        public int dx; public int dy; public uint mouseData;
        public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;
    const uint KEYEVENTF_SCANCODE = 0x0008;
    const ushort VK_RETURN = 0x0D;
    const ushort VK_TAB = 0x09;
    const ushort VK_SHIFT = 0x10;

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern uint MapVirtualKey(uint uCode, uint uMapType);

    [DllImport("user32.dll")]
    static extern short VkKeyScan(char ch);

    static void SendVk(ushort vk, bool keyUp) {
        ushort scan = (ushort)MapVirtualKey(vk, 0);
        uint flags = KEYEVENTF_SCANCODE | (keyUp ? KEYEVENTF_KEYUP : 0);
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].u.ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = flags, time = 0, dwExtraInfo = IntPtr.Zero };
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    static void SendUnicode(char ch, bool keyUp) {
        uint flags = KEYEVENTF_UNICODE | (keyUp ? KEYEVENTF_KEYUP : 0);
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].u.ki = new KEYBDINPUT { wVk = 0, wScan = (ushort)ch, dwFlags = flags, time = 0, dwExtraInfo = IntPtr.Zero };
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void TypeBurst(string text, int delayMs, string suffix) {
        foreach (char ch in text) {
            if (ch < 0x20) {
                if (ch == '\\t') { SendVk(VK_TAB, false); SendVk(VK_TAB, true); }
                else if (ch == '\\r') { SendVk(VK_RETURN, false); SendVk(VK_RETURN, true); }
                continue;
            }
            short packed = VkKeyScan(ch);
            if (packed != -1) {
                ushort vk = (ushort)(packed & 0xFF);
                bool shift = ((packed >> 8) & 1) == 1;
                if (shift) SendVk(VK_SHIFT, false);
                SendVk(vk, false);
                SendVk(vk, true);
                if (shift) SendVk(VK_SHIFT, true);
            } else {
                SendUnicode(ch, false);
                SendUnicode(ch, true);
            }
            if (delayMs > 0) Thread.Sleep(delayMs);
        }
        if (suffix == "ENTER" || suffix == "CRLF") {
            SendVk(VK_RETURN, false);
            SendVk(VK_RETURN, true);
        } else if (suffix == "TAB") {
            SendVk(VK_TAB, false);
            SendVk(VK_TAB, true);
        }
    }
}
"@

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    try {
        $req = $line | ConvertFrom-Json
        [HardwareHid]::TypeBurst([string]$req.text, [int]$req.delayMs, [string]$req.suffix)
        [Console]::Out.WriteLine("OK")
    } catch {
        [Console]::Out.WriteLine("ERR:" + $_.Exception.Message)
    }
}
`;

  winWorker = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', bootstrap],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  );

  winWorker.on('exit', () => {
    winWorker = null;
    resolvePendingWorkers('Windows input worker stopped.');
  });

  winWorker.on('error', () => {
    winWorker = null;
    resolvePendingWorkers('Windows input worker error.');
  });

  return winWorker;
}

function injectNativeScan({ text, delayMs = 4, suffix = 'ENTER' }) {
  if (isCleaningUp || isQuitting) {
    return Promise.resolve({ ok: false, error: 'Application closing.' });
  }

  return new Promise((resolve) => {
    const safeText = String(text || '');
    const ms = Math.max(0, Math.min(120, Number(delayMs) || 4));
    const sfx = String(suffix || 'ENTER');

    if (process.platform === 'win32') {
      const worker = ensureWindowsWorker();
      if (!worker || !worker.stdin || !worker.stdout) {
        return resolve({ ok: false, error: 'Windows input worker unavailable.' });
      }
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        pendingWorkerResolvers.delete(done);
        worker.stdout?.removeListener('data', onLine);
        resolve(result);
      };
      const onLine = (chunk) => {
        const msg = String(chunk).trim();
        done({ ok: msg.startsWith('OK'), error: msg.startsWith('OK') ? undefined : msg });
      };
      pendingWorkerResolvers.add(done);
      worker.stdout.once('data', onLine);
      try {
        worker.stdin.write(JSON.stringify({ text: safeText, delayMs: ms, suffix: sfx }) + '\n');
      } catch (err) {
        done({ ok: false, error: err instanceof Error ? err.message : 'Write failed.' });
      }
      return;
    }

    const trackChild = (child, onClose) => {
      activeChildProcs.add(child);
      let finished = false;
      const finish = (code, err) => {
        if (finished) return;
        finished = true;
        activeChildProcs.delete(child);
        resolve(onClose(code, err));
      };
      child.once('close', (code) => finish(code));
      child.once('error', (err) => finish(-1, err));
    };

    if (process.platform === 'darwin') {
      const escaped = safeText.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const endKey = sfx === 'TAB' ? 'key code 48' : sfx === 'NONE' ? '' : 'key code 36';
      const script =
        `tell application "System Events"\n` +
        `  set s to "${escaped}"\n` +
        `  repeat with ch in characters of s\n` +
        `    keystroke ch\n` +
        (ms > 0 ? `    delay ${(ms / 1000).toFixed(3)}\n` : '') +
        `  end repeat\n` +
        (endKey ? `  ${endKey}\n` : '') +
        `end tell`;
      const p = spawn('osascript', ['-e', script], { detached: true });
      trackChild(p, (code) => ({ ok: code === 0 }));
      return;
    }

    // Linux: X11 (xdotool) with Wayland (ydotool) fallback
    const keyName = sfx === 'TAB' ? 'Tab' : sfx === 'NONE' ? '' : 'Return';
    const sh =
      `if command -v xdotool >/dev/null 2>&1; then ` +
      `xdotool type --clearmodifiers --delay ${ms} -- "$1"; ` +
      `${keyName ? `xdotool key ${keyName}` : 'true'}; ` +
      `elif command -v ydotool >/dev/null 2>&1; then ` +
      `ydotool type --key-delay ${ms} -- "$1"; ` +
      `${keyName === 'Return' ? 'ydotool key 28:1 28:0' : keyName === 'Tab' ? 'ydotool key 15:1 15:0' : 'true'}; ` +
      `else exit 127; fi`;
    const p = spawn('bash', ['-c', sh, '--', safeText], { detached: true });
    trackChild(p, (code) => ({
      ok: code === 0,
      error: code === 127 ? 'Install xdotool or ydotool.' : undefined,
    }));
  });
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 248,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    center: true,
    show: true,
    icon: createAppIcon(),
    backgroundColor: '#181818',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  const pngPath = path.join(__dirname, 'build', 'icon.png');
  const distPngPath = path.join(__dirname, 'dist', 'icon.png');
  const splashSrc = fs.existsSync(pngPath) ? pngPath : fs.existsSync(distPngPath) ? distPngPath : null;
  const splashIconImg = splashSrc ? nativeImage.createFromPath(splashSrc) : createAppIcon();
  const splashIconData = !splashIconImg.isEmpty()
    ? splashIconImg.resize({ width: 88, height: 88 }).toDataURL()
    : '';

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    height: 100%;
    background: #181818;
    color: #cccccc;
    font-family: "Segoe WPC", "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Ubuntu, system-ui, sans-serif;
    overflow: hidden;
    user-select: none;
  }
  .card {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 28px 32px 24px;
    border: 1px solid #2b2b2b;
    background: linear-gradient(180deg, #1f1f1f 0%, #181818 100%);
  }
  .accent-top {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 3px;
    background: #0078d4;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 20px;
    margin-top: 24px;
  }
  .logo {
    width: 76px;
    height: 76px;
    flex-shrink: 0;
    display: block;
  }
  .meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .title {
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: #ffffff;
    line-height: 1.1;
  }
  .subtitle {
    font-size: 13px;
    color: #9d9d9d;
    font-weight: 400;
  }
  .footer {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: #9d9d9d;
  }
  .version {
    color: #6e7681;
  }
  .track {
    position: relative;
    width: 100%;
    height: 2px;
    background: #2b2b2b;
    overflow: hidden;
  }
  .bar {
    position: absolute;
    top: 0;
    left: -38%;
    width: 38%;
    height: 100%;
    background: linear-gradient(90deg, transparent 0%, #0078d4 45%, #4fc1ff 100%);
    animation: slide 1.25s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }
  @keyframes slide {
    0% { left: -38%; }
    100% { left: 100%; }
  }
</style>
</head>
<body>
  <div class="card">
    <div class="accent-top"></div>
    <div class="brand-row">
      ${splashIconData ? `<img class="logo" src="${splashIconData}" alt="" />` : ''}
      <div class="meta">
        <div class="title">ScanRig</div>
        <div class="subtitle">Barcode &amp; QR Simulator</div>
      </div>
    </div>
    <div class="footer">
      <div class="status-row">
        <span>Starting engine...</span>
        <span class="version">v${app.getVersion()}</span>
      </div>
      <div class="track"><div class="bar"></div></div>
    </div>
  </div>
</body>
</html>`;

  splashWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  splashWindow.on('closed', () => {
    splashWindow = null;
  });
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 780,
    minWidth: 880,
    minHeight: 560,
    show: false,
    title: 'ScanRig',
    icon: createAppIcon(),
    backgroundColor: '#1f1f1f',
    autoHideMenuBar: true,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 12 } }
      : {
          titleBarOverlay: {
            color: '#181818',
            symbolColor: '#cccccc',
            height: 35,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, 'electron-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.destroy();
      splashWindow = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // Closing the window always shuts down the app and releases all resources
  mainWindow.on('close', () => {
    isQuitting = true;
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('scanrig:shutdown');
      }
    } catch {
      // ignore
    }
    cleanupAllResources();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('ScanRig — Barcode & QR Simulator');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Start / Stop Simulation (F9)',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('scanrig:toggle-sim');
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Open ScanRig',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Minimize to Tray',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.hide();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Quit ScanRig',
        click: () => fullQuit(),
      },
    ])
  );
  tray.on('double-click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// Prevent duplicate background instances fighting over F9 hotkey or tray icon
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createSplashWindow();
    ensureWindowsWorker();
    createWindow();
    createTray();

    globalShortcut.register('F9', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('scanrig:toggle-sim');
      }
    });

    ipcMain.handle('scanrig:inject', (_event, opts) => injectNativeScan(opts || {}));
    ipcMain.handle('scanrig:hide-to-tray', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.hide();
      }
    });
    ipcMain.handle('scanrig:quit', () => {
      fullQuit();
    });
  });
}

app.on('before-quit', () => {
  cleanupAllResources();
});

app.on('will-quit', () => {
  cleanupAllResources();
});

app.on('window-all-closed', () => {
  fullQuit();
});

// Ensure terminal signals / unexpected exits also release child processes and shortcuts
process.on('SIGINT', () => fullQuit());
process.on('SIGTERM', () => fullQuit());
process.on('exit', () => cleanupAllResources());
