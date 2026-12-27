import React, { useMemo, useState } from 'react';
import { Search, Shuffle, Upload, X } from 'lucide-react';
import { CATEGORIES, getSubcategoryLabel } from '../data/categories';
import { AudioChannel, ChannelPlaybackState, MainCategory, SoundTrack } from '../types/sound';
import { SoundPad } from './SoundPad';

interface CategoryBoardViewProps {
  category: MainCategory;
  tracks: SoundTrack[];
  initialSubcategory?: string;
  bgmState: ChannelPlaybackState;
  dialogueState: ChannelPlaybackState;
  onTriggerTrack: (track: SoundTrack) => void;
  onToggleFavorite: (trackId: string) => void;
  onEditTrack: (track: SoundTrack) => void;
  onLoadToDeck: (channel: AudioChannel, track: SoundTrack) => void;
  onRandomPlay: (pool: SoundTrack[]) => void;
  onImportIntoCategory: (category: MainCategory, subcategory?: string) => void;
}

export const CategoryBoardView: React.FC<CategoryBoardViewProps> = ({
  category,
  tracks,
  initialSubcategory = 'All',
  bgmState,
  dialogueState,
  onTriggerTrack,
  onToggleFavorite,
  onEditTrack,
  onLoadToDeck,
  onRandomPlay,
  onImportIntoCategory,
}) => {
  const meta = CATEGORIES[category];
  const [activeSub, setActiveSub] = useState<string>(initialSubcategory);
  const [search, setSearch] = useState('');

  const effectiveSub =
    activeSub === 'All' || meta.subcategories.includes(activeSub) ? activeSub : 'All';

  const categoryTracks = useMemo(
    () => tracks.filter((t) => t.category === category),
    [tracks, category]
  );

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categoryTracks.filter((t) => {
      if (effectiveSub !== 'All' && t.subcategory !== effectiveSub) return false;
      if (q) {
        const subTa = getSubcategoryLabel(t.subcategory).toLowerCase();
        if (
          !t.name.toLowerCase().includes(q) &&
          !t.subcategory.toLowerCase().includes(q) &&
          !subTa.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [categoryTracks, effectiveSub, search]);

  const countBySub = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of categoryTracks) {
      map[t.subcategory] = (map[t.subcategory] ?? 0) + 1;
    }
    return map;
  }, [categoryTracks]);

  const getChannelState = (track: SoundTrack) =>
    track.channel === 'bgm' ? bgmState : dialogueState;

  return (
    <div className="space-y-6">
      {/* Category header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-white">
            {meta.label}
          </h1>
          <p className="mt-1.5 text-[15px] text-white/60">
            {meta.description} · Default:{' '}
            <span className="text-white/85">
              {meta.defaultChannel === 'bgm' ? 'Deck A (BGM)' : 'Deck B (Dialogue)'}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            disabled={filteredTracks.length === 0}
            onClick={() => onRandomPlay(filteredTracks)}
            className="flex items-center gap-2 rounded-lg border border-white/12 bg-[#13161F] px-3.5 py-2 text-xs font-semibold text-white transition hover:border-white/25 hover:bg-[#1A1E29] disabled:opacity-40 whitespace-nowrap"
          >
            <Shuffle className="h-3.5 w-3.5 text-cyan-400" />
            Random
          </button>
          <button
            type="button"
            onClick={() =>
              onImportIntoCategory(category, effectiveSub === 'All' ? undefined : effectiveSub)
            }
            className="flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Audio
          </button>
        </div>
      </div>

      {/* Subcategory Filter Tabs + Search */}
      <div className="flex flex-col gap-3 border-y border-white/8 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSub('All')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
              effectiveSub === 'All'
                ? 'bg-white text-[#0B0D12]'
                : 'bg-white/5 text-white/70 hover:bg-white/10 hover:text-white'
            }`}
          >
            All ({categoryTracks.length})
          </button>
          {meta.subcategories
            .filter((sub) => (countBySub[sub] ?? 0) > 0 || effectiveSub === sub)
            .map((sub) => {
              const count = countBySub[sub] ?? 0;
              const active = effectiveSub === sub;
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setActiveSub(sub)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                    active
                      ? 'bg-white font-semibold text-[#0B0D12]'
                      : 'bg-white/5 text-white/70 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {getSubcategoryLabel(sub)} <span className="font-mono opacity-65">{count}</span>
                </button>
              );
            })}
        </div>

        <div className="relative w-full shrink-0 lg:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search sounds..."
            className="w-full rounded-lg border border-white/10 bg-[#13161F] py-2 pl-9 pr-8 text-sm text-white placeholder:text-white/35 focus:border-amber-400 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch('')}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-white/45 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Soundpad Grid */}
      {filteredTracks.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredTracks.map((track) => (
            <SoundPad
              key={track.id}
              track={track}
              channelState={getChannelState(track)}
              onTrigger={onTriggerTrack}
              onToggleFavorite={onToggleFavorite}
              onEdit={onEditTrack}
              onLoadToDeck={onLoadToDeck}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/14 bg-[#13161F]/60 px-6 py-16 text-center">
          <h3 className="font-display text-lg font-semibold text-white">
            No sounds in this filter
          </h3>
          <p className="mt-1.5 max-w-md text-sm text-white/55">
            {search
              ? `No sounds matched "${search}".`
              : `Import your MP3 or WAV files into ${effectiveSub === 'All' ? meta.label : getSubcategoryLabel(effectiveSub)}.`}
          </p>
          <div className="mt-5 flex items-center gap-2.5">
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-white hover:bg-white/10"
              >
                Clear search
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onImportIntoCategory(category, effectiveSub === 'All' ? undefined : effectiveSub)
              }
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-[#0B0D12] hover:bg-amber-400"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Audio
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
