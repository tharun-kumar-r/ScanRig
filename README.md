<div align="center">
  <a href="https://github.com/tharun-kumar-r/ScanRig/blob/main/public/icon.png"><img src="https://github.com/tharun-kumar-r/ScanRig/raw/main/public/icon.png" alt="ScanRig Logo" width="96" height="96" /></a>

  <h1>ScanRig</h1>
  <p><strong>Cross-platform QR &amp; Barcode Hardware Scanner Simulator</strong></p>
  <p>Simulate real USB HID barcode and QR scanner input in the background on Windows, macOS, and Linux — no physical scanner or installer required.</p>

  <p>
    <a href="https://github.com/tharun-kumar-r/ScanRig/releases/latest"><img src="https://img.shields.io/github/v/release/tharun-kumar-r/ScanRig?style=flat-square&label=Latest%20version" alt="Latest published version" /></a>
    <img src="https://img.shields.io/badge/Windows-Portable%20.exe-0078D4?style=flat-square" alt="Windows Portable EXE" />
    <img src="https://img.shields.io/badge/macOS-.dmg-333333?style=flat-square" alt="macOS DMG" />
    <img src="https://img.shields.io/badge/Linux-.AppImage-E95420?style=flat-square" alt="Linux AppImage" />
    <img src="https://img.shields.io/badge/Mode-Offline%20%26%20Local--Only-2EA043?style=flat-square" alt="Offline and Local-Only" />
    <img src="https://img.shields.io/badge/UI-VS%20Code%20Dark%20Modern-1F1F1F?style=flat-square" alt="VS Code Dark Modern UI" />
  </p>

  <p>
    <a href="#screenshots">Screenshots</a> ·
    <a href="#downloads">Downloads</a> ·
    <a href="#features">Features</a> ·
    <a href="#local-development--building">Build Locally</a> ·
    <a href="AGENTS.md">AI Agent Guide</a> ·
    <a href="llms.txt">llms.txt</a>
  </p>
</div>

---

## Why ScanRig?

Testing barcode and QR workflows in desktop ERPs, WMS tools, POS terminals, or spreadsheets usually requires plugging in physical scanners and printing test labels. **ScanRig** replaces that hardware loop with a lightweight, single-file portable app styled like Visual Studio Code that emits authentic, fast hardware-speed keyboard wedge bursts directly into whichever app is focused.

| Capability | Typical Typing Scripts (`SendKeys`) | ScanRig |
| --- | --- | --- |
| Input method | Slow simulated typing | Win32 `SendInput` (`KEYEVENTF_SCANCODE`) / `osascript` / `xdotool` |
| Inter-key cadence | Variable / slow | Configurable burst (default `4 ms/key`) |
| Terminator & prefixes | Manual | `Enter`, `Tab`, `CR+LF`, `None` + optional AIM (`]Q1`, `]C0`) |
| Background control | Console window | Global `F9` hotkey & optional system tray mode |
| Packaging | Script / runtime required | Portable `.exe`, `.dmg`, and `.AppImage` |
| Clean shutdown | Can leave worker processes | Kills all workers, hotkeys, and tray resources on close |

---

## Screenshots

The screenshots below are real captures from [`demo/`](demo/) and are also available in [`docs/screenshots/`](docs/screenshots/) for GitHub rendering.

| Main Workbench (VS Code Dark Modern) | Office-Style Startup Splash |
| --- | --- |
| ![ScanRig Main Workbench](docs/screenshots/main-workbench.png) | ![ScanRig Startup Splash](docs/screenshots/splash-screen.png) |

| Live Scan Receiver & Hardware Check | Bulk Import & `codes.json` Editor |
| --- | --- |
| ![Live Scan Receiver](docs/screenshots/live-scan-check.png) | ![Bulk Import and JSON Editor](docs/screenshots/bulk-json-editor.png) |

---

## Features

- **QR & Barcode Registry** — Register, label, toggle, edit, or delete QR codes and 1D barcodes (`Code 128`, `EAN-13`, `UPC-A`, `Code 39`, `GS1-128`), or manage lists directly via Bulk Import and `codes.json`.
- **Interval Background Simulation** — Configure trigger interval (`ms`), start countdown (`s`), loop mode, pause/resume, and optional scanner beep sounds (`Zebra`, `Honeywell`, `Datalogic`, `Symbol`).
- **Hardware-Accurate Keystroke Timing** — Emits consistent bursts (default `4 ms/key`) with configurable terminators (`Enter`, `Tab`, `CR+LF`, `None`) and optional AIM symbology prefixes (disabled by default).
- **Native OS-Level Injection**:
  - **Windows (`ScanRig-Portable.exe`)**: Persistent low-level **Win32 `SendInput` (`KEYEVENTF_SCANCODE`)** worker with `KEYEVENTF_UNICODE` fallback so target software detects genuine hardware input.
  - **macOS (`.dmg`)**: Native `osascript` System Events keyboard events.
  - **Linux (`.AppImage`)**: `xdotool` (X11) with automatic `ydotool` (Wayland) fallback.
- **Single Integrated VS Code Title Bar** — Frameless native window controls merged directly into one `36px` dark title bar with native OS fonts (`Segoe WPC` / `Segoe UI` and `Cascadia Code` / `Consolas`).
- **Clean Exit & Single Instance** — Closing the window immediately stops active loops, cancels timers, closes audio resources, unregisters `F9`, removes the tray icon, and forcefully terminates all child/worker processes. Use **Minimize to Tray** from the tray menu if you want it tucked away while testing.
- **Built-in Hardware Signature Check** — Live Scan Receiver measures max inter-key gap, total duration, and terminator key to verify scans register as hardware speed.
- **100% Offline & Local-Only** — Data stays in local storage on your machine. No accounts, telemetry, cloud services, or API keys.

---

## Downloads

After all platform builds succeed, each push to `main` publishes a new versioned release (`v1.0.<run number>`) on the **[Releases](../../releases)** page. Download the latest Windows portable app directly: **[ScanRig-Portable.exe](https://github.com/tharun-kumar-r/ScanRig/releases/latest/download/ScanRig-Portable.exe)**.

| Platform | Artifact | Format |
| --- | --- | --- |
| Windows | `ScanRig-Portable.exe` | Single portable executable (no installer) |
| macOS | `ScanRig-*.dmg` | Desktop disk image |
| Linux | `ScanRig-*.AppImage` | Portable AppImage executable |

---

## OS Setup Notes

- **Windows**: Run `ScanRig-Portable.exe` directly. If your target application runs as Administrator, launch ScanRig as Administrator so Windows allows cross-privilege input delivery.
- **macOS**: Grant permission once under **System Settings → Privacy & Security → Accessibility**.
- **Linux**: Install `xdotool` (X11) or `ydotool` (Wayland):
  ```bash
  sudo apt install xdotool   # Debian / Ubuntu (X11)
  ```

---

## Local Development & Building

Requires **Node.js 20+**.

```bash
# Install dependencies
npm install

# Run web preview
npm run dev

# Build and launch Electron desktop app locally
npm run desktop

# Package portable executables (output in release/)
npm run dist:win     # release/ScanRig-Portable.exe
npm run dist:mac     # release/*.dmg
npm run dist:linux   # release/*.AppImage
```

---

## Automated GitHub Releases

The workflow at [`.github/workflows/build-portable.yml`](.github/workflows/build-portable.yml) runs on every push to `main` (and via manual dispatch):

1. Builds Windows (`.exe`), macOS (`.dmg`), and Linux (`.AppImage`) binaries in parallel.
2. Tags the commit as `v1.0.<run_number>`.
3. Publishes a GitHub Release with all three binaries attached.

Ensure **Settings → Actions → General → Workflow permissions → Read and write permissions** is enabled for automatic release publishing.

---

## For AI Coding Agents

- [`AGENTS.md`](AGENTS.md) — Concise architecture overview, file map, invariants, and verification commands.
- [`llms.txt`](llms.txt) — Machine-readable summary for quick indexing and context loading.
