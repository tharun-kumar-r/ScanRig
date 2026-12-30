import { BeepTone } from '../types/scanner';

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playBeep(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  wave: OscillatorType = 'square'
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.01);
}

export function playScannerBeep(tone: BeepTone, kind: 'good' | 'error' = 'good', volume = 0.08): void {
  if (tone === 'MUTED') return;
  const ctx = getCtx();
  if (!ctx) return;

  if (kind === 'error') {
    // Low double-buzz common across Zebra/Honeywell/Datalogic
    playBeep(ctx, 320, 0, 0.11, volume * 1.15, 'sawtooth');
    playBeep(ctx, 260, 0.14, 0.16, volume * 1.15, 'sawtooth');
    return;
  }

  switch (tone) {
    case 'ZEBRA':
      // Crisp high-pitch dual ascending chirp
      playBeep(ctx, 2650, 0, 0.055, volume, 'square');
      playBeep(ctx, 3150, 0.062, 0.065, volume * 0.9, 'square');
      break;
    case 'HONEYWELL':
      // Classic bright single tone with soft tail
      playBeep(ctx, 2400, 0, 0.085, volume, 'triangle');
      break;
    case 'DATALOGIC':
      // Warm industrial medium-high chirp
      playBeep(ctx, 2100, 0, 0.05, volume, 'sine');
      playBeep(ctx, 2800, 0.055, 0.05, volume, 'sine');
      break;
    case 'SYMBOL':
      // Short iconic retail beep
      playBeep(ctx, 3000, 0, 0.07, volume * 0.85, 'square');
      break;
  }
}

export function disposeScannerAudio(): void {
  if (!audioCtx) return;
  const ctx = audioCtx;
  audioCtx = null;
  if (ctx.state !== 'closed') {
    ctx.close().catch(() => undefined);
  }
}
