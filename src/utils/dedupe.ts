import { SoundTrack } from '../types/sound';

const EXT_REGEX = /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i;

/**
 * Produces a normalized identity key so repeated imports of the same dialogue/BGM
 * (e.g. "Vadivelu Comedy.mp3", "vadivelu_comedy (1).mp3", "Vadivelu Comedy - Copy")
 * are detected cleanly.
 */
export function normalizeTrackKey(name: string, fileName?: string): string {
  const base = (name || fileName || '').replace(EXT_REGEX, '');
  return base
    .toLowerCase()
    .replace(/\(\s*\d+\s*\)/g, ' ')
    .replace(/\[\s*\d+\s*\]/g, ' ')
    .replace(/\bcopy\b(\s*\d+)?/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Collapse stretched Tanglish vowels/repeats: "ahhh" -> "ah", "yarru" -> "yaru", "deii" -> "dei" */
export function phoneticKey(name: string, fileName?: string): string {
  return normalizeTrackKey(name, fileName)
    .replace(/(.)\1+/g, '$1')
    .replace(/ph/g, 'f')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/\s+/g, '');
}

/** Normalized Levenshtein similarity between 0 and 1 */
export function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) / Math.max(m, n) > 0.45) return 0;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  const dist = prev[n];
  return 1 - dist / Math.max(m, n);
}

/** Fast Pearson correlation (-1..1) with small shift tolerance to catch slight trims */
export function bestWaveformCorrelation(waveA: number[], waveB: number[], maxShift = 2): number {
  if (!waveA.length || !waveB.length) return 0;
  const len = Math.min(waveA.length, waveB.length);
  if (len < 8) return 0;

  let best = -1;
  for (let shift = -maxShift; shift <= maxShift; shift++) {
    const startA = Math.max(0, shift);
    const startB = Math.max(0, -shift);
    const count = len - Math.abs(shift);
    if (count < 8) continue;

    let sumA = 0;
    let sumB = 0;
    for (let i = 0; i < count; i++) {
      sumA += waveA[startA + i];
      sumB += waveB[startB + i];
    }
    const meanA = sumA / count;
    const meanB = sumB / count;

    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < count; i++) {
      const da = waveA[startA + i] - meanA;
      const db = waveB[startB + i] - meanB;
      num += da * db;
      denA += da * da;
      denB += db * db;
    }
    const denom = Math.sqrt(denA * denB);
    if (denom > 1e-6) {
      const r = num / denom;
      if (r > best) best = r;
    }
  }
  return Math.max(0, best);
}

/** Compute real binary hash of an audio Blob (SHA-256 hex, with fast fallback) */
export async function computeBlobAudioHash(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const arr = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < arr.length; i++) {
      hex += arr[i].toString(16).padStart(2, '0');
    }
    return `sha256:${hex}`;
  }
  // Deterministic FNV-1a fallback for non-subtle contexts
  const bytes = new Uint8Array(buf);
  let hash = 2166136261 >>> 0;
  const step = Math.max(1, Math.floor(bytes.length / 8192));
  for (let i = 0; i < bytes.length; i += step) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `fnv:${bytes.length}:${hash.toString(16)}`;
}

/** Decode an audio blob into a normalized 96-band acoustic energy envelope */
export async function computeAcousticEnvelope(blob: Blob, bins = 96): Promise<{
  duration: number;
  envelope: number[];
} | null> {
  if (blob.size > 25 * 1024 * 1024) return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const ch = decoded.getChannelData(0);
    const block = Math.max(1, Math.floor(ch.length / bins));
    const envelope: number[] = [];
    let maxRms = 1e-6;

    for (let i = 0; i < bins; i++) {
      const s = i * block;
      const e = Math.min(ch.length, s + block);
      let sq = 0;
      for (let j = s; j < e; j++) {
        sq += ch[j] * ch[j];
      }
      const rms = Math.sqrt(sq / Math.max(1, e - s));
      envelope.push(rms);
      if (rms > maxRms) maxRms = rms;
    }
    return {
      duration: Number(decoded.duration.toFixed(2)),
      envelope: envelope.map((v) => v / maxRms),
    };
  } catch {
    return null;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export interface DedupePlan {
  kept: SoundTrack[];
  updatedToSave: SoundTrack[];
  removedIds: string[];
  mergedCount: number;
}

function durationClose(a: number, b: number, maxAbs = 0.45, maxPct = 0.05): boolean {
  if (a <= 0 || b <= 0) return false;
  const diff = Math.abs(a - b);
  return diff <= Math.max(maxAbs, Math.max(a, b) * maxPct);
}

/** Determine whether two tracks represent the same dialogue/audio even with spelling mistakes */
export function areTracksLikelyDuplicates(
  a: SoundTrack,
  b: SoundTrack,
  envelopes?: Map<string, number[]>
): boolean {
  // 1. Exact binary audio file hash match (100% identical audio bytes, regardless of filename!)
  if (a.audioHash && b.audioHash && a.audioHash === b.audioHash) {
    return true;
  }

  // 2. Exact normalized filename/title match
  const keyA = normalizeTrackKey(a.name, a.fileName);
  const keyB = normalizeTrackKey(b.name, b.fileName);
  if (keyA.length >= 2 && keyA === keyB) {
    return true;
  }

  // 3. Phonetic / collapsed spelling match when duration is close (e.g. "deii otha" vs "dei othaa")
  const pKeyA = phoneticKey(a.name, a.fileName);
  const pKeyB = phoneticKey(b.name, b.fileName);
  const durOk = a.duration <= 0 || b.duration <= 0 || durationClose(a.duration, b.duration, 0.8, 0.08);
  if (pKeyA.length >= 4 && pKeyA === pKeyB && durOk) {
    return true;
  }

  // 4. Deep acoustic check using real audio duration + waveform/envelope correlation
  if (a.duration > 0.25 && b.duration > 0.25 && durationClose(a.duration, b.duration, 0.45, 0.05)) {
    // High-resolution PCM envelope check (if decoded)
    const envA = envelopes?.get(a.id);
    const envB = envelopes?.get(b.id);
    if (envA && envB) {
      const envCorr = bestWaveformCorrelation(envA, envB, 3);
      if (envCorr >= 0.94) return true;
      // Slightly looser audio match if the spelling is also clearly similar
      if (envCorr >= 0.86 && stringSimilarity(pKeyA, pKeyB) >= 0.62) return true;
    }

    // Stored 40-bar waveform correlation (catches re-encoded / renamed tracks fast)
    const waveCorr = bestWaveformCorrelation(a.waveform, b.waveform, 2);
    if (waveCorr >= 0.955) {
      return true;
    }
    if (waveCorr >= 0.89 && stringSimilarity(pKeyA, pKeyB) >= 0.62) {
      return true;
    }
  }

  // 5. Same exact file size + very close duration -> likely exact audio copy renamed
  if (
    a.sizeBytes &&
    b.sizeBytes &&
    a.sizeBytes > 4096 &&
    a.sizeBytes === b.sizeBytes &&
    durationClose(a.duration, b.duration, 0.2, 0.02)
  ) {
    return true;
  }

  return false;
}

function scorePrimaryCandidate(t: SoundTrack): number {
  let score = 0;
  if (!t.isSample) score += 1000;
  if (t.isFavorite) score += 200;
  if (t.shortcutKey) score += 100;
  score += Math.min(80, t.playCount);
  // Prefer cleaner/shorter human spelling (no "(1)" or "copy" or stretched letters)
  const n = t.name.toLowerCase();
  if (!/\(\d+\)|copy|dup/i.test(n)) score += 15;
  if (t.name.length >= 4 && t.name.length <= 42) score += 5;
  return score;
}

/**
 * Union-Find grouping so transitive duplicates (A ≈ B, B ≈ C) merge into ONE single track!
 */
export function computeDedupePlan(
  tracks: SoundTrack[],
  envelopes?: Map<string, number[]>
): DedupePlan {
  const n = tracks.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let curr = x;
    while (parent[curr] !== r) {
      const next = parent[curr];
      parent[curr] = r;
      curr = next;
    }
    return r;
  };

  const union = (x: number, y: number) => {
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent[rx] = ry;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (areTracksLikelyDuplicates(tracks[i], tracks[j], envelopes)) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, SoundTrack[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(tracks[i]);
    else groups.set(root, [tracks[i]]);
  }

  const kept: SoundTrack[] = [];
  const updatedToSave: SoundTrack[] = [];
  const removedIds: string[] = [];
  let mergedCount = 0;

  for (const group of groups.values()) {
    if (group.length === 1) {
      kept.push(group[0]);
      continue;
    }

    const sorted = [...group].sort((a, b) => {
      const diff = scorePrimaryCandidate(b) - scorePrimaryCandidate(a);
      if (diff !== 0) return diff;
      return a.createdAt - b.createdAt;
    });

    const primary = sorted[0];
    const extras = sorted.slice(1);

    const totalPlays = group.reduce((sum, t) => sum + (t.playCount || 0), 0);
    const anyFav = group.some((t) => t.isFavorite);
    const shortcutKey = group.find((t) => Boolean(t.shortcutKey))?.shortcutKey;
    const latestPlayed = group.reduce<number | undefined>((max, t) => {
      if (!t.lastPlayedAt) return max;
      if (!max || t.lastPlayedAt > max) return t.lastPlayedAt;
      return max;
    }, primary.lastPlayedAt);
    const audioHash = primary.audioHash ?? group.find((t) => Boolean(t.audioHash))?.audioHash;

    const merged: SoundTrack = {
      ...primary,
      audioHash,
      playCount: totalPlays,
      isFavorite: anyFav,
      shortcutKey,
      lastPlayedAt: latestPlayed,
    };

    kept.push(merged);
    updatedToSave.push(merged);
    for (const ex of extras) removedIds.push(ex.id);
    mergedCount += extras.length;
  }

  kept.sort((a, b) => a.createdAt - b.createdAt);
  return { kept, updatedToSave, removedIds, mergedCount };
}

/** Finds an existing track that matches an incoming import by hash, spelling, or audio waveform */
export function findDuplicateTrack(
  existing: SoundTrack[],
  incoming: Pick<SoundTrack, 'name' | 'fileName' | 'duration' | 'waveform' | 'sizeBytes' | 'audioHash'> | string,
  fileName?: string
): SoundTrack | null {
  if (typeof incoming === 'string') {
    const key = normalizeTrackKey(incoming, fileName);
    const pKey = phoneticKey(incoming, fileName);
    if (key.length < 2) return null;
    return (
      existing.find((t) => {
        if (normalizeTrackKey(t.name, t.fileName) === key) return true;
        if (pKey.length >= 4 && phoneticKey(t.name, t.fileName) === pKey) return true;
        return false;
      }) ?? null
    );
  }

  const fakeTrack: SoundTrack = {
    id: '__incoming__',
    name: incoming.name,
    category: 'counter_dialogue',
    subcategory: 'Other Tamil Movie Dialogues',
    channel: 'dialogue',
    volume: 1,
    duration: incoming.duration,
    waveform: incoming.waveform,
    isFavorite: false,
    isSample: false,
    color: 'coral',
    fileName: incoming.fileName,
    sizeBytes: incoming.sizeBytes,
    audioHash: incoming.audioHash,
    playCount: 0,
    createdAt: 0,
  };

  return existing.find((t) => areTracksLikelyDuplicates(t, fakeTrack)) ?? null;
}
