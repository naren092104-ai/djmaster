import { MainCategory, SoundTrack } from '../types/sound';
import { getAudioBlob, saveTrack } from './db';
import {
  bestWaveformCorrelation,
  computeBlobAudioHash,
  normalizeTrackKey,
  phoneticKey,
  stringSimilarity,
} from './dedupe';

export type DuplicateLevel = 'exact' | 'audio_similar' | 'dialogue_similar';

export type ScanScope =
  | { type: 'all' }
  | { type: 'category'; category: MainCategory | 'comedy' }
  | { type: 'recent'; trackIds: string[] };

export interface AudioFingerprint {
  duration: number;
  sampleRate: number;
  channels: number;
  envelope: number[]; // 96-bin normalized RMS energy
  spectralBins: number[]; // 16-bin DFT frequency profile (normalized)
  zcrContour: number[]; // 32-bin zero-crossing rate contour (speech vs music texture)
  zcrVariance: number;
  estimatedBitrateKbps: number;
  qualityScore: number;
  format: string;
  sizeBytes: number;
}

export interface DuplicateMember {
  track: SoundTrack;
  similarityPct: number;
  role: 'original' | 'duplicate' | 'similar';
  format: string;
  sizeBytes: number;
  estimatedBitrateKbps: number;
  sampleRate: number;
  channels: number;
  qualityScore: number;
  reason: string;
}

export interface DuplicateGroup {
  id: string;
  signature: string;
  level: DuplicateLevel;
  label: string;
  primaryId: string;
  bestQualityId: string;
  members: DuplicateMember[];
  recoverableBytes: number;
  maxSimilarityPct: number;
  summaryReason: string;
  ignored: boolean;
}

export interface DuplicateScanResult {
  scannedAt: number;
  scopeLabel: string;
  totalScanned: number;
  exactCount: number;
  audioSimilarCount: number;
  dialogueSimilarCount: number;
  recoverableBytes: number;
  groups: DuplicateGroup[];
}

export interface ScanProgress {
  phase: 'hashing' | 'fingerprinting' | 'matching';
  done: number;
  total: number;
  currentName: string;
}

const IGNORED_GROUPS_KEY = 'dj_master_ignored_dup_groups_v1';
const FINGERPRINT_CACHE = new Map<string, AudioFingerprint>();

export function isComedyTrackHelper(t: SoundTrack): boolean {
  const s = `${t.subcategory} ${t.name}`.toLowerCase();
  return /comedy|funny|vadivelu|santhanam|goundamani|senthil|laugh|boing|wah|meme/.test(s);
}

export function detectAudioFormat(track: SoundTrack, blob?: Blob | null): string {
  const name = track.fileName || track.name || '';
  const extMatch = name.match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch) return extMatch[1].toUpperCase();
  const mime = (blob?.type || track.mimeType || '').toLowerCase();
  if (mime.includes('flac')) return 'FLAC';
  if (mime.includes('wav')) return 'WAV';
  if (mime.includes('ogg') || mime.includes('opus')) return 'OGG';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'M4A';
  if (mime.includes('webm')) return 'WEBM';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'MP3';
  return 'AUDIO';
}

function formatQualityBonus(format: string): number {
  switch (format) {
    case 'FLAC':
      return 30;
    case 'WAV':
      return 28;
    case 'M4A':
    case 'AAC':
      return 16;
    case 'OGG':
    case 'OPUS':
      return 14;
    case 'MP3':
      return 12;
    case 'WEBM':
      return 10;
    default:
      return 6;
  }
}

export function computeQualityScore(params: {
  format: string;
  estimatedBitrateKbps: number;
  sampleRate: number;
  channels: number;
  sizeBytes: number;
}): number {
  let score = formatQualityBonus(params.format);
  score += Math.min(35, params.estimatedBitrateKbps / 10);
  if (params.sampleRate >= 48000) score += 12;
  else if (params.sampleRate >= 44100) score += 10;
  else if (params.sampleRate >= 32000) score += 6;
  if (params.channels >= 2) score += 8;
  // Tiny tie-breaker favoring richer/larger file at equal format
  score += Math.min(4, params.sizeBytes / (4 * 1024 * 1024));
  return Number(score.toFixed(2));
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA * normB);
  return denom > 1e-8 ? Math.max(0, Math.min(1, dot / denom)) : 0;
}

/**
 * Sliding-window RMS correlation so a trimmed clip (shorter duration) can still match
 * a longer version containing that same audio segment.
 */
function slidingWindowCorrelation(envA: number[], durA: number, envB: number[], durB: number): number {
  if (durA <= 0 || durB <= 0 || !envA.length || !envB.length) return 0;
  const shorter = durA <= durB ? { env: envA, dur: durA } : { env: envB, dur: durB };
  const longer = durA <= durB ? { env: envB, dur: durB } : { env: envA, dur: durA };

  const ratio = shorter.dur / longer.dur;
  if (ratio > 0.88) {
    return bestWaveformCorrelation(envA, envB, 4);
  }
  if (ratio < 0.22) return 0;

  const winLen = Math.max(12, Math.round(longer.env.length * ratio));
  if (winLen >= longer.env.length) return bestWaveformCorrelation(envA, envB, 4);

  // Resample shorter envelope to winLen
  const resampledShort = new Array<number>(winLen);
  for (let i = 0; i < winLen; i++) {
    const pos = (i / (winLen - 1)) * (shorter.env.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(shorter.env.length - 1, lo + 1);
    const frac = pos - lo;
    resampledShort[i] = shorter.env[lo] * (1 - frac) + shorter.env[hi] * frac;
  }

  let best = 0;
  for (let start = 0; start <= longer.env.length - winLen; start += 2) {
    const slice = longer.env.slice(start, start + winLen);
    const r = bestWaveformCorrelation(resampledShort, slice, 1);
    if (r > best) best = r;
  }
  return best;
}

/**
 * Lightweight 16-band frequency energy profile computed over representative frames
 * using real Goertzel/DFT magnitude bins (fast enough to run smoothly in-browser).
 */
function computeSpectralProfile(samples: Float32Array, sampleRate: number, bins = 16): number[] {
  const frameSize = 512;
  const maxFrames = 24;
  const step = Math.max(frameSize, Math.floor(samples.length / maxFrames));
  const energies = new Array<number>(bins).fill(0);
  // Log-spaced target frequencies from 80Hz to 7500Hz
  const minF = 80;
  const maxF = Math.min(7500, sampleRate * 0.45);
  const freqs = Array.from({ length: bins }, (_, k) =>
    minF * Math.pow(maxF / minF, k / (bins - 1))
  );

  let framesUsed = 0;
  for (let offset = 0; offset + frameSize <= samples.length && framesUsed < maxFrames; offset += step) {
    // Quick skip on near-silent frames
    let frameSq = 0;
    for (let i = 0; i < frameSize; i++) frameSq += samples[offset + i] * samples[offset + i];
    if (frameSq < 1e-4) continue;

    for (let b = 0; b < bins; b++) {
      const omega = (2 * Math.PI * freqs[b]) / sampleRate;
      const coeff = 2 * Math.cos(omega);
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < frameSize; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frameSize - 1));
        s0 = samples[offset + i] * w + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
      energies[b] += Math.max(0, Math.sqrt(Math.max(0, power)));
    }
    framesUsed++;
  }

  const maxE = Math.max(1e-6, ...energies);
  return energies.map((e) => Number((e / maxE).toFixed(4)));
}

function computeZeroCrossingContour(samples: Float32Array, bins = 32): {
  contour: number[];
  variance: number;
} {
  const block = Math.max(1, Math.floor(samples.length / bins));
  const contour: number[] = [];
  for (let i = 0; i < bins; i++) {
    const start = i * block;
    const end = Math.min(samples.length, start + block);
    let crossings = 0;
    for (let j = start + 1; j < end; j++) {
      if ((samples[j - 1] >= 0 && samples[j] < 0) || (samples[j - 1] < 0 && samples[j] >= 0)) {
        crossings++;
      }
    }
    contour.push(crossings / Math.max(1, end - start));
  }
  const mean = contour.reduce((a, b) => a + b, 0) / Math.max(1, contour.length);
  const variance = contour.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, contour.length);
  const maxC = Math.max(1e-6, ...contour);
  return { contour: contour.map((v) => v / maxC), variance };
}

export async function extractAudioFingerprint(
  track: SoundTrack,
  blob: Blob,
  forceRefresh = false
): Promise<AudioFingerprint> {
  const cacheKey = `${track.id}:${blob.size}:${track.audioHash ?? ''}`;
  if (!forceRefresh) {
    const cached = FINGERPRINT_CACHE.get(cacheKey);
    if (cached) return cached;
  }

  const format = detectAudioFormat(track, blob);
  const sizeBytes = blob.size || track.sizeBytes || 0;
  const fallbackDur = track.duration || 0;
  const fallbackBitrate =
    fallbackDur > 0 ? Math.round((sizeBytes * 8) / fallbackDur / 1000) : 128;

  const fallbackResult: AudioFingerprint = {
    duration: fallbackDur,
    sampleRate: 44100,
    channels: 2,
    envelope: track.waveform || [],
    spectralBins: [],
    zcrContour: [],
    zcrVariance: 0,
    estimatedBitrateKbps: fallbackBitrate,
    qualityScore: computeQualityScore({
      format,
      estimatedBitrateKbps: fallbackBitrate,
      sampleRate: 44100,
      channels: 2,
      sizeBytes,
    }),
    format,
    sizeBytes,
  };

  if (blob.size > 28 * 1024 * 1024) {
    return fallbackResult;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return fallbackResult;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const ch0 = decoded.getChannelData(0);
    const duration = Number(decoded.duration.toFixed(2));
    const bins = 96;
    const block = Math.max(1, Math.floor(ch0.length / bins));
    const envelope: number[] = [];
    let maxRms = 1e-6;
    for (let i = 0; i < bins; i++) {
      const s = i * block;
      const e = Math.min(ch0.length, s + block);
      let sq = 0;
      for (let j = s; j < e; j++) sq += ch0[j] * ch0[j];
      const rms = Math.sqrt(sq / Math.max(1, e - s));
      envelope.push(rms);
      if (rms > maxRms) maxRms = rms;
    }

    const spectralBins = computeSpectralProfile(ch0, decoded.sampleRate, 16);
    const { contour: zcrContour, variance: zcrVariance } = computeZeroCrossingContour(ch0, 32);
    const estimatedBitrateKbps =
      duration > 0 ? Math.min(1411, Math.round((sizeBytes * 8) / duration / 1000)) : fallbackBitrate;

    const fp: AudioFingerprint = {
      duration,
      sampleRate: decoded.sampleRate,
      channels: decoded.numberOfChannels,
      envelope: envelope.map((v) => v / maxRms),
      spectralBins,
      zcrContour,
      zcrVariance,
      estimatedBitrateKbps,
      qualityScore: computeQualityScore({
        format,
        estimatedBitrateKbps,
        sampleRate: decoded.sampleRate,
        channels: decoded.numberOfChannels,
        sizeBytes,
      }),
      format,
      sizeBytes,
    };
    FINGERPRINT_CACHE.set(cacheKey, fp);
    return fp;
  } catch {
    return fallbackResult;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function loadIgnoredGroupSignatures(): Set<string> {
  try {
    const raw = localStorage.getItem(IGNORED_GROUPS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveIgnoredGroupSignatures(sigs: Set<string>): void {
  try {
    localStorage.setItem(IGNORED_GROUPS_KEY, JSON.stringify(Array.from(sigs)));
  } catch {
    // ignore
  }
}

export function makeGroupSignature(ids: string[]): string {
  return [...ids].sort().join('|');
}

interface PairMatch {
  level: DuplicateLevel;
  similarityPct: number;
  reason: string;
}

function comparePair(
  a: SoundTrack,
  b: SoundTrack,
  fpA: AudioFingerprint,
  fpB: AudioFingerprint
): PairMatch | null {
  // LEVEL A: Exact Binary SHA-256 Duplicate (identical bytes regardless of filename)
  if (a.audioHash && b.audioHash && a.audioHash === b.audioHash) {
    return {
      level: 'exact',
      similarityPct: 100,
      reason: 'Identical SHA-256 audio bytes',
    };
  }

  const durA = fpA.duration || a.duration || 0;
  const durB = fpB.duration || b.duration || 0;
  const maxDur = Math.max(durA, durB);
  const minDur = Math.min(durA, durB);
  const durDiff = Math.abs(durA - durB);
  const closeDur = maxDur > 0 && durDiff <= Math.max(0.65, maxDur * 0.08);
  const partialDur = minDur >= 1.0 && maxDur > 0 && minDur / maxDur >= 0.25 && minDur / maxDur < 0.88;

  const hasSpectral = fpA.spectralBins.length === 16 && fpB.spectralBins.length === 16;
  const specSim = hasSpectral ? cosineSimilarity(fpA.spectralBins, fpB.spectralBins) : 0;
  const hasZcr = fpA.zcrContour.length === 32 && fpB.zcrContour.length === 32;
  const zcrSim = hasZcr ? bestWaveformCorrelation(fpA.zcrContour, fpB.zcrContour, 2) : 0;

  const bothDialogue =
    a.category === 'counter_dialogue' ||
    b.category === 'counter_dialogue' ||
    (maxDur <= 16 && (fpA.zcrVariance > 0.0012 || fpB.zcrVariance > 0.0012));

  // LEVEL B: Audio Similarity (same audio re-encoded, different format, renamed, or clipped)
  if (closeDur && fpA.envelope.length >= 16 && fpB.envelope.length >= 16) {
    const envSim = bestWaveformCorrelation(fpA.envelope, fpB.envelope, 4);
    const composite = hasSpectral
      ? envSim * 0.52 + specSim * 0.36 + zcrSim * 0.12
      : envSim;

    if (
      (envSim >= 0.91 && (!hasSpectral || specSim >= 0.82)) ||
      (composite >= 0.86 && envSim >= 0.84 && (!hasSpectral || specSim >= 0.84))
    ) {
      const pct = Math.min(99, Math.max(82, Math.round(composite * 100)));
      const formatNote = fpA.format !== fpB.format ? ` (${fpA.format} vs ${fpB.format})` : '';
      return {
        level: 'audio_similar',
        similarityPct: pct,
        reason: `Audio fingerprint match ${pct}%${formatNote}`,
      };
    }
  }

  // LEVEL B (Sub-clip / Different Duration): Sliding-window envelope + spectral fingerprint
  if (partialDur && fpA.envelope.length >= 24 && fpB.envelope.length >= 24 && hasSpectral && specSim >= 0.88) {
    const winSim = slidingWindowCorrelation(fpA.envelope, durA, fpB.envelope, durB);
    if (winSim >= 0.89) {
      const pct = Math.min(96, Math.round((winSim * 0.65 + specSim * 0.35) * 100));
      return {
        level: 'audio_similar',
        similarityPct: pct,
        reason: `Clipped / trimmed audio match (${durA.toFixed(1)}s vs ${durB.toFixed(1)}s)`,
      };
    }
  }

  // LEVEL C: Dialogue Similarity (NEVER classified as exact!)
  // Uses vocal energy cadence + spectral timbre; phonetic Tanglish similarity only boosts when audio is compatible
  if (bothDialogue && durA >= 0.6 && durB >= 0.6 && minDur / maxDur >= 0.55) {
    const envSim =
      fpA.envelope.length >= 16 && fpB.envelope.length >= 16
        ? bestWaveformCorrelation(fpA.envelope, fpB.envelope, 4)
        : 0;
    const vocalScore = hasSpectral ? envSim * 0.45 + specSim * 0.35 + zcrSim * 0.2 : envSim;

    const pKeyA = phoneticKey(a.name, a.fileName);
    const pKeyB = phoneticKey(b.name, b.fileName);
    const normA = normalizeTrackKey(a.name, a.fileName);
    const normB = normalizeTrackKey(b.name, b.fileName);
    const textSim = Math.max(
      stringSimilarity(pKeyA, pKeyB),
      stringSimilarity(normA, normB)
    );

    // Require genuine audio compatibility — NEVER match on filename alone!
    const acousticMatch = envSim >= 0.72 && (!hasSpectral || specSim >= 0.75);
    const speechVersionMatch = vocalScore >= 0.78;
    const spellingPlusAudio = textSim >= 0.76 && envSim >= 0.58 && (!hasSpectral || specSim >= 0.68);

    if ((acousticMatch && speechVersionMatch) || spellingPlusAudio) {
      const combined = spellingPlusAudio && !speechVersionMatch
        ? vocalScore * 0.65 + textSim * 0.35
        : vocalScore;
      const pct = Math.min(92, Math.max(66, Math.round(combined * 100)));
      return {
        level: 'dialogue_similar',
        similarityPct: pct,
        reason:
          spellingPlusAudio && !speechVersionMatch
            ? 'Similar dialogue recording & phrasing'
            : 'Similar dialogue cadence & vocal tone',
      };
    }
  }

  return null;
}

function chooseDefaultOriginal(members: DuplicateMember[]): DuplicateMember {
  return [...members].sort((a, b) => {
    const score = (m: DuplicateMember) => {
      let s = 0;
      if (m.track.isFavorite) s += 200;
      if (m.track.shortcutKey) s += 120;
      s += Math.min(60, m.track.playCount * 2);
      if (!/\(\d+\)|copy|dup/i.test(m.track.name)) s += 20;
      s += Math.min(15, m.qualityScore / 5);
      return s;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return a.track.createdAt - b.track.createdAt;
  })[0];
}

function scopeMatches(track: SoundTrack, scope: ScanScope): boolean {
  if (scope.type === 'all') return true;
  if (scope.type === 'recent') return scope.trackIds.includes(track.id);
  if (scope.category === 'comedy') return isComedyTrackHelper(track);
  return track.category === scope.category;
}

function scopeLabelFor(scope: ScanScope): string {
  if (scope.type === 'all') return 'All Audio';
  if (scope.type === 'recent') return `Newly Imported (${scope.trackIds.length})`;
  if (scope.category === 'mass_bgm') return 'Mass BGM';
  if (scope.category === 'situation_bgm') return 'Situation BGM';
  if (scope.category === 'counter_dialogue') return 'Counter Dialogues';
  return 'Comedy Sounds';
}

export async function runSmartDuplicateScan(
  allTracks: SoundTrack[],
  scope: ScanScope,
  options?: {
    forceRefresh?: boolean;
    onProgress?: (p: ScanProgress) => void;
    onHashDiscovered?: (track: SoundTrack) => void;
  }
): Promise<DuplicateScanResult> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const targets = allTracks.filter((t) => scopeMatches(t, scope));
  const total = targets.length;
  const ignoredSigs = loadIgnoredGroupSignatures();

  if (total === 0) {
    return {
      scannedAt: Date.now(),
      scopeLabel: scopeLabelFor(scope),
      totalScanned: 0,
      exactCount: 0,
      audioSimilarCount: 0,
      dialogueSimilarCount: 0,
      recoverableBytes: 0,
      groups: [],
    };
  }

  // Step 1: Ensure real SHA-256 hashes + decode acoustic fingerprints
  const workingTracks: SoundTrack[] = [];
  const fpMap = new Map<string, AudioFingerprint>();

  // If scanning 'recent', compare against all library tracks so newly imported files catch existing duplicates!
  const comparePool = scope.type === 'recent' ? allTracks : targets;

  for (let i = 0; i < comparePool.length; i++) {
    const t = comparePool[i];
    options?.onProgress?.({
      phase: 'hashing',
      done: i,
      total: comparePool.length,
      currentName: t.name,
    });

    const blob = await getAudioBlob(t.id);
    let current = t;
    if (blob && (forceRefresh || !t.audioHash)) {
      try {
        const hash = await computeBlobAudioHash(blob);
        if (hash !== t.audioHash) {
          current = { ...t, audioHash: hash };
          await saveTrack(current).catch(() => {});
          options?.onHashDiscovered?.(current);
        }
      } catch {
        // ignore hash failure
      }
    }
    workingTracks.push(current);

    if (blob) {
      options?.onProgress?.({
        phase: 'fingerprinting',
        done: i,
        total: comparePool.length,
        currentName: t.name,
      });
      const fp = await extractAudioFingerprint(current, blob, forceRefresh);
      fpMap.set(current.id, fp);
    } else {
      fpMap.set(current.id, {
        duration: current.duration || 0,
        sampleRate: 44100,
        channels: 2,
        envelope: current.waveform || [],
        spectralBins: [],
        zcrContour: [],
        zcrVariance: 0,
        estimatedBitrateKbps: 128,
        qualityScore: 20,
        format: detectAudioFormat(current),
        sizeBytes: current.sizeBytes || 0,
      });
    }
  }

  options?.onProgress?.({
    phase: 'matching',
    done: comparePool.length,
    total: comparePool.length,
    currentName: 'Grouping matches...',
  });

  // Step 2: Pairwise 3-level comparison + Union-Find grouping keeping strongest level per group
  const n = workingTracks.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const pairMatches = new Map<string, PairMatch>();
  const recentSet = scope.type === 'recent' ? new Set(scope.trackIds) : null;

  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let c = x;
    while (parent[c] !== r) {
      const next = parent[c];
      parent[c] = r;
      c = next;
    }
    return r;
  };
  const union = (x: number, y: number) => {
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent[rx] = ry;
  };

  for (let i = 0; i < n; i++) {
    const a = workingTracks[i];
    const fpA = fpMap.get(a.id)!;
    for (let j = i + 1; j < n; j++) {
      const b = workingTracks[j];
      if (recentSet && !recentSet.has(a.id) && !recentSet.has(b.id)) continue;
      const fpB = fpMap.get(b.id)!;
      const match = comparePair(a, b, fpA, fpB);
      if (match) {
        union(i, j);
        pairMatches.set(`${a.id}::${b.id}`, match);
        pairMatches.set(`${b.id}::${a.id}`, match);
      }
    }
  }

  const buckets = new Map<number, SoundTrack[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const arr = buckets.get(root);
    if (arr) arr.push(workingTracks[i]);
    else buckets.set(root, [workingTracks[i]]);
  }

  const groups: DuplicateGroup[] = [];
  let groupIndex = 0;

  for (const list of buckets.values()) {
    if (list.length < 2) continue;

    // Determine dominant level in the group (exact > audio_similar > dialogue_similar)
    let hasExact = false;
    let hasAudio = false;
    let maxSim = 0;
    let sampleReason = 'Audio content match';

    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const pm = pairMatches.get(`${list[i].id}::${list[j].id}`);
        if (!pm) continue;
        if (pm.level === 'exact') hasExact = true;
        if (pm.level === 'audio_similar') hasAudio = true;
        if (pm.similarityPct > maxSim) {
          maxSim = pm.similarityPct;
          sampleReason = pm.reason;
        }
      }
    }

    const level: DuplicateLevel = hasExact
      ? 'exact'
      : hasAudio
        ? 'audio_similar'
        : 'dialogue_similar';

    const members: DuplicateMember[] = list.map((t) => {
      const fp = fpMap.get(t.id)!;
      return {
        track: t,
        similarityPct: 100,
        role: 'duplicate',
        format: fp.format,
        sizeBytes: fp.sizeBytes,
        estimatedBitrateKbps: fp.estimatedBitrateKbps,
        sampleRate: fp.sampleRate,
        channels: fp.channels,
        qualityScore: fp.qualityScore,
        reason: sampleReason,
      };
    });

    const defaultOriginal = chooseDefaultOriginal(members);
    const bestQuality = [...members].sort((a, b) => b.qualityScore - a.qualityScore)[0];

    // Recompute each member's similarity relative to the chosen Original
    const finalizedMembers: DuplicateMember[] = members
      .map((m) => {
        if (m.track.id === defaultOriginal.track.id) {
          return {
            ...m,
            similarityPct: 100,
            role: 'original' as const,
            reason: 'Reference original',
          };
        }
        const pm = pairMatches.get(`${defaultOriginal.track.id}::${m.track.id}`);
        return {
          ...m,
          similarityPct: pm?.similarityPct ?? maxSim,
          role: level === 'exact' ? ('duplicate' as const) : ('similar' as const),
          reason: pm?.reason ?? sampleReason,
        };
      })
      .sort((a, b) => {
        if (a.role === 'original') return -1;
        if (b.role === 'original') return 1;
        return b.similarityPct - a.similarityPct;
      });

    const signature = makeGroupSignature(finalizedMembers.map((m) => m.track.id));
    const recoverableBytes = finalizedMembers
      .filter((m) => m.track.id !== defaultOriginal.track.id)
      .reduce((sum, m) => sum + m.sizeBytes, 0);

    groupIndex++;
    groups.push({
      id: `grp_${groupIndex}_${signature.slice(0, 12)}`,
      signature,
      level,
      label: defaultOriginal.track.name,
      primaryId: defaultOriginal.track.id,
      bestQualityId: bestQuality.track.id,
      members: finalizedMembers,
      recoverableBytes,
      maxSimilarityPct: maxSim || 100,
      summaryReason: sampleReason,
      ignored: ignoredSigs.has(signature),
    });
  }

  // Sort: exact first, then audio_similar, then dialogue_similar; biggest recoverable first
  const levelRank: Record<DuplicateLevel, number> = {
    exact: 0,
    audio_similar: 1,
    dialogue_similar: 2,
  };
  groups.sort((a, b) => {
    const lr = levelRank[a.level] - levelRank[b.level];
    if (lr !== 0) return lr;
    return b.recoverableBytes - a.recoverableBytes;
  });

  const activeGroups = groups.filter((g) => !g.ignored);
  const exactCount = activeGroups
    .filter((g) => g.level === 'exact')
    .reduce((sum, g) => sum + (g.members.length - 1), 0);
  const audioSimilarCount = activeGroups
    .filter((g) => g.level === 'audio_similar')
    .reduce((sum, g) => sum + (g.members.length - 1), 0);
  const dialogueSimilarCount = activeGroups
    .filter((g) => g.level === 'dialogue_similar')
    .reduce((sum, g) => sum + (g.members.length - 1), 0);
  const recoverableBytes = activeGroups.reduce((sum, g) => sum + g.recoverableBytes, 0);

  return {
    scannedAt: Date.now(),
    scopeLabel: scopeLabelFor(scope),
    totalScanned: total,
    exactCount,
    audioSimilarCount,
    dialogueSimilarCount,
    recoverableBytes,
    groups,
  };
}
