import { SoundTrack } from '../types/sound';

const SAMPLE_RATE = 22050;
const WAVEFORM_BARS = 40;

export interface SamplePreset {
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

function createBuffer(seconds: number): Float32Array {
  return new Float32Array(Math.floor(SAMPLE_RATE * seconds));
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
  release = 0.06
) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let phase = 0;

  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const progress = i / Math.max(1, len);
    const freq = freqStart + (freqEnd - freqStart) * progress;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;

    let sample = 0;
    if (wave === 'sine') sample = Math.sin(phase);
    else if (wave === 'triangle') sample = (2 / Math.PI) * Math.asin(Math.sin(phase));
    else if (wave === 'square') sample = Math.sin(phase) >= 0 ? 1 : -1;
    else sample = 2 * ((phase / (2 * Math.PI)) % 1) - 1;

    let env = 1;
    if (t < attack) env = t / Math.max(0.001, attack);
    else if (t > durSec - release) env = Math.max(0, (durSec - t) / Math.max(0.001, release));

    buf[start + i] = clamp(buf[start + i] + sample * amp * env);
  }
}

function addKick(buf: Float32Array, startSec: number, amp = 0.72, dur = 0.24, pitch = 145) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(dur * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const freq = pitch * Math.exp(-t * 18) + 42;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * 12);
    buf[start + i] = clamp(buf[start + i] + Math.sin(phase) * env * amp);
  }
}

/** Sharp percussive parai/dappankuthu rim tap */
function addParaiTap(buf: Float32Array, startSec: number, amp = 0.55, pitch = 290) {
  addTone(buf, startSec, 0.085, pitch * 1.4, pitch * 0.7, amp * 0.7, 'triangle', 0.002, 0.05);
  addNoiseHit(buf, startSec, 0.055, amp * 0.45, 38);
}

/** Layered hand-clap cluster */
function addClap(buf: Float32Array, startSec: number, amp = 0.45) {
  addNoiseHit(buf, startSec, 0.04, amp * 0.65, 42);
  addNoiseHit(buf, startSec + 0.012, 0.045, amp * 0.7, 36);
  addNoiseHit(buf, startSec + 0.024, 0.12, amp * 0.85, 22);
}

function addNoiseHit(buf: Float32Array, startSec: number, durSec: number, amp = 0.35, decay = 22) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let seed = (start + 1337) >>> 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const n = (seed / 0xffffffff) * 2 - 1;
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * decay);
    buf[start + i] = clamp(buf[start + i] + n * env * amp);
  }
}

function addBrassChord(buf: Float32Array, startSec: number, durSec: number, freqs: number[], amp = 0.22) {
  freqs.forEach((f) => {
    addTone(buf, startSec, durSec, f, f * 0.996, amp, 'saw', 0.02, Math.min(0.28, durSec * 0.4));
    addTone(buf, startSec, durSec, f / 2, f / 2, amp * 0.55, 'square', 0.02, Math.min(0.28, durSec * 0.4));
  });
}

function addDappankuthuBar(buf: Float32Array, startSec: number, step = 0.165, amp = 0.72) {
  // Classic 6/8 energetic folk groove
  addKick(buf, startSec, amp * 0.95, 0.2, 160);
  addParaiTap(buf, startSec + step, amp * 0.65, 340);
  addParaiTap(buf, startSec + step * 2, amp * 0.78, 270);
  addKick(buf, startSec + step * 3, amp * 0.85, 0.18, 150);
  addClap(buf, startSec + step * 3, amp * 0.52);
  addParaiTap(buf, startSec + step * 4, amp * 0.7, 360);
  addParaiTap(buf, startSec + step * 5, amp * 0.82, 255);
}

function normalizeBuffer(buf: Float32Array, peakTarget = 0.88): Float32Array {
  let max = 0.0001;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > max) max = a;
  }
  const gain = peakTarget / max;
  for (let i = 0; i < buf.length; i++) {
    buf[i] = clamp(buf[i] * gain);
  }
  return buf;
}

export function computeWaveformFromSamples(samples: Float32Array, bars = WAVEFORM_BARS): number[] {
  const blockSize = Math.max(1, Math.floor(samples.length / bars));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    let sumSq = 0;
    let count = 0;
    for (let j = 0; j < blockSize && start + j < samples.length; j += 2) {
      const s = samples[start + j];
      sumSq += s * s;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    peaks.push(rms);
    if (rms > maxPeak) maxPeak = rms;
  }

  return peaks.map((p) => Number(Math.max(0.12, Math.min(1, p / maxPeak)).toFixed(3)));
}

export function encodeWavBlob(samples: Float32Array, sampleRate = SAMPLE_RATE): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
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

export const SAMPLE_PRESETS: SamplePreset[] = [
  // =========================================================
  // MASS BGM (Original synthesized Tamil-style demo beats)
  // =========================================================

  // Hero Entry BGMs
  {
    id: 'sample_hero_entry',
    name: 'Hero Entry Brass Build (Sample)',
    category: 'mass_bgm',
    subcategory: 'Hero Entry BGMs',
    channel: 'bgm',
    color: 'amber',
    shortcutKey: '1',
    description: 'Synthesized riser and brass drop. Edit → Replace File to swap in your own MP3.',
    render: () => {
      const b = createBuffer(4.4);
      addTone(b, 0.0, 1.3, 65, 220, 0.35, 'saw', 0.3, 0.1);
      addKick(b, 1.4, 0.9, 0.3);
      addNoiseHit(b, 1.4, 0.28, 0.4, 14);
      [1.4, 1.9, 2.4, 2.9, 3.4].forEach((t, idx) => {
        addKick(b, t, 0.78, 0.22);
        addTone(b, t, 0.36, idx % 2 === 0 ? 110 : 130.8, idx % 2 === 0 ? 110 : 130.8, 0.34, 'saw', 0.015, 0.12);
        addTone(b, t, 0.36, idx % 2 === 0 ? 220 : 261.6, idx % 2 === 0 ? 220 : 261.6, 0.2, 'square', 0.02, 0.12);
        addNoiseHit(b, t + 0.25, 0.08, 0.22, 32);
      });
      addBrassChord(b, 3.4, 0.95, [110, 165, 220], 0.3);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_hero_parai_march',
    name: 'Parai Mass March (Sample)',
    category: 'mass_bgm',
    subcategory: 'Hero Entry BGMs',
    channel: 'bgm',
    color: 'amber',
    description: 'Energetic folk drum march for stage walks and big entries.',
    render: () => {
      const b = createBuffer(4.0);
      for (let i = 0; i < 4; i++) {
        addDappankuthuBar(b, i * 0.99, 0.165, 0.85);
      }
      addBrassChord(b, 0.0, 0.45, [146.8, 220, 293.7], 0.22);
      addBrassChord(b, 1.98, 0.45, [174.6, 220, 261.6], 0.22);
      addBrassChord(b, 2.97, 0.85, [146.8, 220, 293.7], 0.25);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_hero_slowmo_rise',
    name: 'Slow-Mo Walk Build (Sample)',
    category: 'mass_bgm',
    subcategory: 'Hero Entry BGMs',
    channel: 'bgm',
    color: 'amber',
    description: 'Deep dramatic sub-rise ending with a crisp impact boom.',
    render: () => {
      const b = createBuffer(4.2);
      addTone(b, 0.0, 2.4, 55, 196, 0.38, 'saw', 0.4, 0.05);
      [0.0, 0.8, 1.4, 1.9, 2.25].forEach((t) => addKick(b, t, 0.72, 0.28, 130));
      addKick(b, 2.55, 1.0, 0.5, 180);
      addNoiseHit(b, 2.55, 0.42, 0.5, 10);
      addBrassChord(b, 2.55, 1.5, [110, 164.8, 220, 329.6], 0.24);
      return normalizeBuffer(b);
    },
  },

  // Vijay BGMs
  {
    id: 'sample_vijay_beat',
    name: 'Kuthu Clap Groove (Sample)',
    category: 'mass_bgm',
    subcategory: 'Vijay BGMs',
    channel: 'bgm',
    color: 'amber',
    shortcutKey: '2',
    description: 'Upbeat percussion groove placeholder for Vijay mass tracks.',
    render: () => {
      const b = createBuffer(3.6);
      const step = 0.22;
      const pattern = [146.8, 0, 174.6, 146.8, 196.0, 0, 174.6, 146.8, 220.0, 0, 196.0, 174.6, 146.8, 0, 130.8, 146.8];
      pattern.forEach((f, i) => {
        const t = i * step;
        if (i % 2 === 0) addKick(b, t, 0.72, 0.18);
        if (i % 4 === 2) addClap(b, t, 0.5);
        else addNoiseHit(b, t + 0.1, 0.04, 0.14, 48);
        if (f > 0) addTone(b, t, 0.16, f, f * 0.99, 0.34, 'square', 0.01, 0.06);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_vijay_whistle_kuthu',
    name: 'Whistle Dappankuthu (Sample)',
    category: 'mass_bgm',
    subcategory: 'Vijay BGMs',
    channel: 'bgm',
    color: 'amber',
    description: 'Energetic folk whistle melody over a 6/8 festival beat.',
    render: () => {
      const b = createBuffer(3.96);
      for (let i = 0; i < 4; i++) addDappankuthuBar(b, i * 0.99, 0.165, 0.8);
      const whistle = [
        [0.0, 0.24, 987.8, 1046.5],
        [0.33, 0.22, 1174.7, 1174.7],
        [0.66, 0.28, 987.8, 880],
        [0.99, 0.32, 784, 987.8],
        [1.48, 0.24, 1174.7, 1318.5],
        [1.98, 0.45, 1174.7, 1046.5],
        [2.64, 0.25, 987.8, 1174.7],
        [2.97, 0.65, 1318.5, 1318.5],
      ];
      whistle.forEach(([t, d, f1, f2]) => addTone(b, t, d, f1, f2, 0.28, 'sine', 0.02, 0.08));
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_vijay_stage_horn',
    name: 'Festival Brass Drop (Sample)',
    category: 'mass_bgm',
    subcategory: 'Vijay BGMs',
    channel: 'bgm',
    color: 'amber',
    description: 'Bouncy celebration horn hook with snappy crowd claps.',
    render: () => {
      const b = createBuffer(3.4);
      [0.0, 0.45, 0.9, 1.35, 1.8, 2.25, 2.7].forEach((t, idx) => {
        addKick(b, t, 0.78, 0.2);
        addClap(b, t + 0.225, 0.48);
        const root = [261.6, 293.7, 329.6, 293.7, 261.6, 392.0, 329.6][idx];
        addBrassChord(b, t, 0.28, [root, root * 1.25], 0.2);
      });
      return normalizeBuffer(b);
    },
  },

  // Ajith BGMs
  {
    id: 'sample_ajith_stomp',
    name: 'Heavy Bass Stomp (Sample)',
    category: 'mass_bgm',
    subcategory: 'Ajith BGMs',
    channel: 'bgm',
    color: 'cobalt',
    shortcutKey: '3',
    description: 'Slow heavy bass pulse demo cue for Ajith entry moments.',
    render: () => {
      const b = createBuffer(4.0);
      [0.0, 0.9, 1.8, 2.7].forEach((t) => {
        addKick(b, t, 0.92, 0.36);
        addTone(b, t, 0.48, 73.4, 72.0, 0.46, 'saw', 0.015, 0.2);
        addTone(b, t + 0.45, 0.22, 110, 98, 0.28, 'saw', 0.015, 0.09);
        addNoiseHit(b, t + 0.45, 0.12, 0.28, 20);
      });
      addTone(b, 3.2, 0.75, 73.4, 55, 0.45, 'saw', 0.02, 0.35);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_ajith_guitar_chug',
    name: 'Rock Guitar Chug (Sample)',
    category: 'mass_bgm',
    subcategory: 'Ajith BGMs',
    channel: 'bgm',
    color: 'cobalt',
    description: 'Gritty synth-guitar power riff with punchy kick hits.',
    render: () => {
      const b = createBuffer(3.8);
      const riff = [0.0, 0.22, 0.44, 0.85, 1.07, 1.29, 1.7, 2.05, 2.4, 2.85];
      const freqs = [82.4, 82.4, 98.0, 82.4, 82.4, 110.0, 82.4, 73.4, 98.0, 82.4];
      riff.forEach((t, i) => {
        const d = i === riff.length - 1 ? 0.85 : 0.2;
        addTone(b, t, d, freqs[i], freqs[i], 0.4, 'saw', 0.008, 0.06);
        addTone(b, t, d, freqs[i] * 1.5, freqs[i] * 1.5, 0.28, 'square', 0.008, 0.06);
        if (i % 3 === 0 || i === riff.length - 1) addKick(b, t, 0.82, 0.24);
        if (i === 3 || i === 6) addNoiseHit(b, t, 0.12, 0.38, 24);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_ajith_engine_rev',
    name: 'Bike Throttle Drop (Sample)',
    category: 'mass_bgm',
    subcategory: 'Ajith BGMs',
    channel: 'bgm',
    color: 'cobalt',
    description: 'Revving engine sweep crashing into a wide bass chord.',
    render: () => {
      const b = createBuffer(3.5);
      addTone(b, 0.0, 0.55, 70, 260, 0.42, 'saw', 0.05, 0.08);
      addTone(b, 0.65, 0.85, 120, 420, 0.46, 'saw', 0.04, 0.05);
      addNoiseHit(b, 1.5, 0.25, 0.45, 18);
      addKick(b, 1.5, 0.95, 0.42, 160);
      addBrassChord(b, 1.52, 1.75, [73.4, 110, 146.8], 0.28);
      return normalizeBuffer(b);
    },
  },

  // Rajinikanth BGMs
  {
    id: 'sample_rajini_swing',
    name: 'Retro Horn Riff (Sample)',
    category: 'mass_bgm',
    subcategory: 'Rajinikanth BGMs',
    channel: 'bgm',
    color: 'crimson',
    shortcutKey: '4',
    description: 'Punchy brass-style retro demo riff for superstar style cues.',
    render: () => {
      const b = createBuffer(3.2);
      const notes = [
        [0.0, 0.18, 220], [0.22, 0.16, 261.6], [0.42, 0.2, 329.6], [0.7, 0.32, 392.0],
        [1.15, 0.18, 329.6], [1.38, 0.18, 293.7], [1.62, 0.24, 261.6], [1.95, 0.48, 220],
        [2.52, 0.55, 440],
      ];
      notes.forEach(([t, d, f]) => {
        addTone(b, t, d, f, f, 0.32, 'saw', 0.015, 0.07);
        addTone(b, t, d, f / 2, f / 2, 0.26, 'square', 0.015, 0.07);
        if (t === 0 || t === 0.7 || t === 1.95 || t === 2.52) addKick(b, t, 0.75, 0.24);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_rajini_glasses_swag',
    name: 'Classic Swag Trumpet (Sample)',
    category: 'mass_bgm',
    subcategory: 'Rajinikanth BGMs',
    channel: 'bgm',
    color: 'crimson',
    description: 'Bright vintage trumpet swagger lick with snappy hand-claps.',
    render: () => {
      const b = createBuffer(3.6);
      [0.0, 0.55, 1.1, 1.65, 2.2, 2.75].forEach((t, i) => {
        addKick(b, t, 0.72, 0.2);
        if (i % 2 === 1) addClap(b, t, 0.48);
      });
      addBrassChord(b, 0.0, 0.22, [329.6, 415.3], 0.24);
      addBrassChord(b, 0.3, 0.22, [392.0, 493.9], 0.24);
      addBrassChord(b, 0.65, 0.55, [440.0, 554.4], 0.26);
      addBrassChord(b, 1.45, 0.22, [392.0, 493.9], 0.24);
      addBrassChord(b, 1.85, 0.22, [329.6, 415.3], 0.24);
      addBrassChord(b, 2.25, 1.1, [440.0, 554.4, 659.3], 0.26);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_rajini_interval_blast',
    name: 'Superstar Interval Hit (Sample)',
    category: 'mass_bgm',
    subcategory: 'Rajinikanth BGMs',
    channel: 'bgm',
    color: 'crimson',
    description: 'Dramatic rapid drum roll slamming into a grand brass hit.',
    render: () => {
      const b = createBuffer(3.0);
      for (let i = 0; i < 12; i++) {
        addParaiTap(b, i * 0.085, 0.28 + i * 0.035, 260 + i * 18);
      }
      addKick(b, 1.05, 0.96, 0.45, 175);
      addClap(b, 1.05, 0.6);
      addBrassChord(b, 1.06, 0.55, [196, 293.7, 392], 0.26);
      addKick(b, 1.85, 0.95, 0.45, 175);
      addBrassChord(b, 1.86, 1.0, [220, 329.6, 440], 0.28);
      return normalizeBuffer(b);
    },
  },

  // Suriya BGMs
  {
    id: 'sample_suriya_drive',
    name: 'Action Pulse Theme (Sample)',
    category: 'mass_bgm',
    subcategory: 'Suriya BGMs',
    channel: 'bgm',
    color: 'teal',
    description: 'Fast arpeggiated action demo pulse.',
    render: () => {
      const b = createBuffer(3.2);
      const seq = [164.8, 196.0, 246.9, 196.0, 164.8, 220.0, 246.9, 293.7];
      for (let rep = 0; rep < 2; rep++) {
        seq.forEach((f, i) => {
          const t = rep * 1.5 + i * 0.18;
          addTone(b, t, 0.14, f, f, 0.28, 'saw', 0.01, 0.05);
          if (i % 4 === 0) addKick(b, t, 0.75, 0.2);
          if (i % 4 === 2) addNoiseHit(b, t, 0.09, 0.28, 30);
        });
      }
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_suriya_cop_siren',
    name: 'High-Speed Chase (Sample)',
    category: 'mass_bgm',
    subcategory: 'Suriya BGMs',
    channel: 'bgm',
    color: 'teal',
    description: 'Driving chase bassline with punchy snare hits.',
    render: () => {
      const b = createBuffer(3.4);
      for (let i = 0; i < 16; i++) {
        const t = i * 0.2;
        addTone(b, t, 0.15, i % 2 === 0 ? 110 : 130.8, 110, 0.34, 'saw', 0.008, 0.04);
        if (i % 2 === 0) addKick(b, t, 0.76, 0.16);
        if (i % 4 === 2) addNoiseHit(b, t, 0.12, 0.42, 24);
      }
      addTone(b, 1.6, 0.7, 520, 760, 0.18, 'triangle', 0.05, 0.1);
      addTone(b, 2.3, 0.7, 760, 520, 0.18, 'triangle', 0.05, 0.1);
      return normalizeBuffer(b);
    },
  },

  // Vikram BGMs
  {
    id: 'sample_vikram_dark',
    name: 'Dark Bass Drop (Sample)',
    category: 'mass_bgm',
    subcategory: 'Vikram BGMs',
    channel: 'bgm',
    color: 'rose',
    description: 'Intense low-frequency demo drop for dramatic hero reveals.',
    render: () => {
      const b = createBuffer(3.6);
      addTone(b, 0.0, 1.8, 82.4, 41.2, 0.52, 'saw', 0.08, 0.3);
      addKick(b, 0.0, 0.85, 0.35);
      addKick(b, 1.2, 0.9, 0.35);
      addNoiseHit(b, 1.2, 0.22, 0.36, 16);
      addTone(b, 1.8, 1.6, 55, 52, 0.48, 'square', 0.04, 0.6);
      addTone(b, 2.2, 0.9, 110, 103.8, 0.26, 'saw', 0.03, 0.4);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_vikram_roar_stomp',
    name: 'Fierce War Drum (Sample)',
    category: 'mass_bgm',
    subcategory: 'Vikram BGMs',
    channel: 'bgm',
    color: 'rose',
    description: 'Heavy double-tom war drum sequence for intense standoffs.',
    render: () => {
      const b = createBuffer(3.4);
      [0.0, 0.28, 0.8, 1.08, 1.6, 1.88, 2.25, 2.53, 2.8].forEach((t, i) => {
        addKick(b, t, 0.86, 0.28, i % 2 === 0 ? 155 : 115);
        addParaiTap(b, t + 0.14, 0.44, 220);
      });
      addBrassChord(b, 2.8, 0.58, [98, 146.8, 207.7], 0.24);
      return normalizeBuffer(b);
    },
  },

  // Anirudh BGMs
  {
    id: 'sample_anirudh_drop',
    name: 'Synth Bass Hook (Sample)',
    category: 'mass_bgm',
    subcategory: 'Anirudh BGMs',
    channel: 'bgm',
    color: 'violet',
    shortcutKey: '5',
    description: 'High-energy electronic synth drop demo cue.',
    render: () => {
      const b = createBuffer(3.4);
      const tList = [0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 2.75];
      tList.forEach((t, i) => {
        if (i % 2 === 0) addKick(b, t, 0.8, 0.18);
        addNoiseHit(b, t + 0.125, 0.05, 0.22, 42);
        const f = [130.8, 155.6, 196.0, 155.6, 130.8, 174.6][i % 6];
        addTone(b, t, 0.19, f * 2, f * 1.98, 0.3, 'saw', 0.01, 0.07);
        addTone(b, t, 0.2, f / 2, f / 2, 0.35, 'sine', 0.01, 0.08);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_anirudh_808_trap',
    name: 'Modern Trap Hype (Sample)',
    category: 'mass_bgm',
    subcategory: 'Anirudh BGMs',
    channel: 'bgm',
    color: 'violet',
    description: 'Punchy hi-hat rolls and sub-bass drop for hype intros.',
    render: () => {
      const b = createBuffer(3.6);
      [0.0, 0.6, 1.2, 1.8, 2.4, 2.85].forEach((t) => {
        addKick(b, t, 0.9, 0.34, 165);
        addTone(b, t, 0.38, 65.4, 49.0, 0.42, 'sine', 0.01, 0.16);
      });
      for (let i = 0; i < 24; i++) {
        addNoiseHit(b, i * 0.145, 0.035, i % 4 === 2 ? 0.32 : 0.16, 55);
      }
      addBrassChord(b, 0.0, 0.25, [261.6, 311.1, 392], 0.18);
      addBrassChord(b, 1.2, 0.25, [261.6, 311.1, 415.3], 0.18);
      addBrassChord(b, 2.4, 0.95, [261.6, 311.1, 392], 0.22);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_anirudh_club_arp',
    name: 'Neon EDM Lead (Sample)',
    category: 'mass_bgm',
    subcategory: 'Anirudh BGMs',
    channel: 'bgm',
    color: 'violet',
    description: 'Driving festival synth arpeggio with four-on-the-floor kick.',
    render: () => {
      const b = createBuffer(3.6);
      const lead = [392, 466.2, 523.3, 622.3, 523.3, 466.2, 392, 349.2];
      for (let bar = 0; bar < 2; bar++) {
        lead.forEach((f, i) => {
          const t = bar * 1.76 + i * 0.22;
          addTone(b, t, 0.17, f, f, 0.26, 'saw', 0.008, 0.06);
          if (i % 2 === 0) addKick(b, t, 0.82, 0.2);
          if (i % 4 === 2) addClap(b, t, 0.46);
        });
      }
      return normalizeBuffer(b);
    },
  },

  // =========================================================
  // SITUATION BGMs (Every situation with 2 distinct cues!)
  // =========================================================
  {
    id: 'sample_sit_comedy',
    name: 'Comedy Boing & Rimshot (Sample)',
    category: 'situation_bgm',
    subcategory: 'Comedy',
    channel: 'bgm',
    color: 'coral',
    shortcutKey: 'Q',
    description: 'Playful bounce and classic rimshot for funny moments.',
    render: () => {
      const b = createBuffer(2.1);
      addTone(b, 0.0, 0.55, 160, 520, 0.42, 'sine', 0.01, 0.15);
      addTone(b, 0.22, 0.3, 520, 210, 0.28, 'triangle', 0.01, 0.1);
      addKick(b, 0.82, 0.65, 0.16);
      addNoiseHit(b, 1.05, 0.14, 0.52, 24);
      addTone(b, 1.05, 0.12, 340, 220, 0.22, 'square', 0.005, 0.06);
      addNoiseHit(b, 1.38, 0.55, 0.32, 7);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_comedy_march',
    name: 'Silly Circus Walk (Sample)',
    category: 'situation_bgm',
    subcategory: 'Comedy',
    channel: 'bgm',
    color: 'coral',
    description: 'Bouncy staccato goofball tune when someone messes up.',
    render: () => {
      const b = createBuffer(2.8);
      const melody = [
        [0.0, 0.18, 261.6], [0.24, 0.16, 329.6], [0.46, 0.18, 392.0], [0.7, 0.18, 329.6],
        [0.95, 0.18, 349.2], [1.2, 0.18, 293.7], [1.46, 0.18, 261.6], [1.72, 0.18, 196.0],
        [2.0, 0.55, 261.6],
      ];
      melody.forEach(([t, d, f]) => addTone(b, t, d, f, f * 1.04, 0.32, 'triangle', 0.01, 0.05));
      addTone(b, 2.1, 0.45, 520, 220, 0.26, 'sine', 0.01, 0.1);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_suspense',
    name: 'Suspense Drone Pulse (Sample)',
    category: 'situation_bgm',
    subcategory: 'Suspense',
    channel: 'bgm',
    color: 'violet',
    shortcutKey: 'W',
    description: 'Low tense chord build for guessing games and reveals.',
    render: () => {
      const b = createBuffer(3.8);
      addTone(b, 0, 3.6, 73.4, 77.8, 0.34, 'saw', 0.4, 0.6);
      addTone(b, 0, 3.6, 103.8, 110.0, 0.22, 'triangle', 0.6, 0.6);
      [0.2, 1.1, 2.0, 2.7, 3.15].forEach((t) => addKick(b, t, 0.48, 0.22));
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_suspense_reveal',
    name: 'Quiz Reveal Roll (Sample)',
    category: 'situation_bgm',
    subcategory: 'Suspense',
    channel: 'bgm',
    color: 'violet',
    description: 'Building drum roll before announcing game winners.',
    render: () => {
      const b = createBuffer(3.2);
      for (let i = 0; i < 24; i++) {
        addNoiseHit(b, i * 0.1, 0.06, 0.18 + i * 0.02, 26);
      }
      addBrassChord(b, 2.45, 0.72, [261.6, 329.6, 392.0, 523.3], 0.25);
      addKick(b, 2.45, 0.85, 0.3);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_shock',
    name: 'Shock Stinger Hit (Sample)',
    category: 'situation_bgm',
    subcategory: 'Shock',
    channel: 'bgm',
    color: 'crimson',
    shortcutKey: 'E',
    description: 'Sharp dramatic chord jab for unexpected reactions.',
    render: () => {
      const b = createBuffer(1.6);
      addKick(b, 0.0, 0.9, 0.32);
      addNoiseHit(b, 0.0, 0.2, 0.42, 16);
      [277.2, 392.0, 523.3, 622.3].forEach((f) => {
        addTone(b, 0.0, 1.25, f, f * 0.985, 0.26, 'saw', 0.008, 0.55);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_shock_triple',
    name: 'Triple Zoom Shock (Sample)',
    category: 'situation_bgm',
    subcategory: 'Shock',
    channel: 'bgm',
    color: 'crimson',
    description: 'Classic soap-opera triple dramatic sting: dun-dun-DUUN!',
    render: () => {
      const b = createBuffer(2.4);
      addKick(b, 0.0, 0.8, 0.22);
      addBrassChord(b, 0.0, 0.26, [130.8, 155.6, 185.0], 0.26);
      addKick(b, 0.42, 0.84, 0.22);
      addBrassChord(b, 0.42, 0.26, [146.8, 174.6, 207.7], 0.28);
      addKick(b, 0.86, 0.96, 0.45);
      addBrassChord(b, 0.86, 1.4, [155.6, 185.0, 220.0, 293.7], 0.28);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_victory',
    name: 'Victory Brass Fanfare (Sample)',
    category: 'situation_bgm',
    subcategory: 'Victory',
    channel: 'bgm',
    color: 'emerald',
    shortcutKey: 'A',
    description: 'Bright winning triad fanfare for quiz and game winners.',
    render: () => {
      const b = createBuffer(2.6);
      const fanfare = [
        [0.0, 0.2, 523.3],
        [0.22, 0.2, 659.3],
        [0.44, 0.2, 784.0],
        [0.68, 1.4, 1046.5],
      ];
      fanfare.forEach(([t, d, f]) => {
        addTone(b, t, d, f, f, 0.32, 'saw', 0.015, 0.25);
        addTone(b, t, d, f / 2, f / 2, 0.26, 'triangle', 0.015, 0.25);
      });
      addTone(b, 0.68, 1.4, 659.3, 659.3, 0.2, 'sine', 0.02, 0.4);
      addTone(b, 0.68, 1.4, 784.0, 784.0, 0.2, 'sine', 0.02, 0.4);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_victory_ding',
    name: 'Correct Answer Chime (Sample)',
    category: 'situation_bgm',
    subcategory: 'Victory',
    channel: 'bgm',
    color: 'emerald',
    description: 'Sparkling game-show correct answer chime.',
    render: () => {
      const b = createBuffer(1.4);
      addTone(b, 0.0, 0.35, 659.3, 659.3, 0.32, 'sine', 0.006, 0.25);
      addTone(b, 0.14, 0.8, 987.8, 987.8, 0.34, 'sine', 0.006, 0.55);
      addTone(b, 0.24, 0.9, 1318.5, 1318.5, 0.22, 'triangle', 0.01, 0.6);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_failure',
    name: 'Sad Fail Trombone (Sample)',
    category: 'situation_bgm',
    subcategory: 'Failure',
    channel: 'bgm',
    color: 'crimson',
    shortcutKey: 'S',
    description: 'Classic descending fail cue for wrong answers and bloopers.',
    render: () => {
      const b = createBuffer(2.8);
      addTone(b, 0.0, 0.48, 293.7, 290, 0.34, 'saw', 0.02, 0.08);
      addTone(b, 0.52, 0.48, 277.2, 274, 0.34, 'saw', 0.02, 0.08);
      addTone(b, 1.04, 0.48, 261.6, 258, 0.34, 'saw', 0.02, 0.08);
      addTone(b, 1.56, 1.1, 246.9, 178, 0.36, 'saw', 0.02, 0.35);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_wrong_buzzer',
    name: 'Wrong Answer Buzzer (Sample)',
    category: 'situation_bgm',
    subcategory: 'Failure',
    channel: 'bgm',
    color: 'crimson',
    description: 'Loud sharp game-show buzzer for wrong guesses.',
    render: () => {
      const b = createBuffer(0.95);
      addTone(b, 0.0, 0.72, 146.8, 138, 0.38, 'saw', 0.01, 0.12);
      addTone(b, 0.0, 0.72, 155.6, 148, 0.38, 'square', 0.01, 0.12);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_celebration',
    name: 'Party Chime Burst (Sample)',
    category: 'situation_bgm',
    subcategory: 'Celebration',
    channel: 'bgm',
    color: 'emerald',
    description: 'Sparkling ascending celebration burst with rhythmic claps.',
    render: () => {
      const b = createBuffer(2.6);
      [523.3, 659.3, 784.0, 987.8, 1046.5, 1318.5].forEach((f, i) => {
        addTone(b, i * 0.14, 0.55, f, f, 0.24, 'triangle', 0.01, 0.25);
        addClap(b, i * 0.36, 0.42);
      });
      addTone(b, 0.9, 1.4, 1046.5, 1046.5, 0.2, 'sine', 0.04, 0.8);
      addTone(b, 0.9, 1.4, 1318.5, 1318.5, 0.18, 'sine', 0.04, 0.8);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_applause_burst',
    name: 'Crowd Clap Groove (Sample)',
    category: 'situation_bgm',
    subcategory: 'Celebration',
    channel: 'bgm',
    color: 'emerald',
    description: 'Rhythmic layered celebration claps for cheering friends.',
    render: () => {
      const b = createBuffer(2.8);
      [0.0, 0.24, 0.48, 0.72, 0.96, 1.2, 1.44, 1.68, 1.92, 2.16, 2.4].forEach((t) => {
        addClap(b, t, 0.52);
        addNoiseHit(b, t + 0.06, 0.08, 0.2, 26);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_emotional',
    name: 'Warm Piano Pad (Sample)',
    category: 'situation_bgm',
    subcategory: 'Emotional',
    channel: 'bgm',
    color: 'cobalt',
    description: 'Soft melancholic chord swell for dramatic storytelling.',
    render: () => {
      const b = createBuffer(3.8);
      [220.0, 261.6, 329.6, 392.0].forEach((f, i) => {
        addTone(b, i * 0.28, 3.2 - i * 0.2, f, f, 0.2, 'sine', 0.35, 1.1);
        addTone(b, i * 0.28, 2.8 - i * 0.2, f / 2, f / 2, 0.12, 'triangle', 0.4, 1.0);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_emotional_violin',
    name: 'Sad String Swell (Sample)',
    category: 'situation_bgm',
    subcategory: 'Emotional',
    channel: 'bgm',
    color: 'cobalt',
    description: 'Dramatic slow minor string phrase for melodramatic jokes.',
    render: () => {
      const b = createBuffer(3.8);
      addTone(b, 0.0, 1.3, 440, 415.3, 0.22, 'saw', 0.35, 0.25);
      addTone(b, 1.25, 1.2, 392, 349.2, 0.22, 'saw', 0.3, 0.25);
      addTone(b, 2.35, 1.4, 329.6, 293.7, 0.24, 'saw', 0.25, 0.6);
      addTone(b, 0.0, 3.7, 146.8, 146.8, 0.18, 'sine', 0.5, 0.8);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_tension',
    name: 'Heartbeat Timer (Sample)',
    category: 'situation_bgm',
    subcategory: 'Tension',
    channel: 'bgm',
    color: 'violet',
    description: 'Quick double-thump heartbeat for countdown moments.',
    render: () => {
      const b = createBuffer(3.4);
      [0.0, 0.85, 1.65, 2.35, 2.9].forEach((t) => {
        addKick(b, t, 0.82, 0.16);
        addKick(b, t + 0.18, 0.54, 0.14);
      });
      addTone(b, 0, 3.3, 98, 123.5, 0.14, 'sine', 0.2, 0.3);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_clock_tick',
    name: 'Countdown Tick-Tock (Sample)',
    category: 'situation_bgm',
    subcategory: 'Tension',
    channel: 'bgm',
    color: 'violet',
    description: 'Crisp game-timer ticks speeding up into a chime.',
    render: () => {
      const b = createBuffer(3.6);
      [0.0, 0.5, 1.0, 1.5, 1.9, 2.25, 2.55, 2.8, 3.0].forEach((t, i) => {
        addParaiTap(b, t, 0.5, i % 2 === 0 ? 1150 : 880);
      });
      addTone(b, 3.15, 0.42, 880, 440, 0.3, 'square', 0.01, 0.18);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_unexpected',
    name: 'Twist Record Scratch (Sample)',
    category: 'situation_bgm',
    subcategory: 'Unexpected Moments',
    channel: 'bgm',
    color: 'rose',
    shortcutKey: 'D',
    description: 'Fast pitch-sweep brake sound for sudden interruptions.',
    render: () => {
      const b = createBuffer(1.4);
      addTone(b, 0.0, 0.22, 920, 140, 0.38, 'saw', 0.01, 0.04);
      addNoiseHit(b, 0.0, 0.18, 0.38, 18);
      addTone(b, 0.26, 0.28, 210, 680, 0.34, 'square', 0.01, 0.08);
      addTone(b, 0.6, 0.5, 440, 110, 0.4, 'saw', 0.01, 0.18);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_sit_cricket_awkward',
    name: 'Awkward Silence Cricket (Sample)',
    category: 'situation_bgm',
    subcategory: 'Unexpected Moments',
    channel: 'bgm',
    color: 'rose',
    description: 'Subtle comedic chirp pulse after a terribly bad joke.',
    render: () => {
      const b = createBuffer(2.6);
      [0.15, 0.85, 1.65].forEach((base) => {
        for (let k = 0; k < 5; k++) {
          addTone(b, base + k * 0.055, 0.032, 4100, 4250, 0.24, 'sine', 0.004, 0.01);
        }
      });
      return normalizeBuffer(b);
    },
  },

  // =========================================================
  // COUNTER DIALOGUES (Original stingers ready to replace with real clips)
  // =========================================================
  {
    id: 'sample_dlg_punch',
    name: 'Punchline Horn Drop (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Vijay',
    channel: 'dialogue',
    color: 'amber',
    shortcutKey: 'Z',
    description: 'Reaction stinger. Click Edit → Replace File to drop in real Vijay clips.',
    render: () => {
      const b = createBuffer(1.2);
      addKick(b, 0, 0.8, 0.22);
      addTone(b, 0, 0.35, 330, 330, 0.32, 'saw', 0.01, 0.08);
      addTone(b, 0.32, 0.72, 440, 440, 0.34, 'saw', 0.01, 0.35);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_vijay_snap',
    name: 'Mass Response Snap (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Vijay',
    channel: 'dialogue',
    color: 'amber',
    description: 'Crisp double-hit response stinger. Replaceable with your real MP3 clip.',
    render: () => {
      const b = createBuffer(1.0);
      addClap(b, 0.0, 0.55);
      addKick(b, 0.22, 0.82, 0.28);
      addBrassChord(b, 0.22, 0.65, [293.7, 369.9, 440], 0.22);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_ajith',
    name: 'Deep Mic Drop (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Ajith',
    channel: 'dialogue',
    color: 'cobalt',
    description: 'Low bass thud demo cue for comeback lines.',
    render: () => {
      const b = createBuffer(1.3);
      addKick(b, 0.0, 0.95, 0.5);
      addTone(b, 0.0, 1.0, 110, 46, 0.42, 'sine', 0.008, 0.45);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_ajith_boom',
    name: 'Thala Calm Boom (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Ajith',
    channel: 'dialogue',
    color: 'cobalt',
    description: 'Cinematic sub boom for quiet killer comebacks.',
    render: () => {
      const b = createBuffer(1.8);
      addKick(b, 0.0, 0.95, 0.55, 130);
      addTone(b, 0.0, 1.4, 98, 65.4, 0.34, 'saw', 0.015, 0.7);
      addNoiseHit(b, 0.0, 0.35, 0.24, 12);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_rajini',
    name: 'Style Clap & Snap (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Rajinikanth',
    channel: 'dialogue',
    color: 'crimson',
    description: 'Crisp snap demo cue. Import classic Rajinikanth punch dialogues anytime.',
    render: () => {
      const b = createBuffer(1.1);
      addNoiseHit(b, 0.0, 0.07, 0.6, 36);
      addNoiseHit(b, 0.22, 0.07, 0.55, 36);
      addTone(b, 0.42, 0.55, 329.6, 440, 0.32, 'saw', 0.01, 0.28);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_rajini_laugh_hit',
    name: 'Superstar Brass Jab (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Rajinikanth',
    channel: 'dialogue',
    color: 'crimson',
    description: 'Bright punchy trumpet jab for iconic one-liner moments.',
    render: () => {
      const b = createBuffer(1.1);
      addBrassChord(b, 0.0, 0.16, [440, 554.4], 0.26);
      addBrassChord(b, 0.2, 0.16, [493.9, 622.3], 0.26);
      addBrassChord(b, 0.44, 0.58, [554.4, 659.3], 0.28);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_vadivelu',
    name: 'Comedy Counter Pop (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Vadivelu',
    channel: 'dialogue',
    color: 'coral',
    shortcutKey: 'X',
    description: 'Quick pop-quack demo cue. Import real Vadivelu MP3s to play voice lines.',
    render: () => {
      const b = createBuffer(1.1);
      addTone(b, 0.0, 0.16, 480, 920, 0.4, 'triangle', 0.008, 0.05);
      addTone(b, 0.18, 0.2, 740, 320, 0.36, 'square', 0.008, 0.06);
      addNoiseHit(b, 0.44, 0.12, 0.42, 24);
      addTone(b, 0.56, 0.32, 280, 560, 0.3, 'sine', 0.01, 0.12);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_vadivelu_shock_whistle',
    name: 'Shock Whistle Slide (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Vadivelu',
    channel: 'dialogue',
    color: 'coral',
    description: 'Goofy slide whistle upward + fast flop downward for panic reactions.',
    render: () => {
      const b = createBuffer(1.3);
      addTone(b, 0.0, 0.48, 380, 1480, 0.34, 'sine', 0.01, 0.05);
      addTone(b, 0.56, 0.58, 1380, 290, 0.34, 'sine', 0.01, 0.1);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_vadivelu_bonk',
    name: 'Comic Bonk Hit (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Vadivelu',
    channel: 'dialogue',
    color: 'coral',
    description: 'Hollow wooden bonk sound for funny blunders.',
    render: () => {
      const b = createBuffer(0.7);
      addTone(b, 0.0, 0.16, 360, 150, 0.48, 'triangle', 0.003, 0.09);
      addNoiseHit(b, 0.0, 0.06, 0.38, 45);
      addTone(b, 0.28, 0.18, 420, 180, 0.42, 'triangle', 0.003, 0.09);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_santhanam',
    name: 'Quick Roast Bell (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Santhanam',
    channel: 'dialogue',
    color: 'teal',
    shortcutKey: 'C',
    description: 'Crisp double-ding demo cue for sharp friend comebacks.',
    render: () => {
      const b = createBuffer(1.2);
      addTone(b, 0.0, 0.5, 1174.7, 1174.7, 0.36, 'sine', 0.005, 0.32);
      addTone(b, 0.18, 0.75, 1568.0, 1568.0, 0.36, 'sine', 0.005, 0.5);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_santhanam_burn',
    name: 'Instant Comeback Zap (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Santhanam',
    channel: 'dialogue',
    color: 'teal',
    description: 'Fast sharp laser-clap sting right after a savage roast.',
    render: () => {
      const b = createBuffer(0.95);
      addTone(b, 0.0, 0.28, 1280, 220, 0.36, 'saw', 0.004, 0.06);
      addClap(b, 0.26, 0.55);
      addNoiseHit(b, 0.42, 0.35, 0.22, 11);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_goundamani',
    name: 'Classic Slapstick Hit (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Goundamani',
    channel: 'dialogue',
    color: 'amber',
    description: 'Snappy slapstick percussion demo cue.',
    render: () => {
      const b = createBuffer(0.9);
      addNoiseHit(b, 0.0, 0.12, 0.7, 28);
      addTone(b, 0.04, 0.25, 620, 180, 0.34, 'triangle', 0.005, 0.08);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_goundamani_sarcasm',
    name: 'Dry Sarcasm Rimshot (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Goundamani',
    channel: 'dialogue',
    color: 'amber',
    description: 'Quick ba-dum-tss comedy timing hit.',
    render: () => {
      const b = createBuffer(1.3);
      addKick(b, 0.0, 0.72, 0.15);
      addParaiTap(b, 0.18, 0.65, 360);
      addNoiseHit(b, 0.4, 0.75, 0.36, 5.5);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_senthil',
    name: 'Quiz Whistle Cue (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Senthil',
    channel: 'dialogue',
    color: 'emerald',
    description: 'Short playful whistle demo cue.',
    render: () => {
      const b = createBuffer(1.1);
      addTone(b, 0.0, 0.32, 680, 1320, 0.32, 'sine', 0.02, 0.08);
      addTone(b, 0.36, 0.45, 1320, 740, 0.32, 'sine', 0.02, 0.16);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_senthil_confused',
    name: 'Confused Bloop (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Senthil',
    channel: 'dialogue',
    color: 'emerald',
    description: 'Playful questioning bloop-bloop sound for innocent replies.',
    render: () => {
      const b = createBuffer(1.0);
      addTone(b, 0.0, 0.18, 280, 480, 0.34, 'sine', 0.01, 0.05);
      addTone(b, 0.24, 0.24, 340, 620, 0.34, 'sine', 0.01, 0.08);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_other',
    name: 'Airhorn Party Blast (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Other Tamil Movie Dialogues',
    channel: 'dialogue',
    color: 'rose',
    shortcutKey: 'V',
    description: 'Classic gathering airhorn synth blast for hype moments.',
    render: () => {
      const b = createBuffer(1.65);
      const hits = [0.0, 0.24, 0.48];
      hits.forEach((t, idx) => {
        const d = idx === 2 ? 0.95 : 0.18;
        addTone(b, t, d, 370, 370, 0.26, 'saw', 0.01, 0.04);
        addTone(b, t, d, 466.2, 466.2, 0.24, 'saw', 0.01, 0.04);
        addTone(b, t, d, 554.4, 554.4, 0.22, 'saw', 0.01, 0.04);
      });
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_other_siren',
    name: 'Party Horn Fanfare (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Other Tamil Movie Dialogues',
    channel: 'dialogue',
    color: 'rose',
    description: 'Quick double blast horn for hype announcements and winners.',
    render: () => {
      const b = createBuffer(1.4);
      addBrassChord(b, 0.0, 0.22, [392, 493.9, 587.3], 0.24);
      addBrassChord(b, 0.32, 0.85, [523.3, 659.3, 784.0], 0.28);
      return normalizeBuffer(b);
    },
  },
  {
    id: 'sample_dlg_other_drop_silence',
    name: 'Dramatic Bass Cut (Sample)',
    category: 'counter_dialogue',
    subcategory: 'Other Tamil Movie Dialogues',
    channel: 'dialogue',
    color: 'rose',
    description: 'Fast tape-stop style drop for interrupting friends mid-sentence.',
    render: () => {
      const b = createBuffer(1.1);
      addTone(b, 0.0, 0.92, 620, 48, 0.44, 'saw', 0.01, 0.16);
      addNoiseHit(b, 0.0, 0.14, 0.28, 22);
      return normalizeBuffer(b);
    },
  },
];

export function buildSampleAudio(preset: SamplePreset): {
  blob: Blob;
  duration: number;
  waveform: number[];
} {
  const pcm = preset.render();
  const duration = Number((pcm.length / SAMPLE_RATE).toFixed(2));
  const waveform = computeWaveformFromSamples(pcm);
  const blob = encodeWavBlob(pcm, SAMPLE_RATE);
  return { blob, duration, waveform };
}
