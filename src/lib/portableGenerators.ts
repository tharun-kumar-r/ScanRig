import JSZip from 'jszip';
import { RegisteredCode, SimulationConfig, Symbology } from '../types/scanner';
import { SYMBOLOGY_META } from './barcodeEngine';

/**
 * Generates the native cross-platform desktop source (scanrig_native.py)
 * compiled via PyInstaller into:
 *   - Windows: ScanRigPortable.exe  (real Win32 SendInput KEYEVENTF_SCANCODE hardware events)
 *   - macOS:   ScanRigPortable.app  (native Quartz CGEvent keyboard events)
 *   - Linux:   ScanRigPortable      (single-file ELF binary via pynput / uinput / X11)
 */
export function generateNativeDesktopSource(
  codes: RegisteredCode[],
  config: SimulationConfig
): string {
  const activeCodes = codes.filter((c) => c.enabled && c.value.trim());
  const codesJson = JSON.stringify(
    activeCodes.map((c) => ({
      label: c.label,
      kind: c.kind,
      symbology: c.symbology,
      aimId: SYMBOLOGY_META[c.symbology as Symbology]?.aimId || ']C0',
      value: c.value,
    })),
    null,
    2
  );

  return `#!/usr/bin/env python3
"""
ScanRig Portable — Native Hardware QR & Barcode Scanner Simulator
Compiles to a true single-file portable executable with zero installer:
  - Windows (.exe):   pyinstaller --onefile --windowed --name ScanRigPortable scanrig_native.py
  - macOS (.app):     pyinstaller --onefile --windowed --name ScanRigPortable scanrig_native.py
  - Linux (binary):   pyinstaller --onefile --name ScanRigPortable scanrig_native.py

Uses true low-level Win32 SendInput with hardware scan codes (KEYEVENTF_SCANCODE)
on Windows so target ERP/POS applications detect genuine hardware USB wedge scans.
"""
import ctypes
import os
import platform
import sys
import threading
import time
import tkinter as tk

OS_NAME = platform.system()
CODES = ${codesJson}
DEFAULT_INTERVAL_MS = ${Math.max(100, config.intervalMs)}
DEFAULT_COUNTDOWN_SEC = ${Math.max(0, config.startCountdownSec)}
DEFAULT_KEY_DELAY_MS = ${Math.max(0, config.interCharDelayMs)}
DEFAULT_SUFFIX = ${JSON.stringify(config.suffix)}
DEFAULT_PREFIX = ${JSON.stringify(config.prefix)}
DEFAULT_AIM_ID = ${config.includeAimId ? 'True' : 'False'}
DEFAULT_LOOP = ${config.loop ? 'True' : 'False'}
DEFAULT_BEEP = ${config.beep ? 'True' : 'False'}


# ---------------------------------------------------------------------------
# Low-level Win32 SendInput hardware scan code emitter (Windows .exe)
# ---------------------------------------------------------------------------
if OS_NAME == "Windows":
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)
    INPUT_KEYBOARD = 1
    KEYEVENTF_KEYUP = 0x0002
    KEYEVENTF_SCANCODE = 0x0008
    KEYEVENTF_UNICODE = 0x0004
    VK_RETURN = 0x0D
    VK_TAB = 0x09
    VK_SHIFT = 0x10

    ULONG_PTR = wintypes.WPARAM

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT), ("padding", ctypes.c_byte * 32)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _INPUT_UNION)]

    def _send_vk(vk: int, key_up: bool = False):
        sc = user32.MapVirtualKeyW(vk, 0)
        flags = KEYEVENTF_SCANCODE | (KEYEVENTF_KEYUP if key_up else 0)
        inp = INPUT(type=INPUT_KEYBOARD)
        inp.u.ki = KEYBDINPUT(wVk=vk, wScan=sc, dwFlags=flags, time=0, dwExtraInfo=0)
        user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))

    def _send_unicode(ch: str, key_up: bool = False):
        flags = KEYEVENTF_UNICODE | (KEYEVENTF_KEYUP if key_up else 0)
        inp = INPUT(type=INPUT_KEYBOARD)
        inp.u.ki = KEYBDINPUT(wVk=0, wScan=ord(ch), dwFlags=flags, time=0, dwExtraInfo=0)
        user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))

    def emit_hardware_scan(payload: str, key_delay_ms: int, suffix: str):
        delay_s = max(0.0, key_delay_ms / 1000.0)
        for ch in payload:
            code = ord(ch)
            if code < 0x20:
                if ch == "\\t":
                    _send_vk(VK_TAB, False); _send_vk(VK_TAB, True)
                elif ch == "\\r":
                    _send_vk(VK_RETURN, False); _send_vk(VK_RETURN, True)
                continue
            vk_pack = user32.VkKeyScanW(ch)
            if vk_pack != -1:
                vk = vk_pack & 0xFF
                shift = bool((vk_pack >> 8) & 1)
                if shift:
                    _send_vk(VK_SHIFT, False)
                _send_vk(vk, False)
                _send_vk(vk, True)
                if shift:
                    _send_vk(VK_SHIFT, True)
            else:
                _send_unicode(ch, False)
                _send_unicode(ch, True)
            if delay_s > 0:
                time.sleep(delay_s)

        if suffix in ("ENTER", "CRLF"):
            _send_vk(VK_RETURN, False)
            _send_vk(VK_RETURN, True)
        elif suffix == "TAB":
            _send_vk(VK_TAB, False)
            _send_vk(VK_TAB, True)
else:
    from pynput.keyboard import Controller, Key
    _kb = Controller()

    def emit_hardware_scan(payload: str, key_delay_ms: int, suffix: str):
        delay_s = max(0.0, key_delay_ms / 1000.0)
        for ch in payload:
            if ord(ch) < 0x20:
                continue
            _kb.type(ch)
            if delay_s > 0:
                time.sleep(delay_s)
        if suffix in ("ENTER", "CRLF"):
            _kb.press(Key.enter); _kb.release(Key.enter)
        elif suffix == "TAB":
            _kb.press(Key.tab); _kb.release(Key.tab)


def hw_beep(enabled: bool):
    if not enabled:
        return
    try:
        if OS_NAME == "Windows":
            import winsound
            winsound.Beep(2700, 60)
        elif OS_NAME == "Darwin":
            os.system('afplay /System/Library/Sounds/Pop.aiff >/dev/null 2>&1 &')
        else:
            sys.stdout.write("\\a"); sys.stdout.flush()
    except Exception:
        pass


BG = "#1E1E1E"
SIDE = "#181818"
BORDER = "#2D2D2D"
TEXT = "#D4D4D4"
BLUE = "#0078D4"


class ScanRigNativeApp:
    def __init__(self):
        self.codes = list(CODES)
        self.running = False
        self.stop_event = threading.Event()
        self.root = tk.Tk()
        self.root.title("ScanRig Portable — Hardware QR & Barcode Trigger")
        self.root.geometry("680x500")
        self.root.configure(bg=BG)
        self._build_ui()

    def _build_ui(self):
        top = tk.Frame(self.root, bg=SIDE, height=40)
        top.pack(fill="x")
        tk.Label(
            top, text="ScanRig Portable", bg=SIDE, fg="#FFFFFF",
            font=("Segoe UI", 11, "bold"), padx=14, pady=9
        ).pack(side="left")
        tk.Label(
            top, text=f"{OS_NAME} Native · Hardware Timing",
            bg=SIDE, fg="#6BA8E5", font=("Consolas", 9), padx=14
        ).pack(side="right")

        body = tk.Frame(self.root, bg=BG)
        body.pack(fill="both", expand=True, padx=16, pady=12)

        tk.Label(
            body, text=f"Registered Codes ({len(self.codes)})",
            bg=BG, fg="#B0B8C2", font=("Segoe UI", 9, "bold")
        ).pack(anchor="w", pady=(0, 6))

        self.listbox = tk.Listbox(
            body, bg=SIDE, fg="#E0E0E0", selectbackground="#094771",
            selectforeground="#FFFFFF", relief="flat", highlightthickness=1,
            highlightbackground=BORDER, font=("Consolas", 10), height=12
        )
        self.listbox.pack(fill="both", expand=True)
        for c in self.codes:
            self.listbox.insert("end", f"[{c['kind']:7s}] {c['label']}  ->  {c['value']}")

        opts = tk.Frame(body, bg=BG)
        opts.pack(fill="x", pady=(12, 8))
        tk.Label(opts, text="Interval (ms)", bg=BG, fg=TEXT).pack(side="left")
        self.interval_var = tk.IntVar(value=DEFAULT_INTERVAL_MS)
        tk.Entry(opts, textvariable=self.interval_var, width=7, bg=SIDE, fg="#FFFFFF", insertbackground="#FFFFFF", relief="flat", highlightthickness=1, highlightbackground=BORDER).pack(side="left", padx=(6, 14))

        tk.Label(opts, text="Key delay (ms)", bg=BG, fg=TEXT).pack(side="left")
        self.key_var = tk.IntVar(value=DEFAULT_KEY_DELAY_MS)
        tk.Entry(opts, textvariable=self.key_var, width=5, bg=SIDE, fg="#FFFFFF", insertbackground="#FFFFFF", relief="flat", highlightthickness=1, highlightbackground=BORDER).pack(side="left", padx=(6, 14))

        self.aim_var = tk.BooleanVar(value=DEFAULT_AIM_ID)
        tk.Checkbutton(opts, text="AIM Prefix", variable=self.aim_var, bg=BG, fg=TEXT, selectcolor=SIDE, activebackground=BG).pack(side="left", padx=(0, 10))
        self.loop_var = tk.BooleanVar(value=DEFAULT_LOOP)
        tk.Checkbutton(opts, text="Loop", variable=self.loop_var, bg=BG, fg=TEXT, selectcolor=SIDE, activebackground=BG).pack(side="left", padx=(0, 10))
        self.beep_var = tk.BooleanVar(value=DEFAULT_BEEP)
        tk.Checkbutton(opts, text="Beep", variable=self.beep_var, bg=BG, fg=TEXT, selectcolor=SIDE, activebackground=BG).pack(side="left")

        btns = tk.Frame(body, bg=BG)
        btns.pack(fill="x", pady=(4, 0))
        self.btn_start = tk.Button(btns, text="Start Background Trigger", bg=BLUE, fg="#FFFFFF", relief="flat", padx=18, pady=8, font=("Segoe UI", 9, "bold"), command=self.start)
        self.btn_start.pack(side="left")
        self.btn_stop = tk.Button(btns, text="Stop", bg="#323232", fg="#FFFFFF", relief="flat", padx=18, pady=8, command=self.stop, state="disabled")
        self.btn_stop.pack(side="left", padx=(8, 0))

        self.status_var = tk.StringVar(value=f"Idle · Suffix: {DEFAULT_SUFFIX} · Ready")
        tk.Label(self.root, textvariable=self.status_var, bg=BLUE, fg="#FFFFFF", anchor="w", padx=12, pady=3, font=("Segoe UI", 9)).pack(fill="x", side="bottom")

    def start(self):
        if self.running or not self.codes:
            return
        self.running = True
        self.stop_event.clear()
        self.btn_start.config(state="disabled")
        self.btn_stop.config(state="normal")
        threading.Thread(target=self._worker, daemon=True).start()

    def stop(self):
        self.running = False
        self.stop_event.set()
        self.btn_start.config(state="normal")
        self.btn_stop.config(state="disabled")
        self.status_var.set("Stopped.")

    def _worker(self):
        for s in range(DEFAULT_COUNTDOWN_SEC, 0, -1):
            if self.stop_event.is_set():
                return
            self.root.after(0, lambda sec=s: self.status_var.set(f"Starting in {sec}s — click inside your ERP input..."))
            time.sleep(1)

        idx = 0
        while not self.stop_event.is_set():
            if idx >= len(self.codes):
                if self.loop_var.get():
                    idx = 0
                else:
                    break
            item = self.codes[idx]
            prefix = (item["aimId"] if self.aim_var.get() else "") + ("\\x02" if DEFAULT_PREFIX == "STX" else "")
            wire = prefix + item["value"]
            self.root.after(0, lambda i=idx, it=item: (
                self.listbox.selection_clear(0, "end"),
                self.listbox.selection_set(i),
                self.listbox.see(i),
                self.status_var.set(f"Triggered [{i+1}/{len(self.codes)}] ({self.key_var.get()} ms/key): {it['value']}")
            ))
            emit_hardware_scan(wire, max(0, int(self.key_var.get())), DEFAULT_SUFFIX)
            hw_beep(self.beep_var.get())
            idx += 1
            if self.stop_event.wait(max(0.1, int(self.interval_var.get()) / 1000.0)):
                break

        self.root.after(0, self.stop)

    def run(self):
        self.root.mainloop()


if __name__ == "__main__":
    ScanRigNativeApp().run()
`;
}

export function generateGitHubActionsWorkflow(): string {
  return `name: Build Portable Executables (.exe / .app / Linux)

on:
  push:
    branches: [ main ]
  workflow_dispatch:

jobs:
  build-native:
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: windows-latest
            artifact: ScanRig-Windows-Portable-EXE
            args: --onefile --windowed --name ScanRigPortable
            output: dist/ScanRigPortable.exe
          - os: macos-latest
            artifact: ScanRig-macOS-Portable-APP
            args: --onefile --windowed --name ScanRigPortable
            output: dist/ScanRigPortable.app
          - os: ubuntu-latest
            artifact: ScanRig-Linux-Portable-Binary
            args: --onefile --name ScanRigPortable
            output: dist/ScanRigPortable

    runs-on: \${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.11"
      - name: Install build tools
        run: |
          python -m pip install --upgrade pip
          pip install pyinstaller pynput
      - name: Build single-file portable binary
        run: pyinstaller \${{ matrix.args }} scanrig_native.py
      - name: Upload portable artifact
        uses: actions/upload-artifact@v4
        with:
          name: \${{ matrix.artifact }}
          path: \${{ matrix.output }}
`;
}

export async function downloadNativeExecutableZip(
  codes: RegisteredCode[],
  config: SimulationConfig
): Promise<void> {
  const zip = new JSZip();

  zip.file('scanrig_native.py', generateNativeDesktopSource(codes, config));
  zip.file('.github/workflows/build-portable.yml', generateGitHubActionsWorkflow());
  zip.file(
    'BUILD_INSTRUCTIONS.md',
    `# ScanRig Native Portable Executable Builder

This package builds **true native single-file executables** with **zero installer** on the target PC:
- **Windows**: \`ScanRigPortable.exe\` (uses low-level Win32 \`SendInput\` with \`KEYEVENTF_SCANCODE\` so ERPs detect real hardware scanner input)
- **macOS**: \`ScanRigPortable.app\` (native macOS Quartz keyboard input)
- **Linux**: \`ScanRigPortable\` (standalone portable ELF binary)

## Option A — Cloud Build All 3 OS Binaries Automatically (Zero Local Tools Needed)
1. Create a free GitHub repository and upload the contents of this ZIP.
2. Open the **Actions** tab and wait ~2 minutes.
3. Download your compiled **\`.exe\`**, **\`.app\`**, and **Linux binary** directly from the workflow artifacts.

## Option B — Compile Locally in 1 Command
\`\`\`bash
pip install pyinstaller pynput
pyinstaller --onefile --windowed --name ScanRigPortable scanrig_native.py
\`\`\`
Your portable executable will appear inside the \`dist/\` folder.
`
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'scanrig-native-portable-builder.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
