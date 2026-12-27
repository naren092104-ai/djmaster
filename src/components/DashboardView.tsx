import React from 'react';
import {
  ArrowRight,
  Disc3,
  MessageSquareQuote,
  Shuffle,
  SlidersHorizontal,
  Upload,
  Zap,
} from 'lucide-react';
import { CATEGORY_LIST } from '../data/categories';
import { AudioChannel, ChannelPlaybackState, MainCategory, SoundTrack, ViewId } from '../types/sound';
import { DJ_FX_LIST, DjFxId } from '../utils/djFx';
import { SoundPad } from './SoundPad';

interface DashboardViewProps {
  tracks: SoundTrack[];
  bgmState: ChannelPlaybackState;
  dialogueState: ChannelPlaybackState;
  onTriggerTrack: (track: SoundTrack) => void;
  onToggleFavorite: (trackId: string) => void;
  onEditTrack: (track: SoundTrack) => void;
  onLoadToDeck: (channel: AudioChannel, track: SoundTrack) => void;
  onNavigate: (view: ViewId, subcategory?: string) => void;
  onRandomPlay: () => void;
  onOpenImport: () => void;
  onPlayDjFx: (id: DjFxId) => void;
}

const CATEGORY_ICONS: Record<MainCategory, React.FC<{ className?: string }>> = {
  mass_bgm: Disc3,
  situation_bgm: Zap,
  counter_dialogue: MessageSquareQuote,
};

const CATEGORY_ACCENTS: Record<MainCategory, string> = {
  mass_bgm: 'text-amber-400',
  situation_bgm: 'text-cyan-400',
  counter_dialogue: 'text-orange-400',
};

const CATEGORY_LABELS: Record<MainCategory, string> = {
  mass_bgm: 'Mass BGM',
  situation_bgm: 'Events & Games',
  counter_dialogue: 'Dialogues',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  tracks,
  bgmState,
  dialogueState,
  onTriggerTrack,
  onToggleFavorite,
  onEditTrack,
  onLoadToDeck,
  onNavigate,
  onRandomPlay,
  onOpenImport,
  onPlayDjFx,
}) => {
  const favoriteTracks = tracks.filter((t) => t.isFavorite);
  const recentTracks = [...tracks]
    .filter((t) => Boolean(t.lastPlayedAt))
    .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
    .slice(0, 4);
  const dialoguePreview = tracks.filter((t) => t.category === 'counter_dialogue').slice(0, 8);
  const bgmPreview = tracks.filter((t) => t.category !== 'counter_dialogue').slice(0, 8);

  const getChannelState = (track: SoundTrack) =>
    track.channel === 'bgm' ? bgmState : dialogueState;

  return (
    <div className="space-y-8">
      {/* Clean Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Live Soundboard
          </h1>
          <p className="mt-1.5 max-w-xl text-[14px] text-white/60">
            One-tap crowd applause, award fanfares, funny game cues, and custom BGMs ready offline.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('dj_mixer')}
            className="flex items-center gap-2 rounded-lg border border-cyan-400/35 bg-cyan-400/12 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-400/22 whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" />
            DJ Mixer
          </button>
          <button
            type="button"
            onClick={onRandomPlay}
            disabled={tracks.length === 0}
            className="flex items-center gap-2 rounded-lg border border-white/12 bg-[#13161F] px-3.5 py-2 text-xs font-semibold text-white transition hover:border-white/25 hover:bg-[#1A1E29] disabled:opacity-40 whitespace-nowrap"
          >
            <Shuffle className="h-3.5 w-3.5 text-amber-400" />
            Random
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            className="flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Audio
          </button>
        </div>
      </div>

      {/* Instant Live DJ FX Strip */}
      <section aria-labelledby="dj-fx-heading" className="rounded-xl border border-white/10 bg-[#13161F] p-4 sm:p-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 id="dj-fx-heading" className="font-display text-base font-bold text-white">
            Instant Live FX
          </h2>
          <span className="text-xs text-white/45">Layers right over any playing BGM</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {DJ_FX_LIST.map((fx) => (
            <button
              key={fx.id}
              type="button"
              onClick={() => onPlayDjFx(fx.id)}
              className={`pad-press rounded-lg border px-3 py-2.5 text-center text-[13px] font-bold transition whitespace-nowrap ${fx.accentClass}`}
            >
              {fx.labelTa}
            </button>
          ))}
        </div>
      </section>

      {/* Your Dialogues (Deck B) */}
      {dialoguePreview.length > 0 && (
        <section aria-labelledby="quick-dialogue-heading">
          <div className="mb-3.5 flex items-baseline justify-between gap-4">
            <h2 id="quick-dialogue-heading" className="font-display text-xl font-bold tracking-tight text-white">
              Dialogues (Deck B)
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('counter_dialogue')}
              className="text-xs font-medium text-white/55 transition hover:text-orange-300 whitespace-nowrap"
            >
              View all ({tracks.filter((t) => t.category === 'counter_dialogue').length})
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {dialoguePreview.map((track) => (
              <SoundPad
                key={track.id}
                track={track}
                channelState={getChannelState(track)}
                onTrigger={onTriggerTrack}
                onToggleFavorite={onToggleFavorite}
                onEdit={onEditTrack}
                onLoadToDeck={onLoadToDeck}
                compact
              />
            ))}
          </div>
        </section>
      )}

      {/* Your BGMs (Deck A) */}
      {bgmPreview.length > 0 && (
        <section aria-labelledby="quick-bgm-heading">
          <div className="mb-3.5 flex items-baseline justify-between gap-4">
            <h2 id="quick-bgm-heading" className="font-display text-xl font-bold tracking-tight text-white">
              BGMs &amp; Events (Deck A)
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('mass_bgm')}
              className="text-xs font-medium text-white/55 transition hover:text-amber-300 whitespace-nowrap"
            >
              View all ({tracks.filter((t) => t.category !== 'counter_dialogue').length})
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {bgmPreview.map((track) => (
              <SoundPad
                key={track.id}
                track={track}
                channelState={getChannelState(track)}
                onTrigger={onTriggerTrack}
                onToggleFavorite={onToggleFavorite}
                onEdit={onEditTrack}
                onLoadToDeck={onLoadToDeck}
                compact
              />
            ))}
          </div>
        </section>
      )}

      {/* Favorites — only shown when pinned */}
      {favoriteTracks.length > 0 && (
        <section aria-labelledby="favorites-heading">
          <div className="mb-3.5 flex items-baseline justify-between gap-4">
            <h2 id="favorites-heading" className="font-display text-xl font-bold tracking-tight text-white">
              Pinned Favorites
            </h2>
            <span className="text-xs tabular-nums text-white/50">
              {favoriteTracks.length} pinned
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {favoriteTracks.map((track) => (
              <SoundPad
                key={track.id}
                track={track}
                channelState={getChannelState(track)}
                onTrigger={onTriggerTrack}
                onToggleFavorite={onToggleFavorite}
                onEdit={onEditTrack}
                onLoadToDeck={onLoadToDeck}
                compact
              />
            ))}
          </div>
        </section>
      )}

      {/* Recently Played — only shown when used */}
      {recentTracks.length > 0 && (
        <section aria-labelledby="recent-heading">
          <div className="mb-3.5 flex items-baseline justify-between gap-4">
            <h2 id="recent-heading" className="font-display text-xl font-bold tracking-tight text-white">
              Recently Played
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {recentTracks.map((track) => (
              <SoundPad
                key={track.id}
                track={track}
                channelState={getChannelState(track)}
                onTrigger={onTriggerTrack}
                onToggleFavorite={onToggleFavorite}
                onEdit={onEditTrack}
                onLoadToDeck={onLoadToDeck}
                compact
              />
            ))}
          </div>
        </section>
      )}

      {/* Clean Category Access */}
      <section aria-labelledby="quick-cats-heading">
        <div className="mb-3.5 flex items-baseline justify-between gap-4">
          <h2 id="quick-cats-heading" className="font-display text-xl font-bold tracking-tight text-white">
            Categories
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="text-xs font-medium text-white/55 transition hover:text-amber-300 whitespace-nowrap"
          >
            Manage library
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {CATEGORY_LIST.map((cat) => {
            const Icon = CATEGORY_ICONS[cat.id];
            const accent = CATEGORY_ACCENTS[cat.id];
            const count = tracks.filter((t) => t.category === cat.id).length;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onNavigate(cat.id)}
                className="group flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#13161F] px-5 py-4 text-left transition hover:border-white/20 hover:bg-[#171B26]"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 ${accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-base font-bold text-white">
                      {CATEGORY_LABELS[cat.id]}
                    </h3>
                    <p className="font-mono text-xs tabular-nums text-white/50">
                      {count} {count === 1 ? 'sound' : 'sounds'}
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-white/35 transition-transform group-hover:translate-x-1 group-hover:text-white" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
