// Efectos de sonido sintetizados con WebAudio (sin archivos de audio).

export type Sfx = 'dice' | 'build' | 'city' | 'road' | 'coins' | 'clash' | 'robber' | 'turn' | 'victory' | 'horn' | 'paper' | 'error' | 'click';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
try { muted = localStorage.getItem('reinos.muted') === '1'; } catch { /* sin almacenamiento */ }

function audio(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem('reinos.muted', m ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

/** Nota con envolvente rápida. */
function tone(freq: number, at: number, dur: number, opts: { type?: OscillatorType; vol?: number; slide?: number } = {}) {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = opts.type ?? 'triangle';
  o.frequency.setValueAtTime(freq, c.currentTime + at);
  if (opts.slide) o.frequency.exponentialRampToValueAtTime(freq * opts.slide, c.currentTime + at + dur);
  const v = opts.vol ?? 0.5;
  g.gain.setValueAtTime(0.0001, c.currentTime + at);
  g.gain.exponentialRampToValueAtTime(v, c.currentTime + at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + at + dur);
  o.connect(g).connect(master!);
  o.start(c.currentTime + at);
  o.stop(c.currentTime + at + dur + 0.02);
}

/** Ráfaga de ruido filtrado (golpes, dados, roces). */
function noise(at: number, dur: number, opts: { freq?: number; q?: number; vol?: number; type?: BiquadFilterType } = {}) {
  const c = ctx!;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.value = opts.freq ?? 1200;
  f.Q.value = opts.q ?? 1;
  const g = c.createGain();
  g.gain.value = opts.vol ?? 0.6;
  src.connect(f).connect(g).connect(master!);
  src.start(c.currentTime + at);
}

export function play(kind: Sfx) {
  if (!audio()) return;
  switch (kind) {
    case 'dice':
      for (let i = 0; i < 5; i++) noise(i * 0.06 + Math.random() * 0.02, 0.05, { freq: 2200 + Math.random() * 1500, q: 4, vol: 0.5 });
      break;
    case 'build':
      noise(0, 0.08, { freq: 500, q: 2, vol: 0.9 });
      tone(180, 0, 0.12, { type: 'sine', vol: 0.4, slide: 0.6 });
      noise(0.12, 0.07, { freq: 650, q: 2, vol: 0.7 });
      break;
    case 'road':
      noise(0, 0.06, { freq: 700, q: 2, vol: 0.7 });
      break;
    case 'city':
      noise(0, 0.08, { freq: 500, q: 2, vol: 0.8 });
      [523, 659, 784].forEach((f, i) => tone(f, 0.08 + i * 0.09, 0.5, { vol: 0.25 }));
      break;
    case 'coins':
      for (let i = 0; i < 3; i++) tone(1800 + i * 260, i * 0.07, 0.18, { type: 'square', vol: 0.06 });
      break;
    case 'clash':
      noise(0, 0.25, { freq: 3000, q: 0.7, vol: 0.6, type: 'highpass' });
      tone(110, 0, 0.3, { type: 'sawtooth', vol: 0.18, slide: 0.5 });
      noise(0.14, 0.2, { freq: 2600, q: 0.7, vol: 0.4, type: 'highpass' });
      break;
    case 'robber':
      tone(196, 0, 0.35, { type: 'sawtooth', vol: 0.12, slide: 0.7 });
      tone(185, 0.18, 0.4, { type: 'sawtooth', vol: 0.1, slide: 0.7 });
      break;
    case 'turn':
      tone(659, 0, 0.25, { vol: 0.25 });
      tone(880, 0.12, 0.4, { vol: 0.25 });
      break;
    case 'victory':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.16, 0.5, { type: 'square', vol: 0.1 }));
      tone(1047, 0.64, 1.1, { type: 'triangle', vol: 0.3 });
      break;
    case 'horn':
      tone(147, 0, 0.9, { type: 'sawtooth', vol: 0.14 });
      tone(220, 0.05, 0.85, { type: 'sawtooth', vol: 0.08 });
      break;
    case 'paper':
      noise(0, 0.18, { freq: 4500, q: 0.6, vol: 0.35, type: 'highpass' });
      break;
    case 'error':
      tone(220, 0, 0.12, { type: 'square', vol: 0.06 });
      break;
    case 'click':
      tone(1200, 0, 0.04, { type: 'sine', vol: 0.12 });
      break;
  }
}
