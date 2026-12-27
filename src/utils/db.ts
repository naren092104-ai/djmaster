import { SoundTrack, TrackFolder } from '../types/sound';
import {
  computeAcousticEnvelope,
  computeBlobAudioHash,
  computeDedupePlan,
} from './dedupe';
import { reclassifyTrackIfNeeded } from './smartClassify';
import { buildSampleAudio, SAMPLE_PRESETS } from './synthSamples';

const DB_NAME = 'tamil_fun_sound_box_db';
const DB_VERSION = 2;
const STORE_TRACKS = 'tracks';
const STORE_BLOBS = 'blobs';
const STORE_META = 'meta';
const STORE_FOLDERS = 'folders';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_TRACKS)) {
        db.createObjectStore(STORE_TRACKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function getAllTracks(): Promise<SoundTrack[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_TRACKS, 'readonly');
  const tracks = await reqToPromise(tx.objectStore(STORE_TRACKS).getAll());
  return (tracks as SoundTrack[]).sort((a, b) => a.createdAt - b.createdAt);
}

export async function getAllTrackFolders(): Promise<TrackFolder[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_FOLDERS, 'readonly');
  const folders = await reqToPromise(tx.objectStore(STORE_FOLDERS).getAll());
  return (folders as TrackFolder[]).sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveTrackFolder(folder: TrackFolder): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  tx.objectStore(STORE_FOLDERS).put(folder);
  await txDone(tx);
}

export async function deleteTrackFolder(folderId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_FOLDERS], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const tracks = await reqToPromise(trackStore.getAll());

  for (const track of tracks as SoundTrack[]) {
    if (track.folderId === folderId) {
      const updated = { ...track };
      delete updated.folderId;
      trackStore.put(updated);
    }
  }

  tx.objectStore(STORE_FOLDERS).delete(folderId);
  await txDone(tx);
}

export async function clearTrackFolders(folderIds: string[]): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_FOLDERS], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const folderStore = tx.objectStore(STORE_FOLDERS);
  const tracks = await reqToPromise(trackStore.getAll());

  for (const track of tracks as SoundTrack[]) {
    if (track.folderId && folderIds.includes(track.folderId)) {
      const updated = { ...track };
      delete updated.folderId;
      trackStore.put(updated);
    }
  }

  for (const folderId of folderIds) folderStore.delete(folderId);
  await txDone(tx);
}

export async function saveTrack(track: SoundTrack, blob?: Blob): Promise<void> {
  const db = await openDB();
  const stores = blob ? [STORE_TRACKS, STORE_BLOBS] : [STORE_TRACKS];
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore(STORE_TRACKS).put(track);
  if (blob) {
    tx.objectStore(STORE_BLOBS).put(blob, track.id);
  }
  await txDone(tx);
}

export async function getAudioBlob(trackId: string): Promise<Blob | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_BLOBS, 'readonly');
  const result = await reqToPromise(tx.objectStore(STORE_BLOBS).get(trackId));
  return result instanceof Blob ? result : null;
}

export async function deleteTrackRecord(trackId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
  tx.objectStore(STORE_TRACKS).delete(trackId);
  tx.objectStore(STORE_BLOBS).delete(trackId);
  await txDone(tx);
}

export interface TrackBackupEntry {
  track: SoundTrack;
  blob: Blob | null;
}

export async function deleteTracksBatchWithBackup(
  tracksToDelete: SoundTrack[]
): Promise<TrackBackupEntry[]> {
  if (tracksToDelete.length === 0) return [];
  const backups: TrackBackupEntry[] = [];
  for (const t of tracksToDelete) {
    const blob = await getAudioBlob(t.id);
    backups.push({ track: t, blob });
  }
  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const blobStore = tx.objectStore(STORE_BLOBS);
  for (const t of tracksToDelete) {
    trackStore.delete(t.id);
    blobStore.delete(t.id);
  }
  await txDone(tx);
  return backups;
}

export async function restoreTracksBatch(entries: TrackBackupEntry[]): Promise<SoundTrack[]> {
  if (entries.length === 0) return [];
  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const blobStore = tx.objectStore(STORE_BLOBS);
  for (const entry of entries) {
    trackStore.put(entry.track);
    if (entry.blob) {
      blobStore.put(entry.blob, entry.track.id);
    }
  }
  await txDone(tx);
  return entries.map((e) => e.track);
}

export async function deleteSampleTracksOnly(): Promise<number> {
  const tracks = await getAllTracks();
  const samples = tracks.filter((t) => t.isSample);
  if (samples.length === 0) return 0;

  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const blobStore = tx.objectStore(STORE_BLOBS);
  for (const s of samples) {
    trackStore.delete(s.id);
    blobStore.delete(s.id);
  }
  await txDone(tx);
  return samples.length;
}

const USER_ONLY_SORT_VERSION = 1;
const CUSTOM_FOLDER_RESET_VERSION = 1;

function isAppleDoubleMetadataTrack(track: SoundTrack): boolean {
  const filePath = (track.fileName || track.name).replace(/\\/g, '/');
  const parts = filePath.split('/');
  const baseName = parts[parts.length - 1] ?? '';
  return parts.includes('__MACOSX') || baseName.startsWith('._') || baseName === '.DS_Store';
}

export async function initializeTracks(): Promise<SoundTrack[]> {
  const db = await openDB();
  const metaTx = db.transaction(STORE_META, 'readonly');
  const metaStore = metaTx.objectStore(STORE_META);
  const [sortVersion, folderResetVersion] = await Promise.all([
    reqToPromise(metaStore.get('userOnlySortVersion')),
    reqToPromise(metaStore.get('customFolderResetVersion')),
  ]);

  // Remove ALL built-in/generated samples & event-pack tracks while keeping 100% of user files,
  // and smartly assign every user track to Dialogue vs BGM vs Situation SFX.
  if (sortVersion !== USER_ONLY_SORT_VERSION) {
    const existing = await getAllTracks();
    const toRemove = existing.filter((t) => t.isSample || t.id.startsWith('event-pack-'));
    const userTracks = existing.filter((t) => !t.isSample && !t.id.startsWith('event-pack-'));

    const updatedUsers: SoundTrack[] = [];
    for (const ut of userTracks) {
      const { track: sorted, changed } = reclassifyTrackIfNeeded(ut);
      if (changed) updatedUsers.push(sorted);
    }

    const tx = db.transaction([STORE_TRACKS, STORE_BLOBS, STORE_META], 'readwrite');
    const trackStore = tx.objectStore(STORE_TRACKS);
    const blobStore = tx.objectStore(STORE_BLOBS);
    for (const rem of toRemove) {
      trackStore.delete(rem.id);
      blobStore.delete(rem.id);
    }
    for (const upd of updatedUsers) {
      trackStore.put(upd);
    }
    tx.objectStore(STORE_META).put(USER_ONLY_SORT_VERSION, 'userOnlySortVersion');
    await txDone(tx);
  }

  if (folderResetVersion !== CUSTOM_FOLDER_RESET_VERSION) {
    const tracksWithFolders = (await getAllTracks()).filter((track) => track.folderId);
    const tx = db.transaction([STORE_TRACKS, STORE_FOLDERS, STORE_META], 'readwrite');
    const trackStore = tx.objectStore(STORE_TRACKS);
    for (const track of tracksWithFolders) {
      const unfiledTrack = { ...track };
      delete unfiledTrack.folderId;
      trackStore.put(unfiledTrack);
    }
    tx.objectStore(STORE_FOLDERS).clear();
    tx.objectStore(STORE_META).put(CUSTOM_FOLDER_RESET_VERSION, 'customFolderResetVersion');
    await txDone(tx);
  }

  const tracks = await getAllTracks();
  const macMetadataTracks = tracks.filter(isAppleDoubleMetadataTrack);
  if (macMetadataTracks.length === 0) return tracks;

  // AppleDouble sidecars are macOS metadata, not audio files, and were occasionally
  // imported because they inherit the original track's .mp3 filename extension.
  const cleanupTx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
  const trackStore = cleanupTx.objectStore(STORE_TRACKS);
  const blobStore = cleanupTx.objectStore(STORE_BLOBS);
  for (const track of macMetadataTracks) {
    trackStore.delete(track.id);
    blobStore.delete(track.id);
  }
  await txDone(cleanupTx);
  return tracks.filter((track) => !isAppleDoubleMetadataTrack(track));
}

export async function reclassifyTracksInDb(): Promise<{ tracks: SoundTrack[]; updatedCount: number }> {
  const existing = await getAllTracks();
  const updated: SoundTrack[] = [];
  const nextAll: SoundTrack[] = [];

  for (const t of existing) {
    const { track, changed } = reclassifyTrackIfNeeded(t);
    nextAll.push(track);
    if (changed) updated.push(track);
  }

  if (updated.length > 0) {
    const db = await openDB();
    const tx = db.transaction(STORE_TRACKS, 'readwrite');
    const store = tx.objectStore(STORE_TRACKS);
    for (const upd of updated) {
      store.put(upd);
    }
    await txDone(tx);
  }

  return { tracks: nextAll, updatedCount: updated.length };
}

export async function dedupeTracksInDb(): Promise<{ tracks: SoundTrack[]; mergedCount: number }> {
  const existing = await getAllTracks();
  if (existing.length <= 1) {
    return { tracks: existing, mergedCount: 0 };
  }

  // Step 1: Populate missing SHA-256 audio hashes from real stored blobs (fast & catches 100% identical renamed files!)
  const hashedTracks: SoundTrack[] = [];
  const newlyHashed: SoundTrack[] = [];
  for (const t of existing) {
    if (t.audioHash) {
      hashedTracks.push(t);
      continue;
    }
    const blob = await getAudioBlob(t.id);
    if (blob) {
      try {
        const hash = await computeBlobAudioHash(blob);
        const withHash = { ...t, audioHash: hash };
        hashedTracks.push(withHash);
        newlyHashed.push(withHash);
        continue;
      } catch {
        // ignore hash failure
      }
    }
    hashedTracks.push(t);
  }

  // Step 2: Only decode PCM acoustic envelopes for tracks that have at least one close-duration neighbor
  const candidateIds = new Set<string>();
  for (let i = 0; i < hashedTracks.length; i++) {
    const a = hashedTracks[i];
    if (a.duration <= 0.25) continue;
    for (let j = i + 1; j < hashedTracks.length; j++) {
      const b = hashedTracks[j];
      if (b.duration <= 0.25) continue;
      if (a.audioHash && b.audioHash && a.audioHash === b.audioHash) continue;
      const diff = Math.abs(a.duration - b.duration);
      const tol = Math.max(0.5, Math.max(a.duration, b.duration) * 0.06);
      if (diff <= tol) {
        candidateIds.add(a.id);
        candidateIds.add(b.id);
      }
    }
  }

  const envelopes = new Map<string, number[]>();
  // Cap decoding count so huge libraries stay fast (<2s)
  let decodedCount = 0;
  for (const id of candidateIds) {
    if (decodedCount >= 60) break;
    const blob = await getAudioBlob(id);
    if (!blob) continue;
    const env = await computeAcousticEnvelope(blob, 96);
    if (env) {
      envelopes.set(id, env.envelope);
      decodedCount++;
    }
  }

  // Step 3: Run full Union-Find acoustic + hash + fuzzy spelling merge
  const plan = computeDedupePlan(hashedTracks, envelopes);
  if (plan.mergedCount === 0 && newlyHashed.length === 0) {
    return { tracks: hashedTracks, mergedCount: 0 };
  }

  const db = await openDB();
  const tx = db.transaction([STORE_TRACKS, STORE_BLOBS], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const blobStore = tx.objectStore(STORE_BLOBS);

  const removedSet = new Set(plan.removedIds);
  for (const h of newlyHashed) {
    if (!removedSet.has(h.id)) trackStore.put(h);
  }
  for (const updated of plan.updatedToSave) {
    trackStore.put(updated);
  }
  for (const removeId of plan.removedIds) {
    trackStore.delete(removeId);
    blobStore.delete(removeId);
  }
  await txDone(tx);
  return { tracks: plan.kept, mergedCount: plan.mergedCount };
}

export async function seedSampleTracks(force = false): Promise<SoundTrack[]> {
  if (!force) {
    return initializeTracks();
  }

  const db = await openDB();
  const existing = await getAllTracks();
  const existingMap = new Map(existing.map((t) => [t.id, t]));
  const now = Date.now();

  const tx = db.transaction([STORE_TRACKS, STORE_BLOBS, STORE_META], 'readwrite');
  const trackStore = tx.objectStore(STORE_TRACKS);
  const blobStore = tx.objectStore(STORE_BLOBS);

  SAMPLE_PRESETS.forEach((preset, idx) => {
    const prev = existingMap.get(preset.id);
    if (prev && !prev.isSample) {
      return;
    }

    const { blob, duration, waveform } = buildSampleAudio(preset);
    const track: SoundTrack = {
      id: preset.id,
      name: preset.name,
      category: preset.category,
      subcategory: preset.subcategory,
      channel: preset.channel,
      volume: 0.9,
      duration,
      waveform,
      isFavorite: false,
      isSample: true,
      samplePresetId: preset.id,
      shortcutKey: preset.shortcutKey,
      color: preset.color,
      fileName: `${preset.id}.wav`,
      mimeType: 'audio/wav',
      sizeBytes: blob.size,
      playCount: 0,
      createdAt: now + idx,
      description: preset.description,
    };
    trackStore.put(track);
    blobStore.put(blob, track.id);
  });

  tx.objectStore(STORE_META).put(true, 'samplesSeeded');
  await txDone(tx);
  return getAllTracks();
}

export async function getBlobOrRegenerateSample(track: SoundTrack): Promise<Blob | null> {
  const existing = await getAudioBlob(track.id);
  if (existing) return existing;

  if (track.isSample && track.samplePresetId) {
    const preset = SAMPLE_PRESETS.find((p) => p.id === track.samplePresetId);
    if (preset) {
      const { blob } = buildSampleAudio(preset);
      const db = await openDB();
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).put(blob, track.id);
      await txDone(tx);
      return blob;
    }
  }
  return null;
}

export async function getStorageEstimate(): Promise<{ usedBytes: number; quotaBytes: number } | null> {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        usedBytes: est.usage ?? 0,
        quotaBytes: est.quota ?? 0,
      };
    } catch {
      return null;
    }
  }
  return null;
}
