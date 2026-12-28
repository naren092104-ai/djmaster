import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Repeat,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AudioChannel, ChannelPlaybackState, SoundSettings, SoundTrack } from '../types/sound';
import { extractFilesFromDataTransfer, formatDuration } from '../utils/audioImporter';
import { DJ_FX_LIST, DjFxId } from '../utils/djFx';
import { getDraggedTrackId, isTrackOrFileDrag } from '../utils/dragDrop';
import { WaveformBar } from './WaveformBar';

interface SoundConsoleProps {
  tracks: SoundTrack[];
  settings: SoundSettings;
  bgmState: ChannelPlaybackState;
  dialogueState: ChannelPlaybackState;
  isBgmDucked: boolean;
  onUpdateSettings: (patch: Partial<SoundSettings>) => void;
  onTogglePlayPause: (channel: AudioChannel) => void;
  onStopChannel: (channel: AudioChannel) => void;
  onStopAll: () => void;
  onSeek: (channel: AudioChannel, seconds: number) => void;
  onToggleChannelMute: (channel: AudioChannel) => void;
  onPlayDjFx: (id: DjFxId) => void;
  onDropTrackToDeck: (channel: AudioChannel, trackId: string) => void;
  onDropFilesToDeck: (channel: AudioChannel, files: File[]) => void;
}

const SPEED_STEPS = [0.75, 1, 1.25, 1.5];

export const SoundConsole: React.FC<SoundConsoleProps> = ({
  tracks,
  settings,
  bgmState,
  dialogueState,
  isBgmDucked,
  onUpdateSettings,
  onTogglePlayPause,
  onStopChannel,
  onStopAll,
  onSeek,
  onToggleChannelMute,
  onPlayDjFx,
  onDropTrackToDeck,
  onDropFilesToDeck,
}) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [showFxRack, setShowFxRack] = useState(false);
  const [dragOverDeck, setDragOverDeck] = useState<AudioChannel | null>(null);

  const bgmTrack = tracks.find((t) => t.id === bgmState.trackId) ?? null;
  const dlgTrack = tracks.find((t) => t.id === dialogueState.trackId) ?? null;
  const anythingActive =
    bgmState.status !== 'idle' || dialogueState.status !== 'idle';

  const renderVinyl = (playing: boolean, accentRing: string) => (
    <div
      aria-hidden="true"
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-white/15 bg-[#090B0F] shadow-inner ${
        playing ? 'vinyl-spin' : ''
      }`}
    >
      <div className="absolute inset-1 rounded-full border border-white/10" />
      <div className={`h-3 w-3 rounded-full ${accentRing}`} />
      <div className="absolute h-1 w-1 rounded-full bg-[#090B0F]" />
    </div>
  );

  const renderDeck = (
    channel: AudioChannel,
    state: ChannelPlaybackState,
    track: SoundTrack | null,
    accentBar: string,
    accentDot: string,
    label: string,
    volume: number,
    rate: number,
    onVolumeChange: (v: number) => void,
    onRateChange: (r: number) => void
  ) => {
    const isPlaying = state.status === 'playing';
    const isPaused = state.status === 'paused';
    const dur = state.duration > 0 ? state.duration : track?.duration ?? 0;
    const progress = dur > 0 ? Math.min(1, state.currentTime / dur) : 0;

    const isDragOver = dragOverDeck === channel;
    const dropRing =
      channel === 'bgm'
        ? 'border-amber-400 bg-amber-500/12'
        : 'border-cyan-400 bg-cyan-400/12';

    return (
      <div
        onDragOver={(e) => {
          if (isTrackOrFileDrag(e.dataTransfer)) {
            e.preventDefault();
            setDragOverDeck(channel);
          }
        }}
        onDragLeave={() => {
          setDragOverDeck((curr) => (curr === channel ? null : curr));
        }}
        onDrop={async (e) => {
          e.preventDefault();
          setDragOverDeck(null);
          const trackId = getDraggedTrackId(e.dataTransfer);
          if (trackId) {
            onDropTrackToDeck(channel, trackId);
            return;
          }
          const files = await extractFilesFromDataTransfer(e.dataTransfer);
          if (files.length > 0) {
            onDropFilesToDeck(channel, files);
          }
        }}
        className={`flex min-w-0 flex-1 flex-col gap-2 rounded-xl border p-2 transition ${
          isDragOver ? dropRing : 'border-transparent'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-[11px] font-bold text-white/60">
              {label}
            </span>
            {channel === 'bgm' && isBgmDucked && (
              <span className="shrink-0 text-[11px] font-medium text-cyan-300">
                · Ducked
              </span>
            )}
            <span className="truncate text-[13px] font-medium text-white">
              {track ? track.name : 'Empty deck'}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Quick Speed Cycle Button */}
            <button
              type="button"
              onClick={() => {
                const idx = SPEED_STEPS.findIndex((s) => Math.abs(s - rate) < 0.05);
                const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
                onRateChange(next);
              }}
              title="Change speed / pitch"
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition ${
                Math.abs(rate - 1) > 0.02
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                  : 'border-white/12 bg-white/5 text-white/60 hover:text-white'
              }`}
            >
              {rate.toFixed(2).replace(/\.00$/, '')}x
            </button>

            <span className="font-mono text-[11px] tabular-nums text-white/60">
              {formatDuration(state.currentTime)} / {formatDuration(dur)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Spinning Vinyl Turntable */}
          <div className="hidden sm:block">{renderVinyl(isPlaying, accentDot)}</div>

          {/* Transport */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!track}
              onClick={() => onTogglePlayPause(channel)}
              aria-label={isPlaying ? `Pause ${label}` : `Play ${label}`}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition disabled:opacity-35 ${
                isPlaying
                  ? 'bg-white text-[#0B0D12]'
                  : isPaused
                    ? 'bg-amber-500 text-[#0B0D12]'
                    : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
              )}
            </button>
            <button
              type="button"
              disabled={state.status === 'idle'}
              onClick={() => onStopChannel(channel)}
              aria-label={`Stop ${label}`}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/8 text-white/80 transition hover:bg-white/16 hover:text-white disabled:opacity-30"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>
            {channel === 'bgm' && (
              <button
                type="button"
                aria-label="Toggle BGM loop"
                aria-pressed={settings.bgmLoop}
                onClick={() => onUpdateSettings({ bgmLoop: !settings.bgmLoop })}
                title="Loop BGM"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  settings.bgmLoop
                    ? 'border border-amber-400/40 bg-amber-500/20 text-amber-300'
                    : 'bg-white/8 text-white/55 hover:text-white'
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Seekable Waveform */}
          <div className="min-w-[68px] flex-1">
            <WaveformBar
              waveform={track?.waveform ?? []}
              progress={progress}
              barClassName={accentBar}
              inactiveClassName="bg-white/16"
              heightClassName="h-7"
              interactive={Boolean(track && dur > 0)}
              onSeek={(ratio) => {
                if (track && dur > 0) onSeek(channel, ratio * dur);
              }}
            />
          </div>

          {/* Channel Volume */}
          <div className="hidden w-20 shrink-0 items-center gap-1.5 2xl:flex">
            <button
              type="button"
              onClick={() => onToggleChannelMute(channel)}
              aria-label={state.muted ? `Unmute ${label}` : `Mute ${label}`}
              className="text-white/60 transition hover:text-white"
            >
              {state.muted || volume === 0 ? (
                <VolumeX className="h-4 w-4 text-red-400" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              aria-label={`${label} volume`}
              min={0}
              max={1}
              step={0.02}
              value={state.muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="console-slider w-full"
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0E1118]/97 backdrop-blur-md lg:left-64">
      {/* Pop-up Instant DJ FX Rack */}
      {showFxRack && (
        <div className="border-b border-white/10 bg-[#121620] px-4 py-3 lg:px-6">
          <div className="mx-auto max-w-[1440px]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-white/80">
                Live DJ FX Rack (Instant Hit)
              </span>
              <button
                type="button"
                onClick={() => setShowFxRack(false)}
                className="text-xs text-white/50 hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {DJ_FX_LIST.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => onPlayDjFx(fx.id)}
                  className={`pad-press rounded-lg border px-3 py-2 text-xs font-bold transition whitespace-nowrap ${fx.accentClass}`}
                >
                  {fx.labelTa}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Compact mobile bar */}
      <div className="flex items-center justify-between gap-2.5 px-4 py-2.5 lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            disabled={!bgmTrack && !dlgTrack}
            onClick={() => {
              if (dialogueState.status === 'playing') onTogglePlayPause('dialogue');
              else if (bgmState.status === 'playing') onTogglePlayPause('bgm');
              else if (bgmTrack) onTogglePlayPause('bgm');
              else if (dlgTrack) onTogglePlayPause('dialogue');
            }}
            aria-label="Play or pause"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-35 ${
              bgmState.status === 'playing' || dialogueState.status === 'playing'
                ? 'bg-white text-[#0B0D12]'
                : 'bg-white/12 text-white'
            }`}
          >
            {bgmState.status === 'playing' || dialogueState.status === 'playing' ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 translate-x-[0.5px] fill-current" />
            )}
          </button>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-white">
              {dialogueState.status === 'playing' && dlgTrack
                ? dlgTrack.name
                : bgmTrack
                  ? bgmTrack.name
                  : dlgTrack
                    ? dlgTrack.name
                    : 'DJ Mixer Ready'}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-white/50">
              Vol {settings.masterMuted ? 'Muted' : `${Math.round(settings.masterVolume * 100)}%`}
              {anythingActive ? ' · Live' : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowFxRack((v) => !v)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              showFxRack ? 'bg-amber-500 text-[#0B0D12]' : 'bg-white/8 text-amber-300'
            }`}
          >
            FX
          </button>
          <button
            type="button"
            onClick={onStopAll}
            disabled={!anythingActive}
            className="rounded-lg bg-red-500/20 px-2.5 py-1.5 text-xs font-semibold text-red-300 disabled:opacity-35 whitespace-nowrap"
          >
            Stop
          </button>
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            aria-label={mobileExpanded ? 'Collapse mixer' : 'Expand mixer'}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/8 text-white/80"
          >
            {mobileExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Full Live DJ Dual-Deck Console */}
      <div className={`${mobileExpanded ? 'block border-t border-white/8' : 'hidden'} px-4 py-3.5 lg:block lg:px-6`}>
        <div className="mx-auto flex max-w-[1440px] flex-col gap-4 lg:flex-row lg:items-center lg:gap-4">
          {renderDeck(
            'bgm',
            bgmState,
            bgmTrack,
            'bg-amber-400',
            'bg-amber-400',
            'Deck A · BGM',
            settings.bgmVolume,
            settings.bgmRate,
            (v) => onUpdateSettings({ bgmVolume: v }),
            (r) => onUpdateSettings({ bgmRate: r })
          )}

          {/* Live DJ Crossfader Center */}
          <div className="flex flex-col items-center gap-1.5 border-y border-white/8 py-2.5 lg:w-36 lg:shrink-0 lg:border-x lg:border-y-0 lg:px-3 lg:py-0">
            <div className="flex w-full items-center justify-between text-[10px] font-semibold text-white/60">
              <span className={settings.crossfader < -0.15 ? 'text-amber-300' : ''}>A BGM</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ crossfader: 0 })}
                className="text-white/50 hover:text-white"
              >
                Center
              </button>
              <span className={settings.crossfader > 0.15 ? 'text-cyan-300' : ''}>B DLG</span>
            </div>
            <input
              type="range"
              aria-label="DJ Crossfader"
              min={-1}
              max={1}
              step={0.05}
              value={settings.crossfader}
              onChange={(e) => onUpdateSettings({ crossfader: Number(e.target.value) })}
              className="crossfader-slider w-full"
            />
            <span className="text-[10px] text-white/40">Crossfader</span>
          </div>

          {renderDeck(
            'dialogue',
            dialogueState,
            dlgTrack,
            'bg-cyan-400',
            'bg-cyan-400',
            'Deck B · Dialogue',
            settings.dialogueVolume,
            settings.dialogueRate,
            (v) => onUpdateSettings({ dialogueVolume: v }),
            (r) => onUpdateSettings({ dialogueRate: r })
          )}

          <div className="hidden h-12 w-px bg-white/10 lg:block" />

          {/* Master & Live DJ Options */}
          <div className="flex flex-wrap items-center justify-between gap-3 lg:w-60 lg:shrink-0 lg:flex-col lg:items-stretch lg:gap-2">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowFxRack((v) => !v)}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition whitespace-nowrap ${
                    showFxRack
                      ? 'border-amber-400 bg-amber-500 text-[#0B0D12]'
                      : 'border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  DJ FX
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ duckBgmOnDialogue: !settings.duckBgmOnDialogue })}
                  aria-pressed={settings.duckBgmOnDialogue}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap ${
                    settings.duckBgmOnDialogue
                      ? 'border border-cyan-400/40 bg-cyan-400/20 text-cyan-200'
                      : 'border border-transparent bg-white/6 text-white/55 hover:text-white'
                  }`}
                >
                  Auto-Duck
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ soloMode: !settings.soloMode })}
                  aria-pressed={settings.soloMode}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap ${
                    settings.soloMode
                      ? 'border border-amber-400/40 bg-amber-500/20 text-amber-200'
                      : 'border border-transparent bg-white/6 text-white/55 hover:text-white'
                  }`}
                >
                  Solo
                </button>
              </div>

              <button
                type="button"
                onClick={onStopAll}
                className="rounded-md bg-red-500/90 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-red-400 whitespace-nowrap"
              >
                Stop All
              </button>
            </div>

            <div className="flex min-w-[180px] items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdateSettings({ masterMuted: !settings.masterMuted })}
                aria-label={settings.masterMuted ? 'Unmute master volume' : 'Mute master volume'}
                className="text-white/70 transition hover:text-white"
              >
                {settings.masterMuted || settings.masterVolume === 0 ? (
                  <VolumeX className="h-4 w-4 text-red-400" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <span className="text-[11px] font-medium text-white/55 whitespace-nowrap">Master</span>
              <input
                type="range"
                aria-label="Master volume"
                min={0}
                max={1.5}
                step={0.02}
                value={settings.masterMuted ? 0 : settings.masterVolume}
                onChange={(e) =>
                  onUpdateSettings({ masterVolume: Number(e.target.value), masterMuted: false })
                }
                className="console-slider flex-1"
              />
              <span className="w-9 text-right font-mono text-[11px] tabular-nums text-white/75">
                {settings.masterMuted ? '0%' : `${Math.round(settings.masterVolume * 100)}%`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
