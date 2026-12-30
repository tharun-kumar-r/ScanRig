import { PlatformTarget, ScannerProfile } from '../types/scanner';

export function generatePythonBridgeDaemon(port = 8765): string {
  return `#!/usr/bin/env python3
"""
ScanRig Cross-Platform OS HID Bridge Daemon
Listens on ws://127.0.0.1:${port} and injects real hardware-like keystrokes
into the currently focused ERP window on Windows, macOS, or Linux.

Install dependencies:
  pip install websockets pynput

Run:
  python3 scanrig-bridge.py
"""
import asyncio
import json
import platform
import time
import websockets
from pynput.keyboard import Controller, Key

keyboard = Controller()
OS_NAME = platform.system()
PORT = ${port}

def type_stream(stream: str, delay_ms: float = 8.0, suffix: str = "ENTER"):
    delay_sec = max(0.0, delay_ms / 1000.0)
    for ch in stream:
        code = ord(ch)
        if ch == "\\r":
            keyboard.press(Key.enter)
            keyboard.release(Key.enter)
        elif ch == "\\n":
            # Avoid double enter when CRLF arrives
            continue
        elif ch == "\\t":
            keyboard.press(Key.tab)
            keyboard.release(Key.tab)
        elif code == 0x1D:
            # GS (Group Separator) sent as Ctrl+] for legacy terminals
            with keyboard.pressed(Key.ctrl):
                keyboard.press("]")
                keyboard.release("]")
        elif code < 0x20:
            # Skip unprintable STX/ETX unless handled explicitly
            continue
        else:
            keyboard.type(ch)
        if delay_sec > 0:
            time.sleep(delay_sec)

    # Extra explicit suffix fallback
    if suffix == "TAB_ENTER":
        keyboard.press(Key.tab); keyboard.release(Key.tab)
        keyboard.press(Key.enter); keyboard.release(Key.enter)

async def handler(ws):
    print(f"[ScanRig Bridge] Client connected on {OS_NAME}")
    await ws.send(json.dumps({
        "type": "hello",
        "os": OS_NAME,
        "version": "1.0.0",
        "ready": True
    }))
    async for raw in ws:
        try:
            msg = json.loads(raw)
            if msg.get("type") == "scan":
                payload = msg.get("fullStream") or msg.get("payload", "")
                delay_ms = float(msg.get("interCharDelayMs", 8))
                suffix = msg.get("suffixPreset", "ENTER")
                countdown = float(msg.get("focusDelaySec", 0))
                if countdown > 0:
                    await asyncio.sleep(countdown)
                print(f"[SCAN] {msg.get('symbology', 'CODE128')} ({len(payload)} bytes, {delay_ms}ms)")
                type_stream(payload, delay_ms=delay_ms, suffix=suffix)
                await ws.send(json.dumps({
                    "type": "ack",
                    "id": msg.get("id"),
                    "ok": True,
                    "os": OS_NAME,
                    "bytes": len(payload)
                }))
        except Exception as exc:
            await ws.send(json.dumps({"type": "ack", "ok": False, "error": str(exc)}))

async def main():
    print(f"ScanRig Bridge running on ws://127.0.0.1:{PORT} ({OS_NAME})")
    print("Focus your target ERP input field (SAP, Odoo, NetSuite, Tally, Dynamics), then click Trigger Scan.")
    async with websockets.serve(handler, "127.0.0.1", PORT):
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
`;
}

export function generateOneShotScript(
  platformTarget: PlatformTarget,
  payload: string,
  profile: ScannerProfile
): { filename: string; language: string; code: string; instructions: string } {
  const safePayload = payload.replace(/"/g, '\\"');
  const suffixChar =
    profile.suffixPreset === 'TAB'
      ? 'TAB'
      : profile.suffixPreset === 'NONE'
      ? 'NONE'
      : 'ENTER';

  if (platformTarget === 'WINDOWS') {
    const enterLine =
      suffixChar === 'ENTER'
        ? '[System.Windows.Forms.SendKeys]::SendWait("{ENTER}")'
        : suffixChar === 'TAB'
        ? '[System.Windows.Forms.SendKeys]::SendWait("{TAB}")'
        : '# No suffix configured';
    const psEscape = payload.replace(/([+^%~(){}[\]])/g, '{$1}').replace(/'/g, "''");
    return {
      filename: 'scanrig-trigger.ps1',
      language: 'PowerShell (Windows)',
      instructions: 'Run in PowerShell, then click inside SAP GUI, Tally, Dynamics 365, or Notepad within 3 seconds.',
      code: `# ScanRig Windows Hardware Wedge Trigger (${profile.name})
Add-Type -AssemblyName System.Windows.Forms

Write-Host "Focus your target ERP input field in 3 seconds..."
Start-Sleep -Seconds 3

$payload = '${psEscape}'
$delayMs = ${profile.interCharDelayMs}

foreach ($ch in $payload.ToCharArray()) {
  [System.Windows.Forms.SendKeys]::SendWait($ch.ToString())
  if ($delayMs -gt 0) {
    Start-Sleep -Milliseconds $delayMs
  }
}

${enterLine}
Write-Host "Scan transmitted ($($payload.Length) chars, ${suffixChar} suffix)."`,
    };
  }

  if (platformTarget === 'MACOS') {
    const appleKey =
      suffixChar === 'ENTER'
        ? 'key code 36 -- Return'
        : suffixChar === 'TAB'
        ? 'key code 48 -- Tab'
        : '-- No suffix configured';
    return {
      filename: 'scanrig-trigger.sh',
      language: 'Bash + osascript (macOS)',
      instructions: 'Grant Terminal Accessibility permission in System Settings → Privacy & Security → Accessibility.',
      code: `#!/usr/bin/env bash
# ScanRig macOS Hardware Wedge Trigger (${profile.name})
set -euo pipefail

echo "Focus your target ERP input field in 3 seconds..."
sleep 3

osascript <<'EOF'
tell application "System Events"
  set scanText to "${safePayload}"
  repeat with ch in characters of scanText
    keystroke ch
    delay ${(profile.interCharDelayMs / 1000).toFixed(3)}
  end repeat
  ${appleKey}
end tell
EOF

echo "Scan transmitted (${suffixChar} suffix)."`,
    };
  }

  // LINUX (X11 xdotool + Wayland ydotool note)
  const linuxKey =
    suffixChar === 'ENTER'
      ? 'Return'
      : suffixChar === 'TAB'
      ? 'Tab'
      : '';
  return {
    filename: 'scanrig-trigger.sh',
    language: 'Bash + xdotool / ydotool (Linux)',
    instructions: 'Works on X11 via xdotool (sudo apt install xdotool) or Wayland via ydotool.',
    code: `#!/usr/bin/env bash
# ScanRig Linux Hardware Wedge Trigger (${profile.name})
set -euo pipefail

PAYLOAD="${safePayload}"
DELAY_MS=${profile.interCharDelayMs}

echo "Focus your target ERP input field in 3 seconds..."
sleep 3

if command -v xdotool >/dev/null 2>&1; then
  xdotool type --clearmodifiers --delay "$DELAY_MS" -- "$PAYLOAD"
  ${linuxKey ? `xdotool key ${linuxKey}` : '# No suffix configured'}
elif command -v ydotool >/dev/null 2>&1; then
  ydotool type --key-delay "$DELAY_MS" -- "$PAYLOAD"
  ${linuxKey === 'Return' ? 'ydotool key 28:1 28:0' : linuxKey === 'Tab' ? 'ydotool key 15:1 15:0' : '# No suffix configured'}
else
  echo "Install xdotool (X11) or ydotool (Wayland) first." >&2
  exit 1
fi

echo "Scan transmitted (${suffixChar} suffix)."`,
  };
}

export function downloadTextFile(filename: string, contents: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
