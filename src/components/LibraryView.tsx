import React, { useMemo, useRef, useState } from 'react';
import {
  FolderUp,
  GripVertical,
  Merge,
  Pencil,
  Play,
  Scissors,
  Search,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CATEGORIES, CATEGORY_LIST, getSubcategoryLabel, PAD_PALETTES } from '../data/categories';
import { AudioChannel, ChannelPlaybackState, MainCategory, SoundTrack } from '../types/sound';
import {
  extractFilesFromDataTransfer,
  formatBytes,
  formatDuration,
  isSupportedAudioFile,
} from '../utils/audioImporter';
import { setDraggedTrackId } from '../utils/dragDrop';
import { ExternalUrlPanel } from './ExternalUrlPanel';
import { WaveformBar } from './WaveformBar';

interface LibraryViewProps {
  tracks: SoundTrack[];
  bgmState: ChannelPlaybackState;
  dialogueState: ChannelPlaybackState;
  storageEstimate: { usedBytes: number; quotaBytes: number } | null;
  importing: boolean;
  importProgress: { done: number; total: number; currentName: string } | null;
  onImportFiles: (
    files: File[],
    override?: { category?: MainCategory; subcategory?: string }
  ) => void;
  onTriggerTrack: (track: SoundTrack) => void;
  onToggleFavorite: (trackId: string) => void;
  onUpdateTrack: (track: SoundTrack) => void;
  onEditTrack: (track: SoundTrack) => void;
  onDeleteTrack: (trackId: string) => void;
  onLoadToDeck: (channel: AudioChannel, track: SoundTrack) => void;
  onSplitTrack: (trackId: string) => void;
  onMergeDuplicates: () => void;
  onAutoSort: () => void;
  onExternalImported: (track: SoundTrack, blob: Blob, loadDeck?: AudioChannel) => Promise<void>;
  defaultImportCategory?: MainCategory | 'auto';
  defaultImportSubcategory?: string;
}

type SourceFilter = 'all' | 'local' | 'external' | 'favorites';

export const LibraryView: React.FC<LibraryViewProps> = ({
  tracks,
  bgmState,
  dialogueState,
  storageEstimate,
  importing,
  importProgress,
  onImportFiles,
  onTriggerTrack,
  onToggleFavorite,
  onUpdateTrack,
  onEditTrack,
  onDeleteTrack,
  onLoadToDeck,
  onSplitTrack,
  onMergeDuplicates,
  onAutoSort,
  onExternalImported,
  defaultImportCategory = 'auto',
  defaultImportSubcategory = '',
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<MainCategory | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [isDragging, setIsDragging] = useState(false);

  const [importMode, setImportMode] = useState<'auto' | MainCategory>(defaultImportCategory);
  const [importSub, setImportSub] = useState<string>(defaultImportSubcategory);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const localCount = tracks.filter((t) => !t.externalUrl && !t.isSample).length;
  const externalCount = tracks.filter((t) => Boolean(t.externalUrl)).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tracks.filter((t) => {
      if (catFilter !== 'all' && t.category !== catFilter) return false;
      if (sourceFilter === 'local' && (Boolean(t.externalUrl) || t.isSample)) return false;
      if (sourceFilter === 'external' && !t.externalUrl) return false;
      if (sourceFilter === 'favorites' && !t.isFavorite) return false;
      if (q) {
        const subTa = getSubcategoryLabel(t.subcategory).toLowerCase();
        if (
          !t.name.toLowerCase().includes(q) &&
          !t.subcategory.toLowerCase().includes(q) &&
          !subTa.includes(q) &&
          !(t.fileName ?? '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [tracks, catFilter, sourceFilter, search]);

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = await extractFilesFromDataTransfer(e.dataTransfer);
    if (files.length === 0) return;

    const override =
      importMode === 'auto'
        ? undefined
        : {
            category: importMode,
            subcategory:
              importSub && CATEGORIES[importMode].subcategories.includes(importSub)
                ? importSub
                : CATEGORIES[importMode].subcategories[0],
          };
    onImportFiles(files, override);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = Array.from(e.target.files ?? []);
    const valid = raw.filter(isSupportedAudioFile);
    if (valid.length > 0) {
      const override =
        importMode === 'auto'
          ? undefined
          : {
              category: importMode,
              subcategory:
                importSub && CATEGORIES[importMode].subcategories.includes(importSub)
                  ? importSub
                  : CATEGORIES[importMode].subcategories[0],
            };
      onImportFiles(valid, override);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-white">
            Audio Library
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[14px] text-white/60">
            <span className="font-mono tabular-nums text-white/85">{localCount} local</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-cyan-300/80">{externalCount} external URL</span>
            {storageEstimate && storageEstimate.usedBytes > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-white/55">
                  {formatBytes(storageEstimate.usedBytes)} local storage used
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onAutoSort}
            className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#13161F] px-3 py-2 text-xs font-semibold text-white/85 transition hover:border-amber-400/50 hover:text-amber-200 whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            Auto-Sort
          </button>
          <button
            type="button"
            onClick={onMergeDuplicates}
            className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#13161F] px-3 py-2 text-xs font-semibold text-white/85 transition hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
          >
            <Merge className="h-3.5 w-3.5 text-cyan-400" />
            Merge Duplicates
          </button>
          <button
            type="button"
            onClick={() => onSplitTrack('')}
            className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#13161F] px-3 py-2 text-xs font-semibold text-white transition hover:border-amber-400/50 hover:text-amber-200 whitespace-nowrap"
          >
            <Scissors className="h-3.5 w-3.5 text-amber-400" />
            Split Audio
          </button>
        </div>
      </div>

      {/* Drag and Drop Import Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-6 transition ${
          isDragging
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-white/14 bg-[#13161F] hover:border-white/25'
        }`}
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Drag &amp; drop MP3, WAV, OGG, M4A files or a whole folder here
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-white/60">
              Files are scanned automatically and saved inside IndexedDB so they stay ready offline after refresh.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*,.aif,.aiff,.aifc,.ape,.wv,.wma,.ac3,.dts,.amr,.awb,.caf,.au,.snd,.mid,.midi,.mka,.mkv,.mp2,.mpga,.ra,.ram,.voc,.3gp,.3g2,.mov,.avi,.wmv,.m4v,.mpeg,.mpg,.flv"
              multiple
              onChange={handleInputChange}
              className="hidden"
            />
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory=""
              multiple
              onChange={handleInputChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Select Files
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => folderInputRef.current?.click()}
              className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-50 whitespace-nowrap"
            >
              <FolderUp className="h-4 w-4" />
              Import Folder
            </button>
          </div>
        </div>

        {/* Target category selector */}
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/8 pt-4 text-[13px]">
          <span className="text-white/55">Import destination:</span>
          <select
            value={importMode}
            onChange={(e) => {
              const v = e.target.value as 'auto' | MainCategory;
              setImportMode(v);
              setImportSub(v === 'auto' ? '' : CATEGORIES[v].subcategories[0]);
            }}
            className="rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-1.5 text-xs font-medium text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="auto">Auto-detect from filename</option>
            {CATEGORY_LIST.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>

          {importMode !== 'auto' && (
            <select
              value={importSub || CATEGORIES[importMode].subcategories[0]}
              onChange={(e) => setImportSub(e.target.value)}
              className="rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-1.5 text-xs font-medium text-white focus:border-amber-400 focus:outline-none"
            >
              {CATEGORIES[importMode].subcategories.map((sub) => (
                <option key={sub} value={sub}>
                  {getSubcategoryLabel(sub)}
                </option>
              ))}
            </select>
          )}
        </div>

        {importing && importProgress && (
          <div className="mt-4 rounded-lg border border-white/8 bg-[#0B0D12] p-3">
            <div className="flex items-center justify-between text-xs text-white/80">
              <span className="truncate pr-4">Scanning: {importProgress.currentName}</span>
              <span className="shrink-0 font-mono tabular-nums">
                {importProgress.done} / {importProgress.total}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-amber-400 transition-all duration-150"
                style={{
                  width: `${Math.round(
                    (importProgress.done / Math.max(1, importProgress.total)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* External Direct Audio URL Importer */}
      <ExternalUrlPanel
        onImported={onExternalImported}
        onOpenClipper={() => onSplitTrack('')}
        defaultCategory={importMode === 'auto' ? 'mass_bgm' : importMode}
      />

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/10 bg-[#13161F] p-1">
            {(
              [
                ['all', 'All'],
                ['local', 'Local Files'],
                ['external', 'External URL'],
                ['favorites', 'Favorites'],
              ] as [SourceFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSourceFilter(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  sourceFilter === id
                    ? 'bg-white font-semibold text-[#0B0D12]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as MainCategory | 'all')}
            className="rounded-lg border border-white/10 bg-[#13161F] px-3 py-2 text-xs font-medium text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="all">All categories</option>
            {CATEGORY_LIST.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search audio name..."
            className="w-full rounded-lg border border-white/10 bg-[#13161F] py-2 pl-9 pr-8 text-sm text-white placeholder:text-white/35 focus:border-amber-400 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-white/45 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Audio List Table */}
      <div className="overflow-hidden rounded-xl border border-white/8 bg-[#13161F]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[840px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/8 text-[12px] font-medium text-white/50">
                <th className="w-12 py-3 pl-4 pr-2">Play</th>
                <th className="px-3 py-3">Sound</th>
                <th className="w-36 px-3 py-3">Category</th>
                <th className="w-44 px-3 py-3">Subcategory</th>
                <th className="w-32 px-3 py-3">Deck</th>
                <th className="w-32 px-3 py-3">Waveform</th>
                <th className="w-20 px-3 py-3 text-right">Length</th>
                <th className="w-28 py-3 pl-2 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-white/50">
                    No matching audio tracks found.
                  </td>
                </tr>
              ) : (
                filtered.map((track) => {
                  const st = track.channel === 'bgm' ? bgmState : dialogueState;
                  const isCurrent = st.trackId === track.id;
                  const isPlaying = isCurrent && st.status === 'playing';
                  const dur = isCurrent && st.duration > 0 ? st.duration : track.duration;
                  const progress = isCurrent && dur > 0 ? Math.min(1, st.currentTime / dur) : 0;
                  const pal = PAD_PALETTES[track.color] ?? PAD_PALETTES.amber;

                  return (
                    <tr
                      key={track.id}
                      draggable
                      onDragStart={(e) => setDraggedTrackId(e.dataTransfer, track.id)}
                      className={`group cursor-grab transition hover:bg-white/[0.03] active:cursor-grabbing ${
                        isPlaying ? 'bg-white/[0.045]' : ''
                      }`}
                    >
                      <td className="py-2.5 pl-4 pr-2">
                        <div className="flex items-center gap-1">
                          <GripVertical className="h-3.5 w-3.5 shrink-0 text-white/25 group-hover:text-white/55" />
                          <button
                            type="button"
                            onClick={() => onTriggerTrack(track)}
                            aria-label={isPlaying ? `Stop ${track.name}` : `Play ${track.name}`}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                              isPlaying
                                ? 'bg-white text-[#0B0D12]'
                                : `${pal.swatch}/20 text-white hover:bg-white/15`
                            }`}
                          >
                            {isPlaying ? (
                              <Square className="h-3.5 w-3.5 fill-current" />
                            ) : (
                              <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="max-w-[240px]">
                          <p className="truncate font-medium text-white">{track.name}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/45">
                            <span>
                              {track.isSample ? 'Sample' : track.externalUrl ? 'External URL' : 'Imported'}
                            </span>
                            {track.shortcutKey && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-white/70">
                                  Key {track.shortcutKey}
                                </span>
                              </>
                            )}
                            {track.sizeBytes && !track.isSample ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatBytes(track.sizeBytes)}
                                </span>
                              </>
                            ) : null}
                          </p>
                        </div>
                      </td>

                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`${track.name} category`}
                          value={track.category}
                          onChange={(e) => {
                            const nextCat = e.target.value as MainCategory;
                            onUpdateTrack({
                              ...track,
                              category: nextCat,
                              subcategory: CATEGORIES[nextCat].subcategories[0],
                            });
                          }}
                          className="w-full rounded-md border border-white/10 bg-[#0B0D12] px-2 py-1.5 text-xs text-white/90 focus:border-amber-400 focus:outline-none"
                        >
                          {CATEGORY_LIST.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.shortLabel}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`${track.name} subcategory`}
                          value={track.subcategory}
                          onChange={(e) =>
                            onUpdateTrack({ ...track, subcategory: e.target.value })
                          }
                          className="w-full rounded-md border border-white/10 bg-[#0B0D12] px-2 py-1.5 text-xs text-white/90 focus:border-amber-400 focus:outline-none"
                        >
                          {CATEGORIES[track.category].subcategories.map((sub) => (
                            <option key={sub} value={sub}>
                              {getSubcategoryLabel(sub)}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`${track.name} deck`}
                          value={track.channel}
                          onChange={(e) =>
                            onUpdateTrack({
                              ...track,
                              channel: e.target.value as AudioChannel,
                            })
                          }
                          className="w-full rounded-md border border-white/10 bg-[#0B0D12] px-2 py-1.5 text-xs text-white/90 focus:border-amber-400 focus:outline-none"
                        >
                          <option value="bgm">Deck A (BGM)</option>
                          <option value="dialogue">Deck B (Dialogue)</option>
                        </select>
                      </td>

                      <td className="px-3 py-2.5">
                        <WaveformBar
                          waveform={track.waveform}
                          progress={progress}
                          barClassName={pal.bar}
                          inactiveClassName="bg-white/16"
                          heightClassName="h-5"
                        />
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-white/70">
                        {formatDuration(dur)}
                      </td>

                      <td className="py-2.5 pl-2 pr-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onLoadToDeck('bgm', track)}
                            title="Load into DJ Deck A"
                            aria-label={`Load ${track.name} to Deck A`}
                            className="rounded-md border border-amber-400/25 bg-amber-500/10 px-1.5 py-1 font-mono text-[10px] font-bold text-amber-300 transition hover:bg-amber-500 hover:text-[#0B0D12]"
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadToDeck('dialogue', track)}
                            title="Load into DJ Deck B"
                            aria-label={`Load ${track.name} to Deck B`}
                            className="rounded-md border border-cyan-400/25 bg-cyan-400/10 px-1.5 py-1 font-mono text-[10px] font-bold text-cyan-300 transition hover:bg-cyan-400 hover:text-[#0B0D12]"
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFavorite(track.id)}
                            aria-label="Toggle favorite"
                            className={`rounded-md p-1.5 transition hover:bg-white/10 ${
                              track.isFavorite ? 'text-amber-300' : 'text-white/40 hover:text-white'
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${track.isFavorite ? 'fill-amber-300' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSplitTrack(track.id)}
                            title="Split this track into clips"
                            aria-label={`Split ${track.name}`}
                            className="rounded-md p-1.5 text-white/45 transition hover:bg-white/10 hover:text-cyan-300"
                          >
                            <Scissors className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditTrack(track)}
                            aria-label="Edit track"
                            className="rounded-md p-1.5 text-white/45 transition hover:bg-white/10 hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTrack(track.id)}
                            aria-label="Delete track"
                            className="rounded-md p-1.5 text-white/45 transition hover:bg-red-500/15 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
