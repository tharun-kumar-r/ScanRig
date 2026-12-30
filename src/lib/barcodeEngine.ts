import {
  ErrorInjectionMode,
  Gs1Element,
  KeyboardLayout,
  PrefixPreset,
  ScannerProfile,
  SuffixPreset,
  Symbology,
} from '../types/scanner';

export const SYMBOLOGY_META: Record<
  Symbology,
  {
    label: string;
    shortLabel: string;
    aimId: string;
    jsBarcodeFormat?: string;
    kind: '1D' | '2D';
    description: string;
  }
> = {
  CODE128: {
    label: 'Code 128',
    shortLabel: 'C128',
    aimId: ']C0',
    jsBarcodeFormat: 'CODE128',
    kind: '1D',
    description: 'High-density alphanumeric warehouse & ERP standard.',
  },
  'GS1-128': {
    label: 'GS1-128 (UCC/EAN-128)',
    shortLabel: 'GS1-128',
    aimId: ']C1',
    jsBarcodeFormat: 'CODE128',
    kind: '1D',
    description: 'Structured logistics barcode with FNC1 & Application Identifiers.',
  },
  EAN13: {
    label: 'EAN-13',
    shortLabel: 'EAN-13',
    aimId: ']E0',
    jsBarcodeFormat: 'EAN13',
    kind: '1D',
    description: '13-digit global retail trade item number with Modulo-10 check digit.',
  },
  EAN8: {
    label: 'EAN-8',
    shortLabel: 'EAN-8',
    aimId: ']E4',
    jsBarcodeFormat: 'EAN8',
    kind: '1D',
    description: 'Compact 8-digit retail code for small packages.',
  },
  UPCA: {
    label: 'UPC-A',
    shortLabel: 'UPC-A',
    aimId: ']E0',
    jsBarcodeFormat: 'UPC',
    kind: '1D',
    description: '12-digit North American POS barcode.',
  },
  CODE39: {
    label: 'Code 39',
    shortLabel: 'C39',
    aimId: ']A0',
    jsBarcodeFormat: 'CODE39',
    kind: '1D',
    description: 'Legacy industrial & asset-tag symbology (uppercase + symbols).',
  },
  ITF14: {
    label: 'ITF-14',
    shortLabel: 'ITF-14',
    aimId: ']I1',
    jsBarcodeFormat: 'ITF14',
    kind: '1D',
    description: '14-digit outer carton / shipping case barcode.',
  },
  CODABAR: {
    label: 'Codabar',
    shortLabel: 'CODA',
    aimId: ']F0',
    jsBarcodeFormat: 'codabar',
    kind: '1D',
    description: 'Numeric library, parcel, and healthcare sample tracking.',
  },
  QR: {
    label: 'QR Code',
    shortLabel: 'QR',
    aimId: ']Q1',
    kind: '2D',
    description: 'High-capacity 2D matrix for SKUs, URLs, JSON & e-invoices.',
  },
  'GS1-QR': {
    label: 'GS1 QR Code',
    shortLabel: 'GS1-QR',
    aimId: ']Q3',
    kind: '2D',
    description: '2D QR with FNC1 flag carrying GS1 Application Identifiers.',
  },
};

export interface Gs1AiDef {
  ai: string;
  title: string;
  fixedLength?: number;
  maxLength: number;
  example: string;
  numericOnly: boolean;
  hint: string;
}

export const GS1_AI_CATALOG: Gs1AiDef[] = [
  { ai: '00', title: 'SSCC-18 Pallet ID', fixedLength: 18, maxLength: 18, example: '001234567890123455', numericOnly: true, hint: '18 digits including check digit' },
  { ai: '01', title: 'GTIN-14 Item Code', fixedLength: 14, maxLength: 14, example: '09506000134352', numericOnly: true, hint: '14 digits including check digit' },
  { ai: '10', title: 'Batch / Lot Number', maxLength: 20, example: 'LOT26-A09', numericOnly: false, hint: 'Variable length (requires GS after)' },
  { ai: '11', title: 'Production Date', fixedLength: 6, maxLength: 6, example: '261115', numericOnly: true, hint: 'YYMMDD format' },
  { ai: '15', title: 'Best Before Date', fixedLength: 6, maxLength: 6, example: '271231', numericOnly: true, hint: 'YYMMDD format' },
  { ai: '17', title: 'Expiration Date', fixedLength: 6, maxLength: 6, example: '280630', numericOnly: true, hint: 'YYMMDD format' },
  { ai: '21', title: 'Serial Number', maxLength: 20, example: 'SN88420911', numericOnly: false, hint: 'Variable length (requires GS after)' },
  { ai: '30', title: 'Variable Count', maxLength: 8, example: '24', numericOnly: true, hint: 'Units inside carton' },
  { ai: '37', title: 'Count of Trade Items', maxLength: 8, example: '12', numericOnly: true, hint: 'Quantity contained in pallet' },
  { ai: '240', title: 'Additional Product ID', maxLength: 30, example: 'MAT-4490-REV2', numericOnly: false, hint: 'Internal ERP material number' },
  { ai: '3102', title: 'Net Weight (kg, 2 dec)', fixedLength: 6, maxLength: 6, example: '001450', numericOnly: true, hint: '001450 = 14.50 kg' },
  { ai: '400', title: 'Customer PO Number', maxLength: 30, example: 'PO-2026-88412', numericOnly: false, hint: 'Purchase order reference' },
];

export function computeMod10CheckDigit(digitsWithoutCheck: string): number {
  const digits = digitsWithoutCheck.replace(/\D/g, '');
  let sum = 0;
  for (let i = digits.length - 1, pos = 0; i >= 0; i--, pos++) {
    const n = Number(digits[i]);
    sum += pos % 2 === 0 ? n * 3 : n;
  }
  return (10 - (sum % 10)) % 10;
}

export function validateSymbology(symbology: Symbology, raw: string): {
  valid: boolean;
  checkDigitValid: boolean | null;
  message: string;
  normalized: string;
} {
  const trimmed = raw.replace(/\r|\n/g, '');
  if (!trimmed.length) {
    return { valid: false, checkDigitValid: null, message: 'Payload is empty.', normalized: '' };
  }

  switch (symbology) {
    case 'EAN13': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length === 12) {
        const cd = computeMod10CheckDigit(digits);
        return {
          valid: true,
          checkDigitValid: true,
          message: `Auto check digit appended: ${cd}`,
          normalized: digits + cd,
        };
      }
      if (digits.length !== 13) {
        return { valid: false, checkDigitValid: false, message: 'EAN-13 requires 12 or 13 digits.', normalized: digits };
      }
      const expected = computeMod10CheckDigit(digits.slice(0, 12));
      const actual = Number(digits[12]);
      const ok = expected === actual;
      return {
        valid: ok,
        checkDigitValid: ok,
        message: ok ? `Valid EAN-13 (check digit ${actual})` : `Invalid check digit: got ${actual}, expected ${expected}`,
        normalized: digits,
      };
    }
    case 'EAN8': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length === 7) {
        const cd = computeMod10CheckDigit(digits);
        return { valid: true, checkDigitValid: true, message: `Auto check digit appended: ${cd}`, normalized: digits + cd };
      }
      if (digits.length !== 8) {
        return { valid: false, checkDigitValid: false, message: 'EAN-8 requires 7 or 8 digits.', normalized: digits };
      }
      const expected = computeMod10CheckDigit(digits.slice(0, 7));
      const actual = Number(digits[7]);
      const ok = expected === actual;
      return {
        valid: ok,
        checkDigitValid: ok,
        message: ok ? `Valid EAN-8 (check digit ${actual})` : `Invalid check digit: got ${actual}, expected ${expected}`,
        normalized: digits,
      };
    }
    case 'UPCA': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length === 11) {
        const cd = computeMod10CheckDigit(digits);
        return { valid: true, checkDigitValid: true, message: `Auto check digit appended: ${cd}`, normalized: digits + cd };
      }
      if (digits.length !== 12) {
        return { valid: false, checkDigitValid: false, message: 'UPC-A requires 11 or 12 digits.', normalized: digits };
      }
      const expected = computeMod10CheckDigit(digits.slice(0, 11));
      const actual = Number(digits[11]);
      const ok = expected === actual;
      return {
        valid: ok,
        checkDigitValid: ok,
        message: ok ? `Valid UPC-A (check digit ${actual})` : `Invalid check digit: got ${actual}, expected ${expected}`,
        normalized: digits,
      };
    }
    case 'ITF14': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length === 13) {
        const cd = computeMod10CheckDigit(digits);
        return { valid: true, checkDigitValid: true, message: `Auto check digit appended: ${cd}`, normalized: digits + cd };
      }
      if (digits.length !== 14) {
        return { valid: false, checkDigitValid: false, message: 'ITF-14 requires 13 or 14 digits.', normalized: digits };
      }
      const expected = computeMod10CheckDigit(digits.slice(0, 13));
      const actual = Number(digits[13]);
      const ok = expected === actual;
      return {
        valid: ok,
        checkDigitValid: ok,
        message: ok ? `Valid ITF-14 (check digit ${actual})` : `Invalid check digit: got ${actual}, expected ${expected}`,
        normalized: digits,
      };
    }
    case 'CODE39': {
      const upper = trimmed.toUpperCase();
      const ok = /^[0-9A-Z\-. $/+%]+$/.test(upper);
      return {
        valid: ok,
        checkDigitValid: null,
        message: ok ? 'Valid Code 39 character set.' : 'Code 39 allows 0-9, A-Z, space, and - . $ / + %.',
        normalized: upper,
      };
    }
    case 'CODABAR': {
      const ok = /^[0-9\-$:/.+]+$/.test(trimmed.replace(/^[ABCD]|[ABCD]$/gi, ''));
      return {
        valid: ok,
        checkDigitValid: null,
        message: ok ? 'Valid Codabar payload.' : 'Codabar supports digits and - $ : / . +.',
        normalized: trimmed,
      };
    }
    case 'GS1-128':
    case 'GS1-QR': {
      const hasAi = /\(\d{2,4}\)/.test(trimmed) || /^(00|01|10|17|21|30|37|240|400)/.test(trimmed);
      return {
        valid: true,
        checkDigitValid: null,
        message: hasAi ? 'GS1 Application Identifiers detected.' : 'Tip: wrap AIs in parentheses like (01)...(10)...',
        normalized: trimmed,
      };
    }
    case 'CODE128':
    case 'QR':
    default:
      return {
        valid: true,
        checkDigitValid: null,
        message: `${trimmed.length} character${trimmed.length === 1 ? '' : 's'} ready.`,
        normalized: trimmed,
      };
  }
}

export function buildGs1String(
  elements: Gs1Element[],
  separatorMode: ScannerProfile['gsRepresentation']
): { humanReadable: string; machineRaw: string; displayStream: string } {
  const clean = elements.filter((el) => el.ai.trim() && el.value.trim());
  const humanReadable = clean.map((el) => `(${el.ai})${el.value}`).join('');

  const sep =
    separatorMode === 'ASCII_1D'
      ? '\x1d'
      : separatorMode === 'BRACKET_GS'
      ? '<GS>'
      : separatorMode === 'PIPE'
      ? '|'
      : separatorMode === 'CARET_GS'
      ? '^]'
      : '{FNC1}';

  let machineRaw = '';
  let displayStream = '';
  clean.forEach((el, idx) => {
    const def = GS1_AI_CATALOG.find((item) => item.ai === el.ai);
    const isVariable = !def?.fixedLength;
    machineRaw += el.ai + el.value;
    displayStream += el.ai + el.value;
    if (isVariable && idx < clean.length - 1) {
      machineRaw += '\x1d';
      displayStream += sep;
    }
  });

  return { humanReadable, machineRaw, displayStream };
}

export function parseGs1HumanOrRaw(input: string): Array<{ ai: string; label: string; value: string }> {
  const result: Array<{ ai: string; label: string; value: string }> = [];
  const parenRegex = /\((\d{2,4})\)([^()]+)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(input)) !== null) {
    const ai = match[1];
    const value = match[2].replace(/\x1d/g, '').trim();
    const def = GS1_AI_CATALOG.find((item) => item.ai === ai);
    result.push({ ai, label: def?.title ?? `AI (${ai})`, value });
  }
  if (result.length > 0) return result;

  // Attempt raw stream parsing using fixed-length specs & GS (0x1D)
  const segments = input.replace(/^\]C1|^\]Q3/, '').split(/\x1d|<GS>/);
  for (const seg of segments) {
    let cursor = seg;
    while (cursor.length >= 2) {
      const def4 = GS1_AI_CATALOG.find((d) => cursor.startsWith(d.ai) && d.ai.length === 4);
      const def3 = GS1_AI_CATALOG.find((d) => cursor.startsWith(d.ai) && d.ai.length === 3);
      const def2 = GS1_AI_CATALOG.find((d) => cursor.startsWith(d.ai) && d.ai.length === 2);
      const def = def4 || def3 || def2;
      if (!def) {
        result.push({ ai: '?', label: 'Unparsed Data', value: cursor });
        break;
      }
      cursor = cursor.slice(def.ai.length);
      if (def.fixedLength && cursor.length >= def.fixedLength) {
        result.push({ ai: def.ai, label: def.title, value: cursor.slice(0, def.fixedLength) });
        cursor = cursor.slice(def.fixedLength);
      } else {
        result.push({ ai: def.ai, label: def.title, value: cursor });
        break;
      }
    }
  }
  return result;
}

export function resolvePrefixTokens(prefixPreset: PrefixPreset, customPrefix: string, symbology: Symbology): string {
  switch (prefixPreset) {
    case 'STX':
      return '\x02';
    case 'F2':
      return '{F2}';
    case 'F9':
      return '{F9}';
    case 'AIM_ID':
      return SYMBOLOGY_META[symbology].aimId;
    case 'CUSTOM':
      return decodeEscapeTokens(customPrefix);
    case 'NONE':
    default:
      return '';
  }
}

export function resolveSuffixTokens(suffixPreset: SuffixPreset, customSuffix: string): string {
  switch (suffixPreset) {
    case 'ENTER':
      return '\r';
    case 'TAB':
      return '\t';
    case 'CRLF':
      return '\r\n';
    case 'TAB_ENTER':
      return '\t\r';
    case 'ETX':
      return '\x03';
    case 'CUSTOM':
      return decodeEscapeTokens(customSuffix);
    case 'NONE':
    default:
      return '';
  }
}

export function decodeEscapeTokens(str: string): string {
  return str
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/<STX>|\\x02/gi, '\x02')
    .replace(/<ETX>|\\x03/gi, '\x03')
    .replace(/<GS>|\\x1d/gi, '\x1d')
    .replace(/<CR>/gi, '\r')
    .replace(/<LF>/gi, '\n')
    .replace(/<TAB>/gi, '\t');
}

export function applyKeyboardLayoutQuirk(text: string, layout: KeyboardLayout): string {
  if (layout === 'US_QWERTY') return text;
  if (layout === 'DE_QWERTZ') {
    const map: Record<string, string> = {
      y: 'z',
      z: 'y',
      Y: 'Z',
      Z: 'Y',
      '-': 'ß',
      '/': '-',
      ':': 'Ö',
      ';': 'ö',
      '_': '?',
    };
    return text.split('').map((ch) => map[ch] ?? ch).join('');
  }
  if (layout === 'FR_AZERTY') {
    const map: Record<string, string> = {
      a: 'q',
      q: 'a',
      A: 'Q',
      Q: 'A',
      z: 'w',
      w: 'z',
      Z: 'W',
      W: 'Z',
      m: ',',
      '1': '&',
      '2': 'é',
      '3': '"',
      '4': "'",
      '5': '(',
      '6': '-',
      '7': 'è',
      '8': '_',
      '9': 'ç',
      '0': 'à',
    };
    return text.split('').map((ch) => map[ch] ?? ch).join('');
  }
  if (layout === 'UK_QWERTY') {
    const map: Record<string, string> = {
      '@': '"',
      '"': '@',
      '#': '£',
    };
    return text.split('').map((ch) => map[ch] ?? ch).join('');
  }
  return text;
}

export function applyErrorInjection(payload: string, mode: ErrorInjectionMode): { payload: string; note: string } {
  if (mode === 'NONE' || !payload) return { payload, note: 'Nominal transmission' };

  switch (mode) {
    case 'BAD_CHECK_DIGIT': {
      const last = payload[payload.length - 1];
      if (/\d/.test(last)) {
        const flipped = String((Number(last) + 1) % 10);
        return { payload: payload.slice(0, -1) + flipped, note: `Check digit altered (${last} → ${flipped})` };
      }
      return { payload: payload.slice(0, -1) + 'X', note: 'Trailing character corrupted' };
    }
    case 'TRUNCATE_TAIL': {
      const cut = Math.max(1, Math.floor(payload.length * 0.65));
      return { payload: payload.slice(0, cut), note: `Truncated ${payload.length - cut} trailing chars` };
    }
    case 'STRAY_PREFIX':
      return { payload: '??' + payload, note: 'Prepended stray noise bytes (??)' };
    case 'CASE_FLIP': {
      const flipped = payload
        .split('')
        .map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()))
        .join('');
      return { payload: flipped, note: 'Inverted Caps-Lock state' };
    }
    case 'DOUBLE_CHAR': {
      const idx = Math.min(payload.length - 1, Math.floor(payload.length / 2));
      return {
        payload: payload.slice(0, idx) + payload[idx] + payload.slice(idx),
        note: `Duplicated char '${payload[idx]}' at index ${idx}`,
      };
    }
    case 'DROP_GS':
      return {
        payload: payload.replace(/\x1d|<GS>/g, ''),
        note: 'Stripped GS (0x1D) separator characters',
      };
    case 'SLOW_BURST':
      return { payload, note: 'Slow burst (110ms inter-char timeout test)' };
    default:
      return { payload, note: 'Nominal transmission' };
  }
}

export function buildTransmittedPayload(
  rawPayload: string,
  symbology: Symbology,
  profile: ScannerProfile,
  errorMode: ErrorInjectionMode
): {
  aimId: string;
  prefix: string;
  body: string;
  suffix: string;
  fullStream: string;
  errorNote: string;
} {
  let body = rawPayload;

  // Convert human GS1 parenthetical string to machine stream when sending GS1
  if (symbology === 'GS1-128' || symbology === 'GS1-QR') {
    const parsed = parseGs1HumanOrRaw(body);
    if (/\(\d{2,4}\)/.test(body) && parsed.length > 0 && parsed[0].ai !== '?') {
      const elems: Gs1Element[] = parsed.map((p, idx) => ({ id: `${idx}`, ai: p.ai, value: p.value }));
      body = buildGs1String(elems, profile.gsRepresentation).machineRaw;
    }
    if (profile.gsRepresentation !== 'ASCII_1D') {
      const token =
        profile.gsRepresentation === 'BRACKET_GS'
          ? '<GS>'
          : profile.gsRepresentation === 'PIPE'
          ? '|'
          : profile.gsRepresentation === 'CARET_GS'
          ? '^]'
          : '{FNC1}';
      body = body.replace(/\x1d/g, token);
    }
  }

  if (profile.uppercaseForce) {
    body = body.toUpperCase();
  }

  body = applyKeyboardLayoutQuirk(body, profile.keyboardLayout);

  const injected = applyErrorInjection(body, errorMode);
  body = injected.payload;

  const aimId = profile.includeAimId ? SYMBOLOGY_META[symbology].aimId : '';
  const prefix = resolvePrefixTokens(profile.prefixPreset, profile.customPrefix, symbology);
  const effectivePrefix = profile.prefixPreset === 'AIM_ID' ? aimId : aimId + prefix;
  const suffix = resolveSuffixTokens(profile.suffixPreset, profile.customSuffix);

  return {
    aimId: SYMBOLOGY_META[symbology].aimId,
    prefix: effectivePrefix,
    body,
    suffix,
    fullStream: effectivePrefix + body + suffix,
    errorNote: injected.note,
  };
}

export function formatReadableControlChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code === 0x02) return '<STX>';
  if (code === 0x03) return '<ETX>';
  if (code === 0x09) return '<TAB>';
  if (code === 0x0a) return '<LF>';
  if (code === 0x0d) return '<CR>';
  if (code === 0x1d) return '<GS>';
  if (code < 0x20) return `<0x${code.toString(16).padStart(2, '0').toUpperCase()}>`;
  return ch;
}

export function toHexDump(stream: string): string {
  return Array.from(stream)
    .map((ch) => ch.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

export function formatDisplayStream(stream: string): string {
  return Array.from(stream).map(formatReadableControlChar).join('');
}

export function getJsBarcodeValue(symbology: Symbology, raw: string): string {
  if (symbology === 'GS1-128') {
    return raw.replace(/\x1d|<GS>/g, ' ');
  }
  const v = validateSymbology(symbology, raw);
  return v.normalized || raw;
}
