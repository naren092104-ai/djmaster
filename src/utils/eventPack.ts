import { SoundTrack } from '../types/sound';

const EVENT_SR = 32000;
const WAVEFORM_BARS = 40;

export interface EventPackPreset {
  id: string;
  name: string;
  category: SoundTrack['category'];
  subcategory: string;
  channel: SoundTrack['channel'];
  color: SoundTrack['color'];
  shortcutKey?: string;
  description: string;
  render: () => Float32Array;
}

function clamp(v: number, min = -1, max = 1): number {
  return Math.max(min, Math.min(max, v));
}

/** Deterministic fast PRNG so renders are crisp and reproducible */
function makeRng(seedStart: number) {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
}

function createBuf(seconds: number, sr = EVENT_SR): Float32Array {
  return new Float32Array(Math.floor(sr * seconds));
}

/** Resonant bandpass impulse that actually mimics cupped / flat / bright palm slaps */
function addSinglePalmClap(
  buf: Float32Array,
  startSec: number,
  centerHz: number,
  qFactor: number,
  amp: number,
  rng: () => number,
  sr = EVENT_SR
) {
  const start = Math.floor(startSec * sr);
  if (start < 0 || start >= buf.length) return;

  const durSec = 0.048 + rng() * 0.028;
  const len = Math.floor(durSec * sr);
  const w0 = (2 * Math.PI * centerHz) / sr;
  const sinW = Math.sin(w0);
  const cosW = Math.cos(w0);
  const alpha = sinW / (2 * qFactor);

  // Normalized peaking/bandpass biquad coefficients
  const b0 = alpha;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  // Real hands produce a sharp primary slap + tiny air pocket pop ~7ms later
  const microEcho = Math.floor((0.004 + rng() * 0.007) * sr);
  const microGain = 0.25 + rng() * 0.25;
  const decay = 48 + rng() * 34;

  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / sr;
    const raw = (rng() * 2 - 1) * (Math.exp(-t * decay) + (i >= microEcho ? microGain * Math.exp(-(t - microEcho / sr) * (decay * 1.15)) : 0));
    const y = (b0 * raw + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = raw;
    y2 = y1;
    y1 = y;
    buf[start + i] += y * amp;
  }
}

/** Lush multi-tap hall/auditorium reverb so 100 claps fuse into a real crowd */
function applyHallReverb(input: Float32Array, wet = 0.34, sr = EVENT_SR): Float32Array {
  const out = new Float32Array(input.length);
  const taps: Array<[number, number]> = [
    [0.019, 0.26],
    [0.031, 0.22],
    [0.047, 0.19],
    [0.068, 0.16],
    [0.097, 0.14],
    [0.139, 0.12],
    [0.188, 0.1],
    [0.245, 0.08],
    [0.315, 0.065],
    [0.41, 0.05],
  ];
  const tapSamples = taps.map(([sec, gain]) => [Math.floor(sec * sr), gain] as const);

  // Subtle one-pole lowpass feedback comb for natural auditorium air absorption
  let lp = 0;
  for (let i = 0; i < input.length; i++) {
    let rev = 0;
    for (let k = 0; k < tapSamples.length; k++) {
      const idx = i - tapSamples[k][0];
      if (idx >= 0) rev += input[idx] * tapSamples[k][1];
    }
    lp = lp * 0.62 + rev * 0.38;
    out[i] = input[i] * (1 - wet * 0.25) + lp * wet;
  }
  return out;
}

/** Soft vocal-formant cheer layer for standing ovations */
function addCrowdCheerSwell(
  buf: Float32Array,
  startSec: number,
  durSec: number,
  amp: number,
  rng: () => number,
  sr = EVENT_SR
) {
  const voices = 14;
  for (let v = 0; v < voices; v++) {
    const vStart = startSec + rng() * 1.1;
    const vDur = durSec * (0.45 + rng() * 0.48);
    const baseHz = 280 + rng() * 440; // mix of male/female crowd cheers
    const endHz = baseHz * (0.86 + rng() * 0.32);
    const sIdx = Math.floor(vStart * sr);
    const len = Math.floor(vDur * sr);
    let phase = 0;
    let lp = 0;
    const vAmp = (amp / voices) * (0.7 + rng() * 0.7);
    const formantHz = 900 + rng() * 1400;
    const w0 = (2 * Math.PI * formantHz) / sr;
    const alpha = Math.sin(w0) / (2 * 3.0);
    const b0 = alpha;
    const a0 = 1 + alpha;
    const a1 = -2 * Math.cos(w0);
    const a2 = 1 - alpha;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;

    for (let i = 0; i < len && sIdx + i < buf.length; i++) {
      const p = i / Math.max(1, len);
      const env = Math.sin(Math.PI * Math.pow(p, 0.85));
      const freq = baseHz + (endHz - baseHz) * p + Math.sin(p * 18) * 14;
      phase += (2 * Math.PI * freq) / sr;
      const voiced = Math.sin(phase) * 0.5 + Math.sin(phase * 2) * 0.25;
      const breath = (rng() * 2 - 1) * 0.48;
      lp = lp * 0.7 + breath * 0.3;
      const x = voiced + lp;
      const y = (b0 * (x - x2) - a1 * y1 - a2 * y2) / a0;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      buf[sIdx + i] += y * env * vAmp;
    }
  }
}

/** Synthesize ~100 realistic staggered audience members clapping in a hall */
export function renderCrowdApplause(
  seconds: number,
  options?: { people?: number; cheers?: boolean; seed?: number; sr?: number; quickBurst?: boolean }
): Float32Array {
  const sr = options?.sr ?? EVENT_SR;
  const people = options?.people ?? 100;
  const cheers = options?.cheers ?? false;
  const quickBurst = options?.quickBurst ?? false;
  const rng = makeRng(options?.seed ?? 9041);
  const dry = new Float32Array(Math.floor(sr * seconds));

  for (let p = 0; p < people; p++) {
    // Spread people starting organically within the opening fraction of a second
    const entryDelay = quickBurst ? rng() * 0.16 : rng() * 0.75;
    const stopEarly = quickBurst ? seconds - 0.15 - rng() * 0.4 : seconds - 0.35 - rng() * 1.4;
    const rate = 3.2 + rng() * 2.4; // claps per second per person
    const baseGap = 1 / rate;

    // Each person has a distinct palm tone (cupped low -> bright flat -> crispy fingertips)
    const tonePick = rng();
    const palmHz =
      tonePick < 0.3
        ? 680 + rng() * 480
        : tonePick < 0.72
          ? 1250 + rng() * 1250
          : 2600 + rng() * 1700;
    const q = 1.6 + rng() * 2.2;
    const distGain = (0.14 + Math.pow(rng(), 1.4) * 0.86) * (0.95 / Math.sqrt(people));

    let t = entryDelay;
    while (t < stopEarly) {
      // Smooth auditorium swell curve: rises strongly, holds, fades out naturally
      const norm = t / seconds;
      const env = quickBurst
        ? norm < 0.12
          ? norm / 0.12
          : Math.max(0, 1 - Math.pow((norm - 0.12) / 0.88, 1.35))
        : norm < 0.16
          ? Math.pow(norm / 0.16, 0.8)
          : norm < 0.72
            ? 1 - 0.08 * Math.sin(norm * Math.PI * 3)
            : Math.max(0, Math.pow(1 - (norm - 0.72) / 0.28, 1.4));

      const clapJitterHz = palmHz * (0.88 + rng() * 0.24);
      addSinglePalmClap(dry, t, clapJitterHz, q, distGain * env * (0.75 + rng() * 0.5), rng, sr);
      t += baseGap * (0.78 + rng() * 0.44);
    }
  }

  // Subtle low-mid crowd rumble bed underneath (realistic auditorium body)
  let rLp1 = 0;
  let rLp2 = 0;
  for (let i = 0; i < dry.length; i++) {
    const norm = i / dry.length;
    const env = quickBurst
      ? Math.max(0, 1 - norm) * Math.min(1, norm * 10)
      : Math.min(1, norm / 0.18) * (norm < 0.7 ? 1 : Math.max(0, (1 - norm) / 0.3));
    const white = rng() * 2 - 1;
    rLp1 = rLp1 * 0.92 + white * 0.08;
    rLp2 = rLp2 * 0.84 + rLp1 * 0.16;
    dry[i] += rLp2 * 0.12 * env;
  }

  if (cheers) {
    addCrowdCheerSwell(dry, 0.45, Math.max(1.8, seconds - 1.2), 0.78, rng, sr);
  }

  const wet = applyHallReverb(dry, cheers ? 0.38 : 0.34, sr);
  return normalizeAndSoftClip(wet, 0.92);
}

function normalizeAndSoftClip(buf: Float32Array, targetPeak = 0.9): Float32Array {
  let max = 0.0001;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > max) max = a;
  }
  const scale = targetPeak / max;
  const out = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const s = buf[i] * scale;
    // Gentle analog-like saturation so crowd peaks feel warm and loud
    out[i] = Math.tanh(s * 1.15) / Math.tanh(1.15);
  }
  return out;
}

function addTone(
  buf: Float32Array,
  startSec: number,
  durSec: number,
  freqStart: number,
  freqEnd: number,
  amp: number,
  wave: 'sine' | 'saw' | 'square' | 'triangle' = 'sine',
  attack = 0.015,
  release = 0.08,
  vibratoHz = 0,
  vibratoDepth = 0
) {
  const start = Math.floor(startSec * EVENT_SR);
  const len = Math.floor(durSec * EVENT_SR);
  let phase = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / EVENT_SR;
    const p = i / Math.max(1, len);
    const vib = vibratoHz > 0 ? Math.sin(2 * Math.PI * vibratoHz * t) * vibratoDepth : 0;
    const freq = freqStart + (freqEnd - freqStart) * p + vib;
    phase += (2 * Math.PI * freq) / EVENT_SR;

    let sample = 0;
    if (wave === 'sine') sample = Math.sin(phase);
    else if (wave === 'triangle') sample = (2 / Math.PI) * Math.asin(Math.sin(phase));
    else if (wave === 'square') sample = Math.sin(phase) >= 0 ? 0.78 : -0.78;
    else sample = 2 * ((phase / (2 * Math.PI)) % 1) - 1;

    let env = 1;
    if (t < attack) env = t / Math.max(0.001, attack);
    else if (t > durSec - release) env = Math.max(0, (durSec - t) / Math.max(0.001, release));
    buf[start + i] = clamp(buf[start + i] + sample * amp * env);
  }
}

/** Warm Nadaswaram-like expressive double-reed note */
function addNadaswaramNote(buf: Float32Array, startSec: number, durSec: number, freq: number, amp = 0.24) {
  addTone(buf, startSec, durSec, freq, freq, amp * 0.52, 'saw', 0.035, 0.09, 5.8, freq * 0.012);
  addTone(buf, startSec, durSec, freq * 2, freq * 2, amp * 0.22, 'triangle', 0.04, 0.1, 5.8, freq * 0.02);
  addTone(buf, startSec, durSec, freq, freq, amp * 0.36, 'square', 0.045, 0.09, 5.8, freq * 0.012);
}

function addWarmBrassChord(buf: Float32Array, startSec: number, durSec: number, freqs: number[], amp = 0.15) {
  for (const f of freqs) {
    addTone(buf, startSec, durSec, f, f * 0.998, amp, 'saw', 0.03, Math.min(0.35, durSec * 0.4));
    addTone(buf, startSec, durSec, f * 1.003, f * 1.001, amp * 0.65, 'triangle', 0.04, Math.min(0.35, durSec * 0.4));
    addTone(buf, startSec, durSec, f / 2, f / 2, amp * 0.48, 'sine', 0.03, Math.min(0.38, durSec * 0.42));
  }
}

function addKick(buf: Float32Array, startSec: number, amp = 0.72, dur = 0.22, pitch = 150) {
  const start = Math.floor(startSec * EVENT_SR);
  const len = Math.floor(dur * EVENT_SR);
  let phase = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / EVENT_SR;
    const freq = pitch * Math.exp(-t * 17) + 44;
    phase += (2 * Math.PI * freq) / EVENT_SR;
    buf[start + i] = clamp(buf[start + i] + Math.sin(phase) * Math.exp(-t * 11.5) * amp);
  }
}

function addThavilHit(buf: Float32Array, startSec: number, amp = 0.52, pitch = 240, rng?: () => number) {
  const r = rng ?? makeRng(Math.floor(startSec * 1000) + 17);
  addTone(buf, startSec, 0.11, pitch * 1.45, pitch * 0.78, amp * 0.72, 'triangle', 0.002, 0.06);
  const start = Math.floor(startSec * EVENT_SR);
  const len = Math.floor(0.065 * EVENT_SR);
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / EVENT_SR;
    buf[start + i] = clamp(buf[start + i] + (r() * 2 - 1) * Math.exp(-t * 38) * amp * 0.42);
  }
}

function addSnareHit(buf: Float32Array, startSec: number, amp = 0.45, rng?: () => number) {
  const r = rng ?? makeRng(Math.floor(startSec * 997) + 55);
  addTone(buf, startSec, 0.08, 220, 140, amp * 0.35, 'triangle', 0.001, 0.05);
  const start = Math.floor(startSec * EVENT_SR);
  const len = Math.floor(0.11 * EVENT_SR);
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / EVENT_SR;
    buf[start + i] = clamp(buf[start + i] + (r() * 2 - 1) * Math.exp(-t * 28) * amp * 0.7);
  }
}

function addCymbalCrash(buf: Float32Array, startSec: number, dur = 1.6, amp = 0.38, seed = 77) {
  const rng = makeRng(seed);
  const start = Math.floor(startSec * EVENT_SR);
  const len = Math.floor(dur * EVENT_SR);
  let prev = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / EVENT_SR;
    const white = rng() * 2 - 1;
    // Crude bright high-pass shimmer
    const hp = white - prev * 0.88;
    prev = white;
    buf[start + i] = clamp(buf[start + i] + hp * Math.exp(-t * 2.2) * amp);
  }
}

function addQuickApplauseTag(buf: Float32Array, startSec: number, durSec: number, amp = 0.55) {
  const tag = renderCrowdApplause(durSec, { people: 85, cheers: true, seed: 3031, quickBurst: true });
  const offset = Math.floor(startSec * EVENT_SR);
  for (let i = 0; i < tag.length && offset + i < buf.length; i++) {
    buf[offset + i] = clamp(buf[offset + i] + tag[i] * amp);
  }
}

export const EVENT_PACK_PRESETS: EventPackPreset[] = [
  {
    id: 'event-pack-crowd-clap-100',
    name: '100-People Crowd Clap',
    category: 'situation_bgm',
    subcategory: 'Celebration',
    channel: 'dialogue',
    color: 'emerald',
    shortcutKey: 'C',
    description: 'Realistic 100-member hall applause for appreciation & stage claps.',
    render: () => renderCrowdApplause(6.5, { people: 100, cheers: false, seed: 1001 }),
  },
  {
    id: 'event-pack-standing-ovation',
    name: 'Standing Ovation (Claps + Cheers)',
    category: 'situation_bgm',
    subcategory: 'Victory',
    channel: 'dialogue',
    color: 'amber',
    shortcutKey: 'V',
    description: 'Full crowd applause with cheering swell for big winners.',
    render: () => renderCrowdApplause(7.5, { people: 115, cheers: true, seed: 2026 }),
  },
  {
    id: 'event-pack-award-fanfare',
    name: 'Grand Award Fanfare',
    category: 'situation_bgm',
    subcategory: 'Victory',
    channel: 'bgm',
    color: 'amber',
    shortcutKey: 'A',
    description: 'Festive brass & nadaswaram fanfare with drum roll for prize announcements.',
    render: () => {
      const buf = createBuf(6.8);
      const rng = makeRng(4411);
      // Opening timpani/snare roll into regal fanfare
      for (let t = 0; t < 0.95; t += 0.068 - t * 0.02) {
        addSnareHit(buf, t, 0.22 + t * 0.35, rng);
      }
      addCymbalCrash(buf, 0.95, 2.2, 0.42, 412);
      addKick(buf, 0.95, 0.85, 0.35, 130);
      addWarmBrassChord(buf, 0.95, 1.15, [261.6, 329.6, 392.0, 523.3], 0.16);
      addNadaswaramNote(buf, 0.98, 0.36, 523.3, 0.24);
      addNadaswaramNote(buf, 1.36, 0.32, 659.3, 0.25);
      addNadaswaramNote(buf, 1.7, 0.42, 784.0, 0.26);

      addWarmBrassChord(buf, 2.15, 1.4, [293.7, 369.9, 440.0, 587.3], 0.15);
      addNadaswaramNote(buf, 2.18, 0.4, 784.0, 0.24);
      addNadaswaramNote(buf, 2.6, 0.4, 880.0, 0.25);
      addThavilHit(buf, 2.15, 0.55, 220, rng);
      addThavilHit(buf, 2.7, 0.52, 260, rng);

      addCymbalCrash(buf, 3.05, 2.6, 0.38, 909);
      addKick(buf, 3.05, 0.85, 0.42, 125);
      addWarmBrassChord(buf, 3.05, 2.8, [261.6, 329.6, 392.0, 523.3, 659.3], 0.14);
      addNadaswaramNote(buf, 3.08, 1.9, 1046.5, 0.2);
      addQuickApplauseTag(buf, 3.2, 3.5, 0.48);

      return normalizeAndSoftClip(applyHallReverb(buf, 0.24), 0.9);
    },
  },
  {
    id: 'event-pack-appreciation-rise',
    name: 'Appreciation Tribute BGM',
    category: 'situation_bgm',
    subcategory: 'Celebration',
    channel: 'bgm',
    color: 'teal',
    description: 'Warm uplifting Tamil-style strings & gentle thavil pulse for honoring guests.',
    render: () => {
      const buf = createBuf(7.2);
      const rng = makeRng(5123);
      const chords: number[][] = [
        [220.0, 277.2, 329.6, 440.0], // A major warm
        [246.9, 311.1, 370.0, 493.9], // B major uplift
        [293.7, 369.9, 440.0, 587.3], // D major bright
        [220.0, 277.2, 329.6, 440.0], // resolve A major
      ];
      chords.forEach((ch, idx) => {
        const s = idx * 1.75;
        ch.forEach((f) => {
          addTone(buf, s, 1.95, f, f, 0.085, 'triangle', 0.25, 0.45, 4.5, f * 0.005);
          addTone(buf, s, 1.95, f * 2, f * 2, 0.032, 'sine', 0.3, 0.5);
        });
        addThavilHit(buf, s, 0.28, 195, rng);
        addThavilHit(buf, s + 0.88, 0.24, 245, rng);
        addKick(buf, s, 0.36, 0.26, 120);
      });
      // Expressive melody line over appreciation chords
      const melody: Array<[number, number, number]> = [
        [0.15, 0.65, 554.4],
        [0.85, 0.75, 659.3],
        [1.9, 0.75, 740.0],
        [2.7, 0.75, 659.3],
        [3.65, 0.7, 880.0],
        [4.4, 0.75, 740.0],
        [5.35, 1.5, 659.3],
      ];
      for (const [s, d, hz] of melody) {
        addTone(buf, s, d, hz, hz, 0.14, 'sine', 0.07, 0.2, 5.2, hz * 0.008);
        addTone(buf, s, d, hz, hz, 0.055, 'saw', 0.09, 0.22, 5.2, hz * 0.008);
      }
      return normalizeAndSoftClip(applyHallReverb(buf, 0.3), 0.88);
    },
  },
  {
    id: 'event-pack-nadaswaram-celebration',
    name: 'Festive Nadaswaram & Thavil',
    category: 'situation_bgm',
    subcategory: 'Celebration',
    channel: 'bgm',
    color: 'coral',
    description: 'Traditional South-Indian celebration melody for weddings & award moments.',
    render: () => {
      const buf = createBuf(6.6);
      const rng = makeRng(7878);
      // Festive Carnatic-inspired bright pentatonic/Kalyani phrase
      const notes: Array<[number, number, number]> = [
        [0.05, 0.35, 523.3],
        [0.42, 0.35, 587.3],
        [0.79, 0.55, 659.3],
        [1.38, 0.35, 784.0],
        [1.75, 0.35, 659.3],
        [2.12, 0.65, 587.3],
        [2.82, 0.32, 659.3],
        [3.16, 0.32, 784.0],
        [3.5, 0.4, 880.0],
        [3.92, 0.4, 987.8],
        [4.34, 1.35, 1046.5],
      ];
      for (const [s, d, hz] of notes) {
        addNadaswaramNote(buf, s, d, hz, 0.22);
      }
      // Subtle drone (Shruti Sa + Pa)
      addTone(buf, 0, 6.4, 261.6, 261.6, 0.09, 'triangle', 0.2, 0.6);
      addTone(buf, 0, 6.4, 392.0, 392.0, 0.06, 'sine', 0.2, 0.6);

      // Lively thavil rhythm
      for (let b = 0; b < 6.0; b += 0.68) {
        addKick(buf, b, 0.52, 0.2, 138);
        addThavilHit(buf, b + 0.17, 0.44, 280, rng);
        addThavilHit(buf, b + 0.34, 0.5, 220, rng);
        addThavilHit(buf, b + 0.51, 0.42, 310, rng);
      }
      addCymbalCrash(buf, 4.34, 1.9, 0.3, 606);
      return normalizeAndSoftClip(applyHallReverb(buf, 0.24), 0.9);
    },
  },
  {
    id: 'event-pack-mass-kuthu-walk',
    name: 'Mass Award Walk (Kuthu Beat)',
    category: 'mass_bgm',
    subcategory: 'Hero Entry BGMs',
    channel: 'bgm',
    color: 'crimson',
    shortcutKey: 'K',
    description: 'High-energy Tamil 6/8 parai & brass entry beat for winners walking on stage.',
    render: () => {
      const buf = createBuf(6.8);
      const rng = makeRng(3311);
      const step = 0.17;
      for (let bar = 0; bar < 6; bar++) {
        const s = bar * step * 6;
        addKick(buf, s, 0.9, 0.21, 165);
        addThavilHit(buf, s + step, 0.62, 340, rng);
        addThavilHit(buf, s + step * 2, 0.72, 265, rng);
        addKick(buf, s + step * 3, 0.85, 0.19, 152);
        addSinglePalmClap(buf, s + step * 3, 1900, 1.8, 0.8, rng);
        addThavilHit(buf, s + step * 4, 0.68, 360, rng);
        addThavilHit(buf, s + step * 5, 0.78, 250, rng);

        if (bar % 2 === 0) {
          addWarmBrassChord(buf, s, step * 2.5, [196.0, 293.7, 392.0], 0.14);
        } else {
          addWarmBrassChord(buf, s + step * 3, step * 2.4, [233.1, 349.2, 466.2], 0.14);
        }
      }
      addCymbalCrash(buf, 0, 1.4, 0.35, 111);
      addCymbalCrash(buf, 6.1, 0.7, 0.38, 112);
      return normalizeAndSoftClip(applyHallReverb(buf, 0.16), 0.92);
    },
  },
  {
    id: 'event-pack-drumroll-reveal',
    name: 'Winner Drum Roll + Reveal',
    category: 'situation_bgm',
    subcategory: 'Suspense',
    channel: 'dialogue',
    color: 'violet',
    shortcutKey: 'D',
    description: 'Building snare roll that bursts into a cymbal crash and crowd pop.',
    render: () => {
      const buf = createBuf(5.0);
      const rng = makeRng(8242);
      let t = 0;
      while (t < 3.1) {
        const progress = t / 3.1;
        addSnareHit(buf, t, 0.18 + progress * 0.56, rng);
        t += 0.088 - progress * 0.044;
      }
      addCymbalCrash(buf, 3.1, 1.85, 0.5, 824);
      addKick(buf, 3.1, 0.85, 0.32, 130);
      addWarmBrassChord(buf, 3.1, 1.4, [261.6, 329.6, 392.0, 523.3], 0.14);
      addQuickApplauseTag(buf, 3.15, 1.8, 0.6);
      return normalizeAndSoftClip(applyHallReverb(buf, 0.22), 0.9);
    },
  },
  {
    id: 'event-pack-game-countdown',
    name: 'Game Show Tension Countdown',
    category: 'situation_bgm',
    subcategory: 'Tension',
    channel: 'bgm',
    color: 'violet',
    shortcutKey: 'T',
    description: 'Ticking clock + rising heartbeat bass for rapid-fire games & quizzes.',
    render: () => {
      const buf = createBuf(6.4);
      for (let i = 0; i < 12; i++) {
        const t = i * 0.5;
        const speedUp = i >= 8 ? 1 : 0;
        addTone(buf, t, 0.06, i % 2 === 0 ? 1150 : 920, 740, 0.28, 'triangle', 0.002, 0.04);
        if (speedUp) {
          addTone(buf, t + 0.25, 0.06, 1280, 880, 0.24, 'triangle', 0.002, 0.04);
        }
        addKick(buf, t, 0.42 + i * 0.028, 0.18, 95 + i * 3);
      }
      // Rising suspense shimmer
      addTone(buf, 0, 5.9, 130, 390, 0.11, 'saw', 0.4, 0.1);
      // Time-up buzzer chime
      addTone(buf, 5.95, 0.4, 440, 220, 0.35, 'square', 0.01, 0.15);
      addTone(buf, 5.95, 0.4, 311, 155, 0.28, 'saw', 0.01, 0.15);
      return normalizeAndSoftClip(applyHallReverb(buf, 0.14), 0.88);
    },
  },
  {
    id: 'event-pack-funny-boing-whistle',
    name: 'Funny Game Boing & Whistle',
    category: 'situation_bgm',
    subcategory: 'Comedy',
    channel: 'dialogue',
    color: 'coral',
    shortcutKey: 'F',
    description: 'Playful spring boing + slide whistle + giggle run for funny game moments.',
    render: () => {
      const buf = createBuf(3.2);
      // Bouncy spring boing
      for (let i = 0; i < 6; i++) {
        addTone(buf, i * 0.11, 0.14, 180 + (i % 2) * 140, 420 - (i % 2) * 120, 0.28, 'sine', 0.005, 0.05, 14, 48);
      }
      // Slide whistle up-down
      addTone(buf, 0.65, 0.55, 780, 2150, 0.26, 'sine', 0.02, 0.08);
      addTone(buf, 1.25, 0.6, 2150, 620, 0.26, 'sine', 0.02, 0.12);
      // Cheeky comedy marimba run
      const pops = [523, 659, 587, 784, 659, 987, 1046];
      pops.forEach((hz, idx) => {
        addTone(buf, 1.95 + idx * 0.11, 0.12, hz, hz * 1.02, 0.26, 'triangle', 0.004, 0.08);
      });
      return normalizeAndSoftClip(applyHallReverb(buf, 0.14), 0.88);
    },
  },
  {
    id: 'event-pack-comedy-fail-wah',
    name: 'Comedy Fail Wah-Wah',
    category: 'situation_bgm',
    subcategory: 'Failure',
    channel: 'dialogue',
    color: 'rose',
    shortcutKey: 'W',
    description: 'Classic sad trombone wah-wah-wah-wahhh for hilarious misses.',
    render: () => {
      const buf = createBuf(3.4);
      const steps: Array<[number, number, number, number]> = [
        [0.05, 0.42, 293.7, 286.0],
        [0.52, 0.42, 277.2, 269.5],
        [0.99, 0.42, 261.6, 254.0],
        [1.46, 1.55, 246.9, 224.0],
      ];
      steps.forEach(([s, d, f1, f2], idx) => {
        addTone(buf, s, d, f1, f2, 0.34, 'saw', 0.03, 0.12, idx === 3 ? 6.5 : 0, idx === 3 ? 8 : 0);
        addTone(buf, s, d, f1 / 2, f2 / 2, 0.24, 'triangle', 0.03, 0.14);
      });
      return normalizeAndSoftClip(applyHallReverb(buf, 0.18), 0.88);
    },
  },
  {
    id: 'event-pack-quiz-wrong-buzzer',
    name: 'Wrong Answer Buzzer',
    category: 'situation_bgm',
    subcategory: 'Failure',
    channel: 'dialogue',
    color: 'crimson',
    shortcutKey: 'X',
    description: 'Punchy game-show wrong answer buzzer.',
    render: () => {
      const buf = createBuf(1.6);
      [0, 0.32].forEach((offset, i) => {
        const d = i === 1 ? 0.85 : 0.26;
        addTone(buf, offset, d, 148, 138, 0.35, 'saw', 0.008, 0.08);
        addTone(buf, offset, d, 220, 206, 0.3, 'square', 0.008, 0.08);
      });
      return normalizeAndSoftClip(buf, 0.86);
    },
  },
  {
    id: 'event-pack-quiz-correct-ding',
    name: 'Correct Answer Ding + Clap',
    category: 'situation_bgm',
    subcategory: 'Victory',
    channel: 'dialogue',
    color: 'emerald',
    shortcutKey: 'G',
    description: 'Bright winning chime chord followed by a quick crowd applause burst.',
    render: () => {
      const buf = createBuf(2.8);
      const notes = [523.3, 659.3, 784.0, 1046.5];
      notes.forEach((hz, i) => {
        addTone(buf, i * 0.075, 0.95, hz, hz, 0.22, 'sine', 0.006, 0.45);
        addTone(buf, i * 0.075, 0.65, hz * 2, hz * 2, 0.08, 'triangle', 0.006, 0.35);
      });
      addQuickApplauseTag(buf, 0.25, 2.5, 0.62);
      return normalizeAndSoftClip(applyHallReverb(buf, 0.2), 0.9);
    },
  },
];

function computeWaveform(samples: Float32Array, bars = WAVEFORM_BARS): number[] {
  const blockSize = Math.max(1, Math.floor(samples.length / bars));
  const out: number[] = [];
  let maxPeak = 0.0001;
  for (let i = 0; i < bars; i++) {
    let sum = 0;
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > sum) sum = v;
    }
    out.push(sum);
    if (sum > maxPeak) maxPeak = sum;
  }
  return out.map((v) => Math.max(0.08, Math.min(1, v / maxPeak)));
}

function encodeFloatToWav(samples: Float32Array, sr = EVENT_SR): Blob {
  const numChannels = 1;
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = clamp(samples[i]);
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function buildEventPackAudio(preset: EventPackPreset): {
  blob: Blob;
  duration: number;
  waveform: number[];
} {
  const samples = preset.render();
  const blob = encodeFloatToWav(samples, EVENT_SR);
  const duration = Number((samples.length / EVENT_SR).toFixed(2));
  const waveform = computeWaveform(samples, WAVEFORM_BARS);
  return { blob, duration, waveform };
}
