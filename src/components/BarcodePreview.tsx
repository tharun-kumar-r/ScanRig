import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { Download, Printer } from 'lucide-react';
import { Symbology } from '../types/scanner';
import { getJsBarcodeValue, SYMBOLOGY_META } from '../lib/barcodeEngine';

interface BarcodePreviewProps {
  symbology: Symbology;
  payload: string;
  laserTriggerKey?: number;
  compact?: boolean;
  label?: string;
}

export function BarcodePreview({
  symbology,
  payload,
  laserTriggerKey = 0,
  compact = false,
  label,
}: BarcodePreviewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [renderError, setRenderError] = useState<string>('');
  const [showLaser, setShowLaser] = useState(false);

  const meta = SYMBOLOGY_META[symbology];
  const is2D = meta.kind === '2D';

  useEffect(() => {
    if (laserTriggerKey <= 0) return;
    setShowLaser(false);
    const frame = requestAnimationFrame(() => setShowLaser(true));
    const timer = window.setTimeout(() => setShowLaser(false), 320);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [laserTriggerKey]);

  useEffect(() => {
    setRenderError('');
    if (!payload.trim()) {
      setQrDataUrl('');
      return;
    }

    if (is2D) {
      QRCode.toDataURL(payload, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: compact ? 156 : 210,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      })
        .then((url) => setQrDataUrl(url))
        .catch((err) => {
          setQrDataUrl('');
          setRenderError(err instanceof Error ? err.message : 'Unable to encode QR code.');
        });
      return;
    }

    if (!svgRef.current) return;
    try {
      const value = getJsBarcodeValue(symbology, payload);
      JsBarcode(svgRef.current, value, {
        format: meta.jsBarcodeFormat || 'CODE128',
        lineColor: '#0f172a',
        background: '#ffffff',
        width: compact ? 1.5 : 2,
        height: compact ? 52 : 74,
        displayValue: true,
        font: '"Cascadia Code", "Cascadia Mono", Consolas, "Courier New", monospace',
        fontSize: compact ? 11 : 13,
        margin: 10,
        textMargin: 6,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : `Invalid payload for ${meta.label}.`);
    }
  }, [symbology, payload, compact, is2D, meta.jsBarcodeFormat, meta.label]);

  const handleDownload = () => {
    if (!payload.trim()) return;
    if (is2D && qrDataUrl) {
      const a = document.createElement('a');
      a.href = qrDataUrl;
      a.download = `scanrig-${symbology.toLowerCase()}.png`;
      a.click();
      return;
    }
    if (svgRef.current) {
      const serializer = new XMLSerializer();
      const svgStr = serializer.serializeToString(svgRef.current);
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scanrig-${symbology.toLowerCase()}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex min-h-[140px] items-center justify-center overflow-hidden rounded-[2px] border border-[#2B2B2B] bg-white px-4 py-5">
        {!payload.trim() ? (
          <p className="text-[13px] text-slate-400">Enter a payload to render a live scannable symbol.</p>
        ) : renderError ? (
          <div className="text-center">
            <p className="text-[13px] font-medium text-red-600">Encoding error</p>
            <p className="mt-1 max-w-xs text-[12px] text-slate-500">{renderError}</p>
          </div>
        ) : is2D ? (
          qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={label || `${meta.label} for ${payload}`}
              className={compact ? 'h-36 w-36 object-contain' : 'h-44 w-44 object-contain'}
              referrerPolicy="no-referrer"
            />
          ) : null
        ) : (
          <svg
            ref={svgRef}
            className="max-h-32 max-w-full"
            aria-label={label || `${meta.label} barcode`}
          />
        )}

        {showLaser && (
          <div
            aria-hidden="true"
            className="animate-laser pointer-events-none absolute inset-x-4 h-[2px] bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.85)]"
          />
        )}
      </div>

      {!compact && (
        <div className="flex items-center justify-between gap-3 text-[12px] text-[#9D9D9D]">
          <span className="truncate font-mono tabular-nums">
            {meta.label} · AIM {meta.aimId}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              disabled={!payload.trim() || Boolean(renderError)}
              className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 py-1 text-[12px] font-normal text-[#CCCCCC] transition-colors hover:bg-[#3C3C3C] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {is2D ? 'Save PNG' : 'Save SVG'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#3C3C3C] bg-[#313131] px-2.5 py-1 text-[12px] font-normal text-[#CCCCCC] transition-colors hover:bg-[#3C3C3C] hover:text-white whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
