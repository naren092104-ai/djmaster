import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Disc3,
  Download,
  GripVertical,
  Headphones,
  Keyboard,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  Scissors,
  Search,
  Settings2,
  Square,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  AudioChannel,
  ChannelPlaybackState,
  DeckEqSettings,
  DeckFxSettings,
  DeckLoopRegion,
  SoundSettings,
  SoundTrack,
  TrackFolder,
} from '../types/sound';
import { DjFxId } from '../utils/djFx';
import {
  getDraggedTrackId,
  isTrackOrFileDrag,
  setDraggedTrackId,
  TRACK_DRAG_MIME,
} from '../utils/dragDrop';
import { isSupportedAudioFile } from '../utils/audioImporter';
import { DjRotaryKnob } from './DjRotaryKnob';
import { PWAInstallButton } from './PWAInstallButton';

interface DjWorkstationProps {
  tracks: SoundTrack[];
  folders: TrackFolder[];
  loading: boolean;
  importing: boolean;
  importProgress: { done: number; total: number; currentName: string } | null;
  storageEstimate: { usedBytes: number; quotaBytes: number } | null;
  settings: SoundSettings;
  bgmState: ChannelPlaybackState;
  dialogueState: ChannelPlaybackState;
  cuePoints: { bgm: number | null; dialogue: number | null };
  hotCues: { bgm: Array<number | null>; dialogue: Array<number | null> };
  loopRegions: { bgm: DeckLoopRegion; dialogue: DeckLoopRegion };
  lastActiveChannel: AudioChannel;
  isBgmDucked: boolean;
  isAutoFading: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  lastRecordingUrl: string | null;
  getLevels: () => { bgm: number; dialogue: number; master: number };
  previewTrackId: string | null;
  onUpdateSettings: (patch: Partial<SoundSettings>) => void;
  onUpdateDeckEq: (channel: AudioChannel, patch: Partial<DeckEqSettings>) => void;
  onResetDeckEq: (channel: AudioChannel) => void;
  onToggleDeckFx: (channel: AudioChannel, fx: keyof DeckFxSettings) => void;
  onLoadTrack: (channel: AudioChannel, track: SoundTrack, autoPlay?: boolean) => void;
  onTriggerTrack: (track: SoundTrack) => void;
  onTogglePlayPause: (channel: AudioChannel) => void;
  onStopChannel: (channel: AudioChannel) => void;
  onStopAll: () => void;
  onSeek: (channel: AudioChannel, seconds: number) => void;
  onNudge: (channel: AudioChannel, deltaSeconds: number) => void;
  onSetCue: (channel: AudioChannel) => void;
  onJumpCue: (channel: AudioChannel) => void;
  onTriggerHotCue: (channel: AudioChannel, index: number) => void;
  onClearHotCue: (channel: AudioChannel, index: number) => void;
  onSetLoopIn: (channel: AudioChannel) => void;
  onSetLoopOut: (channel: AudioChannel) => void;
  onToggleLoopRegion: (channel: AudioChannel) => void;
  onClearLoopRegion: (channel: AudioChannel) => void;
  onSyncDeckBpm: (channel: AudioChannel) => number;
  onToggleChannelMute: (channel: AudioChannel) => void;
  onAutoCrossfade: (target: 'bgm' | 'dialogue' | 'center') => void;
  onPlayDjFx: (id: DjFxId) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onClearRecording: () => void;
  onImportFiles: (files: File[], folderId?: string | null) => void;
  onCreateFolder: (name: string) => Promise<TrackFolder | null>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onClearFolders: () => Promise<void>;
  onMoveTrackToFolder: (trackId: string, folderId: string | null) => Promise<void>;
  onDropFilesToDeck: (channel: AudioChannel, files: File[]) => void;
  onToggleFavorite: (trackId: string) => void;
  onEditTrack: (track: SoundTrack) => void;
  onDeleteTrack: (trackId: string) => void;
  onDeleteTracks: (trackIds: string[]) => Promise<void>;
  onSplitTrack: (trackId: string) => void;
  onOpenClipper: () => void;
  onOpenShortcuts: () => void;
  onMergeDuplicates: () => void;
  onAutoSort: () => void;
  onNotify: (msg: string) => void;
  onSetDeckAudioOutput: (channel: AudioChannel, deviceId: string) => Promise<void>;
  onTestDeckAudioOutput: (channel: AudioChannel, deviceId: string) => Promise<void>;
}

const BROWSER_DOCK_KEY = 'dj_master_browser_dock_v1';
const FOLDER_PANEL_COLLAPSED_KEY = 'dj_master_folder_panel_collapsed_v1';
const DECK_OUTPUTS_KEY = 'dj_master_deck_outputs_v1';
const ALL_FOLDER_ID = 'all';
const NEW_FOLDER_DESTINATION = 'new-folder';

function loadSavedDeckOutput(channel: AudioChannel): string {
  try {
    const saved = JSON.parse(localStorage.getItem(DECK_OUTPUTS_KEY) ?? '{}') as Partial<Record<AudioChannel, string>>;
    return typeof saved[channel] === 'string' ? saved[channel] : '';
  } catch {
    return '';
  }
}

function isAudioFile(f: File): boolean {
  return isSupportedAudioFile(f);
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtTimeDec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const d = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function filterLabel(v: number): string {
  if (Math.abs(v) < 0.05) return 'OFF';
  return v < 0 ? `LP${Math.round(Math.abs(v) * 100)}` : `HP${Math.round(v * 100)}`;
}

function isComedyTrack(t: SoundTrack): boolean {
  const s = `${t.subcategory} ${t.name}`.toLowerCase();
  return /comedy|funny|vadivelu|santhanam|goundamani|senthil|laugh|boing|wah|meme/.test(s);
}

function categoryShort(t: SoundTrack): string {
  if (t.category === 'mass_bgm') return 'Mass BGM';
  if (t.category === 'counter_dialogue') return 'Dialogue';
  if (isComedyTrack(t)) return 'Comedy';
  return 'Situation';
}

function clampRate(val: number): number {
  return Math.max(0.5, Math.min(1.75, Number(val.toFixed(2))));
}

interface WaveformOverviewProps {
  label: string;
  accentHex: string;
  track: SoundTrack | null;
  state: ChannelPlaybackState;
  cuePoint: number | null;
  hotCues: Array<number | null>;
  loopRegion: DeckLoopRegion;
  onSeek: (seconds: number) => void;
  heightClass?: string;
}

const DeckWaveformBar: React.FC<WaveformOverviewProps> = ({
  label,
  accentHex,
  track,
  state,
  cuePoint,
  hotCues,
  loopRegion,
  onSeek,
  heightClass = 'h-7',
}) => {
  const dur = state.duration || track?.duration || 0;
  const progress = dur > 0 ? Math.max(0, Math.min(1, state.currentTime / dur)) : 0;
  const wave =
    track?.waveform && track.waveform.length > 0
      ? track.waveform
      : Array.from({ length: 56 }, () => 0.14);

  const handlePointerSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dur <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * dur);
  };

  const loopStartPct = loopRegion.start !== null && dur > 0 ? (loopRegion.start / dur) * 100 : null;
  const loopEndPct = loopRegion.end !== null && dur > 0 ? (loopRegion.end / dur) * 100 : null;

  return (
    <div
      onClick={handlePointerSeek}
      role="slider"
      tabIndex={0}
      aria-label={`${label} waveform seek`}
      aria-valuemin={0}
      aria-valuemax={Math.round(dur)}
      aria-valuenow={Math.round(state.currentTime)}
      className={`relative flex w-full cursor-pointer items-center overflow-hidden bg-[#06070A] px-2 select-none ${heightClass}`}
    >
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-white/[0.06]" />

      {loopStartPct !== null && loopEndPct !== null && loopEndPct > loopStartPct && (
        <div
          className="pointer-events-none absolute inset-y-0 border-x"
          style={{
            left: `${loopStartPct}%`,
            width: `${loopEndPct - loopStartPct}%`,
            backgroundColor: loopRegion.active ? `${accentHex}24` : `${accentHex}10`,
            borderColor: loopRegion.active ? accentHex : `${accentHex}66`,
          }}
        />
      )}

      <div className="flex h-full w-full items-center gap-[1.5px] py-[2px]">
        {wave.map((amp, i) => {
          const barRatio = (i + 0.5) / wave.length;
          const passed = track !== null && barRatio <= progress;
          const heightPct = track ? Math.max(14, Math.min(96, Math.round(amp * 94))) : 12;
          return (
            <div
              key={i}
              className="flex-1 rounded-[1px]"
              style={{
                height: `${heightPct}%`,
                backgroundColor: passed
                  ? accentHex
                  : track
                    ? `${accentHex}44`
                    : 'rgba(255,255,255,0.08)',
              }}
            />
          );
        })}
      </div>

      {cuePoint !== null && dur > 0 && (
        <div
          className="pointer-events-none absolute inset-y-0 w-[2px] bg-red-500"
          style={{ left: `${(cuePoint / dur) * 100}%` }}
        />
      )}

      {hotCues.map((hc, idx) =>
        hc !== null && dur > 0 ? (
          <div
            key={idx}
            className="pointer-events-none absolute top-0 flex h-3 w-3 -translate-x-1/2 items-center justify-center bg-emerald-500 text-[7px] font-bold text-[#06070A]"
            style={{ left: `${(hc / dur) * 100}%` }}
          >
            {idx + 1}
          </div>
        ) : null
      )}

      {track && (
        <div
          className="pointer-events-none absolute inset-y-0 w-[2px] bg-white"
          style={{ left: `${progress * 100}%` }}
        />
      )}

      <span
        className="pointer-events-none absolute left-1.5 top-0.5 font-mono text-[9px] font-extrabold tracking-wider"
        style={{ color: accentHex }}
      >
        {label}
      </span>

      {track && (
        <span className="pointer-events-none absolute right-2 top-0.5 max-w-[40%] truncate bg-[#06070A]/80 px-1 font-mono text-[9px] text-white/70">
          {track.name}
        </span>
      )}

      {!track && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-[9px] text-white/30">
          Drop audio or click {label} below
        </span>
      )}
    </div>
  );
};

interface DeckOutputPickerProps {
  channel: AudioChannel;
  label: string;
  accentHex: string;
  audioOutputs: MediaDeviceInfo[];
  onChooseAudioOutput: () => Promise<MediaDeviceInfo | null>;
  onSetDeckAudioOutput: (channel: AudioChannel, deviceId: string) => Promise<void>;
  onTestDeckAudioOutput: (channel: AudioChannel, deviceId: string) => Promise<void>;
}

const DeckOutputPicker: React.FC<DeckOutputPickerProps> = ({
  channel,
  label,
  accentHex,
  audioOutputs,
  onChooseAudioOutput,
  onSetDeckAudioOutput,
  onTestDeckAudioOutput,
}) => {
  const [activeOutputId, setActiveOutputId] = useState(() => loadSavedDeckOutput(channel));
  const [pendingOutputId, setPendingOutputId] = useState(() => loadSavedDeckOutput(channel));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const handleChoose = async () => {
    const device = await onChooseAudioOutput();
    if (device) {
      setPendingOutputId(device.deviceId);
      setBusy(true);
      try {
        await onSetDeckAudioOutput(channel, device.deviceId);
        setActiveOutputId(device.deviceId);
        setMessage(`Deck ${label} now plays through ${device.label || 'the selected device'}.`);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Could not switch this deck output.');
      } finally {
        setBusy(false);
      }
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setMessage('Playing a short test tone…');
    try {
      await onTestDeckAudioOutput(channel, pendingOutputId);
      setMessage(`Deck ${label} test finished. Its selected output remains active.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not test this audio output.');
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    setBusy(true);
    try {
      await onSetDeckAudioOutput(channel, pendingOutputId);
      setActiveOutputId(pendingOutputId);
      setMessage(`Deck ${label} output changed.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not switch this deck output.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectOutput = async (deviceId: string) => {
    setPendingOutputId(deviceId);
    setBusy(true);
    setMessage('Switching this deck output…');
    try {
      await onSetDeckAudioOutput(channel, deviceId);
      setActiveOutputId(deviceId);
      const selectedDevice = audioOutputs.find((device) => device.deviceId === deviceId);
      setMessage(`Deck ${label} now plays through ${selectedDevice?.label || 'the selected device'}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not switch this deck output.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] items-center gap-1.5 border border-white/10 bg-[#08090C] px-2 py-1.5">
      <span className="font-mono text-[8px] font-bold tracking-wider" style={{ color: accentHex }}>
        OUT
      </span>
      <select
        value={pendingOutputId}
        onChange={(event) => void handleSelectOutput(event.target.value)}
        disabled={busy}
        aria-label={`Deck ${label} audio output`}
        className="min-w-0 border border-white/15 bg-[#06070A] px-1.5 py-1 font-mono text-[10px] text-white/85 outline-none focus:border-cyan-400/60"
      >
        <option value="">System default</option>
        {pendingOutputId && !audioOutputs.some((device) => device.deviceId === pendingOutputId) && (
          <option value={pendingOutputId}>Saved output device</option>
        )}
        {audioOutputs.map((device, index) => (
          <option key={device.deviceId || `output-${index}`} value={device.deviceId}>
            {device.label || `Audio output ${index + 1}`}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={handleChoose}
        disabled={busy}
        className="border border-white/15 px-1.5 py-1 font-mono text-[9px] text-white/70 hover:border-white/35 hover:text-white disabled:opacity-40"
      >
        Add device…
      </button>
      <button
        type="button"
        onClick={handleTest}
        disabled={busy}
        className="border border-cyan-400/35 px-2 py-1 font-mono text-[9px] text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-40"
      >
        {busy ? '…' : 'Test'}
      </button>
      {pendingOutputId !== activeOutputId && (
        <button
          type="button"
          onClick={handleApply}
          disabled={busy}
          className="border border-emerald-400/35 px-2 py-1 font-mono text-[9px] text-emerald-200 hover:bg-emerald-400/10 disabled:opacity-40"
        >
          Retry
        </button>
      )}
      {message && (
        <span role="status" className="col-span-full text-[9px] leading-relaxed text-white/50">
          {message}
        </span>
      )}
      <span className="col-span-full text-[9px] leading-relaxed text-white/40">
        Windows volume keys control the system-default output. Select “System default” here for those keys to affect this deck.
      </span>
    </div>
  );
};

interface DeckPanelProps {
  channel: AudioChannel;
  label: string;
  accentHex: string;
  accentBtnClass: string;
  track: SoundTrack | null;
  state: ChannelPlaybackState;
  rate: number;
  cuePoint: number | null;
  hotCues: Array<number | null>;
  loopRegion: DeckLoopRegion;
  trackLoop: boolean;
  autoPlayOnLoad: boolean;
  onToggleAutoPlayOnLoad: () => void;
  audioOutputs: MediaDeviceInfo[];
  onChooseAudioOutput: () => Promise<MediaDeviceInfo | null>;
  onSetDeckAudioOutput: (channel: AudioChannel, deviceId: string) => Promise<void>;
  onTestDeckAudioOutput: (channel: AudioChannel, deviceId: string) => Promise<void>;
  isDragTarget: boolean;
  onDragStateChange: (ch: AudioChannel | null) => void;
  onDropTrackId: (ch: AudioChannel, trackId: string) => void;
  onDropFiles: (ch: AudioChannel, files: File[]) => void;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onSeek: (sec: number) => void;
  onNudge: (delta: number) => void;
  onSetCue: () => void;
  onJumpCue: () => void;
  onTriggerHotCue: (idx: number) => void;
  onClearHotCue: (idx: number) => void;
  onSetLoopIn: () => void;
  onSetLoopOut: () => void;
  onToggleLoopRegion: () => void;
  onClearLoopRegion: () => void;
  onToggleTrackLoop: () => void;
  onRateChange: (rate: number) => void;
  onSyncBpm: () => void;
  onFocusBrowser: () => void;
}

const JogDeckPanel: React.FC<DeckPanelProps> = ({
  channel,
  label,
  accentHex,
  accentBtnClass,
  track,
  state,
  rate,
  cuePoint,
  hotCues,
  loopRegion,
  trackLoop,
  autoPlayOnLoad,
  onToggleAutoPlayOnLoad,
  audioOutputs,
  onChooseAudioOutput,
  onSetDeckAudioOutput,
  onTestDeckAudioOutput,
  isDragTarget,
  onDragStateChange,
  onDropTrackId,
  onDropFiles,
  onTogglePlayPause,
  onStop,
  onSeek,
  onNudge,
  onSetCue,
  onJumpCue,
  onTriggerHotCue,
  onClearHotCue,
  onSetLoopIn,
  onSetLoopOut,
  onToggleLoopRegion,
  onClearLoopRegion,
  onToggleTrackLoop,
  onRateChange,
  onSyncBpm,
  onFocusBrowser,
}) => {
  const scratchRef = useRef<{ startX: number; startTime: number } | null>(null);
  const [scratchDeg, setScratchDeg] = useState(0);
  const dur = state.duration || track?.duration || 0;
  const remaining = Math.max(0, dur - state.currentTime);
  const progress = dur > 0 ? Math.max(0, Math.min(1, state.currentTime / dur)) : 0;
  const isPlaying = state.status === 'playing';
  const isFinished = Boolean(track && state.status === 'idle' && dur > 0 && state.currentTime >= dur - 0.15);
  const pitchPct = (rate - 1) * 100;
  const effectiveBpm = track?.bpm ? (track.bpm * rate).toFixed(1) : '—';

  const handlePlatterDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!track || dur <= 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scratchRef.current = { startX: e.clientX, startTime: state.currentTime };
  };

  const handlePlatterMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scratchRef.current || dur <= 0) return;
    const dx = e.clientX - scratchRef.current.startX;
    setScratchDeg(dx * 1.4);
    const next = Math.max(0, Math.min(dur, scratchRef.current.startTime + dx * 0.045));
    onSeek(next);
  };

  const handlePlatterUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scratchRef.current) {
      scratchRef.current = null;
      setScratchDeg(0);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const ringR = 59;
  const ringCirc = 2 * Math.PI * ringR;
  const dashOffset = ringCirc * (1 - progress);

  return (
    <section
      onDragOver={(e) => {
        if (
          e.dataTransfer &&
          (Array.from(e.dataTransfer.types || []).includes('Files') ||
            Array.from(e.dataTransfer.types || []).includes(TRACK_DRAG_MIME))
        ) {
          e.preventDefault();
          e.dataTransfer.dropEffect = e.dataTransfer.types.includes(TRACK_DRAG_MIME)
            ? 'move'
            : 'copy';
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          // no-op
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (!e.dataTransfer) return;
        const files = Array.from(e.dataTransfer.files).filter(isAudioFile);
        if (files.length > 0) {
          onDropFiles(channel, files);
          return;
        }
        const trackId = getDraggedTrackId(e.dataTransfer);
        if (trackId) {
          onDropTrackId(channel, trackId);
        }
      }}
      className={`relative flex flex-col justify-between gap-2 bg-[#12141A] p-2.5 transition-colors ${
        isDragTarget ? 'ring-2 ring-inset ring-white/80 bg-[#181B24]' : ''
      }`}
    >
      {isDragTarget && (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 bg-black/75"
          style={{ borderColor: accentHex }}
        >
          <span className="font-mono text-xs font-bold tracking-widest" style={{ color: accentHex }}>
            DROP TO LOAD {label}
          </span>
        </div>
      )}

      {/* Compact LCD Header: Deck label + Track title + Time + BPM */}
      <div className="flex items-center justify-between gap-2 border border-white/10 bg-[#06070A] px-2.5 py-1.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-extrabold tracking-widest" style={{ color: accentHex }}>
              {label}
            </span>
            <h2 className="truncate text-[12px] font-bold text-white">
              {track ? track.name : 'No track loaded'}
            </h2>
          </div>
          <div className="mt-0.5 flex items-center gap-2.5 font-mono text-[10px] tabular-nums">
            <span className="text-white/85">{fmtTimeDec(state.currentTime)}</span>
            <span className="text-white/40">-{fmtTime(remaining)}</span>
            <span className="text-white/35">/ {fmtTime(dur)}</span>
            {isFinished && (
              <span className="font-mono text-[9px] font-bold tracking-wider text-emerald-400">
                DONE
              </span>
            )}
            {track && (
              <span className="hidden text-white/35 sm:inline">· {categoryShort(track)}</span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-l border-white/10 pl-1">
          <div className="text-right">
            <span className="block font-mono text-[8px] font-bold tracking-widest text-white/40">
              BPM
            </span>
            <span
              className="font-mono text-[15px] font-extrabold leading-none tabular-nums"
              style={{ color: accentHex }}
            >
              {effectiveBpm}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTrackLoop}
            title={
              trackLoop
                ? 'Track Loop ON — repeats automatically when finished'
                : 'Track Loop OFF — stops at end when finished'
            }
            className={`flex h-6 items-center gap-0.5 border px-1.5 font-mono text-[8px] font-bold transition ${
              trackLoop
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                : 'border-white/12 bg-white/[0.03] text-white/50 hover:border-white/30 hover:text-white'
            }`}
          >
            <Repeat className="h-2.5 w-2.5" />
            <span>{trackLoop ? 'LOOP' : 'ONCE'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleAutoPlayOnLoad}
            aria-pressed={autoPlayOnLoad}
            title={autoPlayOnLoad
              ? 'Auto-play loaded tracks and start the next library track when playback ends'
              : 'Load tracks paused; no next-track auto-play'}
            className={`h-6 border px-1.5 font-mono text-[8px] font-bold transition ${
              autoPlayOnLoad
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                : 'border-white/12 bg-white/[0.03] text-white/45 hover:border-white/30 hover:text-white'
            }`}
          >
            AUTO {autoPlayOnLoad ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={onFocusBrowser}
            className="h-6 border border-white/15 bg-white/[0.04] px-2 font-mono text-[9px] font-bold text-white/75 transition hover:border-white/35 hover:text-white"
          >
            LOAD
          </button>
        </div>
      </div>

      <DeckOutputPicker
        channel={channel}
        label={label === 'DECK A' ? 'A' : 'B'}
        accentHex={accentHex}
        audioOutputs={audioOutputs}
        onChooseAudioOutput={onChooseAudioOutput}
        onSetDeckAudioOutput={onSetDeckAudioOutput}
        onTestDeckAudioOutput={onTestDeckAudioOutput}
      />

      {/* Inline waveform only on mobile/tablet where stacked top overview is hidden or scrolled */}
      <div className="xl:hidden">
        <DeckWaveformBar
          label={channel === 'bgm' ? 'A' : 'B'}
          accentHex={accentHex}
          track={track}
          state={state}
          cuePoint={cuePoint}
          hotCues={hotCues}
          loopRegion={loopRegion}
          onSeek={onSeek}
          heightClass="h-8"
        />
      </div>

      {/* Platter + Responsive Pitch Control Row */}
      <div className="flex items-center justify-between gap-2.5">
        {/* Realistic Rotating Vinyl Jog Wheel */}
        <div className="flex flex-1 items-center justify-center">
          <div
            onPointerDown={handlePlatterDown}
            onPointerMove={handlePlatterMove}
            onPointerUp={handlePlatterUp}
            onPointerCancel={handlePlatterUp}
            title="Drag left/right to scratch & seek"
            className="relative flex h-[132px] w-[132px] cursor-grab items-center justify-center rounded-full border border-white/15 bg-[#08090C] shadow-[inset_0_0_20px_rgba(0,0,0,0.95)] active:cursor-grabbing select-none"
          >
            <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 132 132">
              <circle cx="66" cy="66" r={ringR} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
              <circle
                cx="66"
                cy="66"
                r={ringR}
                fill="none"
                stroke={accentHex}
                strokeWidth="3"
                strokeDasharray={ringCirc}
                strokeDashoffset={dashOffset}
              />
            </svg>

            <div
              className={`relative flex h-[108px] w-[108px] items-center justify-center rounded-full border border-white/10 ${
                isPlaying ? 'vinyl-spin' : ''
              }`}
              style={{
                background:
                  'repeating-radial-gradient(circle at center, #0e1015 0px, #0e1015 2px, #171a22 3px, #0a0b0e 4px)',
                transform: scratchDeg ? `rotate(${scratchDeg}deg)` : undefined,
                animationDuration: `${Math.max(1.0, 2.2 / rate)}s`,
              }}
            >
              <div
                className="pointer-events-none absolute inset-0 rounded-full opacity-25"
                style={{
                  background:
                    'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.22) 32deg, transparent 68deg, transparent 180deg, rgba(255,255,255,0.18) 215deg, transparent 250deg)',
                }}
              />
              <span
                className="absolute top-1 h-2.5 w-[3px] rounded-full"
                style={{ backgroundColor: accentHex }}
              />
              <div
                className="relative h-12 w-12 rounded-full border-2 bg-[#0C0D12]"
                style={{ borderColor: accentHex }}
              />
            </div>

            <button
              type="button"
              disabled={!track}
              onClick={onTogglePlayPause}
              aria-label={`${isPlaying ? 'Pause' : 'Play'} ${label}`}
              className="absolute flex h-10 w-10 items-center justify-center rounded-full bg-black/85 text-white transition hover:bg-black disabled:opacity-35"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>
          </div>
        </div>

        {/* High-ergonomics Pitch Slider Panel */}
        <div className="flex h-[132px] w-[108px] shrink-0 flex-col justify-between border border-white/10 bg-[#0A0B0F] p-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[8px] font-bold tracking-wider text-white/45">
              PITCH
            </span>
            <span
              className="font-mono text-[10px] font-extrabold tabular-nums"
              style={{ color: accentHex }}
            >
              {pitchPct >= 0 ? `+${pitchPct.toFixed(1)}%` : `${pitchPct.toFixed(1)}%`}
            </span>
          </div>

          <div className="flex flex-1 items-center justify-between gap-1 px-1">
            <input
              type="range"
              min={0.5}
              max={1.75}
              step={0.01}
              value={rate}
              aria-label={`${label} pitch slider`}
              onDoubleClick={() => onRateChange(1)}
              onChange={(e) => onRateChange(Number(e.target.value))}
              className="dj-vertical-fader"
              style={{ height: '74px' }}
            />

            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => onRateChange(clampRate(rate + 0.02))}
                className="h-5 w-11 border border-white/12 bg-white/[0.04] font-mono text-[9px] font-bold text-white/80 hover:border-white/30 hover:text-white"
                title="Increase pitch by +2%"
              >
                +2%
              </button>
              <button
                type="button"
                onClick={() => onRateChange(1)}
                className="h-5 w-11 border border-white/15 bg-white/[0.06] font-mono text-[9px] font-bold text-white hover:border-white/40"
                title="Reset pitch to 0%"
              >
                0%
              </button>
              <button
                type="button"
                onClick={() => onRateChange(clampRate(rate - 0.02))}
                className="h-5 w-11 border border-white/12 bg-white/[0.04] font-mono text-[9px] font-bold text-white/80 hover:border-white/30 hover:text-white"
                title="Decrease pitch by -2%"
              >
                -2%
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={!track}
            onClick={onSyncBpm}
            className="h-6 w-full border border-emerald-500/40 bg-emerald-500/14 font-mono text-[9px] font-bold tracking-wider text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-35"
          >
            SYNC
          </button>
        </div>
      </div>

      {/* Transport & Loop Row */}
      <div className="grid grid-cols-7 gap-1">
        <button
          type="button"
          disabled={!track}
          onClick={onTogglePlayPause}
          className={`flex h-7 items-center justify-center gap-1 border font-mono text-[9px] font-bold transition disabled:opacity-35 ${
            isPlaying ? accentBtnClass : 'border-white/15 bg-white/[0.04] text-white hover:bg-white/10'
          }`}
        >
          {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span className="hidden sm:inline">{isPlaying ? 'PAUSE' : 'PLAY'}</span>
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={onJumpCue}
          className="h-7 border border-red-500/40 bg-red-500/10 font-mono text-[9px] font-bold text-red-300 transition hover:bg-red-500/20 disabled:opacity-35"
        >
          CUE
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={onSetCue}
          className="h-7 border border-white/12 bg-white/[0.03] font-mono text-[9px] font-bold text-white/75 hover:border-white/30 hover:text-white disabled:opacity-35"
        >
          SET
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={onSetLoopIn}
          className={`h-7 border font-mono text-[9px] font-bold transition disabled:opacity-35 ${
            loopRegion.start !== null
              ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
              : 'border-white/12 bg-white/[0.03] text-white/70 hover:text-white'
          }`}
        >
          IN
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={onSetLoopOut}
          className={`h-7 border font-mono text-[9px] font-bold transition disabled:opacity-35 ${
            loopRegion.end !== null
              ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
              : 'border-white/12 bg-white/[0.03] text-white/70 hover:text-white'
          }`}
        >
          OUT
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={onToggleLoopRegion}
          className={`h-7 border font-mono text-[9px] font-bold transition disabled:opacity-35 ${
            loopRegion.active
              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
              : 'border-white/12 bg-white/[0.03] text-white/70 hover:text-white'
          }`}
        >
          LOOP
        </button>
        <button
          type="button"
          disabled={!track || (loopRegion.start === null && loopRegion.end === null)}
          onClick={onClearLoopRegion}
          className="h-7 border border-white/12 bg-white/[0.03] font-mono text-[9px] font-bold text-white/60 hover:text-white disabled:opacity-30"
        >
          EXIT
        </button>
      </div>

      {/* Hot Cues + Nudge Row */}
      <div className="flex items-center gap-1">
        {hotCues.map((hc, idx) => (
          <div key={idx} className="group relative flex-1">
            <button
              type="button"
              disabled={!track}
              onClick={() => onTriggerHotCue(idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                onClearHotCue(idx);
              }}
              title={
                hc === null
                  ? `Set Hot Cue ${idx + 1}`
                  : `Jump to ${fmtTimeDec(hc)} · Right-click to clear`
              }
              className={`flex h-6 w-full items-center justify-center gap-1 border font-mono text-[9px] font-bold transition disabled:opacity-30 ${
                hc !== null
                  ? 'border-emerald-400/50 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/28'
                  : 'border-white/10 bg-[#090A0D] text-white/45 hover:border-white/25 hover:text-white/80'
              }`}
            >
              <span>HC{idx + 1}</span>
              {hc !== null && (
                <span className="hidden text-[8px] font-normal tabular-nums opacity-75 sm:inline">
                  {fmtTime(hc)}
                </span>
              )}
            </button>
            {hc !== null && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearHotCue(idx);
                }}
                aria-label={`Clear hot cue ${idx + 1}`}
                className="absolute -right-1 -top-1 hidden h-3 w-3 items-center justify-center rounded-full bg-red-600 text-white group-hover:flex"
              >
                <X className="h-2 w-2" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          disabled={!track}
          onClick={() => onNudge(-5)}
          className="h-6 shrink-0 border border-white/10 bg-[#090A0D] px-1.5 font-mono text-[9px] text-white/60 hover:text-white disabled:opacity-30"
        >
          -5s
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={() => onNudge(5)}
          className="h-6 shrink-0 border border-white/10 bg-[#090A0D] px-1.5 font-mono text-[9px] text-white/60 hover:text-white disabled:opacity-30"
        >
          +5s
        </button>
        <button
          type="button"
          disabled={!track}
          onClick={onStop}
          className="flex h-6 w-6 shrink-0 items-center justify-center border border-white/10 bg-[#090A0D] text-white/60 hover:border-red-500/40 hover:text-red-300 disabled:opacity-30"
          title="Stop & rewind"
        >
          <Square className="h-2.5 w-2.5 fill-current" />
        </button>
      </div>
    </section>
  );
};

const VU_SEGMENTS = 10;

const VuColumn: React.FC<{ label: string; level: number }> = ({ label, level }) => {
  const activeCount = Math.round(Math.max(0, Math.min(1, level)) * VU_SEGMENTS);
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div className="flex flex-col-reverse gap-[2px] border border-white/10 bg-[#050608] p-[3px]">
        {Array.from({ length: VU_SEGMENTS }).map((_, i) => {
          const lit = i < activeCount;
          let color = '#10B981';
          if (i >= VU_SEGMENTS - 2) color = '#EF4444';
          else if (i >= VU_SEGMENTS - 4) color = '#F59E0B';
          return (
            <span
              key={i}
              className="h-[4.5px] w-[8px]"
              style={{ backgroundColor: lit ? color : 'rgba(255,255,255,0.06)' }}
            />
          );
        })}
      </div>
      <span className="font-mono text-[7px] font-bold text-white/45">{label}</span>
    </div>
  );
};

const PAD_CONFIG: Array<
  | { kind: 'hotcue'; id: string; label: string; sub: string; tone: string }
  | { kind: 'loop'; id: string; label: string; sub: string; tone: string }
  | { kind: 'fx'; id: DjFxId; label: string; sub: string; tone: string }
> = [
  { kind: 'hotcue', id: 'hc', label: 'Hot Cue', sub: 'CUE 1', tone: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22' },
  { kind: 'loop', id: 'lp', label: 'Loop', sub: '4s', tone: 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200 hover:bg-cyan-500/22' },
  { kind: 'fx', id: 'echo_hit', label: 'Echo', sub: 'DUB', tone: 'border-sky-500/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20' },
  { kind: 'fx', id: 'reverb_hit', label: 'Reverb', sub: 'HALL', tone: 'border-indigo-400/35 bg-indigo-500/10 text-indigo-200 hover:bg-indigo-500/20' },
  { kind: 'fx', id: 'scratch', label: 'Scratch', sub: 'VINYL', tone: 'border-pink-400/35 bg-pink-500/10 text-pink-200 hover:bg-pink-500/20' },
  { kind: 'fx', id: 'airhorn', label: 'Airhorn', sub: 'DROP', tone: 'border-amber-400/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22' },
  { kind: 'fx', id: 'bass_drop', label: 'Bass Drop', sub: 'SUB', tone: 'border-red-400/40 bg-red-500/12 text-red-200 hover:bg-red-500/22' },
  { kind: 'fx', id: 'siren', label: 'Siren', sub: 'FX', tone: 'border-violet-400/35 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20' },
  { kind: 'fx', id: 'clap', label: 'Crowd Clap', sub: '100 PPL', tone: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22' },
  { kind: 'fx', id: 'whistle', label: 'Whistle', sub: 'MASS', tone: 'border-sky-400/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20' },
  { kind: 'fx', id: 'rimshot', label: 'Rimshot', sub: 'JOKE', tone: 'border-orange-400/35 bg-orange-500/10 text-orange-200 hover:bg-orange-500/20' },
  { kind: 'fx', id: 'laser', label: 'Laser', sub: 'ZAP', tone: 'border-teal-400/35 bg-teal-500/10 text-teal-200 hover:bg-teal-500/20' },
];

export const DjWorkstation: React.FC<DjWorkstationProps> = ({
  tracks,
  folders,
  loading,
  importing,
  importProgress,
  storageEstimate,
  settings,
  bgmState,
  dialogueState,
  cuePoints,
  hotCues,
  loopRegions,
  lastActiveChannel,
  isBgmDucked,
  isAutoFading,
  isRecording,
  recordingSeconds,
  lastRecordingUrl,
  getLevels,
  previewTrackId,
  onUpdateSettings,
  onUpdateDeckEq,
  onResetDeckEq,
  onToggleDeckFx,
  onLoadTrack,
  onTriggerTrack,
  onTogglePlayPause,
  onStopChannel,
  onStopAll,
  onSeek,
  onNudge,
  onSetCue,
  onJumpCue,
  onTriggerHotCue,
  onClearHotCue,
  onSetLoopIn,
  onSetLoopOut,
  onToggleLoopRegion,
  onClearLoopRegion,
  onSyncDeckBpm,
  onToggleChannelMute,
  onAutoCrossfade,
  onPlayDjFx,
  onStartRecording,
  onStopRecording,
  onClearRecording,
  onImportFiles,
  onCreateFolder,
  onDeleteFolder,
  onClearFolders,
  onMoveTrackToFolder,
  onDropFilesToDeck,
  onToggleFavorite,
  onEditTrack,
  onDeleteTrack,
  onDeleteTracks,
  onSplitTrack,
  onOpenClipper,
  onOpenShortcuts,
  onMergeDuplicates,
  onAutoSort,
  onNotify,
  onSetDeckAudioOutput,
  onTestDeckAudioOutput,
}) => {
  const [browserDock, setBrowserDock] = useState<'bottom' | 'top'>(() => {
    try {
      return localStorage.getItem(BROWSER_DOCK_KEY) === 'top' ? 'top' : 'bottom';
    } catch {
      return 'bottom';
    }
  });
  const [selectedFolderId, setSelectedFolderId] = useState(ALL_FOLDER_ID);
  const [pendingImportFiles, setPendingImportFiles] = useState<File[]>([]);
  const [pendingImportSource, setPendingImportSource] = useState<'files' | 'folder'>('files');
  const [uploadDestination, setUploadDestination] = useState(NEW_FOLDER_DESTINATION);
  const [newUploadFolderName, setNewUploadFolderName] = useState('');
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(new Set());
  const [tracksToMove, setTracksToMove] = useState<SoundTrack[]>([]);
  const [moveDestinationFolderId, setMoveDestinationFolderId] = useState('');
  const [foldersCollapsed, setFoldersCollapsed] = useState(() => {
    try {
      return localStorage.getItem(FOLDER_PANEL_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [newFolderName, setNewFolderName] = useState('');
  const [folderDropTarget, setFolderDropTarget] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dragTarget, setDragTarget] = useState<AudioChannel | null>(null);
  const [isDraggingGlobal, setIsDraggingGlobal] = useState(false);
  const [browserFileDrag, setBrowserFileDrag] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [levels, setLevels] = useState({ bgm: 0, dialogue: 0, master: 0 });
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'mass_bgm' | 'situation_bgm' | 'counter_dialogue' | 'comedy' | 'dj_effects' | 'favorites'>('all');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const toggleBrowserDock = useCallback(() => {
    setBrowserDock((prev) => {
      const next = prev === 'bottom' ? 'top' : 'bottom';
      try {
        localStorage.setItem(BROWSER_DOCK_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleFolderPanel = useCallback(() => {
    setFoldersCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(FOLDER_PANEL_COLLAPSED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const track of tracks) {
      if (track.folderId) counts.set(track.folderId, (counts.get(track.folderId) ?? 0) + 1);
    }
    return counts;
  }, [tracks]);

  const selectedDestinationFolderId =
    selectedFolderId === ALL_FOLDER_ID ? undefined : selectedFolderId;

  const queueImportFiles = (
    selectedFiles: File[],
    source: 'files' | 'folder',
    defaultFolderId?: string | null
  ) => {
    const supportedFiles = selectedFiles.filter(isAudioFile);
    if (supportedFiles.length === 0) {
      onNotify('No supported audio files found.');
      return;
    }
    setPendingImportFiles(supportedFiles);
    setPendingImportSource(source);
    if (defaultFolderId) {
      setUploadDestination(defaultFolderId);
      setNewUploadFolderName('');
    } else {
      setUploadDestination(NEW_FOLDER_DESTINATION);
      const directoryName = source === 'folder'
        ? supportedFiles[0].webkitRelativePath.split('/')[0]
        : 'Imported Audio';
      const baseName = directoryName.trim() || 'Imported Audio';
      const existingNames = new Set(folders.map((folder) => folder.name.toLocaleLowerCase()));
      let uniqueName = baseName;
      let suffix = 2;
      while (existingNames.has(uniqueName.toLocaleLowerCase())) {
        uniqueName = `${baseName} ${suffix++}`;
      }
      setNewUploadFolderName(uniqueName);
    }
  };

  const submitPendingImport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingImportFiles.length === 0) return;
    let destinationFolderId: string | null = null;
    if (uploadDestination === NEW_FOLDER_DESTINATION) {
      const created = await onCreateFolder(newUploadFolderName);
      if (!created) return;
      destinationFolderId = created.id;
    } else {
      destinationFolderId = uploadDestination;
    }
    onImportFiles(pendingImportFiles, destinationFolderId);
    setSelectedFolderId(destinationFolderId ?? ALL_FOLDER_ID);
    setPendingImportFiles([]);
    setNewUploadFolderName('');
  };

  const submitTrackMove = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const tracksToUpdate = tracksToMove.filter(
      (track) => track.folderId !== moveDestinationFolderId
    );
    if (!moveDestinationFolderId || tracksToUpdate.length === 0) return;
    await Promise.all(
      tracksToUpdate.map((track) => onMoveTrackToFolder(track.id, moveDestinationFolderId))
    );
    setSelectedTrackIds((prev) => {
      const next = new Set(prev);
      for (const track of tracksToMove) next.delete(track.id);
      return next;
    });
    setTracksToMove([]);
    setMoveDestinationFolderId('');
  };

  const handleFolderDrop = (event: React.DragEvent<HTMLDivElement>, folderId: string) => {
    const trackId = getDraggedTrackId(event.dataTransfer);
    event.preventDefault();
    event.stopPropagation();
    if (trackId) {
      void onMoveTrackToFolder(trackId, folderId);
    } else {
      const files = Array.from(event.dataTransfer.files).filter(isAudioFile);
      if (files.length > 0) {
        queueImportFiles(
          files,
          'files',
          folderId
        );
      }
    }
    setFolderDropTarget(null);
  };

  const renderFolderChip = (
    folderId: string,
    label: string,
    count: number,
    deletable = false
  ) => {
    const selected = selectedFolderId === folderId;
    const isDropTarget = folderId !== ALL_FOLDER_ID;
    const folder = folders.find((item) => item.id === folderId);
    return (
      <div
        key={folderId}
        onDragEnter={(event) => {
          if (
            isDropTarget &&
            (event.dataTransfer.types.includes(TRACK_DRAG_MIME) ||
              event.dataTransfer.types.includes('Files'))
          ) {
            setFolderDropTarget(folderId);
          }
        }}
        onDragLeave={() => setFolderDropTarget((current) => (current === folderId ? null : current))}
        onDragOver={(event) => {
          if (
            isDropTarget &&
            (event.dataTransfer.types.includes(TRACK_DRAG_MIME) ||
              event.dataTransfer.types.includes('Files'))
          ) {
            event.preventDefault();
            event.dataTransfer.dropEffect = event.dataTransfer.types.includes(TRACK_DRAG_MIME)
              ? 'move'
              : 'copy';
          }
        }}
        onDrop={(event) => isDropTarget && handleFolderDrop(event, folderId)}
        className={`flex shrink-0 items-center border transition ${
          folderDropTarget === folderId
            ? 'border-amber-300 bg-amber-400/25 ring-1 ring-amber-300'
            : selected
              ? 'border-cyan-400/60 bg-cyan-500/15'
              : 'border-white/10 bg-[#08090D]'
        }`}
        title={isDropTarget ? 'Drop tracks to move them or audio files to upload them here' : undefined}
      >
        <button
          type="button"
          onClick={() => setSelectedFolderId(folderId)}
          aria-pressed={selected}
          className={`flex items-center gap-1.5 px-2 py-1 font-mono text-[9px] font-bold ${
            selected ? 'text-cyan-100' : 'text-white/65 hover:text-white'
          }`}
        >
          {selected ? <FolderOpen className="h-3 w-3" /> : <Folder className="h-3 w-3" />}
          <span className="max-w-32 truncate">{label}</span>
          <span className="text-[8px] text-white/40">{count}</span>
        </button>
        {deletable && folder && (
          <button
            type="button"
            onClick={() => {
              if (!window.confirm(`Delete "${folder.name}"? Its audio files will remain in All Audio.`)) {
                return;
              }
              if (selectedFolderId === folder.id) setSelectedFolderId(ALL_FOLDER_ID);
              void onDeleteFolder(folder.id);
            }}
            aria-label={`Delete folder ${folder.name}`}
            title="Delete folder (audio files are kept)"
            className="border-l border-white/10 px-1.5 py-1 text-white/35 hover:text-red-300"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    );
  };

  const deckATrack = useMemo(
    () => tracks.find((t) => t.id === bgmState.trackId) ?? null,
    [tracks, bgmState.trackId]
  );
  const deckBTrack = useMemo(
    () => tracks.find((t) => t.id === dialogueState.trackId) ?? null,
    [tracks, dialogueState.trackId]
  );

  useEffect(() => {
    let rafId = 0;
    const isActive = bgmState.status === 'playing' || dialogueState.status === 'playing';
    if (!isActive) {
      setLevels({ bgm: 0, dialogue: 0, master: 0 });
      return;
    }
    const tick = () => {
      setLevels(getLevels());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [bgmState.status, dialogueState.status, getLevels]);

  useEffect(() => {
    const onDragStart = () => setIsDraggingGlobal(true);
    const onDragEnd = () => {
      dragDepthRef.current = 0;
      setIsDraggingGlobal(false);
      setDragTarget(null);
    };
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer && isTrackOrFileDrag(e.dataTransfer)) {
        dragDepthRef.current++;
        setIsDraggingGlobal(true);
      }
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDraggingGlobal(false);
    };
    const onDrop = () => {
      dragDepthRef.current = 0;
      setIsDraggingGlobal(false);
      setDragTarget(null);
    };

    window.addEventListener('dragstart', onDragStart);
    window.addEventListener('dragend', onDragEnd);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('dragend', onDragEnd);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      const refreshOutputs = () => {
        navigator.mediaDevices?.enumerateDevices()
          .then((devices) => {
            setAudioOutputs((current) => {
              const outputDevices = devices.filter((device) => device.kind === 'audiooutput');
              const enumeratedIds = new Set(outputDevices.map((device) => device.deviceId));
              return [...outputDevices, ...current.filter((device) => !enumeratedIds.has(device.deviceId))];
            });
          })
          .catch(() => {});
      };

      refreshOutputs();
      navigator.mediaDevices?.addEventListener?.('devicechange', refreshOutputs);
      return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refreshOutputs);
    }
  }, []);

  const handleChooseAudioOutput = useCallback(async () => {
    const mediaDevices = navigator.mediaDevices as MediaDevices & {
      selectAudioOutput?: () => Promise<MediaDeviceInfo>;
    };
    try {
      if (mediaDevices.selectAudioOutput) {
        const device = await mediaDevices.selectAudioOutput();
        setAudioOutputs((current) => [
          ...current.filter((item) => item.deviceId !== device.deviceId),
          device,
        ]);
        mediaDevices.enumerateDevices()
          .then((devices) => {
            setAudioOutputs((current) => {
              const outputDevices = devices.filter((item) => item.kind === 'audiooutput');
              const enumeratedIds = new Set(outputDevices.map((item) => item.deviceId));
              return [...outputDevices, ...current.filter((item) => !enumeratedIds.has(item.deviceId))];
            });
          })
          .catch(() => {});
        return device;
      }

      const shouldRevealDevices = window.confirm(
        'This browser does not have an output picker. To reveal your available speakers, allow temporary microphone access? The app will not record audio and will stop the microphone immediately.'
      );
      if (!shouldRevealDevices) return null;

      const stream = await mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      const devices = await mediaDevices.enumerateDevices();
      const outputs = devices.filter((device) => device.kind === 'audiooutput');
      setAudioOutputs((current) => {
        const enumeratedIds = new Set(outputs.map((device) => device.deviceId));
        return [...outputs, ...current.filter((device) => !enumeratedIds.has(device.deviceId))];
      });
      onNotify(outputs.length > 1
        ? `Found ${outputs.length} audio outputs. Choose one from the Deck A or Deck B dropdown.`
        : 'Chrome only exposed the system default output. Connect the other device, then click Add device again.');
      return null;
    } catch (error) {
      onNotify(error instanceof Error
        ? `Could not list audio outputs: ${error.message}`
        : 'Could not list audio outputs. Check microphone permission in Chrome site settings, then retry.');
      return null;
    }
  }, [onNotify]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleDropTrackId = useCallback(
    (ch: AudioChannel, trackId: string) => {
      const found = tracks.find((t) => t.id === trackId);
      if (found) {
        onLoadTrack(ch, found, ch === 'bgm' ? settings.autoPlayBgmOnLoad : settings.autoPlayDialogueOnLoad);
        onNotify(`Loaded "${found.name}" to ${ch === 'bgm' ? 'Deck A' : 'Deck B'}.`);
      }
    },
    [onLoadTrack, onNotify, settings.autoPlayBgmOnLoad, settings.autoPlayDialogueOnLoad, tracks]
  );

  const handleSync = useCallback(
    (ch: AudioChannel) => {
      const rate = onSyncDeckBpm(ch);
      onNotify(`Synced ${ch === 'bgm' ? 'Deck A' : 'Deck B'} pitch to ${rate.toFixed(2)}x.`);
    },
    [onNotify, onSyncDeckBpm]
  );

  const handleFocusBrowser = useCallback(() => {
    searchInputRef.current?.focus();
  }, []);

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tracks
      .filter((t) => {
        if (selectedFolderId !== ALL_FOLDER_ID && t.folderId !== selectedFolderId) return false;
        if (categoryFilter === 'favorites' && !t.isFavorite) return false;
        if (categoryFilter === 'mass_bgm' && t.category !== 'mass_bgm') return false;
        if (categoryFilter === 'situation_bgm' && t.category !== 'situation_bgm') return false;
        if (categoryFilter === 'counter_dialogue' && t.category !== 'counter_dialogue') return false;
        if (categoryFilter === 'comedy' && !`${t.subcategory} ${t.name}`.toLowerCase().includes('comedy')) return false;
        if (categoryFilter === 'dj_effects' && !`${t.subcategory} ${t.name}`.toLowerCase().includes('dj effect')) return false;
        if (q) {
          const folderName = folders.find((folder) => folder.id === t.folderId)?.name ?? '';
          const categoryLabel = t.category === 'mass_bgm'
            ? 'mass bgm'
            : t.category === 'situation_bgm'
              ? 'situation bgm comedy'
              : 'counter dialogues';
          return (
            t.name.toLowerCase().includes(q) ||
            t.subcategory.toLowerCase().includes(q) ||
            categoryLabel.includes(q) ||
            folderName.toLowerCase().includes(q) ||
            (t.fileName?.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [categoryFilter, searchQuery, selectedFolderId, tracks, folders]);

  const visibleFilteredTracks = filteredTracks;

  const selectedTracks = useMemo(
    () => tracks.filter((track) => selectedTrackIds.has(track.id)),
    [selectedTrackIds, tracks]
  );
  const allVisibleTracksSelected =
    visibleFilteredTracks.length > 0 &&
    visibleFilteredTracks.every((track) => selectedTrackIds.has(track.id));

  const activeEqA = settings.bgmEq;
  const activeEqB = settings.dialogueEq;
  const crossfader = settings.crossfader ?? 0;

  const trackBrowserSection = (
    <section
      onDragOver={(e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
          e.preventDefault();
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setBrowserFileDrag(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setBrowserFileDrag(false);
          const files = Array.from(e.dataTransfer.files).filter(isAudioFile);
          if (files.length > 0) queueImportFiles(files, 'files', selectedDestinationFolderId);
        }
      }}
      className={`relative flex min-h-[220px] flex-1 flex-col overflow-hidden bg-[#0B0C10] xl:min-h-0 ${
        browserFileDrag ? 'ring-2 ring-inset ring-cyan-400' : ''
      } ${browserDock === 'top' ? 'border-b border-white/10' : ''}`}
    >
      {/* Compact Browser Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-start gap-1.5 border-b border-white/10 bg-[#101218] px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {selectedTracks.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setTracksToMove(selectedTracks);
                  setMoveDestinationFolderId('');
                }}
                className="flex items-center gap-1 border border-violet-400/50 bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-violet-100 hover:bg-violet-500/25 whitespace-nowrap"
                title={`Move ${selectedTracks.length} selected audio file(s)`}
              >
                <FolderOpen className="h-3 w-3" />
                MOVE SELECTED ({selectedTracks.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  const count = selectedTracks.length;
                  if (!window.confirm(`Delete ${count} selected audio file${count === 1 ? '' : 's'}? You can undo from Duplicates.`)) {
                    return;
                  }
                  const ids = selectedTracks.map((track) => track.id);
                  void onDeleteTracks(ids).then(() => {
                    setSelectedTrackIds((prev) => {
                      const next = new Set(prev);
                      for (const id of ids) next.delete(id);
                      return next;
                    });
                  });
                }}
                className="flex items-center gap-1 border border-red-400/45 bg-red-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-red-200 hover:bg-red-500/20 whitespace-nowrap"
                title={`Delete ${selectedTracks.length} selected audio file(s)`}
              >
                <Trash2 className="h-3 w-3" />
                DELETE SELECTED ({selectedTracks.length})
              </button>
            </>
          )}
          <button
            type="button"
            onClick={toggleFolderPanel}
            aria-expanded={!foldersCollapsed}
            aria-label={foldersCollapsed ? 'Show custom folders' : 'Hide custom folders'}
            className="flex items-center gap-1.5 border border-violet-400/35 bg-violet-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-violet-200 transition hover:bg-violet-500/20 whitespace-nowrap"
            title={foldersCollapsed ? 'Show custom folders' : 'Hide custom folders'}
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-3.5 w-7 items-center rounded-full transition-colors ${
                foldersCollapsed ? 'bg-white/15' : 'bg-violet-400/70'
              }`}
            >
              <span
                className={`absolute h-2.5 w-2.5 rounded-full bg-white transition-all ${
                  foldersCollapsed ? 'left-0.5' : 'left-4'
                }`}
              />
            </span>
            {foldersCollapsed ? 'SHOW FOLDERS' : 'HIDE FOLDERS'}
          </button>
          <button
            type="button"
            onClick={toggleBrowserDock}
            className="flex items-center gap-1 border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-200 transition hover:bg-cyan-500/20 whitespace-nowrap"
            title={
              browserDock === 'bottom'
                ? 'Move track list above the decks'
                : 'Dock track list below the decks'
            }
          >
            {browserDock === 'bottom' ? (
              <>
                <ArrowUpToLine className="h-3 w-3" />
                MOVE TOP
              </>
            ) : (
              <>
                <ArrowDownToLine className="h-3 w-3" />
                DOCK BOTTOM
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            title="Import audio files"
            className="flex items-center gap-1 border border-amber-400/60 bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-[#090A0D] transition hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-3 w-3" />
            {importing && importProgress
              ? `${importProgress.done}/${importProgress.total}`
              : 'Files'}
          </button>
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            disabled={importing}
            title="Import audio from a folder"
            className="flex items-center gap-1 border border-violet-400/45 bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50 whitespace-nowrap"
          >
            <FolderUp className="h-3 w-3" />
            Folder
          </button>
          <button
            type="button"
            onClick={onOpenClipper}
            className="flex items-center gap-1 border border-white/12 bg-[#07080B] px-2 py-0.5 text-[10px] font-medium text-white/75 hover:border-white/30 hover:text-white whitespace-nowrap"
          >
            <Scissors className="h-3 w-3" />
            Split
          </button>
          <button
            type="button"
            onClick={onAutoSort}
            className="flex items-center gap-1 border border-white/12 bg-[#07080B] px-2 py-0.5 text-[10px] font-medium text-white/75 hover:border-white/30 hover:text-white whitespace-nowrap"
            title="Auto-sort Dialogues and BGMs"
          >
            <Wand2 className="h-3 w-3" />
            Sort
          </button>
          <button
            type="button"
            onClick={onMergeDuplicates}
            className="flex items-center gap-1 border border-white/12 bg-[#07080B] px-2 py-0.5 text-[10px] font-medium text-white/75 hover:border-white/30 hover:text-white whitespace-nowrap"
            title="Open Smart Duplicate Audio Manager"
          >
            <Layers className="h-3 w-3" />
            Duplicates
          </button>
        </div>
      </div>

      <div
        className={`shrink-0 overflow-hidden border-b border-white/10 transition-[max-height] duration-200 ${
          foldersCollapsed ? 'max-h-0 border-b-0' : 'max-h-20'
        }`}
        aria-hidden={foldersCollapsed}
      >
        <div className="flex items-center gap-1.5 overflow-x-auto bg-[#0D0F14] px-2.5 py-1.5">
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const created = await onCreateFolder(newFolderName);
              if (created) {
                setSelectedFolderId(created.id);
                setNewFolderName('');
              }
            }}
            className="flex shrink-0 items-center gap-1 border border-white/10 bg-[#08090D] p-0.5"
            aria-label="Create a folder"
          >
            <input
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              maxLength={40}
              placeholder="New folder"
              aria-label="New folder name"
              className="w-24 bg-transparent px-1.5 py-1 text-[10px] text-white outline-none placeholder:text-white/35"
            />
            <button
              type="submit"
              disabled={!newFolderName.trim()}
              aria-label="Create folder"
              title="Create folder"
              className="flex h-6 w-6 items-center justify-center bg-violet-500/20 text-violet-200 hover:bg-violet-500/35 disabled:opacity-40"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </form>
          {renderFolderChip(ALL_FOLDER_ID, 'All Audio', tracks.length)}
          <div className="flex shrink-0 items-center gap-1 border-l border-white/10 pl-1.5">
            {(['all','mass_bgm','situation_bgm','counter_dialogue','comedy','dj_effects','favorites'] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setCategoryFilter(filter)}
                className={`shrink-0 border px-2 py-1 font-mono text-[8px] font-bold ${categoryFilter === filter ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' : 'border-white/10 bg-[#08090D] text-white/55 hover:text-white'}`}
              >
                {filter === 'all' ? 'All' : filter === 'mass_bgm' ? 'Mass BGM' : filter === 'situation_bgm' ? 'Situation' : filter === 'counter_dialogue' ? 'Dialogues' : filter === 'comedy' ? 'Comedy' : filter === 'dj_effects' ? 'DJ Effects' : 'Favorites'}
              </button>
            ))}
          </div>
          {folders.map((folder) =>
            renderFolderChip(folder.id, folder.name, folderCounts.get(folder.id) ?? 0, true)
          )}
          {folders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!window.confirm('Remove all folders? Audio files will remain in All Audio.')) return;
                setSelectedFolderId(ALL_FOLDER_ID);
                void onClearFolders();
              }}
              className="shrink-0 border border-red-400/25 px-2 py-1 font-mono text-[8px] font-bold text-red-200/75 hover:bg-red-500/10 hover:text-red-100"
              title="Remove all custom folders without deleting their audio"
            >
              CLEAR FOLDERS
            </button>
          )}
          <span className="shrink-0 px-1 font-mono text-[8px] text-white/30">
            Drag tracks onto a folder to move them
          </span>
        </div>
      </div>

      {browserFileDrag && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/75">
          <span className="font-mono text-xs font-bold tracking-widest text-cyan-300">
            {folderDropTarget
              ? `DROP AUDIO INTO ${folders.find((folder) => folder.id === folderDropTarget)?.name ?? 'FOLDER'}`
              : 'DROP AUDIO TO CHOOSE A DESTINATION'}
          </span>
        </div>
      )}

      {/* Internally Scrollable Track Table */}
      <div className="flex-1 overflow-x-auto overflow-y-auto">
        {loading ? (
          <div className="flex h-32 items-center justify-center font-mono text-xs text-white/40">
            Loading offline audio library...
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-xs font-medium text-white/60">
              {tracks.length === 0
                ? 'No audio files yet. Drop audio here or choose Files or Folder.'
                : 'No tracks match your current filter or search.'}
            </p>
            {tracks.length === 0 && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="border border-amber-400 bg-amber-500 px-3 py-1 text-xs font-bold text-[#090A0D]"
              >
                Import Audio Files
              </button>
            )}
          </div>
        ) : (
          <table className="w-full min-w-[660px] border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#0E1015] font-mono text-[9px] tracking-wider text-white/45">
              <tr>
                <th className="w-7 px-1 py-1 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all visible tracks"
                    checked={allVisibleTracksSelected}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelectedTrackIds((prev) => {
                        const next = new Set(prev);
                        for (const track of visibleFilteredTracks) {
                          if (checked) next.add(track.id);
                          else next.delete(track.id);
                        }
                        return next;
                      });
                    }}
                    className="h-3.5 w-3.5 accent-violet-400"
                  />
                </th>
                <th className="w-7 px-2 py-1" aria-label="Drag" />
                <th className="w-8 px-1 py-1" aria-label="Preview" />
                <th className="px-2 py-1 font-semibold">TRACK TITLE (double-click or drag to deck)</th>
                <th className="w-24 px-2 py-1 font-semibold">CATEGORY</th>
                <th className="w-14 px-2 py-1 text-right font-semibold">BPM</th>
                <th className="w-14 px-2 py-1 text-right font-semibold">TIME</th>
                <th className="w-8 px-1 py-1 text-center" aria-label="Favorite" />
                <th className="w-18 px-2 py-1 text-right font-semibold">LOAD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] text-[14px]">
              {visibleFilteredTracks.map((t) => {
                const onA = bgmState.trackId === t.id;
                const onB = dialogueState.trackId === t.id;
                const isPreviewing = previewTrackId === t.id;
                return (
                  <tr
                    key={t.id}
                    draggable
                    onDragStart={(e) => setDraggedTrackId(e.dataTransfer, t.id)}
                    onDoubleClick={() => {
                      onLoadTrack(
                        t.channel,
                        t,
                        t.channel === 'bgm' ? settings.autoPlayBgmOnLoad : settings.autoPlayDialogueOnLoad
                      );
                      onNotify(`Loaded "${t.name}" to ${t.channel === 'bgm' ? 'Deck A' : 'Deck B'}.`);
                    }}
                    className={`group transition-colors ${
                      isPreviewing ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <td className="px-1 py-1 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${t.name}`}
                        checked={selectedTrackIds.has(t.id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelectedTrackIds((prev) => {
                            const next = new Set(prev);
                            if (checked) next.add(t.id);
                            else next.delete(t.id);
                            return next;
                          });
                        }}
                        className="h-3.5 w-3.5 accent-violet-400"
                      />
                    </td>
                    <td className="px-2 py-1 text-white/25 group-hover:text-white/65">
                      <GripVertical className="h-3 w-3 cursor-move" />
                    </td>
                    <td className="px-1 py-1">
                      <button
                        type="button"
                        onClick={() => onTriggerTrack(t)}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#08090D] text-white transition hover:bg-white/10"
                        aria-label={`Preview ${t.name}`}
                      >
                        {previewTrackId === t.id ? (
                          <Pause className="h-4 w-4 fill-current" />
                        ) : (
                          <Play className="h-4 w-4 fill-current" />
                        )}
                      </button>
                    </td>
                    <td className="px-2 py-1 text-white/90">
                      <div className="flex items-center justify-between gap-2">
                        <span title={t.name} className="truncate text-base font-semibold text-white/90 sm:text-lg">
                          {t.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setTracksToMove([t]);
                              setMoveDestinationFolderId('');
                            }}
                            title="Move to folder"
                            className="flex items-center gap-1 border border-white/10 bg-[#08090D] px-1.5 py-1 font-mono text-[9px] font-bold text-white/65 hover:border-violet-400/45 hover:text-violet-100"
                          >
                            <FolderOpen className="h-3 w-3" />
                            <span>MOVE TO</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditTrack(t)}
                            aria-label={`Edit ${t.name}`}
                            className="p-0.5 text-white/45 hover:text-white"
                            title="Edit details"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSplitTrack(t.id)}
                            aria-label={`Split ${t.name}`}
                            className="p-0.5 text-white/45 hover:text-amber-300"
                            title="Split audio"
                          >
                            <Scissors className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTrack(t.id)}
                            aria-label={`Delete ${t.name}`}
                            className="p-0.5 text-white/45 hover:text-red-400"
                            title="Delete track"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1 text-[10px] text-white/45 whitespace-nowrap">
                      <span className="block leading-tight">{categoryShort(t)}</span>
                    </td>
                    <td className="px-2 py-1 text-right font-mono text-[10px] tabular-nums text-white/60">
                      {t.bpm ?? '—'}
                    </td>
                    <td className="px-2 py-1 text-right font-mono text-[10px] tabular-nums text-white/60">
                      {fmtTime(t.duration)}
                    </td>
                    <td className="px-1 py-1 text-center">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(t.id)}
                        aria-label={t.isFavorite ? 'Remove favorite' : 'Add favorite'}
                        className={
                          t.isFavorite ? 'text-amber-400' : 'text-white/25 hover:text-white/65'
                        }
                      >
                        <Star className={`h-3 w-3 ${t.isFavorite ? 'fill-current' : ''}`} />
                      </button>
                    </td>
                    <td className="px-2 py-1 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadTrack('bgm', t, settings.autoPlayBgmOnLoad);
                            onNotify(`Loaded "${t.name}" to Deck A.`);
                          }}
                          className={`h-5 w-6 border font-mono text-[9px] font-bold transition ${
                            onA
                              ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                              : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/25'
                          }`}
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onLoadTrack('dialogue', t, settings.autoPlayDialogueOnLoad);
                            onNotify(`Loaded "${t.name}" to Deck B.`);
                          }}
                          className={`h-5 w-6 border font-mono text-[9px] font-bold transition ${
                            onB
                              ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/25'
                          }`}
                        >
                          B
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );

  const decksAndMixerSection = (
    <>
      {/* Dual Stacked Overview Waveforms */}
      <div className="hidden shrink-0 divide-y divide-white/10 border-b border-white/10 bg-[#050608] xl:block">
        <DeckWaveformBar
          label="A"
          accentHex="#22D3EE"
          track={deckATrack}
          state={bgmState}
          cuePoint={cuePoints.bgm}
          hotCues={hotCues.bgm}
          loopRegion={loopRegions.bgm}
          onSeek={(s) => onSeek('bgm', s)}
          heightClass="h-[26px]"
        />
        <DeckWaveformBar
          label="B"
          accentHex="#F59E0B"
          track={deckBTrack}
          state={dialogueState}
          cuePoint={cuePoints.dialogue}
          hotCues={hotCues.dialogue}
          loopRegion={loopRegions.dialogue}
          onSeek={(s) => onSeek('dialogue', s)}
          heightClass="h-[26px]"
        />
      </div>

      {/* Dual Decks + Compact 2-Row Hardware Central Mixer */}
      <div className="grid shrink-0 grid-cols-1 gap-px bg-white/10 xl:grid-cols-[minmax(0,1fr)_420px_minmax(0,1fr)]">
        <JogDeckPanel
          channel="bgm"
          label="DECK A"
          accentHex="#22D3EE"
          accentBtnClass="border-cyan-400 bg-cyan-500/20 text-cyan-200"
          track={deckATrack}
          state={bgmState}
          rate={settings.bgmRate}
          cuePoint={cuePoints.bgm}
          hotCues={hotCues.bgm}
          loopRegion={loopRegions.bgm}
          isDragTarget={dragTarget === 'bgm'}
          onDragStateChange={setDragTarget}
          onDropTrackId={handleDropTrackId}
          onDropFiles={onDropFilesToDeck}
          onTogglePlayPause={() => onTogglePlayPause('bgm')}
          onStop={() => onStopChannel('bgm')}
          onSeek={(s) => onSeek('bgm', s)}
          onNudge={(d) => onNudge('bgm', d)}
          onSetCue={() => onSetCue('bgm')}
          onJumpCue={() => onJumpCue('bgm')}
          onTriggerHotCue={(idx) => onTriggerHotCue('bgm', idx)}
          onClearHotCue={(idx) => onClearHotCue('bgm', idx)}
          onSetLoopIn={() => onSetLoopIn('bgm')}
          onSetLoopOut={() => onSetLoopOut('bgm')}
          onToggleLoopRegion={() => onToggleLoopRegion('bgm')}
          onClearLoopRegion={() => onClearLoopRegion('bgm')}
          trackLoop={settings.bgmLoop}
          autoPlayOnLoad={settings.autoPlayBgmOnLoad}
          onToggleAutoPlayOnLoad={() =>
            onUpdateSettings({ autoPlayBgmOnLoad: !settings.autoPlayBgmOnLoad })
          }
          audioOutputs={audioOutputs}
          onChooseAudioOutput={handleChooseAudioOutput}
          onSetDeckAudioOutput={onSetDeckAudioOutput}
          onTestDeckAudioOutput={onTestDeckAudioOutput}
          onToggleTrackLoop={() => onUpdateSettings({ bgmLoop: !settings.bgmLoop })}
          onRateChange={(r) => onUpdateSettings({ bgmRate: r })}
          onSyncBpm={() => handleSync('bgm')}
          onFocusBrowser={handleFocusBrowser}
        />

        {/* COMPACT 2-ROW CENTRAL MIXER */}
        <section className="flex flex-col justify-between gap-1.5 bg-[#0F1116] p-2">
          <div className="flex items-center justify-between border-b border-white/10 pb-1">
            <span className="font-mono text-[9px] font-extrabold tracking-wider text-white">
              CH A
            </span>
            <button
              type="button"
              onClick={() => {
                onResetDeckEq('bgm');
                onResetDeckEq('dialogue');
              }}
              className="flex items-center gap-1 font-mono text-[9px] font-bold text-white/45 hover:text-white"
              title="Reset all EQ, Gain, and Filter knobs"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              FLAT EQ
            </button>
            <span className="font-mono text-[9px] font-extrabold tracking-wider text-amber-400">
              CH B
            </span>
          </div>

          {/* Knobs + Center VU & Faders */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
            {/* CH A 2-row knob matrix */}
            <div className="flex flex-col gap-1">
              <div className="grid grid-cols-2 justify-items-center">
                <DjRotaryKnob
                  size="sm"
                  label="GAIN"
                  value={activeEqA.gain}
                  min={0.25}
                  max={2}
                  step={0.05}
                  accentColor="#22D3EE"
                  displayValue={`${activeEqA.gain.toFixed(1)}x`}
                  onChange={(v) => onUpdateDeckEq('bgm', { gain: v })}
                  onReset={() => onUpdateDeckEq('bgm', { gain: 1 })}
                />
                <DjRotaryKnob
                  size="sm"
                  label="FILTER"
                  value={activeEqA.filter}
                  min={-1}
                  max={1}
                  step={0.05}
                  accentColor="#22D3EE"
                  displayValue={filterLabel(activeEqA.filter)}
                  onChange={(v) => onUpdateDeckEq('bgm', { filter: v })}
                  onReset={() => onUpdateDeckEq('bgm', { filter: 0 })}
                />
              </div>
              <div className="grid grid-cols-3 justify-items-center">
                <DjRotaryKnob
                  size="sm"
                  label="HI"
                  value={activeEqA.high}
                  min={-12}
                  max={12}
                  accentColor="#22D3EE"
                  killed={activeEqA.high <= -11.5}
                  displayValue={`${activeEqA.high > 0 ? '+' : ''}${activeEqA.high}`}
                  onChange={(v) => onUpdateDeckEq('bgm', { high: v })}
                  onReset={() => onUpdateDeckEq('bgm', { high: 0 })}
                  onLabelClick={() => onUpdateDeckEq('bgm', { high: activeEqA.high <= -11.5 ? 0 : -12 })}
                />
                <DjRotaryKnob
                  size="sm"
                  label="MID"
                  value={activeEqA.mid}
                  min={-12}
                  max={12}
                  accentColor="#22D3EE"
                  killed={activeEqA.mid <= -11.5}
                  displayValue={`${activeEqA.mid > 0 ? '+' : ''}${activeEqA.mid}`}
                  onChange={(v) => onUpdateDeckEq('bgm', { mid: v })}
                  onReset={() => onUpdateDeckEq('bgm', { mid: 0 })}
                  onLabelClick={() => onUpdateDeckEq('bgm', { mid: activeEqA.mid <= -11.5 ? 0 : -12 })}
                />
                <DjRotaryKnob
                  size="sm"
                  label="LOW"
                  value={activeEqA.low}
                  min={-12}
                  max={12}
                  accentColor="#22D3EE"
                  killed={activeEqA.low <= -11.5}
                  displayValue={`${activeEqA.low > 0 ? '+' : ''}${activeEqA.low}`}
                  onChange={(v) => onUpdateDeckEq('bgm', { low: v })}
                  onReset={() => onUpdateDeckEq('bgm', { low: 0 })}
                  onLabelClick={() => onUpdateDeckEq('bgm', { low: activeEqA.low <= -11.5 ? 0 : -12 })}
                />
              </div>
              <div className="grid grid-cols-4 gap-0.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => onToggleDeckFx('bgm', 'echo')}
                  className={`border py-0.5 font-mono text-[8px] font-bold transition ${
                    settings.bgmFx.echo
                      ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  ECH
                </button>
                <button
                  type="button"
                  onClick={() => onToggleDeckFx('bgm', 'reverb')}
                  className={`border py-0.5 font-mono text-[8px] font-bold transition ${
                    settings.bgmFx.reverb
                      ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  REV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ headphoneCue: settings.headphoneCue === 'bgm' ? null : 'bgm' })
                  }
                  title="Headphone Cue (PFL) Deck A"
                  className={`flex items-center justify-center border py-0.5 transition ${
                    settings.headphoneCue === 'bgm'
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  <Headphones className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onToggleChannelMute('bgm')}
                  className={`border py-0.5 font-mono text-[8px] font-bold transition ${
                    bgmState.muted
                      ? 'border-red-500 bg-red-500/20 text-red-200'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  {bgmState.muted ? 'OFF' : 'M'}
                </button>
              </div>
            </div>

            {/* Center: VU Meters + Vertical Channel Faders side-by-side */}
            <div className="flex flex-col items-center gap-1 border-x border-white/10 px-1.5">
              <div className="flex items-end gap-1">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={bgmState.muted ? 0 : settings.bgmVolume}
                  aria-label="Channel A volume fader"
                  onChange={(e) => {
                    onUpdateSettings({ bgmVolume: Number(e.target.value) });
                    if (bgmState.muted) onToggleChannelMute('bgm');
                  }}
                  className="dj-vertical-fader"
                  style={{ height: '86px', width: '22px' }}
                />
                <VuColumn label="A" level={levels.bgm} />
                <VuColumn label="MST" level={levels.master} />
                <VuColumn label="B" level={levels.dialogue} />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={dialogueState.muted ? 0 : settings.dialogueVolume}
                  aria-label="Channel B volume fader"
                  onChange={(e) => {
                    onUpdateSettings({ dialogueVolume: Number(e.target.value) });
                    if (dialogueState.muted) onToggleChannelMute('dialogue');
                  }}
                  className="dj-vertical-fader"
                  style={{ height: '86px', width: '22px' }}
                />
              </div>

              <div className="flex w-full items-center justify-between gap-1 font-mono text-[8px] tabular-nums">
                <span className="text-cyan-300">{Math.round(settings.bgmVolume * 100)}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ duckBgmOnDialogue: !settings.duckBgmOnDialogue })
                  }
                  className={`border px-1.5 py-0.5 font-mono text-[8px] font-bold transition ${
                    settings.duckBgmOnDialogue
                      ? isBgmDucked
                        ? 'border-amber-400 bg-amber-500/30 text-amber-100'
                        : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-white/10 bg-[#06070A] text-white/45 hover:text-white'
                  }`}
                >
                  DUCK
                </button>
                <span className="text-amber-300">{Math.round(settings.dialogueVolume * 100)}</span>
              </div>
            </div>

            {/* CH B 2-row knob matrix */}
            <div className="flex flex-col gap-1">
              <div className="grid grid-cols-2 justify-items-center">
                <DjRotaryKnob
                  size="sm"
                  label="GAIN"
                  value={activeEqB.gain}
                  min={0.25}
                  max={2}
                  step={0.05}
                  accentColor="#F59E0B"
                  displayValue={`${activeEqB.gain.toFixed(1)}x`}
                  onChange={(v) => onUpdateDeckEq('dialogue', { gain: v })}
                  onReset={() => onUpdateDeckEq('dialogue', { gain: 1 })}
                />
                <DjRotaryKnob
                  size="sm"
                  label="FILTER"
                  value={activeEqB.filter}
                  min={-1}
                  max={1}
                  step={0.05}
                  accentColor="#F59E0B"
                  displayValue={filterLabel(activeEqB.filter)}
                  onChange={(v) => onUpdateDeckEq('dialogue', { filter: v })}
                  onReset={() => onUpdateDeckEq('dialogue', { filter: 0 })}
                />
              </div>
              <div className="grid grid-cols-3 justify-items-center">
                <DjRotaryKnob
                  size="sm"
                  label="HI"
                  value={activeEqB.high}
                  min={-12}
                  max={12}
                  accentColor="#F59E0B"
                  killed={activeEqB.high <= -11.5}
                  displayValue={`${activeEqB.high > 0 ? '+' : ''}${activeEqB.high}`}
                  onChange={(v) => onUpdateDeckEq('dialogue', { high: v })}
                  onReset={() => onUpdateDeckEq('dialogue', { high: 0 })}
                  onLabelClick={() =>
                    onUpdateDeckEq('dialogue', { high: activeEqB.high <= -11.5 ? 0 : -12 })
                  }
                />
                <DjRotaryKnob
                  size="sm"
                  label="MID"
                  value={activeEqB.mid}
                  min={-12}
                  max={12}
                  accentColor="#F59E0B"
                  killed={activeEqB.mid <= -11.5}
                  displayValue={`${activeEqB.mid > 0 ? '+' : ''}${activeEqB.mid}`}
                  onChange={(v) => onUpdateDeckEq('dialogue', { mid: v })}
                  onReset={() => onUpdateDeckEq('dialogue', { mid: 0 })}
                  onLabelClick={() =>
                    onUpdateDeckEq('dialogue', { mid: activeEqB.mid <= -11.5 ? 0 : -12 })
                  }
                />
                <DjRotaryKnob
                  size="sm"
                  label="LOW"
                  value={activeEqB.low}
                  min={-12}
                  max={12}
                  accentColor="#F59E0B"
                  killed={activeEqB.low <= -11.5}
                  displayValue={`${activeEqB.low > 0 ? '+' : ''}${activeEqB.low}`}
                  onChange={(v) => onUpdateDeckEq('dialogue', { low: v })}
                  onReset={() => onUpdateDeckEq('dialogue', { low: 0 })}
                  onLabelClick={() =>
                    onUpdateDeckEq('dialogue', { low: activeEqB.low <= -11.5 ? 0 : -12 })
                  }
                />
              </div>
              <div className="grid grid-cols-4 gap-0.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => onToggleDeckFx('dialogue', 'echo')}
                  className={`border py-0.5 font-mono text-[8px] font-bold transition ${
                    settings.dialogueFx.echo
                      ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  ECH
                </button>
                <button
                  type="button"
                  onClick={() => onToggleDeckFx('dialogue', 'reverb')}
                  className={`border py-0.5 font-mono text-[8px] font-bold transition ${
                    settings.dialogueFx.reverb
                      ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  REV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      headphoneCue: settings.headphoneCue === 'dialogue' ? null : 'dialogue',
                    })
                  }
                  title="Headphone Cue (PFL) Deck B"
                  className={`flex items-center justify-center border py-0.5 transition ${
                    settings.headphoneCue === 'dialogue'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  <Headphones className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onToggleChannelMute('dialogue')}
                  className={`border py-0.5 font-mono text-[8px] font-bold transition ${
                    dialogueState.muted
                      ? 'border-red-500 bg-red-500/20 text-red-200'
                      : 'border-white/10 bg-[#06070A] text-white/50 hover:text-white'
                  }`}
                >
                  {dialogueState.muted ? 'OFF' : 'M'}
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Crossfader Bar */}
          <div className="border border-white/10 bg-[#06070A] px-2.5 py-1.5">
            <div className="mb-0.5 flex items-center justify-between font-mono text-[8px] font-bold">
              <button
                type="button"
                onClick={() => onUpdateSettings({ crossfader: -1 })}
                className="text-cyan-400 hover:text-cyan-200"
              >
                CUT A
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ crossfader: 0 })}
                className="text-white/55 hover:text-white"
              >
                {isAutoFading ? 'FADING...' : '50 / 50'}
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ crossfader: 1 })}
                className="text-amber-400 hover:text-amber-200"
              >
                CUT B
              </button>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={crossfader}
              aria-label="Crossfader between Deck A and Deck B"
              onChange={(e) => onUpdateSettings({ crossfader: Number(e.target.value) })}
              className="crossfader-slider dj-crossfader-pro w-full"
            />
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => onAutoCrossfade('bgm')}
                className="flex-1 border border-cyan-500/30 bg-cyan-500/10 py-0.5 font-mono text-[8px] font-bold text-cyan-200 hover:bg-cyan-500/20"
              >
                FADE A
              </button>
              <button
                type="button"
                onClick={() => onAutoCrossfade('center')}
                className="border border-white/10 bg-white/[0.03] px-2.5 py-0.5 font-mono text-[8px] font-bold text-white/60 hover:text-white"
              >
                MID
              </button>
              <button
                type="button"
                onClick={() => onAutoCrossfade('dialogue')}
                className="flex-1 border border-amber-500/30 bg-amber-500/10 py-0.5 font-mono text-[8px] font-bold text-amber-200 hover:bg-amber-500/20"
              >
                FADE B
              </button>
            </div>
          </div>
        </section>

        <JogDeckPanel
          channel="dialogue"
          label="DECK B"
          accentHex="#F59E0B"
          accentBtnClass="border-amber-400 bg-amber-500/20 text-amber-200"
          track={deckBTrack}
          state={dialogueState}
          rate={settings.dialogueRate}
          cuePoint={cuePoints.dialogue}
          hotCues={hotCues.dialogue}
          loopRegion={loopRegions.dialogue}
          isDragTarget={dragTarget === 'dialogue'}
          onDragStateChange={setDragTarget}
          onDropTrackId={handleDropTrackId}
          onDropFiles={onDropFilesToDeck}
          onTogglePlayPause={() => onTogglePlayPause('dialogue')}
          onStop={() => onStopChannel('dialogue')}
          onSeek={(s) => onSeek('dialogue', s)}
          onNudge={(d) => onNudge('dialogue', d)}
          onSetCue={() => onSetCue('dialogue')}
          onJumpCue={() => onJumpCue('dialogue')}
          onTriggerHotCue={(idx) => onTriggerHotCue('dialogue', idx)}
          onClearHotCue={(idx) => onClearHotCue('dialogue', idx)}
          onSetLoopIn={() => onSetLoopIn('dialogue')}
          onSetLoopOut={() => onSetLoopOut('dialogue')}
          onToggleLoopRegion={() => onToggleLoopRegion('dialogue')}
          onClearLoopRegion={() => onClearLoopRegion('dialogue')}
          trackLoop={settings.dialogueLoop}
          autoPlayOnLoad={settings.autoPlayDialogueOnLoad}
          onToggleAutoPlayOnLoad={() =>
            onUpdateSettings({ autoPlayDialogueOnLoad: !settings.autoPlayDialogueOnLoad })
          }
          audioOutputs={audioOutputs}
          onChooseAudioOutput={handleChooseAudioOutput}
          onSetDeckAudioOutput={onSetDeckAudioOutput}
          onTestDeckAudioOutput={onTestDeckAudioOutput}
          onToggleTrackLoop={() => onUpdateSettings({ dialogueLoop: !settings.dialogueLoop })}
          onRateChange={(r) => onUpdateSettings({ dialogueRate: r })}
          onSyncBpm={() => handleSync('dialogue')}
          onFocusBrowser={handleFocusBrowser}
        />
      </div>

      {/* Performance Pads Strip */}
      <section className="shrink-0 border-y border-white/10 bg-[#0D0F14] px-2.5 py-1.5">
        <div className="grid grid-cols-4 gap-1 sm:grid-cols-6 lg:grid-cols-12">
          {PAD_CONFIG.map((pad) => {
            const handlePress = () => {
              if (pad.kind === 'hotcue') onTriggerHotCue(lastActiveChannel, 0);
              else if (pad.kind === 'loop' ) onToggleLoopRegion(lastActiveChannel);
              else onPlayDjFx(pad.id);
            };
            const isActiveLoop = pad.kind === 'loop' && loopRegions[lastActiveChannel].active;
            return (
              <button
                key={pad.id}
                type="button"
                onClick={handlePress}
                className={`pad-press flex h-8 items-center justify-center gap-1 border px-1 transition ${pad.tone} ${
                  isActiveLoop ? 'ring-1 ring-emerald-300' : ''
                }`}
              >
                <span className="truncate text-[9.5px] font-bold leading-none whitespace-nowrap">
                  {pad.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#090A0D] text-[#F1F3F7] xl:h-screen xl:overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,video/*,.aif,.aiff,.aifc,.ape,.wv,.wma,.ac3,.dts,.amr,.awb,.caf,.au,.snd,.mid,.midi,.mka,.mkv,.mp2,.mpga,.ra,.ram,.voc,.3gp,.3g2,.mov,.avi,.wmv,.m4v,.mpeg,.mpg,.flv"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).filter(isAudioFile);
          if (files.length > 0) queueImportFiles(files, 'files', selectedDestinationFolderId);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        accept="audio/*,video/*,.aif,.aiff,.aifc,.ape,.wv,.wma,.ac3,.dts,.amr,.awb,.caf,.au,.snd,.mid,.midi,.mka,.mkv,.mp2,.mpga,.ra,.ram,.voc,.3gp,.3g2,.mov,.avi,.wmv,.m4v,.mpeg,.mpg,.flv"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).filter(isAudioFile);
          if (files.length > 0) queueImportFiles(files, 'folder');
          e.target.value = '';
        }}
      />

      {pendingImportFiles.length > 0 && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPendingImportFiles([])}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="upload-destination-title"
            onSubmit={submitPendingImport}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md border border-white/15 bg-[#11141B] p-5 shadow-2xl"
          >
            <h2 id="upload-destination-title" className="font-display text-lg font-bold text-white">
              Choose upload destination
            </h2>
            <p className="mt-1 text-xs text-white/55">
              {pendingImportFiles.length} audio file(s) selected from{' '}
              {pendingImportSource === 'folder' ? 'the chosen folder' : 'your files'}.
            </p>
            <label className="mt-4 block text-[10px] font-mono font-bold uppercase tracking-wider text-white/55">
              Save audio in
              <select
                value={uploadDestination}
                onChange={(event) => setUploadDestination(event.target.value)}
                className="mt-1.5 w-full border border-white/15 bg-[#08090D] px-3 py-2 text-sm normal-case tracking-normal text-white outline-none focus:border-cyan-400/60"
              >
                <option value={NEW_FOLDER_DESTINATION} className="bg-[#101218]">
                  Create a new folder
                </option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id} className="bg-[#101218]">
                    {folder.name}
                  </option>
                ))}
              </select>
            </label>
            {uploadDestination === NEW_FOLDER_DESTINATION && (
              <label className="mt-3 block text-[10px] font-mono font-bold uppercase tracking-wider text-white/55">
                Folder name for this upload
                <input
                  autoFocus
                  required
                  aria-label="Folder name for this upload"
                  maxLength={40}
                  value={newUploadFolderName}
                  onChange={(event) => setNewUploadFolderName(event.target.value)}
                  placeholder="e.g. Festival cues"
                  className="mt-1.5 w-full border border-white/15 bg-[#08090D] px-3 py-2 text-sm normal-case tracking-normal text-white outline-none placeholder:text-white/30 focus:border-cyan-400/60"
                />
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingImportFiles([])}
                className="border border-white/15 px-3 py-2 text-xs font-semibold text-white/65 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  uploadDestination === NEW_FOLDER_DESTINATION && !newUploadFolderName.trim()
                }
                className="border border-amber-400 bg-amber-500 px-3 py-2 text-xs font-bold text-[#090A0D] hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Upload {pendingImportFiles.length} file(s)
              </button>
            </div>
          </form>
        </div>
      )}

      {tracksToMove.length > 0 && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setTracksToMove([])}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="move-track-title"
            onSubmit={submitTrackMove}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md border border-white/15 bg-[#11141B] p-5 shadow-2xl"
          >
            <h2 id="move-track-title" className="font-display text-lg font-bold text-white">
              {tracksToMove.length === 1
                ? 'Move to folder'
                : `Move ${tracksToMove.length} files to folder`}
            </h2>
            <p
              title={tracksToMove.map((track) => track.name).join(', ')}
              className="mt-1 truncate text-sm text-white/65"
            >
              {tracksToMove.length === 1
                ? tracksToMove[0].name
                : `${tracksToMove.length} audio files selected`}
            </p>
            <p className="mt-4 text-[10px] font-mono font-bold uppercase tracking-wider text-white/45">
              Choose a destination
            </p>
            {folders.length > 0 ? (
              <div role="radiogroup" aria-label="Destination folders" className="mt-2 max-h-60 space-y-1 overflow-y-auto">
                {folders.map((folder) => {
                  const selected = moveDestinationFolderId === folder.id;
                  const isCurrentFolder = tracksToMove.every((track) => track.folderId === folder.id);
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setMoveDestinationFolderId(folder.id)}
                      className={`flex w-full items-center gap-2 border px-3 py-2 text-left transition ${
                        selected
                          ? 'border-violet-400/70 bg-violet-500/15 text-violet-100'
                          : 'border-white/10 bg-[#08090D] text-white/75 hover:border-white/25'
                      }`}
                    >
                      <FolderOpen className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{folder.name}</span>
                      {isCurrentFolder && (
                        <span className="shrink-0 font-mono text-[9px] text-white/35">CURRENT</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2 border border-white/10 bg-[#08090D] px-3 py-3 text-xs text-white/55">
                No folders yet. Create a folder in the folder bar first.
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTracksToMove([])}
                className="border border-white/15 px-3 py-2 text-xs font-semibold text-white/65 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  !moveDestinationFolderId ||
                  tracksToMove.every((track) => track.folderId === moveDestinationFolderId)
                }
                className="border border-violet-400/60 bg-violet-500/25 px-3 py-2 text-xs font-bold text-violet-100 hover:bg-violet-500/40 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Move {tracksToMove.length} file{tracksToMove.length === 1 ? '' : 's'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Floating Drop Bar when dragging tracks or files */}
      {isDraggingGlobal && (
        <div className="fixed inset-x-0 top-11 z-40 flex items-center justify-center gap-3 bg-black/85 px-4 py-2 backdrop-blur-sm">
          {(['bgm', 'dialogue'] as AudioChannel[]).map((ch) => {
            const isA = ch === 'bgm';
            const active = dragTarget === ch;
            return (
              <div
                key={ch}
                onDragOver={(e) => {
                  if (e.dataTransfer && isTrackOrFileDrag(e.dataTransfer)) {
                    e.preventDefault();
                    setDragTarget(ch);
                  }
                }}
                onDragLeave={() => setDragTarget(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingGlobal(false);
                  setDragTarget(null);
                  if (!e.dataTransfer) return;
                  const files = Array.from(e.dataTransfer.files).filter(isAudioFile);
                  if (files.length > 0) {
                    onDropFilesToDeck(ch, files);
                    return;
                  }
                  const tid = getDraggedTrackId(e.dataTransfer);
                  if (tid) handleDropTrackId(ch, tid);
                }}
                className={`flex max-w-sm flex-1 items-center justify-center border-2 py-2 font-mono text-xs font-bold tracking-widest transition ${
                  isA
                    ? active
                      ? 'border-cyan-300 bg-cyan-500/30 text-white'
                      : 'border-cyan-500/60 bg-cyan-500/10 text-cyan-200'
                    : active
                      ? 'border-amber-300 bg-amber-500/30 text-white'
                      : 'border-amber-500/60 bg-amber-500/10 text-amber-200'
                }`}
              >
                DROP → {isA ? 'DECK A' : 'DECK B'}
              </div>
            );
          })}
        </div>
      )}

      {/* TOP BAR */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0E1015] px-3">
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <div className="flex h-6 w-6 items-center justify-center border border-cyan-400/50 bg-[#06070A] text-cyan-400">
            <Disc3 className="h-3.5 w-3.5" />
          </div>
          <span className="font-display text-[14px] font-extrabold tracking-tight text-white">
            DJ MASTER
          </span>
        </div>

        <div className="relative flex min-w-0 max-w-sm flex-1 items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-white/40" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tracks..."
            aria-label="Search tracks"
            className="h-7 w-full border border-white/10 bg-[#06070A] pl-8 pr-3 font-mono text-[11px] text-white placeholder:text-white/35 focus:border-cyan-400/70 focus:outline-none"
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="hidden items-center gap-1.5 border border-white/10 bg-[#06070A] px-2 py-0.5 md:flex">
            <button
              type="button"
              onClick={() => onUpdateSettings({ masterMuted: !settings.masterMuted })}
              aria-label={settings.masterMuted ? 'Unmute master' : 'Mute master'}
              className={settings.masterMuted ? 'text-red-400' : 'text-white/70 hover:text-white'}
            >
              {settings.masterMuted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.01}
              value={settings.masterMuted ? 0 : settings.masterVolume}
              aria-label="Master output volume"
              onChange={(e) =>
                onUpdateSettings({ masterVolume: Number(e.target.value), masterMuted: false })
              }
              className="dj-vertical-fader"
              title="Master volume can boost up to 150%; limiter helps prevent clipping"
              style={{ height: '86px', width: '22px' }}
            />
            <span className="w-8 text-right font-mono text-[10px] tabular-nums text-white/70">
              {settings.masterMuted ? 'MUTE' : `${Math.round(settings.masterVolume * 100)}%`}
            </span>
          </div>

          {isRecording ? (
            <button
              type="button"
              onClick={onStopRecording}
              className="flex h-7 shrink-0 items-center gap-1.5 border border-red-500 bg-red-600/20 px-2 font-mono text-[10px] font-bold text-red-200 whitespace-nowrap"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              REC {fmtTime(recordingSeconds)}
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onStartRecording}
                title="Record live mix output"
                className="flex h-7 shrink-0 items-center gap-1.5 border border-white/12 bg-[#06070A] px-2 font-mono text-[10px] font-bold text-white/80 hover:border-red-500/50 hover:text-red-300 whitespace-nowrap"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                REC
              </button>
              {lastRecordingUrl && (
                <>
                  <a
                    href={lastRecordingUrl}
                    download={`dj-master-mix-${Date.now()}.webm`}
                    className="flex h-7 items-center gap-1 border border-emerald-500/40 bg-emerald-500/15 px-2 font-mono text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25 whitespace-nowrap"
                  >
                    <Download className="h-3 w-3" />
                    SAVE
                  </a>
                  <button
                    type="button"
                    onClick={onClearRecording}
                    aria-label="Discard recording"
                    className="flex h-7 w-6 items-center justify-center border border-white/10 bg-[#06070A] text-white/45 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onStopAll}
            className="flex h-7 shrink-0 items-center gap-1 border border-red-500/50 bg-red-600/85 px-2.5 font-mono text-[10px] font-bold tracking-wider text-white hover:bg-red-500 whitespace-nowrap"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            STOP
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Audio device settings"
              className={`flex h-7 w-7 items-center justify-center border transition ${
                settingsOpen
                  ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                  : 'border-white/12 bg-[#06070A] text-white/70 hover:text-white'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
            {settingsOpen && (
              <div className="fixed right-3 top-12 z-50 w-72 border border-white/15 bg-[#12141A] p-3.5 shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-mono text-[11px] font-bold tracking-wider text-white">
                    AUDIO SETTINGS
                  </span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="text-white/45 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 space-y-2.5 text-xs">
                  <label className="flex cursor-pointer items-center justify-between">
                    <span className="text-white/80">Auto-Duck Deck A on B</span>
                    <input
                      type="checkbox"
                      checked={settings.duckBgmOnDialogue}
                      onChange={(e) => onUpdateSettings({ duckBgmOnDialogue: e.target.checked })}
                      className="accent-cyan-400"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span className="text-white/80">Solo Mode (one deck)</span>
                    <input
                      type="checkbox"
                      checked={settings.soloMode}
                      onChange={(e) => onUpdateSettings({ soloMode: e.target.checked })}
                      className="accent-cyan-400"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span className="text-white/80">Loop Deck A by default</span>
                    <input
                      type="checkbox"
                      checked={settings.bgmLoop}
                      onChange={(e) => onUpdateSettings({ bgmLoop: e.target.checked })}
                      className="accent-cyan-400"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span className="text-white/80">Loop Deck B by default</span>
                    <input
                      type="checkbox"
                      checked={settings.dialogueLoop}
                      onChange={(e) => onUpdateSettings({ dialogueLoop: e.target.checked })}
                      className="accent-amber-400"
                    />
                  </label>
                  <div className="border-t border-white/10 pt-2.5">
                    <p className="text-[10px] leading-relaxed text-white/50">
                      Audio outputs are selected independently on Deck A and Deck B.
                    </p>
                    {storageEstimate && (
                      <p className="mt-1.5 font-mono text-[10px] tabular-nums text-white/45">
                        Offline DB: {fmtBytes(storageEstimate.usedBytes)} used
                      </p>
                    )}
                  </div>
                  <div className="border-t border-white/10 pt-2.5">
                    <PWAInstallButton />
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            className="hidden h-7 w-7 items-center justify-center border border-white/12 bg-[#06070A] text-white/70 hover:text-white sm:flex"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="flex h-7 w-7 items-center justify-center border border-white/12 bg-[#06070A] text-white/70 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Main workspace: use the full width for decks and track names */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Main Content: Deck/Mixer + Track Browser (user can flip Top or Bottom!) */}
          {browserDock === 'top' ? (
            <>
              {trackBrowserSection}
              {decksAndMixerSection}
            </>
          ) : (
            <>
              {decksAndMixerSection}
              {trackBrowserSection}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
