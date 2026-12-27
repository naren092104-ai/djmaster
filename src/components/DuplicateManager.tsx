import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  GitMerge,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import { MainCategory, SoundTrack } from '../types/sound';
import { getAudioBlob } from '../utils/db';
import {
  DuplicateGroup,
  DuplicateLevel,
  DuplicateMember,
  DuplicateScanResult,
  loadIgnoredGroupSignatures,
  makeGroupSignature,
  runSmartDuplicateScan,
  saveIgnoredGroupSignatures,
  ScanProgress,
  ScanScope,
} from '../utils/duplicateScanner';

interface DuplicateManagerProps {
  tracks: SoundTrack[];
  newlyImportedIds: string[];
  undoAvailableCount: number;
  autoDeleteConfig: { enabled: boolean; includeDialogues: boolean };
  onUpdateAutoDeleteConfig: (patch: Partial<{ enabled: boolean; includeDialogues: boolean }>) => void;
  onDeleteConfirmed: (params: {
    toDelete: SoundTrack[];
    metadataMerges: Array<{
      keepTrackId: string;
      addPlays: number;
      setFavorite: boolean;
      shortcutKey?: string;
    }>;
    toastMessage?: string;
  }) => Promise<void>;
  onUndoLastDelete: () => Promise<void>;
  onHashDiscovered: (track: SoundTrack) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
  onClose: () => void;
}

type LevelFilter = 'all' | DuplicateLevel | 'ignored';
type CategoryOption = MainCategory | 'comedy';

function fmtBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtDur(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00.0';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const d = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

function levelLabel(level: DuplicateLevel): string {
  if (level === 'exact') return 'EXACT DUPLICATE';
  if (level === 'audio_similar') return 'AUDIO SIMILAR';
  return 'DIALOGUE SIMILAR';
}

function levelTone(level: DuplicateLevel): string {
  if (level === 'exact') return 'border-red-500/45 bg-red-500/12 text-red-200';
  if (level === 'audio_similar') return 'border-amber-400/45 bg-amber-500/12 text-amber-200';
  return 'border-cyan-400/45 bg-cyan-500/12 text-cyan-200';
}

interface CompareDeckState {
  member: DuplicateMember | null;
  url: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
}

const EMPTY_COMPARE: CompareDeckState = {
  member: null,
  url: null,
  playing: false,
  currentTime: 0,
  duration: 0,
};

interface PendingConfirmState {
  title: string;
  description: string;
  items: SoundTrack[];
  merges: Array<{
    keepTrackId: string;
    addPlays: number;
    setFavorite: boolean;
    shortcutKey?: string;
  }>;
  recoverableBytes: number;
}

export const DuplicateManager: React.FC<DuplicateManagerProps> = ({
  tracks,
  newlyImportedIds,
  undoAvailableCount,
  autoDeleteConfig,
  onUpdateAutoDeleteConfig,
  onDeleteConfirmed,
  onUndoLastDelete,
  onHashDiscovered,
  onNotify,
  onClose,
}) => {
  const [scanResult, setScanResult] = useState<DuplicateScanResult | null>(null);
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<CategoryOption>('counter_dialogue');

  // Selection state
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(new Set());
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());

  // Confirmation dialog state
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Side-by-side independent comparison audio players (never touch DJ MASTER Deck A / B!)
  const [compareA, setCompareA] = useState<CompareDeckState>(EMPTY_COMPARE);
  const [compareB, setCompareB] = useState<CompareDeckState>(EMPTY_COMPARE);
  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);
  const rowPreviewRef = useRef<HTMLAudioElement | null>(null);
  const [rowPreviewId, setRowPreviewId] = useState<string | null>(null);
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());
  const initialScanDoneRef = useRef(false);

  const getOrCreateBlobUrl = useCallback(async (trackId: string): Promise<string | null> => {
    const cached = blobUrlCacheRef.current.get(trackId);
    if (cached) return cached;
    const blob = await getAudioBlob(trackId);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    blobUrlCacheRef.current.set(trackId, url);
    return url;
  }, []);

  // Setup & cleanup isolated preview audio elements
  useEffect(() => {
    const a = new Audio();
    const b = new Audio();
    const r = new Audio();
    audioARef.current = a;
    audioBRef.current = b;
    rowPreviewRef.current = r;

    a.ontimeupdate = () => setCompareA((prev) => ({ ...prev, currentTime: a.currentTime }));
    a.onloadedmetadata = () =>
      setCompareA((prev) => ({ ...prev, duration: Number.isFinite(a.duration) ? a.duration : prev.duration }));
    a.onended = () => setCompareA((prev) => ({ ...prev, playing: false, currentTime: 0 }));

    b.ontimeupdate = () => setCompareB((prev) => ({ ...prev, currentTime: b.currentTime }));
    b.onloadedmetadata = () =>
      setCompareB((prev) => ({ ...prev, duration: Number.isFinite(b.duration) ? b.duration : prev.duration }));
    b.onended = () => setCompareB((prev) => ({ ...prev, playing: false, currentTime: 0 }));

    r.onended = () => setRowPreviewId(null);
    r.onerror = () => setRowPreviewId(null);

    const cache = blobUrlCacheRef.current;
    return () => {
      a.pause();
      b.pause();
      r.pause();
      a.src = '';
      b.src = '';
      r.src = '';
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  // Stop preview players when Escape closes modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingConfirm) {
          setPendingConfirm(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, pendingConfirm]);

  const stopAllPreviews = useCallback(() => {
    if (audioARef.current) audioARef.current.pause();
    if (audioBRef.current) audioBRef.current.pause();
    if (rowPreviewRef.current) rowPreviewRef.current.pause();
    setCompareA((prev) => ({ ...prev, playing: false }));
    setCompareB((prev) => ({ ...prev, playing: false }));
    setRowPreviewId(null);
  }, []);

  const recomputeStats = useCallback((nextGroups: DuplicateGroup[], prev: DuplicateScanResult | null) => {
    if (!prev) return;
    const active = nextGroups.filter((g) => !g.ignored);
    setScanResult({
      ...prev,
      exactCount: active
        .filter((g) => g.level === 'exact')
        .reduce((sum, g) => sum + Math.max(0, g.members.length - 1), 0),
      audioSimilarCount: active
        .filter((g) => g.level === 'audio_similar')
        .reduce((sum, g) => sum + Math.max(0, g.members.length - 1), 0),
      dialogueSimilarCount: active
        .filter((g) => g.level === 'dialogue_similar')
        .reduce((sum, g) => sum + Math.max(0, g.members.length - 1), 0),
      recoverableBytes: active.reduce((sum, g) => sum + g.recoverableBytes, 0),
      groups: nextGroups,
    });
  }, []);

  const runAutoDeleteOnGroups = useCallback(
    async (targetGroups: DuplicateGroup[], includeDialogues: boolean): Promise<number> => {
      const eligibleGroups = targetGroups.filter(
        (g) =>
          !g.ignored &&
          g.members.length >= 2 &&
          (g.level === 'exact' ||
            g.level === 'audio_similar' ||
            (includeDialogues && g.level === 'dialogue_similar'))
      );
      if (eligibleGroups.length === 0) return 0;

      const toDelete: SoundTrack[] = [];
      const seenDeleteIds = new Set<string>();
      const protectedIds = new Set<string>(eligibleGroups.map((g) => g.bestQualityId));
      const merges: Array<{
        keepTrackId: string;
        addPlays: number;
        setFavorite: boolean;
        shortcutKey?: string;
      }> = [];

      for (const g of eligibleGroups) {
        const keepId = g.bestQualityId;
        const candidates = g.members.filter(
          (m) => m.track.id !== keepId && !protectedIds.has(m.track.id) && !seenDeleteIds.has(m.track.id)
        );
        if (candidates.length === 0) continue;
        let addPlays = 0;
        let setFavorite = false;
        let shortcutKey: string | undefined;
        for (const c of candidates) {
          seenDeleteIds.add(c.track.id);
          toDelete.push(c.track);
          addPlays += c.track.playCount || 0;
          if (c.track.isFavorite) setFavorite = true;
          if (!shortcutKey && c.track.shortcutKey) shortcutKey = c.track.shortcutKey;
        }
        merges.push({ keepTrackId: keepId, addPlays, setFavorite, shortcutKey });
      }

      if (toDelete.length === 0) return 0;

      setDeleting(true);
      stopAllPreviews();
      try {
        await onDeleteConfirmed({
          toDelete,
          metadataMerges: merges,
          toastMessage: `Auto-deleted ${toDelete.length} exact/similar duplicate${
            toDelete.length === 1 ? '' : 's'
          } (kept Best Quality) — click Undo to restore.`,
        });
        setSelectedTrackIds(new Set());
        return toDelete.length;
      } finally {
        setDeleting(false);
      }
    },
    [onDeleteConfirmed, stopAllPreviews]
  );

  const autoDeleteCandidates = useMemo(() => {
    const protectedIds = new Set<string>();
    const eligible = groups.filter(
      (g) =>
        !g.ignored &&
        g.members.length >= 2 &&
        (g.level === 'exact' ||
          g.level === 'audio_similar' ||
          (autoDeleteConfig.includeDialogues && g.level === 'dialogue_similar'))
    );
    for (const g of eligible) protectedIds.add(g.bestQualityId);
    const deleteIds = new Set<string>();
    for (const g of eligible) {
      for (const m of g.members) {
        if (m.track.id !== g.bestQualityId && !protectedIds.has(m.track.id)) {
          deleteIds.add(m.track.id);
        }
      }
    }
    return deleteIds.size;
  }, [autoDeleteConfig.includeDialogues, groups]);

  const executeScan = useCallback(
    async (scope: ScanScope, forceRefresh = false, autoDeleteAfterScan = false) => {
      if (scanning) return;
      stopAllPreviews();
      setScanning(true);
      setSelectedTrackIds(new Set());
      setSelectedGroupIds(new Set());
      try {
        const res = await runSmartDuplicateScan(tracks, scope, {
          forceRefresh,
          onProgress: (p) => setProgress(p),
          onHashDiscovered,
        });
        setScanResult(res);
        setGroups(res.groups);

        if (autoDeleteAfterScan) {
          const removedCount = await runAutoDeleteOnGroups(
            res.groups,
            autoDeleteConfig.includeDialogues
          );
          if (removedCount > 0) {
            setCompareA(EMPTY_COMPARE);
            setCompareB(EMPTY_COMPARE);
            return;
          }
        }

        // Auto-load first group into Compare A / B for quick inspection
        const firstActive = res.groups.find((g) => !g.ignored && g.members.length >= 2);
        if (firstActive) {
          const mA = firstActive.members.find((m) => m.track.id === firstActive.primaryId) ?? firstActive.members[0];
          const mB = firstActive.members.find((m) => m.track.id !== mA.track.id) ?? firstActive.members[1];
          const [uA, uB] = await Promise.all([
            getOrCreateBlobUrl(mA.track.id),
            getOrCreateBlobUrl(mB.track.id),
          ]);
          setCompareA({ member: mA, url: uA, playing: false, currentTime: 0, duration: mA.track.duration });
          setCompareB({ member: mB, url: uB, playing: false, currentTime: 0, duration: mB.track.duration });
        } else {
          setCompareA(EMPTY_COMPARE);
          setCompareB(EMPTY_COMPARE);
        }
      } catch {
        onNotify('Duplicate scan encountered an error. Please try again.', 'error');
      } finally {
        setScanning(false);
        setProgress(null);
      }
    },
    [
      autoDeleteConfig.includeDialogues,
      getOrCreateBlobUrl,
      onHashDiscovered,
      onNotify,
      runAutoDeleteOnGroups,
      scanning,
      stopAllPreviews,
      tracks,
    ]
  );

  // Auto-run non-destructive scan once on opening the Duplicate Manager
  useEffect(() => {
    if (initialScanDoneRef.current) return;
    initialScanDoneRef.current = true;
    executeScan({ type: 'all' }, false, false);
  }, [executeScan]);

  // Keep groups in sync when tracks are deleted or undone externally
  useEffect(() => {
    if (!scanResult) return;
    const trackMap = new Map(tracks.map((t) => [t.id, t]));
    const updatedGroups: DuplicateGroup[] = [];
    for (const g of groups) {
      const aliveMembers = g.members
        .filter((m) => trackMap.has(m.track.id))
        .map((m) => ({ ...m, track: trackMap.get(m.track.id)! }));
      if (aliveMembers.length < 2) continue;
      const primaryId = aliveMembers.some((m) => m.track.id === g.primaryId)
        ? g.primaryId
        : aliveMembers[0].track.id;
      const bestQuality = [...aliveMembers].sort((a, b) => b.qualityScore - a.qualityScore)[0];
      const recoverableBytes = aliveMembers
        .filter((m) => m.track.id !== primaryId)
        .reduce((sum, m) => sum + m.sizeBytes, 0);
      updatedGroups.push({
        ...g,
        primaryId,
        bestQualityId: bestQuality.track.id,
        members: aliveMembers.map((m) => ({
          ...m,
          role:
            m.track.id === primaryId
              ? 'original'
              : g.level === 'exact'
                ? 'duplicate'
                : 'similar',
        })),
        recoverableBytes,
      });
    }
    if (updatedGroups.length !== groups.length) {
      setGroups(updatedGroups);
      recomputeStats(updatedGroups, scanResult);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks]);

  const loadIntoCompare = useCallback(
    async (slot: 'A' | 'B', member: DuplicateMember) => {
      const url = await getOrCreateBlobUrl(member.track.id);
      if (!url) {
        onNotify(`Audio file for "${member.track.name}" is missing.`, 'error');
        return;
      }
      const el = slot === 'A' ? audioARef.current : audioBRef.current;
      if (el) {
        el.pause();
        el.src = url;
        el.currentTime = 0;
      }
      const state: CompareDeckState = {
        member,
        url,
        playing: false,
        currentTime: 0,
        duration: member.track.duration || 0,
      };
      if (slot === 'A') setCompareA(state);
      else setCompareB(state);
    },
    [getOrCreateBlobUrl, onNotify]
  );

  const toggleComparePlay = useCallback(
    async (slot: 'A' | 'B') => {
      const state = slot === 'A' ? compareA : compareB;
      const el = slot === 'A' ? audioARef.current : audioBRef.current;
      const otherEl = slot === 'A' ? audioBRef.current : audioARef.current;
      if (!el || !state.member || !state.url) return;

      if (state.playing) {
        el.pause();
        if (slot === 'A') setCompareA((prev) => ({ ...prev, playing: false }));
        else setCompareB((prev) => ({ ...prev, playing: false }));
        return;
      }
      // Pause row preview and other compare deck for clean A/B comparison
      if (rowPreviewRef.current) rowPreviewRef.current.pause();
      setRowPreviewId(null);
      if (otherEl) otherEl.pause();
      if (slot === 'A') setCompareB((prev) => ({ ...prev, playing: false }));
      else setCompareA((prev) => ({ ...prev, playing: false }));

      if (el.src !== state.url) el.src = state.url;
      try {
        await el.play();
        if (slot === 'A') setCompareA((prev) => ({ ...prev, playing: true }));
        else setCompareB((prev) => ({ ...prev, playing: true }));
      } catch {
        onNotify('Could not play audio comparison preview.', 'error');
      }
    },
    [compareA, compareB, onNotify]
  );

  const toggleRowPreview = useCallback(
    async (track: SoundTrack) => {
      const el = rowPreviewRef.current;
      if (!el) return;
      if (rowPreviewId === track.id) {
        el.pause();
        el.currentTime = 0;
        setRowPreviewId(null);
        return;
      }
      const url = await getOrCreateBlobUrl(track.id);
      if (!url) {
        onNotify(`Audio file for "${track.name}" is missing.`, 'error');
        return;
      }
      if (audioARef.current) audioARef.current.pause();
      if (audioBRef.current) audioBRef.current.pause();
      setCompareA((prev) => ({ ...prev, playing: false }));
      setCompareB((prev) => ({ ...prev, playing: false }));

      el.pause();
      el.src = url;
      el.currentTime = 0;
      setRowPreviewId(track.id);
      try {
        await el.play();
      } catch {
        setRowPreviewId(null);
      }
    },
    [getOrCreateBlobUrl, onNotify, rowPreviewId]
  );

  const setGroupOriginal = useCallback(
    (groupId: string, newPrimaryId: string) => {
      setGroups((prev) => {
        const next = prev.map((g) => {
          if (g.id !== groupId) return g;
          const nextMembers = g.members.map((m) => ({
            ...m,
            role:
              m.track.id === newPrimaryId
                ? ('original' as const)
                : g.level === 'exact'
                  ? ('duplicate' as const)
                  : ('similar' as const),
          }));
          const recoverableBytes = nextMembers
            .filter((m) => m.track.id !== newPrimaryId)
            .reduce((sum, m) => sum + m.sizeBytes, 0);
          return {
            ...g,
            primaryId: newPrimaryId,
            members: nextMembers,
            recoverableBytes,
          };
        });
        recomputeStats(next, scanResult);
        return next;
      });
      // Always uncheck newly protected Original from pending delete selection
      setSelectedTrackIds((prev) => {
        if (!prev.has(newPrimaryId)) return prev;
        const next = new Set(prev);
        next.delete(newPrimaryId);
        return next;
      });
    },
    [recomputeStats, scanResult]
  );

  const handleToggleIgnoreGroup = useCallback(
    (groupId: string) => {
      const sigs = loadIgnoredGroupSignatures();
      setGroups((prev) => {
        const next = prev.map((g) => {
          if (g.id !== groupId) return g;
          const nowIgnored = !g.ignored;
          if (nowIgnored) sigs.add(g.signature);
          else sigs.delete(g.signature);
          return { ...g, ignored: nowIgnored };
        });
        saveIgnoredGroupSignatures(sigs);
        recomputeStats(next, scanResult);
        return next;
      });
      onNotify('Updated ignored status for group.');
    },
    [onNotify, recomputeStats, scanResult]
  );

  const handleMergeSelectedGroups = useCallback(() => {
    if (selectedGroupIds.size < 2) return;
    setGroups((prev) => {
      const chosen = prev.filter((g) => selectedGroupIds.has(g.id));
      if (chosen.length < 2) return prev;
      const memberMap = new Map<string, DuplicateMember>();
      for (const g of chosen) {
        for (const m of g.members) {
          if (!memberMap.has(m.track.id)) memberMap.set(m.track.id, m);
        }
      }
      const allMembers = Array.from(memberMap.values());
      const primaryId = chosen[0].primaryId;
      const bestQuality = [...allMembers].sort((a, b) => b.qualityScore - a.qualityScore)[0];
      const level: DuplicateLevel = chosen.some((g) => g.level === 'exact')
        ? 'exact'
        : chosen.some((g) => g.level === 'audio_similar')
          ? 'audio_similar'
          : 'dialogue_similar';
      const sig = makeGroupSignature(allMembers.map((m) => m.track.id));
      const mergedMembers = allMembers.map((m) => ({
        ...m,
        role:
          m.track.id === primaryId
            ? ('original' as const)
            : level === 'exact'
              ? ('duplicate' as const)
              : ('similar' as const),
      }));
      const recoverableBytes = mergedMembers
        .filter((m) => m.track.id !== primaryId)
        .reduce((sum, m) => sum + m.sizeBytes, 0);

      const mergedGroup: DuplicateGroup = {
        id: `grp_merged_${Date.now()}`,
        signature: sig,
        level,
        label: chosen[0].label,
        primaryId,
        bestQualityId: bestQuality.track.id,
        members: mergedMembers,
        recoverableBytes,
        maxSimilarityPct: Math.max(...chosen.map((g) => g.maxSimilarityPct)),
        summaryReason: `Merged ${chosen.length} groups for unified comparison`,
        ignored: false,
      };
      const rest = prev.filter((g) => !selectedGroupIds.has(g.id));
      const next = [mergedGroup, ...rest];
      recomputeStats(next, scanResult);
      return next;
    });
    setSelectedGroupIds(new Set());
    onNotify('Merged selected duplicate groups.');
  }, [onNotify, recomputeStats, scanResult, selectedGroupIds]);

  const buildDeleteConfirmation = useCallback(
    (title: string, description: string, targetGroups: DuplicateGroup[], explicitIds?: Set<string>) => {
      const toDelete: SoundTrack[] = [];
      const merges: PendingConfirmState['merges'] = [];
      let recoverableBytes = 0;

      for (const g of targetGroups) {
        const candidates = g.members.filter((m) => {
          if (m.track.id === g.primaryId) return false; // ALWAYS protect Original!
          return explicitIds ? explicitIds.has(m.track.id) : true;
        });
        if (candidates.length === 0) continue;
        let addPlays = 0;
        let setFavorite = false;
        let shortcutKey: string | undefined;
        for (const c of candidates) {
          toDelete.push(c.track);
          recoverableBytes += c.sizeBytes;
          addPlays += c.track.playCount || 0;
          if (c.track.isFavorite) setFavorite = true;
          if (!shortcutKey && c.track.shortcutKey) shortcutKey = c.track.shortcutKey;
        }
        merges.push({ keepTrackId: g.primaryId, addPlays, setFavorite, shortcutKey });
      }

      if (toDelete.length === 0) {
        onNotify('No duplicate files selected (original files are always protected).');
        return;
      }

      setPendingConfirm({ title, description, items: toDelete, merges, recoverableBytes });
    },
    [onNotify]
  );

  const visibleGroups = useMemo(() => {
    return groups.filter((g) => {
      if (levelFilter === 'ignored') return g.ignored;
      if (g.ignored) return false;
      if (levelFilter === 'all') return true;
      return g.level === levelFilter;
    });
  }, [groups, levelFilter]);

  const groupCounts = useMemo(
    () => ({
      all: groups.filter((g) => !g.ignored).length,
      exact: groups.filter((g) => !g.ignored && g.level === 'exact').length,
      audio_similar: groups.filter((g) => !g.ignored && g.level === 'audio_similar').length,
      dialogue_similar: groups.filter((g) => !g.ignored && g.level === 'dialogue_similar').length,
      ignored: groups.filter((g) => g.ignored).length,
    }),
    [groups]
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingConfirm) return;
    setDeleting(true);
    stopAllPreviews();
    try {
      await onDeleteConfirmed({
        toDelete: pendingConfirm.items,
        metadataMerges: pendingConfirm.merges,
      });
      setSelectedTrackIds(new Set());
      setPendingConfirm(null);
    } finally {
      setDeleting(false);
    }
  }, [onDeleteConfirmed, pendingConfirm, stopAllPreviews]);

  const handleKeepBestQualityAll = useCallback(() => {
    setGroups((prev) => {
      const next = prev.map((g) => {
        if (g.ignored) return g;
        const bestId = g.bestQualityId;
        if (bestId === g.primaryId) return g;
        const nextMembers = g.members.map((m) => ({
          ...m,
          role:
            m.track.id === bestId
              ? ('original' as const)
              : g.level === 'exact'
                ? ('duplicate' as const)
                : ('similar' as const),
        }));
        const recoverableBytes = nextMembers
          .filter((m) => m.track.id !== bestId)
          .reduce((sum, m) => sum + m.sizeBytes, 0);
        return { ...g, primaryId: bestId, members: nextMembers, recoverableBytes };
      });
      recomputeStats(next, scanResult);
      return next;
    });
    setSelectedTrackIds(new Set());
    onNotify('Selected the highest quality audio file as Original in every active group.');
  }, [onNotify, recomputeStats, scanResult]);

  const handleSelectAllDuplicatesInView = useCallback(() => {
    const next = new Set<string>();
    for (const g of visibleGroups) {
      for (const m of g.members) {
        if (m.track.id !== g.primaryId) next.add(m.track.id);
      }
    }
    setSelectedTrackIds(next);
  }, [visibleGroups]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#090A0D] text-[#F1F3F7]">
      {/* TOP BAR */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0E1015] px-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              stopAllPreviews();
              onClose();
            }}
            className="flex items-center gap-1.5 border border-white/15 bg-[#06070A] px-2.5 py-1 font-mono text-[10px] font-bold text-white/80 hover:border-white/35 hover:text-white whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            DJ MASTER
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-sm font-extrabold tracking-tight text-white">
              Smart Duplicate Audio Manager
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {undoAvailableCount > 0 && (
            <button
              type="button"
              onClick={onUndoLastDelete}
              className="flex items-center gap-1.5 border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25 whitespace-nowrap"
            >
              <Undo2 className="h-3.5 w-3.5" />
              UNDO ({undoAvailableCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopAllPreviews();
              onClose();
            }}
            aria-label="Close Duplicate Manager"
            className="flex h-8 w-8 items-center justify-center border border-white/12 bg-[#06070A] text-white/70 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* SCAN CONTROLS BAR */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#101218] px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={scanning}
            onClick={() => executeScan({ type: 'all' }, false, autoDeleteConfig.enabled)}
            className="flex items-center gap-1.5 border border-cyan-400/60 bg-cyan-500/15 px-3 py-1 font-mono text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap"
          >
            {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
            Scan All Audio
          </button>

          <div className="flex items-center">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as CategoryOption)}
              aria-label="Category to scan"
              className="h-[26px] border border-r-0 border-white/12 bg-[#06070A] px-2 font-mono text-[10px] text-white focus:outline-none"
            >
              <option value="mass_bgm">Mass BGM</option>
              <option value="situation_bgm">Situation BGM</option>
              <option value="counter_dialogue">Counter Dialogues</option>
              <option value="comedy">Comedy Sounds</option>
            </select>
            <button
              type="button"
              disabled={scanning}
              onClick={() =>
                executeScan({ type: 'category', category: selectedCategory }, false, autoDeleteConfig.enabled)
              }
              className="h-[26px] border border-white/15 bg-white/[0.04] px-2.5 font-mono text-[10px] font-bold text-white/80 hover:border-white/35 hover:text-white disabled:opacity-50 whitespace-nowrap"
            >
              Scan Category
            </button>
          </div>

          <button
            type="button"
            disabled={scanning || newlyImportedIds.length === 0}
            onClick={() =>
              executeScan({ type: 'recent', trackIds: newlyImportedIds }, false, autoDeleteConfig.enabled)
            }
            className="flex items-center gap-1 border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 font-mono text-[10px] font-bold text-amber-200 hover:bg-amber-500/20 disabled:opacity-35 whitespace-nowrap"
          >
            Scan Newly Imported ({newlyImportedIds.length})
          </button>

          <button
            type="button"
            disabled={scanning}
            onClick={() => executeScan({ type: 'all' }, true, autoDeleteConfig.enabled)}
            className="flex items-center gap-1 border border-white/12 bg-[#06070A] px-2.5 py-1 font-mono text-[10px] font-bold text-white/75 hover:border-white/35 hover:text-white disabled:opacity-50 whitespace-nowrap"
            title="Recompute SHA-256 hashes & audio fingerprints from scratch"
          >
            <RefreshCw className="h-3 w-3" />
            Rescan Library
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateAutoDeleteConfig({ enabled: !autoDeleteConfig.enabled })}
            className={`flex h-[26px] items-center gap-1.5 border px-2.5 font-mono text-[10px] font-bold transition whitespace-nowrap ${
              autoDeleteConfig.enabled
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-white/15 bg-[#06070A] text-white/55 hover:border-white/30 hover:text-white'
            }`}
            title="Automatically delete exact & similar audio duplicates on import and explicit scans (keeps Best Quality + Undo)"
          >
            <Zap className="h-3 w-3" />
            Auto-Delete: {autoDeleteConfig.enabled ? 'ON' : 'OFF'}
          </button>

          <select
            value={autoDeleteConfig.includeDialogues ? 'all' : 'similar'}
            onChange={(e) => onUpdateAutoDeleteConfig({ includeDialogues: e.target.value === 'all' })}
            aria-label="Auto-delete scope"
            className="h-[26px] border border-white/12 bg-[#06070A] px-2 font-mono text-[10px] text-white/85 focus:outline-none"
          >
            <option value="similar">Exact + Similar</option>
            <option value="all">All (+ Dialogues)</option>
          </select>

          <button
            type="button"
            disabled={scanning || deleting || autoDeleteCandidates === 0}
            onClick={() => {
              runAutoDeleteOnGroups(groups, autoDeleteConfig.includeDialogues).then((count) => {
                if (count === 0) onNotify('No matching duplicate files left to auto-delete.');
              });
            }}
            className="flex h-[26px] items-center gap-1 border border-red-400/55 bg-red-500/15 px-2.5 font-mono text-[10px] font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-35 whitespace-nowrap"
            title="Immediately auto-delete non-best-quality copies in matching active groups (recoverable with Undo)"
          >
            {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
            Auto-Delete Now ({autoDeleteCandidates})
          </button>

          <div className="hidden items-center gap-1 pl-1 font-mono text-[9px] text-white/45 xl:flex whitespace-nowrap">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>{autoDeleteConfig.enabled ? 'Keeps Best Quality · Undo' : 'Manual review'}</span>
          </div>
        </div>
      </div>

      {/* Live Scan Progress Bar */}
      {scanning && progress && (
        <div className="shrink-0 border-b border-white/10 bg-[#0B0D12] px-4 py-2">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="text-cyan-300">
              {progress.phase === 'hashing'
                ? 'Computing SHA-256 hashes...'
                : progress.phase === 'fingerprinting'
                  ? 'Analyzing audio fingerprints...'
                  : 'Grouping 3-level matches...'}
              {' '}({progress.done}/{progress.total})
            </span>
            <span className="truncate max-w-xs text-white/45">{progress.currentName}</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-white/10">
            <div
              className="h-full bg-cyan-400 transition-all duration-150"
              style={{
                width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 100}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* SUMMARY METRICS STRIP */}
      <div className="grid shrink-0 grid-cols-2 divide-x divide-white/10 border-b border-white/10 bg-[#0B0C10] sm:grid-cols-5">
        <div className="px-4 py-2">
          <span className="block font-mono text-[9px] text-white/45">SCANNED</span>
          <span className="font-mono text-base font-extrabold tabular-nums text-white">
            {scanResult?.totalScanned ?? tracks.length}
          </span>
        </div>
        <div className="px-4 py-2">
          <span className="block font-mono text-[9px] text-red-400/80">EXACT DUPLICATES</span>
          <span className="font-mono text-base font-extrabold tabular-nums text-red-300">
            {scanResult?.exactCount ?? 0}
          </span>
        </div>
        <div className="px-4 py-2">
          <span className="block font-mono text-[9px] text-amber-400/80">SIMILAR AUDIO</span>
          <span className="font-mono text-base font-extrabold tabular-nums text-amber-300">
            {(scanResult?.audioSimilarCount ?? 0) + (scanResult?.dialogueSimilarCount ?? 0)}
          </span>
        </div>
        <div className="px-4 py-2">
          <span className="block font-mono text-[9px] text-white/45">DUPLICATE GROUPS</span>
          <span className="font-mono text-base font-extrabold tabular-nums text-cyan-300">
            {groupCounts.all}
          </span>
        </div>
        <div className="px-4 py-2 col-span-2 sm:col-span-1">
          <span className="block font-mono text-[9px] text-emerald-400/80">RECOVERABLE</span>
          <span className="font-mono text-base font-extrabold tabular-nums text-emerald-300">
            {fmtBytes(scanResult?.recoverableBytes ?? 0)}
          </span>
        </div>
      </div>

      {/* MAIN BODY: LEFT LIST + RIGHT SIDE-BY-SIDE COMPARISON */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Groups List */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Level Tabs + Bulk Actions */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0F1117] px-4 py-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All Groups', count: groupCounts.all },
                  { id: 'exact', label: 'Exact', count: groupCounts.exact },
                  { id: 'audio_similar', label: 'Audio Similar', count: groupCounts.audio_similar },
                  { id: 'dialogue_similar', label: 'Dialogue Similar', count: groupCounts.dialogue_similar },
                  { id: 'ignored', label: 'Ignored', count: groupCounts.ignored },
                ] as Array<{ id: LevelFilter; label: string; count: number }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLevelFilter(tab.id)}
                  className={`flex items-center gap-1 border px-2.5 py-1 text-[10px] font-semibold transition whitespace-nowrap ${
                    levelFilter === tab.id
                      ? 'border-cyan-400/60 bg-cyan-500/15 text-white'
                      : 'border-white/8 bg-[#06070A] text-white/60 hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[9px] tabular-nums text-white/40">{tab.count}</span>
                </button>
              ))}
            </div>

            {visibleGroups.length > 0 && levelFilter !== 'ignored' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleKeepBestQualityAll}
                  className="flex items-center gap-1 border border-white/12 bg-[#06070A] px-2 py-1 font-mono text-[9px] font-bold text-white/75 hover:text-white whitespace-nowrap"
                >
                  <Sparkles className="h-3 w-3 text-amber-400" />
                  Keep Best Quality
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllDuplicatesInView}
                  className="border border-white/12 bg-[#06070A] px-2 py-1 font-mono text-[9px] font-bold text-white/75 hover:text-white whitespace-nowrap"
                >
                  Select Multiple
                </button>
                {selectedGroupIds.size >= 2 && (
                  <button
                    type="button"
                    onClick={handleMergeSelectedGroups}
                    className="flex items-center gap-1 border border-cyan-400/50 bg-cyan-500/15 px-2 py-1 font-mono text-[9px] font-bold text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap"
                  >
                    <GitMerge className="h-3 w-3" />
                    Merge Groups ({selectedGroupIds.size})
                  </button>
                )}
                {selectedTrackIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      buildDeleteConfirmation(
                        `Delete ${selectedTrackIds.size} Selected Duplicate${selectedTrackIds.size === 1 ? '' : 's'}?`,
                        'The selected original track in each group is protected and will remain intact. Metadata (play counts, favorites, shortcuts) will merge onto the preserved original.',
                        visibleGroups,
                        selectedTrackIds
                      )
                    }
                    className="flex items-center gap-1 border border-red-500/60 bg-red-600/80 px-2.5 py-1 font-mono text-[9px] font-bold text-white hover:bg-red-500 whitespace-nowrap"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete Selected ({selectedTrackIds.size})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    buildDeleteConfirmation(
                      `Bulk Delete All Duplicates in View?`,
                      `This removes non-original copies across ${visibleGroups.length} group(s) while keeping every selected Original safe. You can undo right after.`,
                      visibleGroups
                    )
                  }
                  className="flex items-center gap-1 border border-red-500/40 bg-red-500/12 px-2 py-1 font-mono text-[9px] font-bold text-red-200 hover:bg-red-500/25 whitespace-nowrap"
                >
                  Bulk Delete
                </button>
              </div>
            )}
          </div>

          {/* Groups Scroll Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {!scanning && visibleGroups.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center border border-white/10 bg-[#0D0F14] px-6 text-center">
                <ShieldCheck className="h-8 w-8 text-emerald-400" />
                <p className="mt-3 text-sm font-bold text-white">
                  {levelFilter === 'ignored'
                    ? 'No ignored duplicate groups.'
                    : 'No duplicates detected in this view.'}
                </p>
                <p className="mt-1 max-w-md text-xs text-white/50">
                  {scanResult
                    ? `Scanned ${scanResult.totalScanned} audio files (${scanResult.scopeLabel}) using SHA-256 hashes, spectral audio fingerprints, and dialogue cadence matching.`
                    : 'Run a scan above to inspect exact, audio-similar, and dialogue-similar files.'}
                </p>
              </div>
            ) : (
              visibleGroups.map((group) => {
                const isGroupChecked = selectedGroupIds.has(group.id);
                const dupCount = group.members.length - 1;
                return (
                  <div key={group.id} className="border border-white/10 bg-[#12141A]">
                    {/* Group Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0C0E13] px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isGroupChecked}
                          onChange={(e) => {
                            setSelectedGroupIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(group.id);
                              else next.delete(group.id);
                              return next;
                            });
                          }}
                          aria-label={`Select group ${group.label} to merge`}
                          className="accent-cyan-400"
                          title="Check 2+ groups to merge them"
                        />
                        <span className={`border px-1.5 py-0.5 font-mono text-[9px] font-bold ${levelTone(group.level)}`}>
                          {levelLabel(group.level)}
                        </span>
                        <h3 className="truncate text-xs font-bold text-white">{group.label}</h3>
                        <span className="font-mono text-[10px] text-white/40 whitespace-nowrap">
                          {group.members.length} files · {group.maxSimilarityPct}% · {fmtBytes(group.recoverableBytes)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setGroupOriginal(group.id, group.members[0].track.id)}
                          className="border border-white/12 bg-[#06070A] px-2 py-0.5 font-mono text-[9px] font-bold text-white/70 hover:text-white"
                        >
                          Keep Original
                        </button>
                        <button
                          type="button"
                          onClick={() => setGroupOriginal(group.id, group.bestQualityId)}
                          className="border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-amber-200 hover:bg-amber-500/20"
                        >
                          Keep Best Quality
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleIgnoreGroup(group.id)}
                          className="flex items-center gap-1 border border-white/12 bg-[#06070A] px-2 py-0.5 font-mono text-[9px] font-bold text-white/60 hover:text-white"
                        >
                          {group.ignored ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                          {group.ignored ? 'Restore' : 'Ignore'}
                        </button>
                        {!group.ignored && (
                          <button
                            type="button"
                            onClick={() =>
                              buildDeleteConfirmation(
                                `Remove ${dupCount} Duplicate${dupCount === 1 ? '' : 's'} from "${group.label}"?`,
                                'Only the duplicate/similar copies will be deleted. Your chosen Original stays safe in the library.',
                                [group]
                              )
                            }
                            className="flex items-center gap-1 border border-red-500/40 bg-red-500/12 px-2 py-0.5 font-mono text-[9px] font-bold text-red-200 hover:bg-red-500/25"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                            Clean ({dupCount})
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Group Members Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[640px] border-collapse text-left text-[11px]">
                        <thead className="border-b border-white/[0.06] font-mono text-[9px] text-white/35">
                          <tr>
                            <th className="w-7 px-3 py-1" aria-label="Select" />
                            <th className="w-8 px-1 py-1" aria-label="Preview" />
                            <th className="px-2 py-1">FILENAME / REASON</th>
                            <th className="w-24 px-2 py-1">STATUS</th>
                            <th className="w-16 px-2 py-1 text-right">SIM</th>
                            <th className="w-16 px-2 py-1 text-right">TIME</th>
                            <th className="w-20 px-2 py-1 text-right">SIZE</th>
                            <th className="w-20 px-2 py-1 text-right">FORMAT</th>
                            <th className="w-28 px-2 py-1 text-right">COMPARE / KEEP</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {group.members.map((m) => {
                            const isOriginal = m.track.id === group.primaryId;
                            const isBest = m.track.id === group.bestQualityId;
                            const isChecked = selectedTrackIds.has(m.track.id);
                            const isPreviewing = rowPreviewId === m.track.id;
                            const isInA = compareA.member?.track.id === m.track.id;
                            const isInB = compareB.member?.track.id === m.track.id;
                            return (
                              <tr
                                key={m.track.id}
                                className={isOriginal ? 'bg-emerald-500/[0.05]' : 'hover:bg-white/[0.03]'}
                              >
                                <td className="px-3 py-1.5">
                                  <input
                                    type="checkbox"
                                    disabled={isOriginal}
                                    checked={!isOriginal && isChecked}
                                    onChange={(e) => {
                                      setSelectedTrackIds((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.add(m.track.id);
                                        else next.delete(m.track.id);
                                        return next;
                                      });
                                    }}
                                    aria-label={`Select ${m.track.name}`}
                                    className="accent-red-500 disabled:opacity-30"
                                  />
                                </td>
                                <td className="px-1 py-1.5">
                                  <button
                                    type="button"
                                    onClick={() => toggleRowPreview(m.track)}
                                    aria-label={isPreviewing ? 'Stop preview' : 'Preview audio'}
                                    className={`flex h-5 w-5 items-center justify-center border ${
                                      isPreviewing
                                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                                        : 'border-white/15 bg-[#06070A] text-white/70 hover:text-white'
                                    }`}
                                  >
                                    {isPreviewing ? (
                                      <Square className="h-2.5 w-2.5 fill-current" />
                                    ) : (
                                      <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                                    )}
                                  </button>
                                </td>
                                <td className="max-w-[260px] px-2 py-1.5">
                                  <p className="truncate font-semibold text-white">{m.track.name}</p>
                                  <p className="truncate font-mono text-[9px] text-white/40">
                                    {m.track.fileName || m.track.name} · {m.reason}
                                  </p>
                                </td>
                                <td className="px-2 py-1.5 font-mono text-[9px] font-bold">
                                  {isOriginal ? (
                                    <span className="text-emerald-300">ORIGINAL</span>
                                  ) : (
                                    <span className={group.level === 'exact' ? 'text-red-300' : 'text-amber-300'}>
                                      {group.level === 'exact' ? 'DUPLICATE' : 'SIMILAR'}
                                    </span>
                                  )}
                                  {isBest && (
                                    <span className="ml-1 text-[8px] text-cyan-300">BEST</span>
                                  )}
                                </td>
                                <td className="px-2 py-1.5 text-right font-mono text-[10px] tabular-nums text-white/80">
                                  {m.similarityPct}%
                                </td>
                                <td className="px-2 py-1.5 text-right font-mono text-[10px] tabular-nums text-white/65">
                                  {fmtDur(m.track.duration)}
                                </td>
                                <td className="px-2 py-1.5 text-right font-mono text-[10px] tabular-nums text-white/65">
                                  {fmtBytes(m.sizeBytes)}
                                </td>
                                <td className="px-2 py-1.5 text-right font-mono text-[9px] tabular-nums text-white/55">
                                  {m.format} · {m.estimatedBitrateKbps}k
                                </td>
                                <td className="px-2 py-1.5 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => loadIntoCompare('A', m)}
                                      className={`border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                        isInA
                                          ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                                          : 'border-white/12 bg-[#06070A] text-white/55 hover:text-cyan-200'
                                      }`}
                                      title="Load into Compare Player A"
                                    >
                                      A
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => loadIntoCompare('B', m)}
                                      className={`border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                        isInB
                                          ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                                          : 'border-white/12 bg-[#06070A] text-white/55 hover:text-amber-200'
                                      }`}
                                      title="Load into Compare Player B"
                                    >
                                      B
                                    </button>
                                    {!isOriginal && (
                                      <button
                                        type="button"
                                        onClick={() => setGroupOriginal(group.id, m.track.id)}
                                        className="border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                                        title="Keep this file as Original"
                                      >
                                        <Check className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT: SIDE-BY-SIDE A/B AUDIO COMPARISON PANEL */}
        <aside className="flex w-full shrink-0 flex-col gap-3 border-t border-white/10 bg-[#0E1015] p-4 lg:w-[340px] lg:border-l lg:border-t-0">
          <div className="border-b border-white/10 pb-2">
            <h2 className="font-mono text-[11px] font-extrabold tracking-widest text-white">
              SIDE-BY-SIDE COMPARE
            </h2>
            <p className="mt-0.5 text-[10px] text-white/45">
              Independent preview — does not affect DJ Deck A or B.
            </p>
          </div>

          {(['A', 'B'] as const).map((slot) => {
            const state = slot === 'A' ? compareA : compareB;
            const accent = slot === 'A' ? '#22D3EE' : '#F59E0B';
            const el = slot === 'A' ? audioARef.current : audioBRef.current;
            const dur = state.duration || state.member?.track.duration || 0;
            const pct = dur > 0 ? Math.min(100, (state.currentTime / dur) * 100) : 0;
            return (
              <div key={slot} className="border border-white/10 bg-[#06070A] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-extrabold tracking-widest" style={{ color: accent }}>
                    COMPARE {slot}
                  </span>
                  {state.member && (
                    <span className="font-mono text-[9px] text-white/50">
                      {state.member.format} · {state.member.estimatedBitrateKbps} kbps
                    </span>
                  )}
                </div>

                {state.member ? (
                  <>
                    <p className="mt-1 truncate text-xs font-bold text-white">
                      {state.member.track.name}
                    </p>
                    <p className="font-mono text-[10px] text-white/45 tabular-nums">
                      {fmtDur(state.currentTime)} / {fmtDur(dur)} · {fmtBytes(state.member.sizeBytes)}
                    </p>

                    {/* Seekable Waveform */}
                    <div
                      onClick={(e) => {
                        if (!el || dur <= 0) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        el.currentTime = ratio * dur;
                      }}
                      className="relative mt-2 flex h-10 cursor-pointer items-center gap-[1.5px] overflow-hidden border border-white/10 bg-[#0B0C10] px-1"
                    >
                      {(state.member.track.waveform || Array.from({ length: 36 }, () => 0.25)).map(
                        (amp, i, arr) => {
                          const passed = ((i + 0.5) / arr.length) * 100 <= pct;
                          return (
                            <div
                              key={i}
                              className="flex-1 rounded-[1px]"
                              style={{
                                height: `${Math.max(14, Math.round(amp * 92))}%`,
                                backgroundColor: passed ? accent : `${accent}40`,
                              }}
                            />
                          );
                        }
                      )}
                      <div
                        className="pointer-events-none absolute inset-y-0 w-[2px] bg-white"
                        style={{ left: `${pct}%` }}
                      />
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleComparePlay(slot)}
                        className="flex h-7 flex-1 items-center justify-center gap-1 border border-white/15 bg-white/[0.06] font-mono text-[10px] font-bold text-white hover:bg-white/12"
                      >
                        {state.playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        {state.playing ? 'PAUSE' : 'PLAY'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (el) {
                            el.pause();
                            el.currentTime = 0;
                          }
                          if (slot === 'A') setCompareA((prev) => ({ ...prev, playing: false, currentTime: 0 }));
                          else setCompareB((prev) => ({ ...prev, playing: false, currentTime: 0 }));
                        }}
                        className="flex h-7 w-8 items-center justify-center border border-white/12 bg-[#0B0C10] text-white/60 hover:text-white"
                        aria-label={`Stop Compare ${slot}`}
                      >
                        <Square className="h-3 w-3 fill-current" />
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="mt-3 text-[11px] text-white/35">
                    Click <strong className="text-white/60">{slot}</strong> on any row to load for side-by-side listening.
                  </p>
                )}
              </div>
            );
          })}

          {compareA.member && compareB.member && (
            <div className="border border-white/10 bg-[#12141A] p-2.5 font-mono text-[10px]">
              <div className="flex justify-between text-white/60">
                <span>Size Diff</span>
                <span className="tabular-nums text-white">
                  {fmtBytes(Math.abs(compareA.member.sizeBytes - compareB.member.sizeBytes))}
                </span>
              </div>
              <div className="mt-1 flex justify-between text-white/60">
                <span>Duration Diff</span>
                <span className="tabular-nums text-white">
                  {Math.abs(compareA.member.track.duration - compareB.member.track.duration).toFixed(2)}s
                </span>
              </div>
              <div className="mt-1 flex justify-between text-white/60">
                <span>Quality Winner</span>
                <span className="text-emerald-300">
                  {compareA.member.qualityScore >= compareB.member.qualityScore ? 'COMPARE A' : 'COMPARE B'}
                </span>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* SAFETY CONFIRMATION MODAL */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => !deleting && setPendingConfirm(null)}
        >
          <div
            className="w-full max-w-md border border-red-500/40 bg-[#12141A] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-red-500/40 bg-red-500/15 text-red-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">{pendingConfirm.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-white/60">
                  {pendingConfirm.description}
                </p>
              </div>
            </div>

            <div className="mt-3 max-h-40 overflow-y-auto border border-white/10 bg-[#06070A] p-2">
              {pendingConfirm.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between py-1 text-[11px]">
                  <span className="truncate pr-2 text-white/85">{item.name}</span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/45">
                    {fmtBytes(item.sizeBytes ?? 0)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-emerald-300">
              <span>Recoverable space</span>
              <span className="tabular-nums font-bold">{fmtBytes(pendingConfirm.recoverableBytes)}</span>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingConfirm(null)}
                className="border border-white/15 bg-[#06070A] px-3 py-1.5 font-mono text-[11px] font-bold text-white/80 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex items-center gap-1.5 border border-red-500 bg-red-600 px-3.5 py-1.5 font-mono text-[11px] font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
