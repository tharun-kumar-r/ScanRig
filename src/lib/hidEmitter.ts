import { KeystrokeEventRecord } from '../types/scanner';

interface EmitOptions {
  target: HTMLInputElement | HTMLTextAreaElement | null;
  prefix: string;
  body: string;
  suffix: string;
  interCharDelayMs: number;
  jitterMs: number;
  slowBurst?: boolean;
  onEvent?: (record: KeystrokeEventRecord) => void;
  signal?: AbortSignal;
}

function getKeyMeta(ch: string): { key: string; code: string; keyCode: number; shiftKey: boolean; printable: boolean; label: string } {
  const cc = ch.charCodeAt(0);
  if (ch === '\r' || ch === '\n') {
    return { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: false, printable: false, label: ch === '\r' ? 'Enter (CR)' : 'Enter (LF)' };
  }
  if (ch === '\t') {
    return { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey: false, printable: false, label: 'Tab' };
  }
  if (cc === 0x02) {
    return { key: 'Control', code: 'KeyB', keyCode: 2, shiftKey: false, printable: false, label: 'STX (0x02)' };
  }
  if (cc === 0x03) {
    return { key: 'Control', code: 'KeyC', keyCode: 3, shiftKey: false, printable: false, label: 'ETX (0x03)' };
  }
  if (cc === 0x1d) {
    return { key: 'Control', code: 'BracketRight', keyCode: 29, shiftKey: false, printable: false, label: 'GS (0x1D)' };
  }
  if (/^[a-z]$/.test(ch)) {
    return { key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), shiftKey: false, printable: true, label: ch };
  }
  if (/^[A-Z]$/.test(ch)) {
    return { key: ch, code: `Key${ch}`, keyCode: ch.charCodeAt(0), shiftKey: true, printable: true, label: ch };
  }
  if (/^[0-9]$/.test(ch)) {
    return { key: ch, code: `Digit${ch}`, keyCode: ch.charCodeAt(0), shiftKey: false, printable: true, label: ch };
  }
  const shiftedPunctuation = '!@#$%^&*()_+{}|:"<>?~';
  return {
    key: ch,
    code: ch === ' ' ? 'Space' : ch === '-' ? 'Minus' : ch === '.' ? 'Period' : ch === '/' ? 'Slash' : 'Punctuation',
    keyCode: cc,
    shiftKey: shiftedPunctuation.includes(ch),
    printable: cc >= 0x20,
    label: ch === ' ' ? 'Space' : ch,
  };
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function emitHidKeystrokes(opts: EmitOptions): Promise<{ records: KeystrokeEventRecord[]; totalDurationMs: number; aborted: boolean }> {
  const { target, prefix, body, suffix, interCharDelayMs, jitterMs, slowBurst, onEvent, signal } = opts;

  const segments: Array<{ text: string; kind: KeystrokeEventRecord['kind'] }> = [
    { text: prefix, kind: 'prefix' },
    { text: body, kind: 'data' },
    { text: suffix, kind: 'suffix' },
  ];

  const chars: Array<{ ch: string; kind: KeystrokeEventRecord['kind'] }> = [];
  for (const seg of segments) {
    // Handle literal tokens like {F2}, {F9}, {FNC1} cleanly as single control events
    let i = 0;
    while (i < seg.text.length) {
      if (seg.text[i] === '{') {
        const end = seg.text.indexOf('}', i);
        if (end !== -1 && end - i <= 8) {
          const tok = seg.text.slice(i, end + 1);
          chars.push({ ch: tok, kind: 'control' });
          i = end + 1;
          continue;
        }
      }
      chars.push({ ch: seg.text[i], kind: seg.text[i].charCodeAt(0) < 0x20 && seg.kind === 'data' ? 'control' : seg.kind });
      i++;
    }
  }

  if (target) {
    target.focus();
  }

  const records: KeystrokeEventRecord[] = [];
  const startWall = performance.now();
  let lastWall = startWall;
  let aborted = false;

  for (let idx = 0; idx < chars.length; idx++) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }

    const { ch, kind } = chars[idx];
    const isToken = ch.length > 1;
    const meta = isToken
      ? { key: ch.replace(/[{}]/g, ''), code: ch.replace(/[{}]/g, ''), keyCode: ch === '{F2}' ? 113 : ch === '{F9}' ? 120 : 0, shiftKey: false, printable: false, label: ch }
      : getKeyMeta(ch);

    const now = performance.now();
    const deltaMs = idx === 0 ? 0 : Math.round(now - lastWall);
    lastWall = now;

    const hexByte = isToken
      ? 'TOK'
      : ch.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase();

    const record: KeystrokeEventRecord = {
      index: idx + 1,
      charLabel: meta.label,
      code: meta.code,
      keyCode: meta.keyCode,
      hexByte,
      shiftKey: meta.shiftKey,
      deltaMs,
      kind,
    };

    if (target) {
      const eventInit: KeyboardEventInit = {
        key: meta.key,
        code: meta.code,
        bubbles: true,
        cancelable: true,
        shiftKey: meta.shiftKey,
        location: 0,
        repeat: false,
      };
      const kd = new KeyboardEvent('keydown', eventInit);
      target.dispatchEvent(kd);

      const kp = new KeyboardEvent('keypress', eventInit);
      target.dispatchEvent(kp);

      if (meta.printable && !isToken) {
        const nextVal = target.value + ch;
        setNativeValue(target, nextVal);
        target.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (ch === '\x1d' && kind === 'control') {
        // Group separator captured via keydown / raw control byte
      }

      const ku = new KeyboardEvent('keyup', eventInit);
      target.dispatchEvent(ku);
    }

    records.push(record);
    onEvent?.(record);

    if (idx < chars.length - 1) {
      const baseDelay = slowBurst ? 110 : interCharDelayMs;
      const jitter = jitterMs > 0 ? Math.floor((Math.random() * 2 - 1) * jitterMs) : 0;
      const wait = Math.max(0, baseDelay + jitter);
      await sleep(wait);
    }
  }

  return {
    records,
    totalDurationMs: Math.round(performance.now() - startWall),
    aborted,
  };
}
