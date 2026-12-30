import JSZip from 'jszip';
import {
  BatchItem,
  DesktopAppConfig,
  PlatformTarget,
  ScannerProfile,
  Symbology,
} from '../types/scanner';
import { SYMBOLOGY_META } from './barcodeEngine';

function toPynputHotkey(hotkey: string): string {
  return hotkey
    .split('+')
    .map((part) => {
      const p = part.trim().toLowerCase();
      if (p === 'ctrl' || p === 'control') return '<ctrl>';
      if (p === 'alt' || p === 'option') return '<alt>';
      if (p === 'shift') return '<shift>';
      if (p === 'cmd' || p === 'super' || p === 'win') return '<cmd>';
      if (/^f([1-9]|1[0-2])$/.test(p)) return `<${p}>`;
      return p;
    })
    .join('+');
}

function toElectronAccelerator(hotkey: string): string {
  return hotkey
    .split('+')
    .map((part) => {
      const p = part.trim();
      if (p.toLowerCase() === 'ctrl') return 'CommandOrControl';
      if (p.toLowerCase() === 'alt') return 'Alt';
      if (p.toLowerCase() === 'shift') return 'Shift';
      if (/^f\d+$/i.test(p)) return p.toUpperCase();
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .join('+');
}

export function generateStandalonePythonDesktopApp(
  config: DesktopAppConfig,
  profile: ScannerProfile,
  activeSymbology: Symbology,
  activePayload: string,
  batchItems: BatchItem[]
): string {
  const queueJson = JSON.stringify(
    batchItems.map((b) => ({
      label: b.label,
      symbology: b.symbology,
      payload: b.payload,
      errorMode: b.errorMode,
    })),
    null,
    2
  );

  const profileJson = JSON.stringify(
    {
      name: profile.name,
      model: profile.model,
      interCharDelayMs: profile.interCharDelayMs,
      jitterMs: profile.jitterMs,
      prefixPreset: profile.prefixPreset,
      customPrefix: profile.customPrefix,
      suffixPreset: profile.suffixPreset,
      customSuffix: profile.customSuffix,
      includeAimId: profile.includeAimId,
      gsRepresentation: profile.gsRepresentation,
      uppercaseForce: profile.uppercaseForce,
    },
    null,
    2
  );

  const hkTrigger = toPynputHotkey(config.triggerHotkey);
  const hkNext = toPynputHotkey(config.nextBatchHotkey);
  const hkRepeat = toPynputHotkey(config.repeatLastHotkey);
  const hkMute = toPynputHotkey(config.toggleMuteHotkey);

  const aimMapJson = JSON.stringify(
    Object.fromEntries(
      (Object.keys(SYMBOLOGY_META) as Symbology[]).map((k) => [k, SYMBOLOGY_META[k].aimId])
    ),
    null,
    2
  );

  return `#!/usr/bin/env python3
"""
ScanRig Desktop — Native Background Hardware Barcode & QR Simulator
Runs silently in the system tray on Windows, macOS, and Linux and injects
real OS-level keystrokes into ANY focused ERP window via global hotkeys.

Quick Setup:
  pip install pynput pystray pillow

Optional (live WebSocket control from the ScanRig web UI):
  pip install websockets

Run:
  python3 scanrig_desktop.py

Build standalone executable (.exe / .app / Linux binary):
  pip install pyinstaller
  pyinstaller --onefile --windowed --name ScanRigDesktop scanrig_desktop.py
"""

import json
import os
import platform
import random
import re
import sys
import threading
import time
import tkinter as tk
from tkinter import ttk, messagebox

from pynput import keyboard as pynput_kb
from pynput.keyboard import Controller, Key

try:
    import pystray
    from PIL import Image, ImageDraw
    HAS_TRAY = True
except Exception:
    HAS_TRAY = False

try:
    import winsound
    HAS_WINSOUND = True
except Exception:
    HAS_WINSOUND = False

OS_NAME = platform.system()
AIM_IDS = ${aimMapJson}

INITIAL_PROFILE = ${profileJson}
INITIAL_QUEUE = ${queueJson}
INITIAL_SYMBOLOGY = ${JSON.stringify(activeSymbology)}
INITIAL_PAYLOAD = ${JSON.stringify(activePayload)}

HOTKEYS = {
    "trigger": ${JSON.stringify(hkTrigger)},
    "next": ${JSON.stringify(hkNext)},
    "repeat": ${JSON.stringify(hkRepeat)},
    "mute": ${JSON.stringify(hkMute)},
}

DEFAULT_CONFIG = {
    "start_minimized": ${config.startMinimizedToTray ? 'True' : 'False'},
    "focus_delay_ms": ${config.focusDelayMs},
    "beep": ${config.desktopBeep ? 'True' : 'False'},
    "auto_advance": ${config.autoAdvanceBatch ? 'True' : 'False'},
    "ws_port": ${config.enableLocalBridgePort},
}


def decode_escapes(text: str) -> str:
    return (
        text.replace("\\\\r", "\\r")
        .replace("\\\\n", "\\n")
        .replace("\\\\t", "\\t")
        .replace("<STX>", "\\x02")
        .replace("<ETX>", "\\x03")
        .replace("<GS>", "\\x1d")
        .replace("<CR>", "\\r")
        .replace("<LF>", "\\n")
        .replace("<TAB>", "\\t")
    )


def convert_gs1_human_to_wire(raw: str, gs_mode: str) -> str:
    """Convert (01)GTIN(10)LOT(17)YYMMDD(21)SN to scanner wire stream with 0x1D GS."""
    fixed_lengths = {"00": 18, "01": 14, "11": 6, "15": 6, "17": 6, "3102": 6}
    matches = re.findall(r"\\((\\d{2,4})\\)([^()]+)", raw)
    if not matches:
        return raw
    sep = {
        "ASCII_1D": "\\x1d",
        "BRACKET_GS": "<GS>",
        "PIPE": "|",
        "CARET_GS": "^]",
        "FNC1_TOKEN": "{FNC1}",
    }.get(gs_mode, "\\x1d")
    out = []
    for idx, (ai, val) in enumerate(matches):
        out.append(ai + val)
        if ai not in fixed_lengths and idx < len(matches) - 1:
            out.append(sep)
    return "".join(out)


def build_wire_stream(raw_payload: str, symbology: str, profile: dict) -> str:
    body = raw_payload
    if symbology in ("GS1-128", "GS1-QR"):
        body = convert_gs1_human_to_wire(body, profile.get("gsRepresentation", "ASCII_1D"))
    if profile.get("uppercaseForce"):
        body = body.upper()

    aim = AIM_IDS.get(symbology, "]C0") if profile.get("includeAimId") else ""
    prefix_preset = profile.get("prefixPreset", "NONE")
    prefix = ""
    if prefix_preset == "STX":
        prefix = "\\x02"
    elif prefix_preset == "AIM_ID":
        prefix = AIM_IDS.get(symbology, "]C0")
    elif prefix_preset == "CUSTOM":
        prefix = decode_escapes(profile.get("customPrefix", ""))

    suffix_preset = profile.get("suffixPreset", "ENTER")
    suffix = {
        "ENTER": "\\r",
        "TAB": "\\t",
        "CRLF": "\\r\\n",
        "TAB_ENTER": "\\t\\r",
        "ETX": "\\x03",
        "NONE": "",
        "CUSTOM": decode_escapes(profile.get("customSuffix", "")),
    }.get(suffix_preset, "\\r")

    return (aim if prefix_preset != "AIM_ID" else "") + prefix + body + suffix


def play_beep(enabled: bool, kind: str = "good"):
    if not enabled:
        return
    try:
        if HAS_WINSOUND and OS_NAME == "Windows":
            if kind == "error":
                winsound.Beep(320, 120)
                winsound.Beep(260, 150)
            else:
                winsound.Beep(2650, 60)
                winsound.Beep(3150, 65)
        elif OS_NAME == "Darwin":
            sound = "/System/Library/Sounds/Basso.aiff" if kind == "error" else "/System/Library/Sounds/Pop.aiff"
            os.system(f'afplay "{sound}" >/dev/null 2>&1 &')
        else:
            sys.stdout.write("\\a")
            sys.stdout.flush()
    except Exception:
        pass


class ScanRigDesktopApp:
    def __init__(self):
        self.kb = Controller()
        self.profile = dict(INITIAL_PROFILE)
        self.queue = list(INITIAL_QUEUE)
        self.queue_index = 0
        self.last_payload = INITIAL_PAYLOAD
        self.last_symbology = INITIAL_SYMBOLOGY
        self.beep_enabled = DEFAULT_CONFIG["beep"]
        self.auto_advance = DEFAULT_CONFIG["auto_advance"]
        self.focus_delay_ms = DEFAULT_CONFIG["focus_delay_ms"]
        self.busy = False
        self.tray_icon = None
        self.hotkey_listener = None

        self.root = tk.Tk()
        self.root.title("ScanRig Desktop — Background Hardware Scanner")
        self.root.geometry("680x540")
        self.root.minsize(600, 480)
        self.root.protocol("WM_DELETE_WINDOW", self.hide_to_tray)

        self._build_ui()
        self._start_global_hotkeys()

        if HAS_TRAY:
            threading.Thread(target=self._start_tray, daemon=True).start()

        if DEFAULT_CONFIG["start_minimized"] and HAS_TRAY:
            self.root.after(150, self.hide_to_tray)

    def _build_ui(self):
        pad = {"padx": 12, "pady": 6}

        # Top header
        hdr = ttk.Frame(self.root)
        hdr.pack(fill="x", padx=14, pady=(12, 6))
        ttk.Label(hdr, text="ScanRig Desktop", font=("TkDefaultFont", 14, "bold")).pack(side="left")
        self.status_var = tk.StringVar(value=f"Armed · {OS_NAME} · Press ${config.triggerHotkey} anywhere")
        ttk.Label(hdr, textvariable=self.status_var, foreground="#0F62FE").pack(side="right")

        # Active payload frame
        pf = ttk.LabelFrame(self.root, text="Active Scan Payload")
        pf.pack(fill="x", **pad)

        row1 = ttk.Frame(pf)
        row1.pack(fill="x", padx=10, pady=(8, 4))
        ttk.Label(row1, text="Symbology:").pack(side="left")
        self.sym_var = tk.StringVar(value=INITIAL_SYMBOLOGY)
        sym_box = ttk.Combobox(row1, textvariable=self.sym_var, values=list(AIM_IDS.keys()), width=14, state="readonly")
        sym_box.pack(side="left", padx=(6, 16))

        ttk.Label(row1, text="Delay (ms):").pack(side="left")
        self.delay_var = tk.IntVar(value=int(self.profile["interCharDelayMs"]))
        ttk.Spinbox(row1, from_=0, to=120, textvariable=self.delay_var, width=6).pack(side="left", padx=(6, 16))

        ttk.Label(row1, text="Suffix:").pack(side="left")
        self.suffix_var = tk.StringVar(value=self.profile["suffixPreset"])
        ttk.Combobox(row1, textvariable=self.suffix_var, values=["ENTER", "TAB", "CRLF", "TAB_ENTER", "ETX", "NONE"], width=11, state="readonly").pack(side="left", padx=6)

        row2 = ttk.Frame(pf)
        row2.pack(fill="x", padx=10, pady=(4, 10))
        self.payload_var = tk.StringVar(value=INITIAL_PAYLOAD)
        ttk.Entry(row2, textvariable=self.payload_var, font=("Courier", 11)).pack(side="left", fill="x", expand=True, padx=(0, 8))
        ttk.Button(row2, text="Trigger (3s Delay)", command=lambda: self.trigger_async(delay_override_ms=3000)).pack(side="right")

        # Hotkey legend + toggles
        hf = ttk.LabelFrame(self.root, text="Global Background Hotkeys (Work Inside Any ERP Window)")
        hf.pack(fill="x", **pad)
        grid = ttk.Frame(hf)
        grid.pack(fill="x", padx=10, pady=8)
        ttk.Label(grid, text=f"Trigger Active Scan:  ${config.triggerHotkey}").grid(row=0, column=0, sticky="w", padx=(0, 24))
        ttk.Label(grid, text=f"Send Next in Queue:   ${config.nextBatchHotkey}").grid(row=0, column=1, sticky="w")
        ttk.Label(grid, text=f"Repeat Last Scan:     ${config.repeatLastHotkey}").grid(row=1, column=0, sticky="w", padx=(0, 24), pady=(4, 0))
        ttk.Label(grid, text=f"Toggle Beep Mute:     ${config.toggleMuteHotkey}").grid(row=1, column=1, sticky="w", pady=(4, 0))

        toggles = ttk.Frame(hf)
        toggles.pack(fill="x", padx=10, pady=(0, 8))
        self.beep_var = tk.BooleanVar(value=self.beep_enabled)
        ttk.Checkbutton(toggles, text="Hardware beep sound", variable=self.beep_var, command=self._sync_opts).pack(side="left", padx=(0, 16))
        self.adv_var = tk.BooleanVar(value=self.auto_advance)
        ttk.Checkbutton(toggles, text="Auto-advance queue after trigger", variable=self.adv_var, command=self._sync_opts).pack(side="left")

        # Batch Queue
        qf = ttk.LabelFrame(self.root, text="Batch Scan Queue")
        qf.pack(fill="both", expand=True, **pad)
        self.queue_list = tk.Listbox(qf, font=("Courier", 10), height=7)
        self.queue_list.pack(fill="both", expand=True, padx=10, pady=(8, 4))
        self.queue_list.bind("<Double-Button-1>", self._load_selected_queue_item)
        self._refresh_queue_list()

        qbtns = ttk.Frame(qf)
        qbtns.pack(fill="x", padx=10, pady=(0, 8))
        ttk.Button(qbtns, text="Add Active to Queue", command=self._add_current_to_queue).pack(side="left")
        ttk.Button(qbtns, text="Remove Selected", command=self._remove_selected).pack(side="left", padx=6)
        ttk.Button(qbtns, text="Hide to Tray", command=self.hide_to_tray).pack(side="right")

        # Footer hint
        self.log_var = tk.StringVar(value="Ready. Minimize to tray and press your hotkey inside SAP, Odoo, Tally, or any desktop ERP.")
        ttk.Label(self.root, textvariable=self.log_var, padding=(14, 6)).pack(fill="x")

    def _sync_opts(self):
        self.beep_enabled = bool(self.beep_var.get())
        self.auto_advance = bool(self.adv_var.get())

    def _refresh_queue_list(self):
        self.queue_list.delete(0, "end")
        for idx, item in enumerate(self.queue):
            marker = "▶ " if idx == self.queue_index else "  "
            self.queue_list.insert("end", f"{marker}[{item['symbology']}] {item['label']} — {item['payload']}")

    def _load_selected_queue_item(self, _event=None):
        sel = self.queue_list.curselection()
        if not sel:
            return
        idx = sel[0]
        self.queue_index = idx
        item = self.queue[idx]
        self.sym_var.set(item["symbology"])
        self.payload_var.set(item["payload"])
        self._refresh_queue_list()

    def _add_current_to_queue(self):
        payload = self.payload_var.get().strip()
        if not payload:
            return
        self.queue.append({
            "label": f"Item {len(self.queue) + 1}",
            "symbology": self.sym_var.get(),
            "payload": payload,
            "errorMode": "NONE",
        })
        self._refresh_queue_list()

    def _remove_selected(self):
        sel = self.queue_list.curselection()
        if not sel:
            return
        del self.queue[sel[0]]
        self.queue_index = max(0, min(self.queue_index, len(self.queue) - 1))
        self._refresh_queue_list()

    def _type_hardware_stream(self, stream: str, delay_ms: int, jitter_ms: int):
        for ch in stream:
            code = ord(ch)
            if ch == "\\r":
                self.kb.press(Key.enter)
                self.kb.release(Key.enter)
            elif ch == "\\n":
                continue
            elif ch == "\\t":
                self.kb.press(Key.tab)
                self.kb.release(Key.tab)
            elif code == 0x1D:
                with self.kb.pressed(Key.ctrl):
                    self.kb.press("]")
                    self.kb.release("]")
            elif code < 0x20:
                continue
            else:
                self.kb.type(ch)

            jitter = random.randint(-jitter_ms, jitter_ms) if jitter_ms > 0 else 0
            wait_ms = max(0, delay_ms + jitter)
            if wait_ms > 0:
                time.sleep(wait_ms / 1000.0)

    def trigger_async(self, payload_override=None, sym_override=None, delay_override_ms=None):
        if self.busy:
            return
        raw = (payload_override if payload_override is not None else self.payload_var.get()).strip()
        sym = sym_override if sym_override is not None else self.sym_var.get()
        if not raw:
            return

        self.busy = True
        self.last_payload = raw
        self.last_symbology = sym
        self.profile["interCharDelayMs"] = int(self.delay_var.get())
        self.profile["suffixPreset"] = self.suffix_var.get()
        wait_before = self.focus_delay_ms if delay_override_ms is None else delay_override_ms

        def worker():
            try:
                if wait_before > 0:
                    time.sleep(wait_before / 1000.0)
                stream = build_wire_stream(raw, sym, self.profile)
                self._type_hardware_stream(stream, self.profile["interCharDelayMs"], self.profile.get("jitterMs", 2))
                play_beep(self.beep_enabled, "good")
                self.root.after(0, lambda: self.log_var.set(f"Sent {sym}: {raw} ({len(stream)} bytes)"))
                if self.auto_advance and payload_override is None and len(self.queue) > 0:
                    self.root.after(0, self.advance_queue_only)
            except Exception as exc:
                play_beep(self.beep_enabled, "error")
                self.root.after(0, lambda: self.log_var.set(f"Error: {exc}"))
            finally:
                self.busy = False

        threading.Thread(target=worker, daemon=True).start()

    def advance_queue_only(self):
        if not self.queue:
            return
        self.queue_index = (self.queue_index + 1) % len(self.queue)
        nxt = self.queue[self.queue_index]
        self.sym_var.set(nxt["symbology"])
        self.payload_var.set(nxt["payload"])
        self._refresh_queue_list()

    def trigger_next_batch(self):
        if not self.queue:
            return
        item = self.queue[self.queue_index]
        self.queue_index = (self.queue_index + 1) % len(self.queue)
        self.root.after(0, self._refresh_queue_list)
        self.trigger_async(payload_override=item["payload"], sym_override=item["symbology"])

    def trigger_repeat(self):
        self.trigger_async(payload_override=self.last_payload, sym_override=self.last_symbology)

    def toggle_mute(self):
        self.beep_enabled = not self.beep_enabled
        self.root.after(0, lambda: self.beep_var.set(self.beep_enabled))
        self.root.after(0, lambda: self.log_var.set("Beep muted" if not self.beep_enabled else "Beep unmuted"))

    def _start_global_hotkeys(self):
        try:
            mapping = {
                HOTKEYS["trigger"]: self.trigger_async,
                HOTKEYS["next"]: self.trigger_next_batch,
                HOTKEYS["repeat"]: self.trigger_repeat,
                HOTKEYS["mute"]: self.toggle_mute,
            }
            self.hotkey_listener = pynput_kb.GlobalHotKeys(mapping)
            self.hotkey_listener.daemon = True
            self.hotkey_listener.start()
        except Exception as exc:
            self.status_var.set(f"Hotkey warning: {exc}")

    def _create_tray_image(self):
        img = Image.new("RGB", (64, 64), "#0F62FE")
        draw = ImageDraw.Draw(img)
        for x, w in [(12, 4), (20, 2), (26, 6), (36, 3), (43, 5), (51, 2)]:
            draw.rectangle([x, 14, x + w, 50], fill="white")
        return img

    def _start_tray(self):
        menu = pystray.Menu(
            pystray.MenuItem("Trigger Scan Now", lambda: self.trigger_async(delay_override_ms=250)),
            pystray.MenuItem("Next in Queue", lambda: self.trigger_next_batch()),
            pystray.MenuItem("Open ScanRig Window", lambda: self.root.after(0, self.show_window)),
            pystray.MenuItem("Quit", lambda: self.root.after(0, self.quit_app)),
        )
        self.tray_icon = pystray.Icon("ScanRig", self._create_tray_image(), "ScanRig Hardware Scanner", menu)
        self.tray_icon.run()

    def hide_to_tray(self):
        if HAS_TRAY:
            self.root.withdraw()
        else:
            self.root.iconify()

    def show_window(self):
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()

    def quit_app(self):
        try:
            if self.tray_icon:
                self.tray_icon.stop()
            if self.hotkey_listener:
                self.hotkey_listener.stop()
        finally:
            self.root.destroy()

    def run(self):
        self.root.mainloop()


if __name__ == "__main__":
    app = ScanRigDesktopApp()
    app.run()
`;
}

export function generateAutoStartSnippet(targetOs: PlatformTarget): {
  filename: string;
  label: string;
  instructions: string;
  code: string;
} {
  if (targetOs === 'WINDOWS') {
    return {
      filename: 'start-scanrig-silent.vbs',
      label: 'Windows Startup (Silent Background)',
      instructions:
        'Press Win+R, type shell:startup, and drop this file inside to launch ScanRig silently in the system tray at Windows login.',
      code: `' ScanRig silent background launcher for Windows Startup folder
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "pythonw.exe ""C:\\Tools\\ScanRig\\scanrig_desktop.py""", 0, False`,
    };
  }
  if (targetOs === 'MACOS') {
    return {
      filename: 'com.scanrig.desktop.plist',
      label: 'macOS launchd LaunchAgent',
      instructions:
        'Save to ~/Library/LaunchAgents/com.scanrig.desktop.plist, grant Accessibility permission in System Settings, then run: launchctl load ~/Library/LaunchAgents/com.scanrig.desktop.plist',
      code: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.scanrig.desktop</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/env</string>
    <string>python3</string>
    <string>/Applications/ScanRig/scanrig_desktop.py</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>`,
    };
  }
  return {
    filename: 'scanrig-desktop.service',
    label: 'Linux systemd --user Service',
    instructions:
      'Save to ~/.config/systemd/user/scanrig-desktop.service, then run: systemctl --user enable --now scanrig-desktop.service',
    code: `[Unit]
Description=ScanRig Background Hardware Barcode Scanner
After=graphical-session.target

[Service]
ExecStart=/usr/bin/env python3 %h/.local/share/scanrig/scanrig_desktop.py
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target`,
  };
}

export async function downloadElectronDesktopZip(
  config: DesktopAppConfig,
  profile: ScannerProfile,
  activeSymbology: Symbology,
  activePayload: string,
  batchItems: BatchItem[]
): Promise<void> {
  const zip = new JSZip();

  const packageJson = {
    name: 'scanrig-desktop',
    version: '1.0.0',
    description: 'Cross-platform background hardware barcode & QR scanner simulator for ERP testing',
    main: 'main.js',
    scripts: {
      start: 'electron .',
      'dist:win': 'electron-builder --win nsis portable',
      'dist:mac': 'electron-builder --mac dmg',
      'dist:linux': 'electron-builder --linux AppImage deb',
      dist: 'electron-builder',
    },
    devDependencies: {
      electron: '^33.2.0',
      'electron-builder': '^25.1.8',
    },
    build: {
      appId: 'local.scanrig.desktop',
      productName: 'ScanRig Desktop',
      files: ['main.js', 'preload.js', 'index.html', 'renderer.js', 'config.json', 'assets/**/*'],
      win: {
        target: ['nsis', 'portable'],
      },
      mac: {
        target: ['dmg'],
        category: 'public.app-category.developer-tools',
      },
      linux: {
        target: ['AppImage', 'deb'],
        category: 'Development',
      },
    },
  };

  const preloadedConfig = {
    hotkeys: {
      trigger: toElectronAccelerator(config.triggerHotkey),
      nextBatch: toElectronAccelerator(config.nextBatchHotkey),
      repeatLast: toElectronAccelerator(config.repeatLastHotkey),
      toggleMute: toElectronAccelerator(config.toggleMuteHotkey),
    },
    startMinimizedToTray: config.startMinimizedToTray,
    launchAtBoot: config.launchAtBoot,
    focusDelayMs: config.focusDelayMs,
    desktopBeep: config.desktopBeep,
    autoAdvanceBatch: config.autoAdvanceBatch,
    profile: {
      name: profile.name,
      model: profile.model,
      interCharDelayMs: profile.interCharDelayMs,
      jitterMs: profile.jitterMs,
      prefixPreset: profile.prefixPreset,
      suffixPreset: profile.suffixPreset,
      includeAimId: profile.includeAimId,
    },
    activeSymbology,
    activePayload,
    queue: batchItems.map((b) => ({
      label: b.label,
      symbology: b.symbology,
      payload: b.payload,
    })),
  };

  const mainJs = `const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
let tray = null;
let isQuitting = false;

const CONFIG_PATH = path.join(__dirname, 'config.json');
let state = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
let queueIndex = 0;

function createTrayIcon() {
  // Minimal 16x16 barcode PNG encoded as data URL so zero external asset setup is required
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0F62FE"/><rect x="6" y="7" width="3" height="18" fill="white"/><rect x="11" y="7" width="1.5" height="18" fill="white"/><rect x="15" y="7" width="4" height="18" fill="white"/><rect x="21" y="7" width="2" height="18" fill="white"/><rect x="25" y="7" width="1.5" height="18" fill="white"/></svg>';
  return nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')).resize({ width: 16, height: 16 });
}

function buildWireText(raw, profile) {
  let text = raw || '';
  if (profile.prefixPreset === 'STX') text = '\\x02' + text;
  if (profile.suffixPreset === 'TAB') return { text, suffix: 'TAB' };
  if (profile.suffixPreset === 'NONE') return { text, suffix: 'NONE' };
  return { text, suffix: 'ENTER' };
}

function injectKeystrokesOS(rawPayload) {
  const { text, suffix } = buildWireText(rawPayload, state.profile);
  const delayMs = Number(state.profile.interCharDelayMs || 8);

  if (process.platform === 'win32') {
    const escaped = text.replace(/([+^%~(){}[\\]])/g, '{$1}').replace(/'/g, "''");
    const endKey = suffix === 'ENTER' ? '[System.Windows.Forms.SendKeys]::SendWait("{ENTER}")' : suffix === 'TAB' ? '[System.Windows.Forms.SendKeys]::SendWait("{TAB}")' : '';
    const ps = \`Add-Type -AssemblyName System.Windows.Forms; Start-Sleep -Milliseconds \${state.focusDelayMs || 0}; '\${escaped}'.ToCharArray() | ForEach-Object { [System.Windows.Forms.SendKeys]::SendWait($_.ToString()); Start-Sleep -Milliseconds \${delayMs} }; \${endKey}\`;
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { windowsHide: true });
    return;
  }

  if (process.platform === 'darwin') {
    const safe = text.replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"');
    const keyLine = suffix === 'ENTER' ? 'key code 36' : suffix === 'TAB' ? 'key code 48' : '';
    const osa = \`delay \${((state.focusDelayMs || 0) / 1000).toFixed(2)}\\ntell application "System Events"\\nrepeat with ch in characters of "\${safe}"\\nkeystroke ch\\ndelay \${(delayMs / 1000).toFixed(3)}\\nend repeat\\n\${keyLine}\\nend tell\`;
    spawn('osascript', ['-e', osa]);
    return;
  }

  // Linux X11 (xdotool) with Wayland fallback (ydotool)
  const keyName = suffix === 'ENTER' ? 'Return' : suffix === 'TAB' ? 'Tab' : '';
  const sh = \`sleep \${((state.focusDelayMs || 0) / 1000).toFixed(2)}; if command -v xdotool >/dev/null 2>&1; then xdotool type --clearmodifiers --delay \${delayMs} -- "$1"; \${keyName ? 'xdotool key ' + keyName : ''}; elif command -v ydotool >/dev/null 2>&1; then ydotool type --key-delay \${delayMs} -- "$1"; \${keyName === 'Return' ? 'ydotool key 28:1 28:0' : keyName === 'Tab' ? 'ydotool key 15:1 15:0' : ''}; fi\`;
  spawn('bash', ['-c', sh, '--', text]);
}

function triggerPayload(payload) {
  if (!payload) return;
  injectKeystrokesOS(payload);
  state.activePayload = payload;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('scan-dispatched', { payload, at: new Date().toLocaleTimeString() });
  }
}

function triggerNextQueueItem() {
  if (!state.queue || state.queue.length === 0) return;
  const item = state.queue[queueIndex % state.queue.length];
  queueIndex = (queueIndex + 1) % state.queue.length;
  triggerPayload(item.payload);
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  globalShortcut.register(state.hotkeys.trigger, () => triggerPayload(state.activePayload));
  globalShortcut.register(state.hotkeys.nextBatch, () => triggerNextQueueItem());
  globalShortcut.register(state.hotkeys.repeatLast, () => triggerPayload(state.activePayload));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 680,
    height: 540,
    show: !state.startMinimizedToTray,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile('index.html');
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('ScanRig Desktop — Background Hardware Scanner');
  const menu = Menu.buildFromTemplate([
    { label: 'Trigger Active Scan (' + state.hotkeys.trigger + ')', click: () => triggerPayload(state.activePayload) },
    { label: 'Next in Queue (' + state.hotkeys.nextBatch + ')', click: () => triggerNextQueueItem() },
    { type: 'separator' },
    { label: 'Open ScanRig Window', click: () => { mainWindow.show(); mainWindow.focus(); } },
    { label: 'Quit ScanRig', click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

app.whenReady().then(() => {
  if (state.launchAtBoot) {
    app.setLoginItemSettings({ openAtLogin: true });
  }
  createWindow();
  createTray();
  registerShortcuts();

  ipcMain.handle('get-state', () => state);
  ipcMain.handle('save-state', (_ev, next) => {
    state = { ...state, ...next };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(state, null, 2));
    registerShortcuts();
    return state;
  });
  ipcMain.handle('trigger-now', (_ev, payload) => {
    setTimeout(() => triggerPayload(payload || state.activePayload), 3000);
    return true;
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});
`;

  const preloadJs = `const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('scanrig', {
  getState: () => ipcRenderer.invoke('get-state'),
  saveState: (patch) => ipcRenderer.invoke('save-state', patch),
  triggerWithCountdown: (payload) => ipcRenderer.invoke('trigger-now', payload),
  onScanDispatched: (cb) => ipcRenderer.on('scan-dispatched', (_e, data) => cb(data)),
});
`;

  const indexHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>ScanRig Desktop</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 20px; background: #f6f7f9; color: #111827; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin-bottom: 14px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p.sub { margin: 0; font-size: 12px; color: #64748b; }
    label { display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px; }
    input, select { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 7px; font-family: ui-monospace, monospace; font-size: 13px; }
    .row { display: flex; gap: 10px; }
    .row > div { flex: 1; }
    button { background: #0F62FE; color: #fff; border: 0; border-radius: 7px; padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer; margin-top: 12px; }
    button.sec { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
    #log { font-family: ui-monospace, monospace; font-size: 12px; color: #059669; margin-top: 10px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>ScanRig Desktop</h1>
    <p class="sub">Running in background system tray. Press global hotkeys inside any ERP window.</p>
  </div>
  <div class="card">
    <label>Active Barcode / QR Payload</label>
    <input id="payload" type="text" />
    <div class="row">
      <div>
        <label>Inter-char delay (ms)</label>
        <input id="delay" type="number" min="0" max="150" />
      </div>
      <div>
        <label>Suffix</label>
        <select id="suffix">
          <option value="ENTER">Enter (CR)</option>
          <option value="TAB">Tab</option>
          <option value="NONE">None</option>
        </select>
      </div>
    </div>
    <div class="row">
      <div>
        <label>Global Trigger Hotkey</label>
        <input id="hk" type="text" readonly />
      </div>
      <div>
        <label>Next Queue Hotkey</label>
        <input id="hkNext" type="text" readonly />
      </div>
    </div>
    <button id="save">Save Background Settings</button>
    <button id="test" class="sec">Trigger Scan in 3s</button>
    <div id="log">Ready.</div>
  </div>
  <script src="renderer.js"></script>
</body>
</html>`;

  const rendererJs = `(async () => {
  const st = await window.scanrig.getState();
  document.getElementById('payload').value = st.activePayload || '';
  document.getElementById('delay').value = st.profile.interCharDelayMs || 8;
  document.getElementById('suffix').value = st.profile.suffixPreset || 'ENTER';
  document.getElementById('hk').value = st.hotkeys.trigger;
  document.getElementById('hkNext').value = st.hotkeys.nextBatch;

  document.getElementById('save').addEventListener('click', async () => {
    await window.scanrig.saveState({
      activePayload: document.getElementById('payload').value,
      profile: {
        ...st.profile,
        interCharDelayMs: Number(document.getElementById('delay').value || 8),
        suffixPreset: document.getElementById('suffix').value,
      },
    });
    document.getElementById('log').textContent = 'Saved. Global hotkeys updated.';
  });

  document.getElementById('test').addEventListener('click', async () => {
    const val = document.getElementById('payload').value;
    document.getElementById('log').textContent = 'Focus your ERP input field — firing in 3 seconds...';
    await window.scanrig.triggerWithCountdown(val);
  });

  window.scanrig.onScanDispatched((data) => {
    document.getElementById('log').textContent = 'Dispatched at ' + data.at + ': ' + data.payload;
  });
})();`;

  const readme = `# ScanRig Desktop (Electron — Windows / macOS / Linux)

A native background desktop barcode & QR hardware simulator that lives in your system tray and injects OS-level keystrokes into ANY focused ERP window (SAP GUI, Odoo, Tally, Dynamics 365, NetSuite, Excel, Notepad, terminals) via global hotkeys.

## Run Immediately (Development)
\`\`\`bash
npm install
npm start
\`\`\`

## Build Native Desktop Installers
- **Windows (.exe NSIS + Portable)**: \`npm run dist:win\`
- **macOS (.dmg)**: \`npm run dist:mac\`
- **Linux (.AppImage / .deb)**: \`npm run dist:linux\`

## OS Permissions Notes
- **macOS**: Grant Accessibility permission to ScanRig / Electron in **System Settings -> Privacy & Security -> Accessibility**.
- **Linux**: Install \`xdotool\` (X11) or \`ydotool\` (Wayland) so background typing works inside any desktop ERP window.
- **Windows**: Works out of the box using native WinForms/PowerShell SendKeys. For elevated ERP apps (Run as Admin), run ScanRig as Administrator.
`;

  zip.file('package.json', JSON.stringify(packageJson, null, 2));
  zip.file('config.json', JSON.stringify(preloadedConfig, null, 2));
  zip.file('main.js', mainJs);
  zip.file('preload.js', preloadJs);
  zip.file('index.html', indexHtml);
  zip.file('renderer.js', rendererJs);
  zip.file('README.md', readme);
  zip.file(
    'scanrig_desktop.py',
    generateStandalonePythonDesktopApp(config, profile, activeSymbology, activePayload, batchItems)
  );
  zip.file(
    'scripts/build-windows.bat',
    `@echo off\r\necho Installing dependencies...\r\nnpm install\r\necho Building Windows .exe installer...\r\nnpm run dist:win\r\npause\r\n`
  );
  zip.file(
    'scripts/build-macos-linux.sh',
    `#!/usr/bin/env bash\nset -euo pipefail\nnpm install\nif [ "$(uname)" = "Darwin" ]; then\n  npm run dist:mac\nelse\n  npm run dist:linux\nfi\n`
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'scanrig-desktop-app.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
