import React, { useEffect, useRef, useState } from 'react';
import { Trash2, X, Volume2, Keyboard, Upload } from 'lucide-react';
import { CATEGORIES, CATEGORY_LIST, COLOR_KEYS, getSubcategoryLabel, PAD_PALETTES } from '../data/categories';
import { AudioChannel, ColorKey, MainCategory, SoundTrack } from '../types/sound';
import { formatBytes, formatDuration, isSupportedAudioFile } from '../utils/audioImporter';

interface EditTrackModalProps {
  track: SoundTrack;
  usedShortcuts: Record<string, string>;
  onSave: (updated: SoundTrack) => void;
  onReplaceAudio: (track: SoundTrack, file: File) => Promise<void>;
  onDelete: (trackId: string) => void;
  onClose: () => void;
}

export const EditTrackModal: React.FC<EditTrackModalProps> = ({
  track,
  usedShortcuts,
  onSave,
  onReplaceAudio,
  onDelete,
  onClose,
}) => {
  const [name, setName] = useState(track.name);
  const [category, setCategory] = useState<MainCategory>(track.category);
  const [subcategory, setSubcategory] = useState(track.subcategory);
  const [channel, setChannel] = useState<AudioChannel>(track.channel);
  const [color, setColor] = useState<ColorKey>(track.color);
  const [volume, setVolume] = useState(track.volume);
  const [shortcutKey, setShortcutKey] = useState(track.shortcutKey ?? '');
  const [capturingKey, setCapturingKey] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const subs = CATEGORIES[category].subcategories;
    if (!subs.includes(subcategory)) {
      setSubcategory(subs[0]);
    }
  }, [category, subcategory]);

  useEffect(() => {
    if (!capturingKey) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingKey(false);
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        setShortcutKey('');
        setCapturingKey(false);
        return;
      }
      if (e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
        const upper = e.key.toUpperCase();
        if (upper === 'R' || upper === 'M') return;
        setShortcutKey(upper);
        setCapturingKey(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [capturingKey]);

  const conflictTrackName =
    shortcutKey && usedShortcuts[shortcutKey] && usedShortcuts[shortcutKey] !== track.id
      ? usedShortcuts[shortcutKey]
      : null;

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isSupportedAudioFile(file)) return;
    setReplacing(true);
    try {
      await onReplaceAudio(
        {
          ...track,
          name: name.trim() || track.name,
          category,
          subcategory,
          channel,
          color,
          volume,
          shortcutKey: shortcutKey || undefined,
        },
        file
      );
    } finally {
      setReplacing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave({
      ...track,
      name: trimmed,
      category,
      subcategory,
      channel,
      color,
      volume,
      shortcutKey: shortcutKey || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-track-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/12 bg-[#13161F] p-6 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <h2 id="edit-track-title" className="font-display text-xl font-bold tracking-tight">
              Edit Audio Details
            </h2>
            <p className="mt-1 flex items-center gap-2 font-mono text-xs tabular-nums text-white/55">
              <span>{track.isSample ? 'Sample Cue' : 'Imported File'}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDuration(track.duration)}</span>
              {track.sizeBytes ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(track.sizeBytes)}</span>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-white/55 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Quick Replace Audio File */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0B0D12] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-white/85">
                {track.isSample ? 'Swap with your own MP3 / WAV file' : 'Replace audio file'}
              </p>
              <p className="text-[11px] text-white/45">
                Keeps category, color, and shortcut key.
              </p>
            </div>
            <input
              ref={replaceInputRef}
              type="file"
              accept="audio/*,video/*,.aif,.aiff,.aifc,.ape,.wv,.wma,.ac3,.dts,.amr,.awb,.caf,.au,.snd,.mid,.midi,.mka,.mkv,.mp2,.mpga,.ra,.ram,.voc,.3gp,.3g2,.mov,.avi,.wmv,.m4v,.mpeg,.mpg,.flv"
              onChange={handleReplaceFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={replacing}
              onClick={() => replaceInputRef.current?.click()}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              {replacing ? 'Replacing...' : 'Replace File'}
            </button>
          </div>

          <div>
            <label htmlFor="track-name" className="mb-1.5 block text-[13px] font-medium text-white/80">
              Name
            </label>
            <input
              id="track-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={72}
              required
              className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="track-category" className="mb-1.5 block text-[13px] font-medium text-white/80">
                Category
              </label>
              <select
                id="track-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as MainCategory)}
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
              >
                {CATEGORY_LIST.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="track-subcategory" className="mb-1.5 block text-[13px] font-medium text-white/80">
                Subcategory
              </label>
              <select
                id="track-subcategory"
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
              >
                {CATEGORIES[category].subcategories.map((sub) => (
                  <option key={sub} value={sub}>
                    {getSubcategoryLabel(sub)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-white/80">Playback Deck</span>
              <div className="flex rounded-lg border border-white/10 bg-[#0B0D12] p-1">
                <button
                  type="button"
                  onClick={() => setChannel('bgm')}
                  className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                    channel === 'bgm' ? 'bg-amber-500 text-[#0B0D12]' : 'text-white/65 hover:text-white'
                  }`}
                >
                  Deck A (BGM)
                </button>
                <button
                  type="button"
                  onClick={() => setChannel('dialogue')}
                  className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                    channel === 'dialogue' ? 'bg-cyan-400 text-[#0B0D12]' : 'text-white/65 hover:text-white'
                  }`}
                >
                  Deck B (DLG)
                </button>
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-white/80">
                Keyboard Shortcut
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCapturingKey((v) => !v)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition ${
                    capturingKey
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-white/12 bg-[#0B0D12] text-white hover:border-white/25'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  {capturingKey ? 'Press A-Z / 0-9' : shortcutKey ? `Key: ${shortcutKey}` : 'Assign key'}
                </button>
                {shortcutKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setShortcutKey('');
                      setCapturingKey(false);
                    }}
                    className="rounded-lg border border-white/10 px-2.5 py-2 text-xs text-white/65 hover:bg-white/5 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
              {conflictTrackName && (
                <p className="mt-1 text-[11px] text-amber-300">
                  This key will be reassigned from another sound.
                </p>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[13px]">
              <span className="flex items-center gap-1.5 font-medium text-white/80">
                <Volume2 className="h-3.5 w-3.5 text-white/55" />
                Track Volume
              </span>
              <span className="font-mono tabular-nums text-white/75">{Math.round(volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="console-slider w-full"
            />
          </div>

          <div>
            <span className="mb-2 block text-[13px] font-medium text-white/80">Pad Color</span>
            <div className="flex flex-wrap gap-2">
              {COLOR_KEYS.map((ck) => {
                const pal = PAD_PALETTES[ck];
                const selected = color === ck;
                return (
                  <button
                    key={ck}
                    type="button"
                    aria-label={pal.label}
                    onClick={() => setColor(ck)}
                    className={`h-8 w-8 rounded-lg transition ${pal.swatch} ${
                      selected
                        ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#13161F]'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-white/8 pt-4">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-red-400 transition hover:bg-red-500/10 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDelete(track.id)}
                  className="rounded-lg bg-red-500 px-3 py-2 text-xs font-semibold text-white hover:bg-red-400 whitespace-nowrap"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg px-2.5 py-2 text-xs text-white/65 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-white/80 transition hover:bg-white/5 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 whitespace-nowrap"
              >
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
