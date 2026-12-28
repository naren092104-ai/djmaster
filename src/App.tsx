import { useCallback, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { AudioClipperView } from './components/AudioClipperView';
import { DjWorkstation } from './components/DjWorkstation';
import { DuplicateManager } from './components/DuplicateManager';
import { EditTrackModal } from './components/EditTrackModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ShortcutsModal } from './components/ShortcutsModal';
import { useSoundEngine } from './hooks/useSoundEngine';
import { AudioChannel, MainCategory, SoundTrack, TrackFolder } from './types/sound';
import { analyzeAudioFile, buildTrackFromFile, isSupportedAudioFile } from './utils/audioImporter';
import {
  deleteTrackRecord,
  deleteTrackFolder,
  deleteTracksBatchWithBackup,
  getAllTrackFolders,
  getStorageEstimate,
  initializeTracks,
  reclassifyTracksInDb,
  restoreTracksBatch,
  saveTrack,
  saveTrackFolder,
  TrackBackupEntry,
  clearTrackFolders,
} from './utils/db';
import { bestWaveformCorrelation } from './utils/dedupe';

const AUTO_DELETE_STORAGE_KEY = 'dj_master_auto_delete_similar_v1';

interface AutoDeleteConfig {
  enabled: boolean;
  includeDialogues: boolean;
}

function loadAutoDeleteConfig(): AutoDeleteConfig {
  try {
    const raw = localStorage.getItem(AUTO_DELETE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AutoDeleteConfig>;
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        includeDialogues: typeof parsed.includeDialogues === 'boolean' ? parsed.includeDialogues : false,
      };
    }
  } catch {
    // ignore invalid storage
  }
  return { enabled: true, includeDialogues: false };
}

function findSimilarAudioMatch(
  pool: SoundTrack[],
  incoming: SoundTrack
): { match: SoundTrack; reason: 'exact' | 'similar' } | null {
  if (incoming.audioHash) {
    const exact = pool.find((t) => t.audioHash && t.audioHash === incoming.audioHash);
    if (exact) return { match: exact, reason: 'exact' };
  }

  if (incoming.duration > 0.25 && incoming.waveform.length >= 8) {
    let bestMatch: SoundTrack | null = null;
    let bestScore = 0;
    for (const existing of pool) {
      if (existing.duration <= 0.25 || existing.waveform.length < 8) continue;
      const diff = Math.abs(existing.duration - incoming.duration);
      const maxDiff = Math.max(0.65, Math.max(existing.duration, incoming.duration) * 0.08);
      if (diff > maxDiff) continue;
      const corr = bestWaveformCorrelation(existing.waveform, incoming.waveform, 3);
      if (corr >= 0.92 && corr > bestScore) {
        bestScore = corr;
        bestMatch = existing;
      }
    }
    if (bestMatch) return { match: bestMatch, reason: 'similar' };
  }

  return null;
}

export default function App() {
  const [tracks, setTracks] = useState<SoundTrack[]>([]);
  const [folders, setFolders] = useState<TrackFolder[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingTrack, setEditingTrack] = useState<SoundTrack | null>(null);
  const [showClipper, setShowClipper] = useState(false);
  const [clipTargetTrackId, setClipTargetTrackId] = useState<string | null>(null);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [newlyImportedIds, setNewlyImportedIds] = useState<string[]>([]);
  const [autoDeleteConfig, setAutoDeleteConfig] = useState<AutoDeleteConfig>(() =>
    loadAutoDeleteConfig()
  );
  const [undoStack, setUndoStack] = useState<
    Array<{
      entries: TrackBackupEntry[];
      restoredFromMerges: Array<{
        keepTrackId: string;
        prevPlayCount: number;
        prevFavorite: boolean;
        prevShortcut?: string;
      }>;
    }>
  >([]);

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
  } | null>(null);
  const [storageEstimate, setStorageEstimate] = useState<{
    usedBytes: number;
    quotaBytes: number;
  } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3400);
  }, []);

  const refreshStorage = useCallback(async () => {
    const est = await getStorageEstimate();
    setStorageEstimate(est);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const initial = await initializeTracks();
      const initialFolders = await getAllTrackFolders();
      return [initial, initialFolders] as const;
    })()
      .then(([initial, initialFolders]) => {
        if (!active) return;
        setTracks(initial);
        setFolders(initialFolders);
        setLoading(false);
        refreshStorage();
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
        showToast('Could not open local audio storage.', 'error');
      });
    return () => {
      active = false;
    };
  }, [refreshStorage, showToast]);

  const handleTrackPlayed = useCallback((trackId: string) => {
    const now = Date.now();
    setTracks((prev) =>
      prev.map((t) => {
        if (t.id !== trackId) return t;
        const updated = { ...t, playCount: t.playCount + 1, lastPlayedAt: now };
        saveTrack(updated).catch(() => {});
        return updated;
      })
    );
  }, []);

  const engine = useSoundEngine({
    tracks,
    onTrackPlayed: handleTrackPlayed,
    onError: (msg) => showToast(msg, 'error'),
  });

  const handleUpdateTrack = useCallback(async (updated: SoundTrack) => {
    setTracks((prev) =>
      prev.map((t) => {
        if (t.id === updated.id) return updated;
        if (updated.shortcutKey && t.shortcutKey === updated.shortcutKey) {
          const cleared = { ...t, shortcutKey: undefined };
          saveTrack(cleared).catch(() => {});
          return cleared;
        }
        return t;
      })
    );
    await saveTrack(updated);
  }, []);

  const handleToggleFavorite = useCallback(async (trackId: string) => {
    setTracks((prev) =>
      prev.map((t) => {
        if (t.id !== trackId) return t;
        const updated = { ...t, isFavorite: !t.isFavorite };
        saveTrack(updated).catch(() => {});
        return updated;
      })
    );
  }, []);

  const handleReplaceAudio = useCallback(
    async (draft: SoundTrack, file: File) => {
      try {
        const { duration, waveform, bpm } = await analyzeAudioFile(file);
        const updated: SoundTrack = {
          ...draft,
          duration,
          waveform,
          bpm,
          isSample: false,
          samplePresetId: undefined,
          fileName: file.name,
          mimeType: file.type || 'audio/mpeg',
          sizeBytes: file.size,
        };
        engine.evictTrack(draft.id);
        await saveTrack(updated, file);
        setTracks((prev) =>
          prev.map((t) => {
            if (t.id === updated.id) return updated;
            if (updated.shortcutKey && t.shortcutKey === updated.shortcutKey) {
              const cleared = { ...t, shortcutKey: undefined };
              saveTrack(cleared).catch(() => {});
              return cleared;
            }
            return t;
          })
        );
        setEditingTrack(null);
        refreshStorage();
        showToast(`Replaced audio with "${file.name}".`);
      } catch {
        showToast('Could not replace this audio file.', 'error');
      }
    },
    [engine, refreshStorage, showToast]
  );

  const handleDeleteTrack = useCallback(
    async (trackId: string) => {
      engine.evictTrack(trackId);
      await deleteTrackRecord(trackId);
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setEditingTrack(null);
      refreshStorage();
      showToast('Sound removed.');
    },
    [engine, refreshStorage, showToast]
  );

  const handleDeleteTracks = useCallback(
    async (trackIds: string[]) => {
      const uniqueIds = [...new Set(trackIds)];
      if (uniqueIds.length === 0) return;
      try {
        const selected = tracks.filter((track) => uniqueIds.includes(track.id));
        const backups = await deleteTracksBatchWithBackup(selected);
        if (backups.length === 0) return;
        const deletedIds = new Set(backups.map((entry) => entry.track.id));
        for (const id of deletedIds) engine.evictTrack(id);
        setTracks((prev) => prev.filter((track) => !deletedIds.has(track.id)));
        setNewlyImportedIds((prev) => prev.filter((id) => !deletedIds.has(id)));
        setEditingTrack((current) => (current && deletedIds.has(current.id) ? null : current));
        setUndoStack((prev) => [{ entries: backups, restoredFromMerges: [] }, ...prev].slice(0, 3));
        refreshStorage();
        showToast(
          `Deleted ${backups.length} sound${backups.length === 1 ? '' : 's'} — click Undo in Duplicates to restore.`
        );
      } catch {
        showToast('Could not delete all selected sounds.', 'error');
      }
    },
    [engine, refreshStorage, showToast, tracks]
  );

  const handleCreateFolder = useCallback(
    async (name: string): Promise<TrackFolder | null> => {
      const cleanName = name.trim();
      if (!cleanName) return null;
      if (folders.some((folder) => folder.name.toLowerCase() === cleanName.toLowerCase())) {
        showToast('A folder with that name already exists.', 'error');
        return null;
      }
      const folder: TrackFolder = {
        id: crypto.randomUUID(),
        name: cleanName,
        createdAt: Date.now(),
      };
      await saveTrackFolder(folder);
      setFolders((prev) => [...prev, folder].sort((a, b) => a.name.localeCompare(b.name)));
      return folder;
    },
    [folders, showToast]
  );

  const handleDeleteFolder = useCallback(
    async (folderId: string) => {
      const affectedCount = tracks.filter((track) => track.folderId === folderId).length;
      await deleteTrackFolder(folderId);
      setTracks((prev) =>
        prev.map((track) => {
          if (track.folderId !== folderId) return track;
          const { folderId: _folderId, ...trackWithoutFolder } = track;
          return trackWithoutFolder;
        })
      );
      setFolders((prev) => prev.filter((folder) => folder.id !== folderId));
      showToast(`Folder deleted. ${affectedCount} audio file(s) remain in All Audio.`);
    },
    [showToast, tracks]
  );

  const handleClearFolders = useCallback(async () => {
    if (folders.length === 0) return;
    const folderIds = folders.map((folder) => folder.id);
    const affectedCount = tracks.filter((track) => track.folderId && folderIds.includes(track.folderId)).length;
    await clearTrackFolders(folderIds);
    setTracks((prev) =>
      prev.map((track) => {
        if (!track.folderId || !folderIds.includes(track.folderId)) return track;
        const { folderId: _folderId, ...trackWithoutFolder } = track;
        return trackWithoutFolder;
      })
    );
    setFolders([]);
    showToast(`Removed ${folders.length} folder(s). ${affectedCount} audio file(s) remain in All Audio.`);
  }, [folders, showToast, tracks]);

  const handleMoveTrackToFolder = useCallback(
    async (trackId: string, folderId: string | null) => {
      const track = tracks.find((item) => item.id === trackId);
      if (!track || track.folderId === (folderId ?? undefined)) return;
      const updated = { ...track };
      if (folderId) updated.folderId = folderId;
      else delete updated.folderId;
      await saveTrack(updated);
      setTracks((prev) => prev.map((item) => (item.id === trackId ? updated : item)));
      const folderName = folders.find((folder) => folder.id === folderId)?.name ?? 'All Audio';
      showToast(`Moved "${track.name}" to ${folderName}.`);
    },
    [folders, showToast, tracks]
  );

  const handleImportFiles = useCallback(
    async (
      files: File[],
      override?: { category?: MainCategory; subcategory?: string },
      folderId?: string | null
    ) => {
      if (files.length === 0) return;
      const importableFiles = files.filter(isSupportedAudioFile);
      const ignoredMetadataFiles = files.length - importableFiles.length;
      if (importableFiles.length === 0) {
        showToast(
          ignoredMetadataFiles > 0
            ? `Ignored ${ignoredMetadataFiles} macOS metadata file${ignoredMetadataFiles === 1 ? '' : 's'}; choose the parent folder containing the real audio files, not its __MACOSX folder.`
            : 'No supported audio files found.',
          'error'
        );
        return;
      }
      setImporting(true);
      const added: SoundTrack[] = [];
      const filedDuplicates: SoundTrack[] = [];
      const workingPool: SoundTrack[] = [...tracks];
      const existingHashes = new Set(tracks.map((t) => t.audioHash).filter(Boolean));
      let autoDeletedDupes = 0;
      let flaggedDupes = 0;
      let failed = 0;
      let firstFailureReason = '';

      for (let i = 0; i < importableFiles.length; i++) {
        const file = importableFiles[i];
        setImportProgress({ done: i, total: importableFiles.length, currentName: file.name });
        try {
          const { track: importedTrack, blob } = await buildTrackFromFile(file, override);
          const track = folderId ? { ...importedTrack, folderId } : importedTrack;
          if (autoDeleteConfig.enabled) {
            const match = findSimilarAudioMatch(workingPool, track);
            if (match) {
              if (folderId && match.match.folderId !== folderId) {
                const filedMatch = { ...match.match, folderId };
                await saveTrack(filedMatch);
                const poolIndex = workingPool.findIndex((item) => item.id === filedMatch.id);
                if (poolIndex >= 0) workingPool[poolIndex] = filedMatch;
                filedDuplicates.push(filedMatch);
              } else {
                autoDeletedDupes++;
              }
              continue;
            }
          } else if (track.audioHash && existingHashes.has(track.audioHash)) {
            flaggedDupes++;
          }
          if (track.audioHash) existingHashes.add(track.audioHash);
          await saveTrack(track, blob);
          workingPool.push(track);
          added.push(track);
        } catch (error) {
          failed++;
          if (!firstFailureReason && error instanceof Error) firstFailureReason = error.message;
        }
      }

      setImportProgress({ done: importableFiles.length, total: importableFiles.length, currentName: 'Done' });
      if (added.length > 0 || filedDuplicates.length > 0) {
        const filedById = new Map(filedDuplicates.map((track) => [track.id, track]));
        setTracks((prev) => [
          ...prev.map((track) => filedById.get(track.id) ?? track),
          ...added,
        ]);
        setNewlyImportedIds((prev) => [...prev, ...added.map((t) => t.id)]);
        refreshStorage();
        const details: string[] = [];
        if (filedDuplicates.length > 0) {
          details.push(`filed ${filedDuplicates.length} existing duplicate${filedDuplicates.length === 1 ? '' : 's'} into the selected folder`);
        }
        if (autoDeletedDupes > 0) {
          details.push(
            `auto-deleted ${autoDeletedDupes} exact/similar duplicate${autoDeletedDupes === 1 ? '' : 's'}`
          );
        }
        if (flaggedDupes > 0) {
          details.push(
            `${flaggedDupes} potential duplicate${flaggedDupes === 1 ? '' : 's'} flagged in Duplicates`
          );
        }
        if (failed > 0) details.push(`${failed} skipped${firstFailureReason ? `: ${firstFailureReason}` : ''}`);
        if (ignoredMetadataFiles > 0) {
          details.push(`ignored ${ignoredMetadataFiles} macOS metadata sidecar${ignoredMetadataFiles === 1 ? '' : 's'}`);
        }
        showToast(
          `${added.length > 0 ? `Imported ${added.length} file${added.length === 1 ? '' : 's'}` : 'No new files imported'}${
            details.length > 0 ? ` · ${details.join(' · ')}` : ''
          }.`
        );
      } else if (autoDeletedDupes > 0) {
        showToast(
          `Auto-deleted ${autoDeletedDupes} exact/similar duplicate${autoDeletedDupes === 1 ? '' : 's'} — already in library.`
        );
      } else {
        const details = [firstFailureReason, ignoredMetadataFiles > 0
          ? `Ignored ${ignoredMetadataFiles} macOS metadata sidecar file${ignoredMetadataFiles === 1 ? '' : 's'}.`
          : ''].filter(Boolean);
        showToast(details.join(' ') || 'No supported audio files found.', 'error');
      }

      window.setTimeout(() => {
        setImporting(false);
        setImportProgress(null);
      }, 300);
    },
    [autoDeleteConfig.enabled, refreshStorage, showToast, tracks]
  );

  const handleUpdateAutoDeleteConfig = useCallback((patch: Partial<AutoDeleteConfig>) => {
    setAutoDeleteConfig((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(AUTO_DELETE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleOpenDuplicateManager = useCallback(() => {
    setShowDuplicates(true);
  }, []);

  const handleHashDiscovered = useCallback((updated: SoundTrack) => {
    setTracks((prev) => prev.map((t) => (t.id === updated.id ? { ...t, audioHash: updated.audioHash } : t)));
  }, []);

  const handleDuplicateDeleteConfirmed = useCallback(
    async (params: {
      toDelete: SoundTrack[];
      metadataMerges: Array<{
        keepTrackId: string;
        addPlays: number;
        setFavorite: boolean;
        shortcutKey?: string;
      }>;
      toastMessage?: string;
    }) => {
      const { toDelete, metadataMerges, toastMessage } = params;
      if (toDelete.length === 0) return;

      // Capture pre-merge metadata for clean undo
      const restoredFromMerges = metadataMerges
        .map((m) => {
          const orig = tracks.find((t) => t.id === m.keepTrackId);
          if (!orig) return null;
          return {
            keepTrackId: orig.id,
            prevPlayCount: orig.playCount,
            prevFavorite: orig.isFavorite,
            prevShortcut: orig.shortcutKey,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      for (const t of toDelete) {
        engine.evictTrack(t.id);
      }

      const backupEntries = await deleteTracksBatchWithBackup(toDelete);
      const deleteIdSet = new Set(toDelete.map((t) => t.id));

      // Apply metadata merges onto preserved Original records
      const mergeMap = new Map(metadataMerges.map((m) => [m.keepTrackId, m]));
      const nextTracks: SoundTrack[] = [];
      for (const t of tracks) {
        if (deleteIdSet.has(t.id)) continue;
        const merge = mergeMap.get(t.id);
        if (merge) {
          const updated: SoundTrack = {
            ...t,
            playCount: (t.playCount || 0) + merge.addPlays,
            isFavorite: t.isFavorite || merge.setFavorite,
            shortcutKey: t.shortcutKey || merge.shortcutKey,
          };
          await saveTrack(updated).catch(() => {});
          nextTracks.push(updated);
        } else {
          nextTracks.push(t);
        }
      }

      setTracks(nextTracks);
      setNewlyImportedIds((prev) => prev.filter((id) => !deleteIdSet.has(id)));
      setUndoStack((prev) => {
        const next = [{ entries: backupEntries, restoredFromMerges }, ...prev];
        return next.slice(0, 3);
      });
      refreshStorage();
      showToast(
        toastMessage ??
          `Deleted ${toDelete.length} duplicate${toDelete.length === 1 ? '' : 's'} — click Undo to restore.`
      );
    },
    [engine, refreshStorage, showToast, tracks]
  );

  const handleUndoLastDelete = useCallback(async () => {
    if (undoStack.length === 0) return;
    const [latest, ...rest] = undoStack;
    const restored = await restoreTracksBatch(latest.entries);

    const revertMap = new Map(latest.restoredFromMerges.map((m) => [m.keepTrackId, m]));
    setTracks((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const updatedPrev = prev.map((t) => {
        const rev = revertMap.get(t.id);
        if (!rev) return t;
        const reverted: SoundTrack = {
          ...t,
          playCount: rev.prevPlayCount,
          isFavorite: rev.prevFavorite,
          shortcutKey: rev.prevShortcut,
        };
        saveTrack(reverted).catch(() => {});
        return reverted;
      });
      const addBack = restored.filter((r) => !existingIds.has(r.id));
      return [...updatedPrev, ...addBack].sort((a, b) => a.createdAt - b.createdAt);
    });

    setUndoStack(rest);
    refreshStorage();
    showToast(`Restored ${restored.length} audio file${restored.length === 1 ? '' : 's'}.`);
  }, [refreshStorage, showToast, undoStack]);

  const handleAutoSortLibrary = useCallback(async () => {
    const res = await reclassifyTracksInDb();
    setTracks(res.tracks);
    if (res.updatedCount > 0) {
      showToast(`Sorted ${res.updatedCount} track${res.updatedCount === 1 ? '' : 's'} into Dialogues & BGMs.`);
    } else {
      showToast('All Dialogues and BGMs are already sorted cleanly.');
    }
  }, [showToast]);

  const handleDropFilesToDeck = useCallback(
    async (channel: AudioChannel, files: File[]) => {
      if (files.length === 0) return;
      const importableFiles = files.filter(isSupportedAudioFile);
      if (importableFiles.length === 0) {
        showToast('Ignored macOS metadata files; drop an actual audio file onto the deck.', 'error');
        return;
      }
      const first = importableFiles[0];
      try {
        const workingPool: SoundTrack[] = [...tracks];
        const { track, blob } = await buildTrackFromFile(first, { channel });
        const addedTracks: SoundTrack[] = [];
        let targetTrack = track;
        let autoSkipped = 0;

        const firstMatch = autoDeleteConfig.enabled ? findSimilarAudioMatch(workingPool, track) : null;
        if (firstMatch) {
          targetTrack = firstMatch.match;
          autoSkipped++;
        } else {
          await saveTrack(track, blob);
          addedTracks.push(track);
          workingPool.push(track);
        }

        for (let i = 1; i < importableFiles.length; i++) {
          try {
            const extra = await buildTrackFromFile(importableFiles[i]);
            if (autoDeleteConfig.enabled && findSimilarAudioMatch(workingPool, extra.track)) {
              autoSkipped++;
              continue;
            }
            await saveTrack(extra.track, extra.blob);
            addedTracks.push(extra.track);
            workingPool.push(extra.track);
          } catch {
            // skip invalid extra files
          }
        }
        if (addedTracks.length > 0) {
          setTracks((prev) => [...prev, ...addedTracks]);
          setNewlyImportedIds((prev) => [...prev, ...addedTracks.map((t) => t.id)]);
          refreshStorage();
        }
        await engine.loadTrackToDeck(channel, targetTrack, {
          autoPlay: channel === 'bgm'
            ? engine.settings.autoPlayBgmOnLoad
            : engine.settings.autoPlayDialogueOnLoad,
        });
        const deckLabel = channel === 'bgm' ? 'Deck A' : 'Deck B';
        if (firstMatch) {
          showToast(
            `Skipped duplicate · loaded existing "${targetTrack.name}" to ${deckLabel}${
              autoSkipped > 1 ? ` (${autoSkipped} auto-deleted)` : ''
            }.`
          );
        } else {
          showToast(
            `Added & loaded "${targetTrack.name}" to ${deckLabel}${
              autoSkipped > 0 ? ` · auto-deleted ${autoSkipped} duplicate${autoSkipped === 1 ? '' : 's'}` : ''
            }.`
          );
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not import this audio file.', 'error');
      }
    },
    [autoDeleteConfig.enabled, engine, refreshStorage, showToast, tracks]
  );

  const handleSaveClip = useCallback(
    async (track: SoundTrack, blob: Blob) => {
      await saveTrack(track, blob);
      setTracks((prev) => [...prev, track]);
      refreshStorage();
    },
    [refreshStorage]
  );

  const handleOpenSplitTrack = useCallback((trackId: string) => {
    setClipTargetTrackId(trackId || null);
    setShowClipper(true);
  }, []);

  const usedShortcuts = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of tracks) {
      if (t.shortcutKey) map[t.shortcutKey] = t.id;
    }
    return map;
  }, [tracks]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        editingTrack ||
        showShortcuts ||
        showClipper ||
        showDuplicates
      ) {
        if (e.key === 'Escape') {
          setShowShortcuts(false);
          setShowClipper(false);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        engine.stopAll();
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        engine.togglePlayPauseChannel(engine.lastActiveChannel);
        return;
      }

      const upper = e.key.toUpperCase();
      if (upper === 'R') {
        e.preventDefault();
        if (tracks.length > 0) {
          const pick = tracks[Math.floor(Math.random() * tracks.length)];
          engine.togglePreviewTrack(pick);
        }
        return;
      }

      if (upper === 'M') {
        e.preventDefault();
        engine.updateSettings({ masterMuted: !engine.settings.masterMuted });
        return;
      }

      const matched = tracks.find((t) => t.shortcutKey?.toUpperCase() === upper);
      if (matched) {
        e.preventDefault();
        engine.playTrack(matched);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingTrack, engine, showClipper, showDuplicates, showShortcuts, tracks]);

  return (
    <div className="min-h-screen bg-[#090A0D] text-[#F1F3F7]">
      <OfflineIndicator />

      <DjWorkstation
        tracks={tracks}
        loading={loading}
        importing={importing}
        importProgress={importProgress}
        storageEstimate={storageEstimate}
        folders={folders}
        settings={engine.settings}
        bgmState={engine.bgmState}
        dialogueState={engine.dialogueState}
        cuePoints={engine.cuePoints}
        hotCues={engine.hotCues}
        loopRegions={engine.loopRegions}
        lastActiveChannel={engine.lastActiveChannel}
        isBgmDucked={engine.isBgmDucked}
        isAutoFading={engine.isAutoFading}
        isRecording={engine.isRecording}
        recordingSeconds={engine.recordingSeconds}
        lastRecordingUrl={engine.lastRecordingUrl}
        getLevels={engine.getLevels}
        previewTrackId={engine.previewTrackId}
        onUpdateSettings={engine.updateSettings}
        onUpdateDeckEq={engine.updateDeckEq}
        onResetDeckEq={engine.resetDeckEq}
        onToggleDeckFx={engine.toggleDeckFx}
        onLoadTrack={(ch, t, autoPlay) => engine.loadTrackToDeck(ch, t, { autoPlay })}
        onTriggerTrack={(t) => engine.togglePreviewTrack(t)}
        onTogglePlayPause={engine.togglePlayPauseChannel}
        onStopChannel={engine.stopChannel}
        onStopAll={engine.stopAll}
        onSeek={engine.seekChannel}
        onNudge={engine.nudgeDeck}
        onSetCue={engine.setDeckCue}
        onJumpCue={engine.jumpToCue}
        onTriggerHotCue={engine.triggerHotCue}
        onClearHotCue={engine.clearHotCue}
        onSetLoopIn={engine.setLoopIn}
        onSetLoopOut={engine.setLoopOut}
        onToggleLoopRegion={engine.toggleLoopRegion}
        onClearLoopRegion={engine.clearLoopRegion}
        onSyncDeckBpm={engine.syncDeckBpm}
        onToggleChannelMute={engine.toggleChannelMute}
        onAutoCrossfade={engine.autoCrossfadeTo}
        onPlayDjFx={engine.playDjFx}
        onStartRecording={engine.startRecording}
        onStopRecording={engine.stopRecording}
        onClearRecording={engine.clearRecording}
        onImportFiles={(files, folderId) => handleImportFiles(files, undefined, folderId)}
        onCreateFolder={handleCreateFolder}
        onDeleteFolder={handleDeleteFolder}
        onClearFolders={handleClearFolders}
        onMoveTrackToFolder={handleMoveTrackToFolder}
        onDropFilesToDeck={handleDropFilesToDeck}
        onToggleFavorite={handleToggleFavorite}
        onEditTrack={setEditingTrack}
        onDeleteTrack={handleDeleteTrack}
        onDeleteTracks={handleDeleteTracks}
        onSplitTrack={handleOpenSplitTrack}
        onOpenClipper={() => {
          setClipTargetTrackId(null);
          setShowClipper(true);
        }}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onMergeDuplicates={handleOpenDuplicateManager}
        onAutoSort={handleAutoSortLibrary}
        onNotify={(msg) => showToast(msg)}
        onSetDeckAudioOutput={engine.setDeckAudioOutput}
        onTestDeckAudioOutput={engine.testDeckAudioOutput}
      />

      {showDuplicates && (
        <DuplicateManager
          tracks={tracks}
          newlyImportedIds={newlyImportedIds}
          undoAvailableCount={undoStack.reduce((sum, s) => sum + s.entries.length, 0)}
          autoDeleteConfig={autoDeleteConfig}
          onUpdateAutoDeleteConfig={handleUpdateAutoDeleteConfig}
          onDeleteConfirmed={handleDuplicateDeleteConfirmed}
          onUndoLastDelete={handleUndoLastDelete}
          onHashDiscovered={handleHashDiscovered}
          onNotify={showToast}
          onClose={() => setShowDuplicates(false)}
        />
      )}

      {showClipper && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setShowClipper(false)}
        >
          <div
            className="relative my-6 w-full max-w-5xl border border-white/15 bg-[#0F1117] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowClipper(false)}
              aria-label="Close Split Audio studio"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center border border-white/15 bg-[#06070A] text-white/70 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <AudioClipperView
              tracks={tracks}
              initialTrackId={clipTargetTrackId}
              onSaveClip={handleSaveClip}
              onTriggerTrack={(t) => engine.togglePreviewTrack(t)}
              onLoadToDeck={(ch, t) => {
                engine.loadTrackToDeck(ch, t, { autoPlay: false });
                showToast(`Loaded "${t.name}" to ${ch === 'bgm' ? 'Deck A' : 'Deck B'}.`);
              }}
              onNotify={showToast}
            />
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 border px-3.5 py-2 font-mono text-[11px] font-medium shadow-xl transition ${
            toast.tone === 'error'
              ? 'border-red-500/50 bg-[#221013] text-red-200'
              : 'border-white/15 bg-[#161922] text-white'
          }`}
        >
          {toast.text}
        </div>
      )}

      {editingTrack && (
        <EditTrackModal
          track={editingTrack}
          usedShortcuts={usedShortcuts}
          onSave={async (updated) => {
            await handleUpdateTrack(updated);
            setEditingTrack(null);
            showToast('Audio details saved.');
          }}
          onReplaceAudio={handleReplaceAudio}
          onDelete={handleDeleteTrack}
          onClose={() => setEditingTrack(null)}
        />
      )}

      {showShortcuts && (
        <ShortcutsModal tracks={tracks} onClose={() => setShowShortcuts(false)} />
      )}
    </div>
  );
}
