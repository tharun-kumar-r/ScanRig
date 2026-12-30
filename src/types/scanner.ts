export type Symbology =
  | 'CODE128'
  | 'GS1-128'
  | 'EAN13'
  | 'EAN8'
  | 'UPCA'
  | 'CODE39'
  | 'ITF14'
  | 'CODABAR'
  | 'QR'
  | 'GS1-QR';

export type TransportMode = 'HID_WEDGE' | 'BLUETOOTH_SPP' | 'SERIAL_RS232' | 'WEBSOCKET_BRIDGE' | 'WEBHOOK';

export type KeyboardLayout = 'US_QWERTY' | 'UK_QWERTY' | 'DE_QWERTZ' | 'FR_AZERTY';

export type BeepTone = 'ZEBRA' | 'HONEYWELL' | 'DATALOGIC' | 'SYMBOL' | 'MUTED';

export type SuffixPreset = 'ENTER' | 'TAB' | 'CRLF' | 'TAB_ENTER' | 'ETX' | 'NONE' | 'CUSTOM';

export type PrefixPreset = 'NONE' | 'STX' | 'F2' | 'F9' | 'AIM_ID' | 'CUSTOM';

export type ErrorInjectionMode =
  | 'NONE'
  | 'BAD_CHECK_DIGIT'
  | 'TRUNCATE_TAIL'
  | 'STRAY_PREFIX'
  | 'CASE_FLIP'
  | 'DOUBLE_CHAR'
  | 'DROP_GS'
  | 'SLOW_BURST';

export type PlatformTarget = 'WINDOWS' | 'MACOS' | 'LINUX';

export type AppView =
  | 'desktop'
  | 'simulator'
  | 'sandbox'
  | 'gs1'
  | 'batch'
  | 'bridge'
  | 'profiles';

export interface DesktopAppConfig {
  triggerHotkey: string;
  nextBatchHotkey: string;
  repeatLastHotkey: string;
  toggleMuteHotkey: string;
  startMinimizedToTray: boolean;
  launchAtBoot: boolean;
  focusDelayMs: number;
  enableLocalBridgePort: number;
  desktopBeep: boolean;
  autoAdvanceBatch: boolean;
  targetOs: PlatformTarget;
}

export type SimpleCodeKind = 'BARCODE' | 'QR';

export interface RegisteredCode {
  id: string;
  label: string;
  kind: SimpleCodeKind;
  symbology: Symbology;
  value: string;
  enabled: boolean;
}

export interface SimulationConfig {
  intervalMs: number;
  startCountdownSec: number;
  interCharDelayMs: number;
  suffix: 'ENTER' | 'TAB' | 'CRLF' | 'NONE';
  prefix: 'NONE' | 'STX';
  includeAimId: boolean;
  loop: boolean;
  beep: boolean;
  soundTone: BeepTone;
}

export interface TriggerLogEntry {
  id: string;
  time: string;
  level: 'INFO' | 'SCAN' | 'DONE' | 'WARN';
  message: string;
}

declare global {
  interface Window {
    scanrigDesktop?: {
      isDesktop: boolean;
      platform: string;
      injectScan: (opts: {
        text: string;
        delayMs: number;
        suffix: SimulationConfig['suffix'];
      }) => Promise<{ ok: boolean; error?: string }>;
      minimizeToTray: () => Promise<void>;
      quitApp?: () => Promise<void>;
      onToggleSimulation: (cb: () => void) => () => void;
      onShutdown?: (cb: () => void) => () => void;
    };
  }
}

export interface ScannerProfile {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  interfaceType: string;
  transport: TransportMode;
  interCharDelayMs: number;
  jitterMs: number;
  prefixPreset: PrefixPreset;
  customPrefix: string;
  suffixPreset: SuffixPreset;
  customSuffix: string;
  includeAimId: boolean;
  gsRepresentation: 'ASCII_1D' | 'BRACKET_GS' | 'PIPE' | 'FNC1_TOKEN' | 'CARET_GS';
  keyboardLayout: KeyboardLayout;
  beepTone: BeepTone;
  baudRate: 9600 | 19200 | 38400 | 57600 | 115200;
  dataBits: 7 | 8;
  parity: 'none' | 'even' | 'odd';
  stopBits: 1 | 2;
  uppercaseForce: boolean;
  notes: string;
  isBuiltIn?: boolean;
}

export interface ScanPreset {
  id: string;
  label: string;
  category: 'PO Receiving' | 'Inventory' | 'POS Retail' | 'GS1 Logistics' | 'Asset' | 'Invoice QR';
  symbology: Symbology;
  payload: string;
  description: string;
}

export interface KeystrokeEventRecord {
  index: number;
  charLabel: string;
  code: string;
  keyCode: number;
  hexByte: string;
  shiftKey: boolean;
  deltaMs: number;
  kind: 'prefix' | 'data' | 'control' | 'suffix';
}

export interface ScanHistoryEntry {
  id: string;
  timestamp: string;
  profileName: string;
  symbology: Symbology;
  rawPayload: string;
  transmittedPayload: string;
  aimId: string;
  target: string;
  durationMs: number;
  byteCount: number;
  errorMode: ErrorInjectionMode;
  status: 'GOOD_READ' | 'ERROR_INJECTED' | 'FAILED';
  checkDigitValid: boolean | null;
  statusNote: string;
}

export interface Gs1Element {
  id: string;
  ai: string;
  value: string;
}

export interface BatchItem {
  id: string;
  label: string;
  symbology: Symbology;
  payload: string;
  errorMode: ErrorInjectionMode;
  status: 'IDLE' | 'RUNNING' | 'SENT' | 'ERROR';
  lastRunMs?: number;
  lastError?: string;
}

export interface ErpGoodsReceiptLine {
  id: string;
  sku: string;
  description: string;
  gtin: string;
  expectedQty: number;
  receivedQty: number;
  lot: string;
  expiry: string;
  bin: string;
  serials: string[];
}

export interface ErpPosItem {
  sku: string;
  barcode: string;
  name: string;
  unitPrice: number;
  taxRate: number;
}

export interface ErpPosCartRow {
  item: ErpPosItem;
  qty: number;
  lastScannedAt: string;
}

export interface ErpTransferLog {
  id: string;
  timestamp: string;
  fromBin: string;
  toBin: string;
  itemCode: string;
  qty: number;
  lot: string;
}

export interface WebhookConfig {
  url: string;
  method: 'POST' | 'PUT';
  format: 'JSON' | 'XML' | 'FORM';
  authHeaderName: string;
  authHeaderValue: string;
  customHeaders: string;
}
