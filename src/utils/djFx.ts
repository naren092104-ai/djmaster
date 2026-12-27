import { renderCrowdApplause } from './eventPack';

export type DjFxId =
  | 'airhorn'
  | 'scratch'
  | 'bass_drop'
  | 'siren'
  | 'clap'
  | 'rimshot'
  | 'laser'
  | 'whistle'
  | 'echo_hit'
  | 'reverb_hit';

export interface DjFxDef {
  id: DjFxId;
  labelTa: string;
  accentClass: string;
}

export const DJ_FX_LIST: DjFxDef[] = [
  { id: 'echo_hit', labelTa: 'Echo', accentClass: 'border-cyan-500/35 bg-cyan-500/12 text-cyan-200 hover:bg-cyan-500/24' },
  { id: 'reverb_hit', labelTa: 'Reverb', accentClass: 'border-indigo-400/35 bg-indigo-500/12 text-indigo-200 hover:bg-indigo-500/24' },
  { id: 'scratch', labelTa: 'Scratch', accentClass: 'border-pink-400/35 bg-pink-500/12 text-pink-200 hover:bg-pink-500/24' },
  { id: 'airhorn', labelTa: 'Airhorn', accentClass: 'border-amber-400/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/24' },
  { id: 'bass_drop', labelTa: 'Bass Drop', accentClass: 'border-red-400/35 bg-red-500/12 text-red-200 hover:bg-red-500/24' },
  { id: 'siren', labelTa: 'Siren', accentClass: 'border-violet-400/35 bg-violet-500/12 text-violet-200 hover:bg-violet-500/24' },
  { id: 'clap', labelTa: 'Crowd Clap', accentClass: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/24' },
  { id: 'whistle', labelTa: 'Whistle', accentClass: 'border-sky-400/35 bg-sky-500/12 text-sky-200 hover:bg-sky-500/24' },
  { id: 'rimshot', labelTa: 'Rimshot', accentClass: 'border-orange-400/35 bg-orange-500/12 text-orange-200 hover:bg-orange-500/24' },
  { id: 'laser', labelTa: 'Laser', accentClass: 'border-teal-400/35 bg-teal-500/12 text-teal-200 hover:bg-teal-500/24' },
];

let sharedCtx: AudioContext | null = null;

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  return sharedCtx;
}

export async function resumeSharedAudioContext(): Promise<AudioContext | null> {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  if (ctx.state !== 'running') {
    try {
      await ctx.resume();
    } catch {
      // Autoplay may still be blocked until the browser receives a real gesture.
    }
  }
  return ctx;
}

function makeNoiseBuffer(ctx: AudioContext, dur: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

let cachedCrowdClapSamples: Float32Array | null = null;
const CROWD_CLAP_SR = 32000;

function getCrowdClapBuffer(ctx: AudioContext): AudioBuffer {
  if (!cachedCrowdClapSamples) {
    cachedCrowdClapSamples = renderCrowdApplause(4.2, {
      people: 100,
      cheers: true,
      seed: 4242,
      sr: CROWD_CLAP_SR,
    });
  }
  const buf = ctx.createBuffer(1, cachedCrowdClapSamples.length, CROWD_CLAP_SR);
  buf.getChannelData(0).set(cachedCrowdClapSamples);
  return buf;
}

export function triggerDjFx(
  id: DjFxId,
  volume: number,
  targetCtx?: AudioContext,
  destination?: AudioNode
): void {
  if (volume <= 0.01) return;
  const ctx = targetCtx ?? getSharedAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.min(1, Math.max(0, volume)), now);
  master.connect(destination ?? ctx.destination);

  if (id === 'airhorn') {
    [0, 0.22, 0.44].forEach((offset, i) => {
      const dur = i === 2 ? 0.72 : 0.17;
      [370, 466.2, 554.4].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + offset);
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(0.22, now + offset + 0.015);
        g.gain.setValueAtTime(0.2, now + offset + dur - 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
        osc.connect(g);
        g.connect(master);
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.02);
      });
    });
    return;
  }

  if (id === 'scratch') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.24);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.38);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.42);

    const noise = ctx.createBufferSource();
    noise.buffer = makeNoiseBuffer(ctx, 0.36);
    const ng = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, now);
    filter.frequency.exponentialRampToValueAtTime(600, now + 0.34);
    ng.gain.setValueAtTime(0.26, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(master);
    noise.start(now);
    return;
  }

  if (id === 'bass_drop') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.95);
    g.gain.setValueAtTime(0.75, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 1.18);

    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(88, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.7);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    sg.gain.setValueAtTime(0.28, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    sub.connect(lp);
    lp.connect(sg);
    sg.connect(master);
    sub.start(now);
    sub.stop(now + 0.78);
    return;
  }

  if (id === 'siren') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.linearRampToValueAtTime(980, now + 0.32);
    osc.frequency.linearRampToValueAtTime(440, now + 0.64);
    osc.frequency.linearRampToValueAtTime(1040, now + 0.96);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    osc.connect(lp);
    lp.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 1.12);
    return;
  }

  if (id === 'clap') {
    const src = ctx.createBufferSource();
    src.buffer = getCrowdClapBuffer(ctx);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.95, now);
    src.connect(g);
    g.connect(master);
    src.start(now);
    return;
  }

  if (id === 'rimshot') {
    const k = ctx.createOscillator();
    const kg = ctx.createGain();
    k.frequency.setValueAtTime(150, now);
    k.frequency.exponentialRampToValueAtTime(48, now + 0.15);
    kg.gain.setValueAtTime(0.65, now);
    kg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    k.connect(kg);
    kg.connect(master);
    k.start(now);
    k.stop(now + 0.18);

    const n = ctx.createBufferSource();
    n.buffer = makeNoiseBuffer(ctx, 0.12);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.5, now + 0.17);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
    n.connect(ng);
    ng.connect(master);
    n.start(now + 0.17);

    const cym = ctx.createBufferSource();
    cym.buffer = makeNoiseBuffer(ctx, 0.65);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4200, now + 0.34);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.32, now + 0.34);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    cym.connect(hp);
    hp.connect(cg);
    cg.connect(master);
    cym.start(now + 0.34);
    return;
  }

  if (id === 'laser') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1750, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.28);
    g.gain.setValueAtTime(0.34, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.32);
    return;
  }

  if (id === 'whistle') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.exponentialRampToValueAtTime(2200, now + 0.18);
    osc.frequency.linearRampToValueAtTime(1980, now + 0.34);
    osc.frequency.exponentialRampToValueAtTime(2480, now + 0.56);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.64);
    return;
  }

  if (id === 'echo_hit') {
    // Classic DJ dub echo pulse
    const delay = ctx.createDelay(1.0);
    delay.delayTime.setValueAtTime(0.24, now);
    const fb = ctx.createGain();
    fb.gain.setValueAtTime(0.56, now);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800, now);
    delay.connect(lp);
    lp.connect(fb);
    fb.connect(delay);
    lp.connect(master);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.14);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(master);
    g.connect(delay);
    osc.start(now);
    osc.stop(now + 0.18);
    return;
  }

  if (id === 'reverb_hit') {
    // Spacious club reverb boom wash
    const n = ctx.createBufferSource();
    n.buffer = makeNoiseBuffer(ctx, 1.8);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(320, now + 1.6);
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
    n.connect(bp);
    bp.connect(g);
    g.connect(master);
    n.start(now);
    n.stop(now + 1.8);
  }
}
