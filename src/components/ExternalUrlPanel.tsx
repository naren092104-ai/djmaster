import React, { useState } from 'react';
import { Globe, Loader2, X } from 'lucide-react';
import { CATEGORIES, CATEGORY_LIST, getSubcategoryLabel } from '../data/categories';
import { AudioChannel, MainCategory, SoundTrack } from '../types/sound';
import { fetchAudioFromExternalUrl } from '../utils/audioImporter';

interface ExternalUrlPanelProps {
  onImported: (track: SoundTrack, blob: Blob, loadDeck?: AudioChannel) => Promise<void>;
  onClose?: () => void;
  onOpenClipper?: () => void;
  defaultCategory?: MainCategory;
  defaultDeck?: AudioChannel | 'auto';
  compact?: boolean;
}

export const ExternalUrlPanel: React.FC<ExternalUrlPanelProps> = ({
  onImported,
  onClose,
  onOpenClipper,
  defaultCategory = 'mass_bgm',
  defaultDeck = 'auto',
  compact = false,
}) => {
  const [urlText, setUrlText] = useState('');
  const [customName, setCustomName] = useState('');
  const [category, setCategory] = useState<MainCategory>(defaultCategory);
  const [subcategory, setSubcategory] = useState<string>(CATEGORIES[defaultCategory].subcategories[0]);
  const [targetDeck, setTargetDeck] = useState<AudioChannel | 'auto'>(defaultDeck);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSummary(null);

    const links = urlText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (links.length === 0) {
      setError('Paste one or more direct audio links (.mp3, .wav, .ogg, .m4a).');
      return;
    }

    setLoading(true);
    let ok = 0;
    const errors: string[] = [];

    try {
      const channel = targetDeck === 'auto' ? CATEGORIES[category].defaultChannel : targetDeck;
      for (let i = 0; i < links.length; i++) {
        setProgress(`Extracting ${i + 1} of ${links.length}...`);
        try {
          const { track, blob } = await fetchAudioFromExternalUrl(links[i], {
            customName: links.length === 1 ? customName : undefined,
            category,
            subcategory,
            channel,
          });
          await onImported(
            track,
            blob,
            i === 0 && targetDeck !== 'auto' ? targetDeck : undefined
          );
          ok++;
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed to extract link #${i + 1}.`
          );
        }
      }

      if (ok > 0 && errors.length === 0) {
        setUrlText('');
        setCustomName('');
        if (links.length > 1) {
          setSummary(`Extracted ${ok} audio link${ok === 1 ? '' : 's'} and saved offline.`);
        } else {
          onClose?.();
        }
      } else if (ok > 0 && errors.length > 0) {
        setSummary(`Extracted ${ok} link${ok === 1 ? '' : 's'}.`);
        setError(errors[0]);
      } else {
        setError(errors[0] ?? 'Could not extract audio from the provided link(s).');
      }
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-xl border border-white/12 bg-[#13161F] ${compact ? 'p-4' : 'p-5'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300">
            <Globe className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-white">
              Extract from External Audio Links
            </h3>
            <p className="text-xs text-white/55">
              Paste one or multiple direct .mp3, .wav, .ogg, .m4a, or .flac links (one per line). Duplicates merge automatically.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close external URL panel"
            className="rounded-lg p-1 text-white/45 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[1.6fr_1fr]">
        <div>
          <label htmlFor="ext-audio-url" className="mb-1 block text-xs font-medium text-white/70">
            Direct Audio Link(s)
          </label>
          <textarea
            id="ext-audio-url"
            rows={2}
            value={urlText}
            onChange={(e) => {
              setUrlText(e.target.value);
              if (error) setError(null);
            }}
            placeholder={'https://example.com/bgm-1.mp3\nhttps://example.com/counter-2.wav'}
            className="w-full resize-y rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="ext-audio-name" className="mb-1 block text-xs font-medium text-white/70">
            Track Name (single link only)
          </label>
          <input
            id="ext-audio-name"
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            maxLength={72}
            placeholder="e.g. Award Entry BGM"
            className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-cyan-400 focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-[140px] flex-1">
          <label htmlFor="ext-cat" className="mb-1 block text-xs font-medium text-white/70">
            Category
          </label>
          <select
            id="ext-cat"
            value={category}
            onChange={(e) => {
              const next = e.target.value as MainCategory;
              setCategory(next);
              setSubcategory(CATEGORIES[next].subcategories[0]);
            }}
            className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            {CATEGORY_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[140px] flex-1">
          <label htmlFor="ext-sub" className="mb-1 block text-xs font-medium text-white/70">
            Subcategory
          </label>
          <select
            id="ext-sub"
            value={subcategory}
            onChange={(e) => setSubcategory(e.target.value)}
            className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            {CATEGORIES[category].subcategories.map((s) => (
              <option key={s} value={s}>
                {getSubcategoryLabel(s)}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[130px]">
          <label htmlFor="ext-deck" className="mb-1 block text-xs font-medium text-white/70">
            After Extract
          </label>
          <select
            id="ext-deck"
            value={targetDeck}
            onChange={(e) => setTargetDeck(e.target.value as AudioChannel | 'auto')}
            className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="auto">Save to Library</option>
            <option value="bgm">Load to Deck A</option>
            <option value="dialogue">Load to Deck B</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex shrink-0 items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-cyan-300 disabled:opacity-50 whitespace-nowrap"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
          {progress ?? 'Extract & Save'}
        </button>
      </div>

      {summary && (
        <p className="mt-3 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {summary}
        </p>
      )}

      {error && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          <span>{error}</span>
          {onOpenClipper && (
            <button
              type="button"
              onClick={onOpenClipper}
              className="shrink-0 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-[#0B0D12] hover:bg-amber-400 whitespace-nowrap"
            >
              Open Split Audio
            </button>
          )}
        </div>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-white/45">
        Works with public direct audio links (your own hosting, Internet Archive, Wikimedia Commons, or royalty-free CDNs). Streaming apps like YouTube, Spotify, and Instagram block direct extraction — drop any downloaded MP3/WAV files directly onto the decks or Library instead.
      </p>
    </form>
  );
};
