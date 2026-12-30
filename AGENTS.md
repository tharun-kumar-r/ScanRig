# AGENTS.md

Concise engineering guide for AI coding agents reading or modifying **ScanRig**.

## Overview

- **Product**: ScanRig — cross-platform offline QR & barcode hardware scanner simulator.
- **Stack**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Electron 33 + `electron-builder` 25.
- **Targets**: Windows portable `.exe` (`ScanRig-Portable.exe`), macOS `.dmg`, Linux `.AppImage`.
- **Network / Secrets**: Fully offline and local-only. Do not add `.env` files, API keys, cloud backends, or external web font links.

## Key Files

- `src/App.tsx` — Main VS Code Dark Modern workbench (single integrated title bar, activity bar, Registered Codes sidebar, Simulator tab, Bulk Import & `codes.json` tab, Live Scan Receiver, Output log, status bar).
- `src/components/BarcodePreview.tsx` — Live 1D/2D symbol preview (`jsbarcode`, `qrcode`), laser sweep animation, SVG/PNG export, print.
- `src/lib/hidEmitter.ts` — Realistic browser DOM keystroke burst emitter used outside Electron.
- `src/lib/hardwareAudio.ts` — Web Audio API scanner beep synthesizer and `disposeScannerAudio()` cleanup helper.
- `src/lib/barcodeEngine.ts` — Symbology metadata and payload formatting (including optional AIM prefixes).
- `src/types/scanner.ts` — Core TypeScript interfaces and `Window.scanrigDesktop` IPC type declarations.
- `electron-main.cjs` — Electron main process: single-instance lock, Office-style splash screen, integrated frameless title bar (`titleBarStyle: 'hidden'`, `titleBarOverlay`), persistent Win32 `SendInput` PowerShell worker, macOS `osascript` / Linux `xdotool`/`ydotool` injectors, `F9` global hotkey, tray menu, and full process-tree cleanup on close.
- `electron-preload.cjs` — Context-isolated preload bridge exposing `injectScan`, `minimizeToTray`, `onToggleSimulation`, and `onShutdown`.
- `build/` — Committed desktop icons (`icon.ico` multi-size 16–256px for Windows, `icon.png` 512×512 for macOS/Linux/splash, `tray-icon.png` 32×32). Do not re-add `build/` to `.gitignore`.
- `docs/screenshots/` — README screenshots, mirrored from `demo/`: `Home_screen.png` → `main-workbench.png`, `Splash_screen .png` → `splash-screen.png`, `on_Trigger.png` → `live-scan-check.png`, and `Import_export.png` → `bulk-json-editor.png`. Keep this mapping current when replacing or adding demo captures.
- `demo/` — Original application screenshots used by the README and available for agents to identify and update.
- `.github/workflows/build-portable.yml` — Matrix release workflow building Windows, macOS, and Linux executables on pushes to `main`.

## Commands

```bash
npm install        # Install dependencies
npm run dev        # Vite dev server on port 3000
npm run lint       # Type-check with tsc --noEmit
npm run build      # Build frontend bundle to dist/ (base: './')
npm run desktop    # Build dist/ and launch Electron locally
npm run dist:win   # Package release/ScanRig-Portable.exe
npm run dist:mac   # Package release/*.dmg
npm run dist:linux # Package release/*.AppImage
```

## Non-Negotiable Invariants

1. **Single Integrated Header**: Keep `titleBarStyle: 'hidden'` + `titleBarOverlay` in `electron-main.cjs` and one `h-9` draggable `<header>` in `src/App.tsx`. Never add a second title bar.
2. **Native VS Code Fonts & Colors**: Keep `"Segoe WPC", "Segoe UI", -apple-system, ...` and `"Cascadia Code", "Cascadia Mono", Consolas, ...` with no Google Fonts or webfont downloads. Palette: `#1F1F1F` editor, `#181818` chrome, `#2B2B2B` borders, `#313131` inputs, `#0078D4` accent.
3. **Full Cleanup on Close**: Closing the main window must quit the app and terminate `winWorker` (via `taskkill /T /F` on Windows), all spawned child processes, `globalShortcut`s, IPC handlers, `tray`, timers, and `AudioContext`.
4. **Offline Startup Splash**: Use the icon-based Office-style splash screen (`createSplashWindow` in `electron-main.cjs` and `#root` in `index.html`) with a thin sliding bar — no circular spinner.
5. **Committed Icon Assets**: Keep `build/icon.ico`, `build/icon.png`, and `build/tray-icon.png` tracked so local and CI builds always embed the ScanRig icon.
6. **Verify Changes**: Run `npm run lint` and `npm run build`, plus `node --check electron-main.cjs && node --check electron-preload.cjs` when editing Electron files.
