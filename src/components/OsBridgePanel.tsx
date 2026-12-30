import { useState } from 'react';
import { Check, Copy, Download, Plug, Send, Unplug } from 'lucide-react';
import { PlatformTarget, ScannerProfile, Symbology, WebhookConfig } from '../types/scanner';
import { downloadTextFile, generateOneShotScript, generatePythonBridgeDaemon } from '../lib/osBridgeScripts';
import { formatDisplayStream } from '../lib/barcodeEngine';

interface OsBridgePanelProps {
  profile: ScannerProfile;
  symbology: Symbology;
  payload: string;
  fullStream: string;
  bridgeUrl: string;
  onChangeBridgeUrl: (url: string) => void;
  bridgeConnected: boolean;
  bridgeStatusText: string;
  onConnectBridge: () => void;
  onDisconnectBridge: () => void;
  onSendBridgeTest: () => void;
}

export function OsBridgePanel({
  profile,
  symbology,
  payload,
  fullStream,
  bridgeUrl,
  onChangeBridgeUrl,
  bridgeConnected,
  bridgeStatusText,
  onConnectBridge,
  onDisconnectBridge,
  onSendBridgeTest,
}: OsBridgePanelProps) {
  const [osTab, setOsTab] = useState<PlatformTarget>('WINDOWS');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Webhook dispatcher
  const [webhook, setWebhook] = useState<WebhookConfig>({
    url: 'http://localhost:8080/api/erp/scan',
    method: 'POST',
    format: 'JSON',
    authHeaderName: 'Authorization',
    authHeaderValue: '',
    customHeaders: '',
  });
  const [webhookResult, setWebhookResult] = useState<string>('');
  const [webhookSending, setWebhookSending] = useState(false);

  // Web Serial state
  const [serialStatus, setSerialStatus] = useState<string>('Not connected');
  const [serialPort, setSerialPort] = useState<unknown>(null);

  const daemonCode = generatePythonBridgeDaemon(8765);
  const oneShot = generateOneShotScript(osTab, payload || '5901234123457', profile);

  const copy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSendWebhook = async () => {
    setWebhookSending(true);
    setWebhookResult('');
    try {
      const headers: Record<string, string> = {};
      let body = '';

      if (webhook.format === 'JSON') {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(
          {
            symbology,
            payload,
            stream: formatDisplayStream(fullStream),
            profile: profile.model,
            interCharDelayMs: profile.interCharDelayMs,
            timestamp: new Date().toISOString(),
          },
          null,
          2
        );
      } else if (webhook.format === 'XML') {
        headers['Content-Type'] = 'application/xml';
        body = `<scan><symbology>${symbology}</symbology><payload>${payload}</payload><profile>${profile.model}</profile></scan>`;
      } else {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        body = new URLSearchParams({ symbology, payload, profile: profile.model }).toString();
      }

      if (webhook.authHeaderName && webhook.authHeaderValue) {
        headers[webhook.authHeaderName] = webhook.authHeaderValue;
      }

      const res = await fetch(webhook.url, {
        method: webhook.method,
        headers,
        body,
      });
      setWebhookResult(`HTTP ${res.status} ${res.statusText}`);
    } catch (err) {
      setWebhookResult(
        err instanceof Error ? `Request failed: ${err.message}` : 'Request blocked (check CORS or local server).'
      );
    } finally {
      setWebhookSending(false);
    }
  };

  const handleConnectSerial = async () => {
    const nav = navigator as unknown as {
      serial?: {
        requestPort: () => Promise<{
          open: (opts: { baudRate: number; dataBits: number; parity: string; stopBits: number }) => Promise<void>;
          writable?: WritableStream<Uint8Array>;
        }>;
      };
    };
    if (!nav.serial) {
      setSerialStatus('Web Serial API is available in Chrome, Edge, and Brave desktop browsers.');
      return;
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({
        baudRate: profile.baudRate,
        dataBits: profile.dataBits,
        parity: profile.parity,
        stopBits: profile.stopBits,
      });
      setSerialPort(port);
      setSerialStatus(`Serial port opened at ${profile.baudRate} baud (${profile.dataBits}${profile.parity[0].toUpperCase()}${profile.stopBits}).`);
    } catch (err) {
      setSerialStatus(err instanceof Error ? err.message : 'Port selection cancelled.');
    }
  };

  const handleWriteSerial = async () => {
    const port = serialPort as { writable?: WritableStream<Uint8Array> } | null;
    if (!port?.writable) return;
    try {
      const writer = port.writable.getWriter();
      await writer.write(new TextEncoder().encode(fullStream));
      writer.releaseLock();
      setSerialStatus(`Transmitted ${fullStream.length} bytes over serial port.`);
    } catch (err) {
      setSerialStatus(err instanceof Error ? err.message : 'Write failed.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Live WebSocket-to-HID Cross-Platform Bridge */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="max-w-2xl">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Cross-Platform Desktop HID Bridge (Windows, macOS, Linux)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Browsers cannot inject keystrokes into external desktop apps like SAP GUI, Tally, or native ERP clients directly. Run the lightweight local bridge daemon below to let ScanRig type real hardware-speed keystrokes into any focused OS window.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadTextFile('scanrig-bridge.py', daemonCode, 'text/x-python')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F62FE] px-3.5 text-xs font-semibold text-white hover:bg-[#0B50D0] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download scanrig-bridge.py
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[240px] flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Local Bridge WebSocket URL</span>
            <input
              type="text"
              value={bridgeUrl}
              onChange={(e) => onChangeBridgeUrl(e.target.value)}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          {bridgeConnected ? (
            <>
              <button
                type="button"
                onClick={onSendBridgeTest}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                Send Active Scan
              </button>
              <button
                type="button"
                onClick={onDisconnectBridge}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onConnectBridge}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
            >
              <Plug className="h-3.5 w-3.5" />
              Connect Bridge
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Bridge state: <span className={bridgeConnected ? 'font-medium text-emerald-600 dark:text-emerald-400' : 'font-medium text-slate-700 dark:text-slate-300'}>{bridgeStatusText}</span>
        </p>

        {/* Native One-Shot Trigger Scripts per OS */}
        <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              {(
                [
                  { id: 'WINDOWS', label: 'Windows' },
                  { id: 'MACOS', label: 'macOS' },
                  { id: 'LINUX', label: 'Linux' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setOsTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    osTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copy('oneshot', oneShot.code)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                {copiedId === 'oneshot' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                Copy Script
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(oneShot.filename, oneShot.code)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                {oneShot.filename}
              </button>
            </div>
          </div>
          <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">{oneShot.instructions}</p>
          <pre className="max-h-60 overflow-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-4 font-mono text-xs leading-5 text-slate-200">
            <code>{oneShot.code}</code>
          </pre>
        </div>
      </section>

      {/* REST Webhook & Web Serial Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            REST / Webhook ERP Dispatcher
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Push simulated scan payloads directly to a staging or local ERP endpoint.
          </p>

          <div className="mt-4 flex flex-col gap-3">
            <div className="flex gap-2">
              <select
                value={webhook.method}
                onChange={(e) => setWebhook({ ...webhook, method: e.target.value as 'POST' | 'PUT' })}
                className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
              </select>
              <input
                type="url"
                value={webhook.url}
                onChange={(e) => setWebhook({ ...webhook, url: e.target.value })}
                className="h-9 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={webhook.format}
                onChange={(e) => setWebhook({ ...webhook, format: e.target.value as WebhookConfig['format'] })}
                className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="JSON">JSON Payload</option>
                <option value="XML">XML Payload</option>
                <option value="FORM">Form URL-Encoded</option>
              </select>
              <input
                type="text"
                value={webhook.authHeaderValue}
                onChange={(e) => setWebhook({ ...webhook, authHeaderValue: e.target.value })}
                placeholder="Bearer token (optional)"
                className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <button
              type="button"
              disabled={webhookSending || !webhook.url.trim()}
              onClick={handleSendWebhook}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#0F62FE] px-4 text-xs font-semibold text-white hover:bg-[#0B50D0] disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              {webhookSending ? 'Sending...' : 'Dispatch Active Scan'}
            </button>
            {webhookResult && (
              <p className="font-mono text-xs text-slate-600 dark:text-slate-300">{webhookResult}</p>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Virtual Serial Port (RS-232 / USB CDC)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Stream raw framed bytes via Chromium Web Serial to virtual COM pairs (com0com on Windows, socat/pty on macOS &amp; Linux).
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-slate-500">Baud Rate</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {profile.baudRate} bps
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-slate-500">Serial Framing</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {profile.dataBits}{profile.parity[0].toUpperCase()}{profile.stopBits}
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={handleConnectSerial}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <Plug className="h-3.5 w-3.5" />
              Open Serial Port
            </button>
            <button
              type="button"
              disabled={!serialPort}
              onClick={handleWriteSerial}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-100"
            >
              Write Scan
            </button>
          </div>
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">{serialStatus}</p>
        </section>
      </div>
    </div>
  );
}
