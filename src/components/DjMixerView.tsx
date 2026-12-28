import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  Flag,
  Globe,
  GripVertical,
  ListMusic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Search,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CATEGORIES, getSubcategoryLabel } from '../data/categories';
import {
  AudioChannel,
  ChannelPlaybackState,
  DeckEqSettings,
  SoundSettings,
  SoundTrack,
} from '../types/sound';
import { extractFilesFromDataTransfer, formatDuration } from '../utils/audioImporter';
import { DJ_FX_LIST, DjFxId } from '../utils/djFx';
import { getDraggedTrackId, isTrackOrFileDrag, setDraggedTrackId } from '../utils/dragDrop';
import { DjRotaryKnob } from './DjRotaryKnob';
import { ExternalUrlPanel } from './ExternalUrlPanel';
import { WaveformBar } from './WaveformBar';

interface DjMixerViewProps {
  tracks: SoundTrack[];
  settings: SoundSettings;
  bgmState: ChannelPlaybackState;
  dialogueState: ChannelPlaybackState;
  cuePoints: { bgm: number | null; dialogue: number | null };
  isBgmDucked: boolean;
  isAutoFading: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  lastRecordingUrl: string | null;
  getLevels: () => { bgm: number; dialogue: number; master: number };
  onUpdateSettings: (patch: Partial<SoundSettings>) => void;
  onUpdateDeckEq: (channel: AudioChannel, patch: Partial<DeckEqSettings>) => void;
  onResetDeckEq: (channel: AudioChannel) => void;
  onLoadTrack: (channel: AudioChannel, track: SoundTrack, autoPlay?: boolean) => void;
  onTogglePlayPause: (channel: AudioChannel) => void;
  onStopChannel: (channel: AudioChannel) => void;
  onStopAll: () => void;
  onSeek: (channel: AudioChannel, seconds: number) => void;
  onNudge: (channel: AudioChannel, deltaSeconds: number) => void;
  onSetCue: (channel: AudioChannel) => void;
  onJumpCue: (channel: AudioChannel) => void;
  onToggleChannelMute: (channel: AudioChannel) => void;
  onAutoCrossfade: (target: 'bgm' | 'dialogue' | 'center') => void;
  onPlayDjFx: (id: DjFxId) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onClearRecording: () => void;
  onExternalImported: (track: SoundTrack, blob: Blob, loadDeck?: AudioChannel) => Promise<void>;
  onDropFilesToDeck: (channel: AudioChannel, files: File[]) => void;
  onImportFiles: (files: File[]) => void;
}

const METER_SEGMENTS = 16;

export const DjMixerView: React.FC<DjMixerViewProps> = ({
  tracks,
  settings,
  bgmState,
  dialogueState,
  cuePoints,
  isBgmDucked,
  isAutoFading,
  isRecording,
  recordingSeconds,
  lastRecordingUrl,
  getLevels,
  onUpdateSettings,
  onUpdateDeckEq,
  onResetDeckEq,
  onLoadTrack,
  onTogglePlayPause,
  onStopChannel,
  onStopAll,
  onSeek,
  onNudge,
  onSetCue,
  onJumpCue,
  onToggleChannelMute,
  onAutoCrossfade,
  onPlayDjFx,
  onStartRecording,
  onStopRecording,
  onClearRecording,
  onExternalImported,
  onDropFilesToDeck,
  onImportFiles,
}) => {
  const [pickerDeck, setPickerDeck] = useState<AudioChannel | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCat, setPickerCat] = useState<'all' | 'mass_bgm' | 'situation_bgm' | 'counter_dialogue' | 'imported'>('all');
  const [crateQuery, setCrateQuery] = useState('');
  const [crateCat, setCrateCat] = useState<'all' | 'mass_bgm' | 'situation_bgm' | 'counter_dialogue'>('all');
  const [showExternalPanel, setShowExternalPanel] = useState(false);
  const [dragOverDeck, setDragOverDeck] = useState<AudioChannel | null>(null);
  const [crateDragOver, setCrateDragOver] = useState(false);
  const [isDraggingAny, setIsDraggingAny] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDragStart = (e: DragEvent) => {
      if (e.dataTransfer && isTrackOrFileDrag(e.dataTransfer)) {
        setIsDraggingAny(true);
      }
    };
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer && isTrackOrFileDrag(e.dataTransfer)) {
        setIsDraggingAny(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) {
        setIsDraggingAny(false);
        setDragOverDeck(null);
      }
    };
    const onDragEnd = () => {
      setIsDraggingAny(false);
      setDragOverDeck(null);
    };
    const onDrop = () => {
      setIsDraggingAny(false);
      setDragOverDeck(null);
    };

    window.addEventListener('dragstart', onDragStart);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragend', onDragEnd);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragend', onDragEnd);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // Real-time Web Audio VU levels (throttled smoothly via RAF)
  const [levels, setLevels] = useState({ bgm: 0, dialogue: 0, master: 0 });
  const dragStartRef = useRef<{ channel: AudioChannel; lastX: number } | null>(null);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const next = getLevels();
      setLevels((prev) => {
        if (
          Math.abs(prev.bgm - next.bgm) < 0.015 &&
          Math.abs(prev.dialogue - next.dialogue) < 0.015 &&
          Math.abs(prev.master - next.master) < 0.015
        ) {
          return prev;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getLevels]);

  const bgmTrack = tracks.find((t) => t.id === bgmState.trackId) ?? null;
  const dlgTrack = tracks.find((t) => t.id === dialogueState.trackId) ?? null;

  const filteredPickerTracks = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return tracks.filter((t) => {
      if (pickerCat === 'imported' && t.isSample) return false;
      if (pickerCat !== 'all' && pickerCat !== 'imported' && t.category !== pickerCat) return false;
      if (q) {
        return (
          t.name.toLowerCase().includes(q) ||
          t.subcategory.toLowerCase().includes(q) ||
          CATEGORIES[t.category].label.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tracks, pickerQuery, pickerCat]);

  const crateTracks = useMemo(() => {
    const q = crateQuery.trim().toLowerCase();
    return tracks.filter((t) => {
      if (crateCat !== 'all' && t.category !== crateCat) return false;
      if (q) {
        return (
          t.name.toLowerCase().includes(q) ||
          t.subcategory.toLowerCase().includes(q) ||
          CATEGORIES[t.category].label.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tracks, crateQuery, crateCat]);

  const renderVuMeter = (level: number, label: string, color: string) => {
    const lit = Math.round(level * METER_SEGMENTS);
    return (
      <div className="flex flex-col items-center gap-1">
        <div className="flex h-36 w-4 flex-col-reverse justify-between rounded border border-white/10 bg-[#06080B] p-0.5 shadow-inner">
          {Array.from({ length: METER_SEGMENTS }).map((_, i) => {
            const on = i < lit;
            const segColor =
              i >= METER_SEGMENTS - 2
                ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.85)]'
                : i >= METER_SEGMENTS - 5
                  ? 'bg-amber-400 shadow-[0_0_5px_rgba(251,191,36,0.75)]'
                  : color;
            return (
              <span
                key={i}
                className={`block h-1.5 w-full rounded-[1px] transition-opacity duration-75 ${
                  on ? `${segColor} opacity-100` : 'bg-white/[0.08] opacity-55'
                }`}
              />
            );
          })}
        </div>
        <span className="font-mono text-[9px] font-bold tracking-wider text-white/55">{label}</span>
      </div>
    );
  };

  const renderDeck = (channel: AudioChannel) => {
    const isA = channel === 'bgm';
    const state = isA ? bgmState : dialogueState;
    const track = isA ? bgmTrack : dlgTrack;
    const eq = isA ? settings.bgmEq : settings.dialogueEq;
    const rate = isA ? settings.bgmRate : settings.dialogueRate;
    const loop = isA ? settings.bgmLoop : settings.dialogueLoop;
    const cue = cuePoints[channel];

    const isPlaying = state.status === 'playing';
    const isPaused = state.status === 'paused';
    const dur = state.duration > 0 ? state.duration : track?.duration ?? 0;
    const remaining = Math.max(0, dur - state.currentTime);
    const progress = dur > 0 ? Math.min(1, state.currentTime / dur) : 0;
    const cueRatio = cue !== null && dur > 0 ? Math.min(1, cue / dur) : null;

    const accentHex = isA ? '#F59E0B' : '#22D3EE';
    const accentText = isA ? 'text-amber-300' : 'text-cyan-300';
    const accentSolid = isA ? 'bg-amber-500' : 'bg-cyan-400';
    const accentBorder = isA ? 'border-amber-400/40' : 'border-cyan-400/40';
    const deckLabel = isA ? 'DECK 1' : 'DECK 2';
    const deckTag = isA ? 'CH A' : 'CH B';

    const circumference = 2 * Math.PI * 56;
    const dashOffset = circumference * (1 - progress);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!track) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStartRef.current = { channel, lastX: e.clientX };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragStartRef.current || dragStartRef.current.channel !== channel) return;
      const dx = e.clientX - dragStartRef.current.lastX;
      if (Math.abs(dx) >= 2) {
        dragStartRef.current.lastX = e.clientX;
        onNudge(channel, dx * 0.045);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragStartRef.current?.channel === channel) {
        dragStartRef.current = null;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    };

    const isDragOver = dragOverDeck === channel;
    const dropHighlight = isA
      ? 'border-amber-400 ring-2 ring-amber-400/60'
      : 'border-cyan-400 ring-2 ring-cyan-400/60';

    return (
      <section
        onDragOver={(e) => {
          if (isTrackOrFileDrag(e.dataTransfer)) {
            e.preventDefault();
            setDragOverDeck(channel);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOverDeck((curr) => (curr === channel ? null : curr));
          }
        }}
        onDrop={async (e) => {
          e.preventDefault();
          setDragOverDeck(null);
          setIsDraggingAny(false);
          const trackId = getDraggedTrackId(e.dataTransfer);
          if (trackId) {
            const dragged = tracks.find((t) => t.id === trackId);
            if (dragged) onLoadTrack(
              channel,
              dragged,
              channel === 'bgm' ? settings.autoPlayBgmOnLoad : settings.autoPlayDialogueOnLoad
            );
            return;
          }
          const files = await extractFilesFromDataTransfer(e.dataTransfer);
          if (files.length > 0) {
            onDropFilesToDeck(channel, files);
          }
        }}
        className={`dj-chassis relative flex min-w-0 flex-col gap-3.5 rounded-2xl border p-4 transition ${
          isDragOver
            ? dropHighlight
            : isPlaying
              ? accentBorder
              : 'border-white/12'
        }`}
      >
        {isDragOver && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-[#07090D]/85 backdrop-blur-[2px]">
            <p className={`font-display text-lg font-extrabold tracking-wide ${accentText}`}>
              DROP TO {deckLabel}
            </p>
          </div>
        )}

        {/* Top Deck Plate + Load Button */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                isPlaying ? `${accentSolid} shadow-[0_0_8px_currentColor]` : 'bg-white/20'
              }`}
              style={{ color: accentHex }}
            />
            <span className={`font-mono text-[11px] font-bold tracking-[0.14em] ${accentText}`}>
              {deckLabel}
            </span>
            <span className="font-mono text-[10px] text-white/35">· {deckTag}</span>
            {isA && isBgmDucked && (
              <span className="font-mono text-[10px] font-bold text-cyan-300">DUCK</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setPickerDeck(channel);
              setPickerQuery('');
            }}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-white/15 bg-black/40 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white/90 transition hover:border-white/35 hover:bg-white/10"
          >
            <ListMusic className="h-3 w-3" />
            Load
          </button>
        </div>

        {/* Recessed OLED Track Display */}
        <div className="dj-lcd space-y-2 rounded-xl border border-white/10 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="truncate font-display text-base font-bold text-white">
              {track ? track.name : '— NO TRACK LOADED —'}
            </h2>
            <span className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${accentText}`}>
              {rate.toFixed(2)}x
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
            <span className="text-white/55">
              {track ? getSubcategoryLabel(track.subcategory) : 'Drag from crate or drop MP3/WAV'}
            </span>
            <div className="flex items-center gap-3">
              <span className="text-white">{formatDuration(state.currentTime)}</span>
              <span className={accentText}>-{formatDuration(remaining)}</span>
            </div>
          </div>

          {/* LCD Waveform Display */}
          <div className="relative pt-1">
            <WaveformBar
              waveform={track?.waveform ?? []}
              progress={progress}
              barClassName={accentSolid}
              inactiveClassName="bg-white/15"
              heightClassName="h-11"
              interactive={Boolean(track && dur > 0)}
              onSeek={(ratio) => {
                if (track && dur > 0) onSeek(channel, ratio * dur);
              }}
            />
            {cueRatio !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_#ffffff]"
                style={{ left: `${cueRatio * 100}%` }}
              />
            )}
          </div>
        </div>

        {/* CDJ Jog Wheel + Tempo Pitch Fader */}
        <div className="flex items-center justify-between gap-3 px-1">
          {/* Glowing Platter Jog Wheel */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            title="Drag left/right to scratch or nudge"
            className={`relative flex h-32 w-32 shrink-0 select-none items-center justify-center rounded-full border-2 border-white/15 bg-[#07090D] shadow-[0_8px_28px_rgba(0,0,0,0.85),inset_0_0_18px_rgba(0,0,0,0.9)] ${
              track ? 'cursor-ew-resize' : 'opacity-65'
            }`}
          >
            {/* Outer LED Strobe Progress Ring */}
            <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 128 128">
              <circle
                cx="64"
                cy="64"
                r="56"
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="4"
              />
              <circle
                cx="64"
                cy="64"
                r="56"
                fill="none"
                stroke={accentHex}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{
                  filter: isPlaying ? `drop-shadow(0 0 6px ${accentHex})` : 'none',
                }}
              />
              {/* Strobe notches */}
              {Array.from({ length: 24 }).map((_, i) => {
                const a = (i / 24) * 2 * Math.PI;
                return (
                  <circle
                    key={i}
                    cx={64 + Math.cos(a) * 61}
                    cy={64 + Math.sin(a) * 61}
                    r="1"
                    fill={i % 2 === 0 ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.12)'}
                  />
                );
              })}
            </svg>

            {/* Rotating Machined Platter */}
            <div
              className={`flex h-[98px] w-[98px] items-center justify-center rounded-full border border-white/15 bg-[radial-gradient(circle_at_center,_#1E2433_0%,_#080A0F_38%,_#151924_41%,_#07090E_56%,_#171C28_59%,_#080A0F_100%)] shadow-inner ${
                isPlaying ? 'vinyl-spin' : ''
              }`}
            >
              <div className="relative flex h-full w-full items-center justify-center">
                <span
                  className={`absolute top-1.5 h-3 w-1 rounded-full ${accentSolid}`}
                  style={{ boxShadow: `0 0 6px ${accentHex}` }}
                />
                <button
                  type="button"
                  disabled={!track}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onTogglePlayPause(channel)}
                  aria-label={isPlaying ? `Pause ${deckLabel}` : `Play ${deckLabel}`}
                  className={`flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#07090D] shadow-lg transition hover:scale-105 disabled:opacity-40 ${accentSolid} text-[#0B0D12]`}
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right side: Hardware Transport + Tempo Pitch Slider */}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {/* CDJ Transport Cue/Play Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!track}
                onClick={() => onJumpCue(channel)}
                className={`flex flex-col items-center justify-center rounded-xl border py-2 font-mono text-xs font-extrabold transition disabled:opacity-35 ${
                  cue !== null
                    ? `${accentBorder} bg-white/[0.08] ${accentText}`
                    : 'border-white/15 bg-black/35 text-white/75 hover:bg-white/10'
                }`}
              >
                <span>CUE</span>
                <span className="text-[9px] font-medium opacity-70">
                  {cue !== null ? formatDuration(cue) : 'HOLD'}
                </span>
              </button>

              <button
                type="button"
                disabled={!track}
                onClick={() => onTogglePlayPause(channel)}
                className={`flex flex-col items-center justify-center rounded-xl border py-2 font-mono text-xs font-extrabold transition disabled:opacity-35 ${
                  isPlaying
                    ? 'border-emerald-400 bg-emerald-500 text-[#07090D] shadow-[0_0_16px_rgba(16,185,129,0.5)]'
                    : isPaused
                      ? `${accentBorder} ${accentSolid} text-[#07090D]`
                      : 'border-white/15 bg-black/35 text-white hover:bg-white/10'
                }`}
              >
                <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
                <span className="text-[9px] font-medium opacity-75">
                  {isPlaying ? 'ON AIR' : 'READY'}
                </span>
              </button>
            </div>

            {/* Utility Controls */}
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                disabled={!track}
                onClick={() => onSetCue(channel)}
                className="flex flex-1 items-center justify-center gap-1 rounded-md border border-white/12 bg-black/35 py-1.5 font-mono text-[10px] font-bold text-white/75 hover:bg-white/10 disabled:opacity-30"
                title="Set Cue point"
              >
                <Flag className="h-3 w-3" />
                SET
              </button>
              <button
                type="button"
                disabled={state.status === 'idle'}
                onClick={() => onStopChannel(channel)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/12 bg-black/35 text-white/75 hover:bg-white/10 disabled:opacity-30"
                aria-label={`Stop ${deckLabel}`}
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
              <button
                type="button"
                disabled={!track}
                onClick={() => onNudge(channel, -5)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/12 bg-black/35 text-white/75 hover:bg-white/10 disabled:opacity-30"
                title="Back 5s"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!track}
                onClick={() => onNudge(channel, 5)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/12 bg-black/35 text-white/75 hover:bg-white/10 disabled:opacity-30"
                title="Forward 5s"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={loop}
                onClick={() =>
                  onUpdateSettings(isA ? { bgmLoop: !loop } : { dialogueLoop: !loop })
                }
                title="Toggle Loop"
                className={`flex h-7 w-7 items-center justify-center rounded-md border transition ${
                  loop
                    ? `${accentBorder} bg-white/12 ${accentText}`
                    : 'border-white/12 bg-black/35 text-white/55 hover:text-white'
                }`}
              >
                <Repeat className="h-3 w-3" />
              </button>
            </div>

            {/* Tempo / Pitch Control */}
            <div className="space-y-1 rounded-lg border border-white/8 bg-black/30 px-2.5 py-2">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="font-bold uppercase tracking-wider text-white/50">Tempo</span>
                <button
                  type="button"
                  onClick={() => onUpdateSettings(isA ? { bgmRate: 1 } : { dialogueRate: 1 })}
                  className="font-bold tabular-nums text-white/85 hover:text-white"
                  title="Click to reset tempo to 1.00x"
                >
                  {rate > 1 ? '+' : ''}
                  {Math.round((rate - 1) * 100)}%
                </button>
              </div>
              <input
                type="range"
                aria-label={`${deckLabel} tempo`}
                min={0.5}
                max={1.75}
                step={0.05}
                value={rate}
                onChange={(e) =>
                  onUpdateSettings(
                    isA ? { bgmRate: Number(e.target.value) } : { dialogueRate: Number(e.target.value) }
                  )
                }
                className="console-slider w-full"
              />
            </div>
          </div>
        </div>

        {/* Rotary 3-Band EQ + Color Filter Strip */}
        <div className="rounded-xl border border-white/8 bg-black/35 px-3 py-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
              EQ / Color Filter
            </span>
            <button
              type="button"
              onClick={() => onResetDeckEq(channel)}
              className="flex items-center gap-1 font-mono text-[10px] text-white/45 hover:text-white"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              FLAT
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {(['high', 'mid', 'low'] as const).map((band) => {
              const val = eq[band];
              const isKilled = val <= -11.5;
              return (
                <DjRotaryKnob
                  key={band}
                  label={band}
                  value={val}
                  min={-12}
                  max={12}
                  step={1}
                  killed={isKilled}
                  accentColor={accentHex}
                  displayValue={`${val > 0 ? '+' : ''}${val}dB`}
                  onChange={(v) => onUpdateDeckEq(channel, { [band]: v })}
                  onReset={() => onUpdateDeckEq(channel, { [band]: 0 })}
                  onLabelClick={() => onUpdateDeckEq(channel, { [band]: isKilled ? 0 : -12 })}
                  title={`Drag up/down for ${band.toUpperCase()} EQ · Click label to Kill`}
                />
              );
            })}

            <DjRotaryKnob
              label="Filter"
              value={eq.filter}
              min={-1}
              max={1}
              step={0.05}
              accentColor={Math.abs(eq.filter) > 0.05 ? '#34D399' : '#94A3B8'}
              displayValue={
                Math.abs(eq.filter) < 0.05
                  ? 'OFF'
                  : eq.filter < 0
                    ? `LPF ${Math.round(Math.abs(eq.filter) * 100)}`
                    : `HPF ${Math.round(eq.filter * 100)}`
              }
              onChange={(v) => onUpdateDeckEq(channel, { filter: v })}
              onReset={() => onUpdateDeckEq(channel, { filter: 0 })}
              title="Sweep left for Low-Pass, right for High-Pass · Double-click to reset"
            />
          </div>
        </div>
      </section>
    );
  };

  const handleFloatingDrop = async (channel: AudioChannel, e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverDeck(null);
    setIsDraggingAny(false);
    const trackId = getDraggedTrackId(e.dataTransfer);
    if (trackId) {
      const dragged = tracks.find((t) => t.id === trackId);
      if (dragged) onLoadTrack(
        channel,
        dragged,
        channel === 'bgm' ? settings.autoPlayBgmOnLoad : settings.autoPlayDialogueOnLoad
      );
      return;
    }
    const files = await extractFilesFromDataTransfer(e.dataTransfer);
    if (files.length > 0) {
      onDropFilesToDeck(channel, files);
    }
  };

  return (
    <div className="space-y-5">
      {/* Zero-scroll Floating Deck Drop Bar — appears immediately while dragging */}
      {isDraggingAny && (
        <div className="fixed top-3 left-3 right-3 z-50 grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-[#090B0F]/95 p-3 shadow-2xl backdrop-blur-md lg:left-[17rem] lg:right-6">
          {(['bgm', 'dialogue'] as const).map((channel) => {
            const isA = channel === 'bgm';
            const active = dragOverDeck === channel;
            const current = isA ? bgmTrack : dlgTrack;
            return (
              <div
                key={channel}
                onDragOver={(e) => {
                  if (isTrackOrFileDrag(e.dataTransfer)) {
                    e.preventDefault();
                    setDragOverDeck(channel);
                  }
                }}
                onDragLeave={() => setDragOverDeck((curr) => (curr === channel ? null : curr))}
                onDrop={(e) => handleFloatingDrop(channel, e)}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-4 text-center transition ${
                  isA
                    ? active
                      ? 'scale-[1.01] border-amber-400 bg-amber-500/25 text-amber-100'
                      : 'border-amber-400/55 bg-amber-500/10 text-amber-200'
                    : active
                      ? 'scale-[1.01] border-cyan-400 bg-cyan-400/25 text-cyan-100'
                      : 'border-cyan-400/55 bg-cyan-400/10 text-cyan-200'
                }`}
              >
                <span className="font-display text-sm font-extrabold tracking-wide sm:text-base">
                  DROP → {isA ? 'DECK 1 (CH A)' : 'DECK 2 (CH B)'}
                </span>
                <span className="mt-0.5 max-w-full truncate text-[11px] text-white/65">
                  {current ? `Replace: ${current.name}` : 'Empty deck'}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Top DJ Master Strip Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            DJ Master Console
          </h1>
          <p className="mt-0.5 text-xs text-white/55">
            Drag knobs up/down for EQ &amp; Filter · Double-click to reset · Drag tracks or MP3/WAV straight onto decks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowExternalPanel((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
              showExternalPanel
                ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-200'
                : 'border-white/12 bg-[#13161F] text-white hover:border-white/25'
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-cyan-300" />
            Extract Link
          </button>

          {!isRecording ? (
            <button
              type="button"
              onClick={onStartRecording}
              className="flex items-center gap-1.5 rounded-lg border border-red-400/35 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-200 transition hover:bg-red-500/25 whitespace-nowrap"
            >
              <Circle className="h-2.5 w-2.5 fill-red-400 text-red-400" />
              Rec Mix
            </button>
          ) : (
            <button
              type="button"
              onClick={onStopRecording}
              className="flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-2 text-xs font-bold text-white transition hover:bg-red-400 whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop · {formatDuration(recordingSeconds)}
            </button>
          )}

          {lastRecordingUrl && !isRecording && (
            <div className="flex items-center gap-1">
              <a
                href={lastRecordingUrl}
                download={`tamil-fun-dj-mix-${Date.now()}.webm`}
                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-[#0B0D12] hover:bg-amber-400 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Save
              </a>
              <button
                type="button"
                onClick={onClearRecording}
                aria-label="Dismiss recording"
                className="rounded-lg p-1.5 text-white/45 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* External Audio Link Batch Extractor Drawer */}
      {showExternalPanel && (
        <ExternalUrlPanel
          compact
          onImported={onExternalImported}
          onClose={() => setShowExternalPanel(false)}
          defaultDeck="bgm"
        />
      )}

      {/* Main Authentic DJ Master Unit: DECK 1 | CENTER DJM MIXER | DECK 2 */}
      <div className="rounded-2xl border border-white/12 bg-[#07090D] p-2.5 shadow-[0_24px_60px_rgba(0,0,0,0.65)] sm:p-3">
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_256px_1fr]">
          {renderDeck('bgm')}

          {/* Center DJM-Style Hardware Mixer Bridge */}
          <aside className="dj-chassis flex flex-col justify-between gap-4 rounded-2xl border border-white/12 p-4">
            {/* VU Meter Bridge + Vertical Channel Faders */}
            <div>
              <p className="mb-2.5 text-center font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-white/45">
                Mixer Master
              </p>

              <div className="flex items-end justify-center gap-3">
                {/* CH A Vertical Fader */}
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleChannelMute('bgm')}
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                      bgmState.muted ? 'bg-red-500/25 text-red-300' : 'bg-white/8 text-amber-300'
                    }`}
                  >
                    {bgmState.muted ? 'MUTE' : 'A'}
                  </button>
                  <input
                    type="range"
                    aria-label="Channel A fader"
                    min={0}
                    max={1}
                    step={0.02}
                    value={bgmState.muted ? 0 : settings.bgmVolume}
                    onChange={(e) => onUpdateSettings({ bgmVolume: Number(e.target.value) })}
                    className="dj-vertical-fader"
                  />
                  <span className="font-mono text-[9px] tabular-nums text-white/45">
                    {Math.round((bgmState.muted ? 0 : settings.bgmVolume) * 100)}
                  </span>
                </div>

                {/* Live LED VU Meters */}
                <div className="flex items-end gap-1.5 pb-1">
                  {renderVuMeter(levels.bgm, 'A', 'bg-amber-400 shadow-[0_0_5px_rgba(245,158,11,0.75)]')}
                  {renderVuMeter(levels.master, 'MST', 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.75)]')}
                  {renderVuMeter(levels.dialogue, 'B', 'bg-cyan-400 shadow-[0_0_5px_rgba(34,211,238,0.75)]')}
                </div>

                {/* CH B Vertical Fader */}
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleChannelMute('dialogue')}
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                      dialogueState.muted ? 'bg-red-500/25 text-red-300' : 'bg-white/8 text-cyan-300'
                    }`}
                  >
                    {dialogueState.muted ? 'MUTE' : 'B'}
                  </button>
                  <input
                    type="range"
                    aria-label="Channel B fader"
                    min={0}
                    max={1}
                    step={0.02}
                    value={dialogueState.muted ? 0 : settings.dialogueVolume}
                    onChange={(e) => onUpdateSettings({ dialogueVolume: Number(e.target.value) })}
                    className="dj-vertical-fader"
                  />
                  <span className="font-mono text-[9px] tabular-nums text-white/45">
                    {Math.round((dialogueState.muted ? 0 : settings.dialogueVolume) * 100)}
                  </span>
                </div>
              </div>
            </div>

            {/* Metallic Crossfader Section */}
            <div className="space-y-2.5 border-y border-white/10 py-3">
              <div className="flex items-center justify-between font-mono text-[10px] font-bold">
                <span className={settings.crossfader < -0.15 ? 'text-amber-300' : 'text-white/45'}>A</span>
                <span className="uppercase tracking-[0.14em] text-white/40">Crossfader</span>
                <span className={settings.crossfader > 0.15 ? 'text-cyan-300' : 'text-white/45'}>B</span>
              </div>

              <input
                type="range"
                aria-label="DJ Booth Crossfader"
                min={-1}
                max={1}
                step={0.02}
                value={settings.crossfader}
                onChange={(e) => onUpdateSettings({ crossfader: Number(e.target.value) })}
                className="crossfader-slider dj-crossfader-pro w-full"
              />

              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ crossfader: -1 })}
                  className="rounded border border-white/10 bg-black/40 py-1 font-mono text-[10px] font-bold text-amber-300 hover:bg-amber-500/20"
                >
                  CUT A
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ crossfader: 0 })}
                  className="rounded border border-white/10 bg-black/40 py-1 font-mono text-[10px] font-bold text-white/80 hover:bg-white/15"
                >
                  50/50
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ crossfader: 1 })}
                  className="rounded border border-white/10 bg-black/40 py-1 font-mono text-[10px] font-bold text-cyan-300 hover:bg-cyan-500/20"
                >
                  CUT B
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onAutoCrossfade('bgm')}
                  disabled={isAutoFading}
                  className="rounded border border-amber-400/30 bg-amber-500/12 py-1 font-mono text-[10px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-45"
                >
                  FADE A
                </button>
                <button
                  type="button"
                  onClick={() => onAutoCrossfade('dialogue')}
                  disabled={isAutoFading}
                  className="rounded border border-cyan-400/30 bg-cyan-500/12 py-1 font-mono text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-45"
                >
                  FADE B
                </button>
              </div>
            </div>

            {/* Master Level + Duck/Stop */}
            <div className="space-y-2">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ masterMuted: !settings.masterMuted })}
                  className="flex items-center gap-1.5 font-bold text-white/80 hover:text-white"
                >
                  {settings.masterMuted || settings.masterVolume === 0 ? (
                    <VolumeX className="h-3.5 w-3.5 text-red-400" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  MASTER
                </button>
                <span className="font-bold tabular-nums text-white">
                  {settings.masterMuted ? '0%' : `${Math.round(settings.masterVolume * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                aria-label="Master Volume"
                min={0}
                max={1.5}
                step={0.02}
                value={settings.masterMuted ? 0 : settings.masterVolume}
                onChange={(e) =>
                  onUpdateSettings({ masterVolume: Number(e.target.value), masterMuted: false })
                }
                className="console-slider w-full"
              />
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ duckBgmOnDialogue: !settings.duckBgmOnDialogue })}
                  aria-pressed={settings.duckBgmOnDialogue}
                  className={`rounded border py-1.5 font-mono text-[10px] font-bold transition ${
                    settings.duckBgmOnDialogue
                      ? 'border-cyan-400/50 bg-cyan-400/20 text-cyan-200'
                      : 'border-white/10 bg-black/35 text-white/50 hover:text-white'
                  }`}
                >
                  AUTO-DUCK
                </button>
                <button
                  type="button"
                  onClick={onStopAll}
                  className="rounded border border-red-400/35 bg-red-500/18 py-1.5 font-mono text-[10px] font-bold text-red-200 hover:bg-red-500 hover:text-white"
                >
                  STOP ALL
                </button>
              </div>
            </div>
          </aside>

          {renderDeck('dialogue')}
        </div>

        {/* Performance FX Pad Strip built right into the bottom of the DJ chassis */}
        <div className="mt-3 rounded-xl border border-white/10 bg-[#0D1017] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">
              Performance Pads · Live FX (Master + Recorder)
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {DJ_FX_LIST.map((fx) => (
              <button
                key={fx.id}
                type="button"
                onClick={() => onPlayDjFx(fx.id)}
                className={`pad-press rounded-lg border px-2.5 py-2.5 text-center font-mono text-xs font-extrabold uppercase tracking-wide shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition whitespace-nowrap ${fx.accentClass}`}
              >
                {fx.labelTa}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Draggable Track Crate — drag tracks right onto Deck 1 or Deck 2 */}
      <section
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setCrateDragOver(true);
          }
        }}
        onDragLeave={() => setCrateDragOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setCrateDragOver(false);
          const files = await extractFilesFromDataTransfer(e.dataTransfer);
          if (files.length > 0) onImportFiles(files);
        }}
        className={`rounded-2xl border p-4 transition sm:p-5 ${
          crateDragOver ? 'border-amber-400 bg-amber-500/8' : 'border-white/10 bg-[#13161F]'
        }`}
      >
        <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Track Crate (Drag onto Deck 1 or Deck 2)
            </h2>
            <p className="text-xs text-white/50">
              Grab any track — the quick Deck 1 / Deck 2 drop bar appears automatically at the top
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*,.aif,.aiff,.aifc,.ape,.wv,.wma,.ac3,.dts,.amr,.awb,.caf,.au,.snd,.mid,.midi,.mka,.mkv,.mp2,.mpga,.ra,.ram,.voc,.3gp,.3g2,.mov,.avi,.wmv,.m4v,.mpeg,.mpg,.flv"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length > 0) onImportFiles(files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Add Files
            </button>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
              <input
                type="text"
                value={crateQuery}
                onChange={(e) => setCrateQuery(e.target.value)}
                placeholder="Filter crate..."
                className="w-40 rounded-lg border border-white/12 bg-[#0B0D12] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-white/35 focus:border-amber-400 focus:outline-none sm:w-48"
              />
            </div>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['mass_bgm', 'Mass BGM'],
              ['situation_bgm', 'Events & Games'],
              ['counter_dialogue', 'Dialogues'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCrateCat(id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                crateCat === id
                  ? 'bg-white text-[#0B0D12] font-semibold'
                  : 'bg-white/6 text-white/65 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {crateTracks.length > 0 ? (
          <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {crateTracks.map((track) => (
              <div
                key={track.id}
                draggable
                onDragStart={(e) => {
                  setDraggedTrackId(e.dataTransfer, track.id);
                  setIsDraggingAny(true);
                }}
                onDragEnd={() => {
                  setIsDraggingAny(false);
                  setDragOverDeck(null);
                }}
                className="group flex cursor-grab items-center justify-between gap-2.5 rounded-xl border border-white/8 bg-[#0B0D12] px-3 py-2.5 transition hover:border-white/25 hover:bg-[#161A25] active:cursor-grabbing"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <GripVertical className="h-4 w-4 shrink-0 text-white/25 group-hover:text-white/60" />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-white">{track.name}</p>
                    <p className="truncate text-[11px] text-white/45">
                      {getSubcategoryLabel(track.subcategory)} ·{' '}
                      <span className="font-mono tabular-nums">{formatDuration(track.duration)}</span>
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onLoadTrack('bgm', track, settings.autoPlayBgmOnLoad)}
                    className="rounded-md border border-amber-400/30 bg-amber-500/12 px-2 py-1 font-mono text-[10px] font-bold text-amber-300 hover:bg-amber-500 hover:text-[#0B0D12]"
                  >
                    A
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadTrack('dialogue', track, settings.autoPlayDialogueOnLoad)}
                    className="rounded-md border border-cyan-400/30 bg-cyan-400/12 px-2 py-1 font-mono text-[10px] font-bold text-cyan-300 hover:bg-cyan-400 hover:text-[#0B0D12]"
                  >
                    B
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#0B0D12]/60 px-6 py-10 text-center">
            <Upload className="h-6 w-6 text-amber-400" />
            <p className="mt-2.5 text-sm font-semibold text-white">
              Your DJ crate is empty — drag &amp; drop MP3 / WAV files here
            </p>
          </div>
        )}
      </section>

      {/* Track Picker Modal */}
      {pickerDeck && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPickerDeck(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-2xl flex-col rounded-xl border border-white/12 bg-[#13161F] text-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/8 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Load Track to {pickerDeck === 'bgm' ? 'Deck 1 (CH A)' : 'Deck 2 (CH B)'}
                </h2>
                <p className="text-xs text-white/50">
                  Pick any BGM, crowd applause, award fanfare, game cue, or custom audio
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerDeck(null)}
                aria-label="Close track picker"
                className="rounded-lg p-1.5 text-white/55 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col gap-3 border-b border-white/8 px-5 py-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  type="text"
                  autoFocus
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search tracks..."
                  className="w-full rounded-lg border border-white/12 bg-[#0B0D12] py-2 pl-9 pr-3 text-sm text-white placeholder:text-white/35 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['mass_bgm', 'Mass'],
                    ['situation_bgm', 'Events'],
                    ['counter_dialogue', 'Dialogue'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPickerCat(id)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                      pickerCat === id
                        ? 'bg-white text-[#0B0D12] font-semibold'
                        : 'bg-white/6 text-white/65 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 divide-y divide-white/6 overflow-y-auto px-2 py-2">
              {filteredPickerTracks.length === 0 ? (
                <p className="py-10 text-center text-sm text-white/50">No matching tracks found.</p>
              ) : (
                filteredPickerTracks.map((track) => (
                  <div
                    key={track.id}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 transition hover:bg-white/[0.05]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{track.name}</p>
                      <p className="text-xs text-white/45">
                        {getSubcategoryLabel(track.subcategory)} ·{' '}
                        <span className="font-mono tabular-nums">{formatDuration(track.duration)}</span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadTrack(
                            pickerDeck,
                            track,
                            pickerDeck === 'bgm' ? settings.autoPlayBgmOnLoad : settings.autoPlayDialogueOnLoad
                          );
                          setPickerDeck(null);
                        }}
                        className="rounded-lg border border-white/12 bg-white/6 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onLoadTrack(pickerDeck, track, true);
                          setPickerDeck(null);
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold text-[#0B0D12] ${
                          pickerDeck === 'bgm'
                            ? 'bg-amber-500 hover:bg-amber-400'
                            : 'bg-cyan-400 hover:bg-cyan-300'
                        }`}
                      >
                        Play
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
