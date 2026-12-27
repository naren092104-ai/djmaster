import React from 'react';
import { Pencil, Play, Square, Star, Pause } from 'lucide-react';
import { getSubcategoryLabel, PAD_PALETTES } from '../data/categories';
import { AudioChannel, ChannelPlaybackState, SoundTrack } from '../types/sound';
import { formatDuration } from '../utils/audioImporter';
import { setDraggedTrackId } from '../utils/dragDrop';
import { WaveformBar } from './WaveformBar';

interface SoundPadProps {
  track: SoundTrack;
  channelState: ChannelPlaybackState;
  onTrigger: (track: SoundTrack) => void;
  onToggleFavorite: (trackId: string) => void;
  onEdit: (track: SoundTrack) => void;
  onLoadToDeck?: (channel: AudioChannel, track: SoundTrack) => void;
  compact?: boolean;
}

export const SoundPad: React.FC<SoundPadProps> = ({
  track,
  channelState,
  onTrigger,
  onToggleFavorite,
  onEdit,
  onLoadToDeck,
  compact = false,
}) => {
  const isCurrent = channelState.trackId === track.id;
  const isPlaying = isCurrent && channelState.status === 'playing';
  const isPaused = isCurrent && channelState.status === 'paused';

  const duration = isCurrent && channelState.duration > 0 ? channelState.duration : track.duration;
  const progress =
    isCurrent && duration > 0 ? Math.max(0, Math.min(1, channelState.currentTime / duration)) : 0;

  const palette = PAD_PALETTES[track.color] ?? PAD_PALETTES.amber;
  const subLabel = getSubcategoryLabel(track.subcategory);

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => {
        setDraggedTrackId(e.dataTransfer, track.id);
      }}
      aria-label={`${isPlaying ? 'Stop' : isPaused ? 'Resume' : 'Play'} ${track.name}`}
      aria-pressed={isPlaying}
      onClick={() => onTrigger(track)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onTrigger(track);
        }
      }}
      className={`group pad-press relative flex cursor-grab select-none flex-col justify-between overflow-hidden rounded-xl border text-left active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0D12] ${
        compact ? 'min-h-[130px] p-4' : 'min-h-[158px] p-5'
      } ${isPlaying || isPaused ? `${palette.bgActive} ${palette.borderActive}` : `${palette.bg} ${palette.border}`}`}
    >
      {(isPlaying || isPaused) && (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-1 origin-left ${palette.bar} transition-transform duration-100`}
          style={{ transform: `scaleX(${Math.max(0.02, progress)})` }}
        />
      )}

      {/* Top row: quiet unboxed metadata & action icons */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-white/70">
          <span className="truncate font-medium text-white/85">{subLabel}</span>
          {track.isSample && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-white/60">Sample</span>
            </>
          )}
          {track.shortcutKey && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] font-medium text-white/85">
                Key {track.shortcutKey}
              </span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {onLoadToDeck && (
            <div className="mr-0.5 flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                title="Load into DJ Deck A"
                aria-label={`Load ${track.name} to Deck A`}
                onClick={(e) => {
                  e.stopPropagation();
                  onLoadToDeck('bgm', track);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-md bg-black/40 font-mono text-[10px] font-bold text-amber-300 transition hover:bg-amber-500 hover:text-[#0B0D12]"
              >
                A
              </button>
              <button
                type="button"
                title="Load into DJ Deck B"
                aria-label={`Load ${track.name} to Deck B`}
                onClick={(e) => {
                  e.stopPropagation();
                  onLoadToDeck('dialogue', track);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-md bg-black/40 font-mono text-[10px] font-bold text-cyan-300 transition hover:bg-cyan-400 hover:text-[#0B0D12]"
              >
                B
              </button>
            </div>
          )}
          <button
            type="button"
            aria-label={`Edit ${track.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onEdit(track);
            }}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-white/45 opacity-0 transition hover:bg-black/30 hover:text-white group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={track.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(track.id);
            }}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
              track.isFavorite ? 'text-amber-300' : 'text-white/45 hover:text-white'
            }`}
          >
            <Star className={`h-4 w-4 ${track.isFavorite ? 'fill-amber-300' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main title */}
      <div className="relative z-10 my-2.5">
        <h3
          className={`font-display font-bold leading-snug tracking-tight text-white ${
            compact ? 'line-clamp-2 text-[15px]' : 'line-clamp-2 text-[16px] sm:text-[17px]'
          }`}
        >
          {track.name}
        </h3>
      </div>

      {/* Bottom row: waveform + play state + tabular duration */}
      <div className="relative z-10 flex items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <WaveformBar
            waveform={track.waveform}
            progress={isPlaying || isPaused ? progress : 0}
            barClassName={palette.bar}
            inactiveClassName="bg-white/20"
            heightClassName={compact ? 'h-5' : 'h-6'}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-[12px] tabular-nums text-white/80">
            {isPlaying || isPaused
              ? `${formatDuration(channelState.currentTime)} / ${formatDuration(duration)}`
              : formatDuration(duration)}
          </span>
          <span
            aria-hidden="true"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
              isPlaying
                ? 'bg-white text-[#0B0D12]'
                : isPaused
                  ? 'bg-white/25 text-white'
                  : 'bg-black/30 text-white group-hover:bg-white/20'
            }`}
          >
            {isPlaying ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : isPaused ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
            )}
          </span>
        </div>
      </div>
    </div>
  );
};
