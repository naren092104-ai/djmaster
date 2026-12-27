import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Flag,
  Globe,
  Loader2,
  Pause,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { CATEGORIES, CATEGORY_LIST, getSubcategoryLabel } from '../data/categories';
import { AudioChannel, MainCategory, SoundTrack } from '../types/sound';
import {
  AudioSegment,
  computeDetailedWaveform,
  decodeBlobToAudioBuffer,
  detectSilenceSegments,
  encodeBufferSliceToWav,
} from '../utils/audioClipper';
import {
  analyzeAudioFile,
  fetchAudioFromExternalUrl,
  formatDuration,
  isSupportedAudioFile,
} from '../utils/audioImporter';
import { getAudioBlob } from '../utils/db';

interface AudioClipperViewProps {
  tracks: SoundTrack[];
  initialTrackId?: string | null;
  onSaveClip: (track: SoundTrack, blob: Blob) => Promise<void>;
  onTriggerTrack: (track: SoundTrack) => void;
  onLoadToDeck: (channel: AudioChannel, track: SoundTrack) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

type SplitSensitivity = 'tight' | 'normal' | 'loose';

const SENSITIVITY_PARAMS: Record<
  SplitSensitivity,
  { silenceDb: number; minSilenceSec: number; minClipSec: number; label: string }
> = {
  tight: { silenceDb: -28, minSilenceSec: 0.3, minClipSec: 0.5, label: 'Tight (short pauses)' },
  normal: { silenceDb: -32, minSilenceSec: 0.5, minClipSec: 0.8, label: 'Normal' },
  loose: { silenceDb: -38, minSilenceSec: 0.9, minClipSec: 1.5, label: 'Loose (longer gaps)' },
};

export const AudioClipperView: React.FC<AudioClipperViewProps> = ({
  tracks,
  initialTrackId,
  onSaveClip,
  onTriggerTrack,
  onLoadToDeck,
  onNotify,
}) => {
  const [sourceName, setSourceName] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [loadingSource, setLoadingSource] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [extUrl, setExtUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playingSelection, setPlayingSelection] = useState(false);

  const [sensitivity, setSensitivity] = useState<SplitSensitivity>('normal');
  const [detected, setDetected] = useState<AudioSegment[]>([]);

  const [clipName, setClipName] = useState('');
  const [category, setCategory] = useState<MainCategory>('counter_dialogue');
  const [subcategory, setSubcategory] = useState<string>(CATEGORIES.counter_dialogue.subcategories[0]);
  const [channel, setChannel] = useState<AudioChannel>('dialogue');
  const [shortcutKey, setShortcutKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);

  const [createdClips, setCreatedClips] = useState<SoundTrack[]>([]);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draggingHandleRef = useRef<'start' | 'end' | null>(null);
  const stopAtRef = useRef<number | null>(null);

  useEffect(() => {
    const el = new Audio();
    el.preload = 'auto';
    audioElRef.current = el;

    el.onended = () => {
      setIsPlaying(false);
      setPlayingSelection(false);
      stopAtRef.current = null;
    };

    return () => {
      el.pause();
      el.src = '';
      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const el = audioElRef.current;
      if (el) {
        const ct = el.currentTime;
        setCurrentTime(ct);
        if (stopAtRef.current !== null && ct >= stopAtRef.current) {
          el.pause();
          stopAtRef.current = null;
          setIsPlaying(false);
          setPlayingSelection(false);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const loadBlobIntoClipper = useCallback(async (blob: Blob, name: string) => {
    setLoadingSource(true);
    setLoadError(null);
    setDetected([]);
    setIsPlaying(false);
    setPlayingSelection(false);
    stopAtRef.current = null;

    if (audioElRef.current) {
      audioElRef.current.pause();
    }

    try {
      const decoded = await decodeBlobToAudioBuffer(blob);
      const wave = computeDetailedWaveform(decoded, 160);

      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(blob);
      sourceUrlRef.current = nextUrl;

      if (audioElRef.current) {
        audioElRef.current.src = nextUrl;
        audioElRef.current.currentTime = 0;
      }

      setSourceUrl(nextUrl);
      setSourceName(name);
      setAudioBuffer(decoded);
      setWaveform(wave);
      setStartSec(0);
      setEndSec(Number(Math.min(decoded.duration, 10).toFixed(2)));
      setCurrentTime(0);
      const base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setClipName(`${base} - Clip 1`);
    } catch {
      setLoadError(
        'Could not decode this audio file for splitting. Try an MP3, WAV, OGG, or M4A file.'
      );
    } finally {
      setLoadingSource(false);
    }
  }, []);

  // Load initial track when user clicks "Split" from Library
  useEffect(() => {
    if (!initialTrackId) return;
    const match = tracks.find((t) => t.id === initialTrackId);
    if (!match) return;
    getAudioBlob(match.id).then((blob) => {
      if (blob) {
        loadBlobIntoClipper(blob, match.name);
      }
    });
  }, [initialTrackId, loadBlobIntoClipper, tracks]);

  const handleLoadUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadError(null);
    const trimmed = extUrl.trim();
    if (!trimmed) return;

    const lower = trimmed.toLowerCase();
    if (
      lower.includes('youtube.com') ||
      lower.includes('youtu.be') ||
      lower.includes('music.youtube.com') ||
      lower.includes('spotify.com') ||
      lower.includes('instagram.com')
    ) {
      setLoadError(
        'YouTube, Spotify, and Instagram links cannot be extracted or split directly in the browser due to platform and copyright restrictions. Drop the downloaded MP3/WAV/M4A file below to slice it into individual BGMs and Counter Dialogues.'
      );
      return;
    }

    setLoadingSource(true);
    try {
      const { track, blob } = await fetchAudioFromExternalUrl(trimmed);
      await loadBlobIntoClipper(blob, track.name);
      setExtUrl('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not fetch audio from that URL.');
      setLoadingSource(false);
    }
  };

  const handleFilePick = async (files: File[]) => {
    const valid = files.find(isSupportedAudioFile);
    if (!valid) {
      setLoadError('Please select a valid audio file (MP3, WAV, OGG, M4A, FLAC, AAC, OPUS).');
      return;
    }
    await loadBlobIntoClipper(valid, valid.name);
  };

  const duration = audioBuffer?.duration ?? 0;

  const stopPlayback = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    stopAtRef.current = null;
    setIsPlaying(false);
    setPlayingSelection(false);
  };

  const playFull = async () => {
    const el = audioElRef.current;
    if (!el || !sourceUrl) return;
    if (isPlaying && !playingSelection) {
      stopPlayback();
      return;
    }
    stopAtRef.current = null;
    setPlayingSelection(false);
    if (el.currentTime >= duration - 0.1) el.currentTime = 0;
    try {
      await el.play();
      setIsPlaying(true);
    } catch {
      onNotify('Click once on the page to allow audio playback.', 'error');
    }
  };

  const playSelection = async () => {
    const el = audioElRef.current;
    if (!el || !sourceUrl) return;
    if (isPlaying && playingSelection) {
      stopPlayback();
      return;
    }
    el.currentTime = Math.max(0, startSec);
    stopAtRef.current = Math.max(startSec + 0.1, endSec);
    setCurrentTime(startSec);
    setPlayingSelection(true);
    try {
      await el.play();
      setIsPlaying(true);
    } catch {
      onNotify('Could not play selection.', 'error');
    }
  };

  const runAutoDetect = () => {
    if (!audioBuffer) return;
    const params = SENSITIVITY_PARAMS[sensitivity];
    const segs = detectSilenceSegments(audioBuffer, {
      silenceDb: params.silenceDb,
      minSilenceSec: params.minSilenceSec,
      minClipSec: params.minClipSec,
    });
    setDetected(segs);
    if (segs.length === 0) {
      onNotify('No silence gaps found. Try Tight sensitivity or drag the start/end handles manually.');
    } else {
      setStartSec(segs[0].start);
      setEndSec(segs[0].end);
      onNotify(`Detected ${segs.length} separate clip${segs.length === 1 ? '' : 's'}!`);
    }
  };

  const buildAndSaveClip = async (
    sSec: number,
    eSec: number,
    name: string,
    clipCat: MainCategory,
    clipSub: string,
    clipChannel: AudioChannel,
    key?: string
  ): Promise<SoundTrack> => {
    if (!audioBuffer) throw new Error('No audio loaded.');
    const wavBlob = encodeBufferSliceToWav(audioBuffer, sSec, eSec);
    const file = new File([wavBlob], `${name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.wav`, {
      type: 'audio/wav',
    });
    const { duration: clipDur, waveform: clipWave } = await analyzeAudioFile(file);
    const catMeta = CATEGORIES[clipCat];
    const newTrack: SoundTrack = {
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      category: clipCat,
      subcategory: clipSub,
      channel: clipChannel,
      volume: 1,
      duration: clipDur || Number((eSec - sSec).toFixed(2)),
      waveform: clipWave,
      isFavorite: false,
      isSample: false,
      shortcutKey: key?.trim().toUpperCase().slice(0, 1) || undefined,
      color: catMeta.defaultColor,
      fileName: file.name,
      mimeType: 'audio/wav',
      sizeBytes: wavBlob.size,
      playCount: 0,
      createdAt: Date.now(),
      description: `Clipped from ${sourceName} (${formatDuration(sSec)}–${formatDuration(eSec)})`,
    };
    await onSaveClip(newTrack, wavBlob);
    return newTrack;
  };

  const handleSaveCurrentClip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioBuffer || endSec <= startSec + 0.05) return;
    const finalName = clipName.trim() || `${sourceName} Clip`;
    setSaving(true);
    try {
      const saved = await buildAndSaveClip(
        startSec,
        endSec,
        finalName,
        category,
        subcategory,
        channel,
        shortcutKey
      );
      setCreatedClips((prev) => [saved, ...prev]);
      const base = sourceName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setClipName(`${base} - Clip ${createdClips.length + 2}`);
      setShortcutKey('');
      onNotify(`Saved "${saved.name}" to your soundboard & DJ crate!`);
    } catch {
      onNotify('Failed to save clip.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleBatchAddAll = async () => {
    if (!audioBuffer || detected.length === 0) return;
    setBatchSaving(true);
    try {
      const base = sourceName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const added: SoundTrack[] = [];
      for (let i = 0; i < detected.length; i++) {
        const seg = detected[i];
        const saved = await buildAndSaveClip(
          seg.start,
          seg.end,
          `${base} ${i + 1}`,
          category,
          subcategory,
          channel
        );
        added.push(saved);
      }
      setCreatedClips((prev) => [...added.reverse(), ...prev]);
      onNotify(`Split & saved all ${added.length} clips as separate pads!`);
    } catch {
      onNotify('Batch clip import failed.', 'error');
    } finally {
      setBatchSaving(false);
    }
  };

  const getRatioFromPointer = (clientX: number): number => {
    const rect = timelineRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandleRef.current || !audioBuffer) return;
    const sec = Number((getRatioFromPointer(e.clientX) * duration).toFixed(2));
    if (draggingHandleRef.current === 'start') {
      setStartSec(Math.min(sec, Math.max(0, endSec - 0.15)));
    } else {
      setEndSec(Math.max(sec, Math.min(duration, startSec + 0.15)));
    }
  };

  const handleTimelinePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingHandleRef.current) {
      draggingHandleRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const startPct = duration > 0 ? (startSec / duration) * 100 : 0;
  const endPct = duration > 0 ? (endSec / duration) * 100 : 0;
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-white">
          Split &amp; Clip Audio
        </h1>
        <p className="mt-1.5 max-w-2xl text-[15px] text-white/60">
          Turn any long BGM jukebox or comedy dialogue compilation into separate one-tap pads for your soundboard and DJ Mixer.
        </p>
      </div>

      {/* Load Long Audio Source */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          await handleFilePick(Array.from(e.dataTransfer.files));
        }}
        className={`rounded-2xl border-2 border-dashed p-5 transition ${
          isDraggingFile
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-white/14 bg-[#13161F]'
        }`}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              {sourceName ? `Loaded: ${sourceName}` : 'Drop a long MP3, WAV, OGG, or M4A file here'}
            </h2>
            <p className="mt-0.5 text-xs text-white/55">
              {audioBuffer
                ? `Duration ${formatDuration(duration)} · ${audioBuffer.sampleRate} Hz · ${audioBuffer.numberOfChannels}ch`
                : 'Drag in a downloaded audio file or pick any track from your library to slice into pads.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*,.aif,.aiff,.aifc,.ape,.wv,.wma,.ac3,.dts,.amr,.awb,.caf,.au,.snd,.mid,.midi,.mka,.mkv,.mp2,.mpga,.ra,.ram,.voc,.3gp,.3g2,.mov,.avi,.wmv,.m4v,.mpeg,.mpg,.flv"
              className="hidden"
              onChange={(e) => {
                handleFilePick(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loadingSource}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
            >
              {loadingSource ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              Choose Audio File
            </button>

            {tracks.length > 0 && (
              <select
                aria-label="Pick track from library to split"
                defaultValue=""
                onChange={async (e) => {
                  const id = e.target.value;
                  e.target.value = '';
                  const found = tracks.find((t) => t.id === id);
                  if (!found) return;
                  const blob = await getAudioBlob(found.id);
                  if (blob) loadBlobIntoClipper(blob, found.name);
                  else onNotify('Could not read audio data for that track.', 'error');
                }}
                className="rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-2 text-xs font-medium text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="" disabled>
                  Load from Library...
                </option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({formatDuration(t.duration)})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Optional direct audio URL (tucked away so it isn't mistaken for a YouTube downloader) */}
        <div className="mt-4 border-t border-white/8 pt-3.5">
          <button
            type="button"
            onClick={() => setShowUrlInput((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-medium text-white/55 transition hover:text-cyan-300"
          >
            <Globe className="h-3.5 w-3.5" />
            {showUrlInput ? 'Hide direct audio URL input' : 'Or load direct .mp3 / .wav URL'}
          </button>

          {showUrlInput && (
            <div className="mt-2.5 space-y-2">
              <form onSubmit={handleLoadUrl} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Globe className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-white/40" />
                  <input
                    type="url"
                    value={extUrl}
                    onChange={(e) => {
                      setExtUrl(e.target.value);
                      if (loadError) setLoadError(null);
                    }}
                    placeholder="https://example.com/audio.mp3"
                    className="w-full rounded-lg border border-white/12 bg-[#0B0D12] py-2 pl-9 pr-3 text-xs text-white placeholder:text-white/35 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loadingSource}
                  className="shrink-0 rounded-lg border border-cyan-400/35 bg-cyan-400/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-400/25 disabled:opacity-50 whitespace-nowrap"
                >
                  Load URL
                </button>
              </form>
              <p className="text-[11px] text-white/45">
                Direct public CORS-enabled .mp3 / .wav / .ogg / .m4a links only — YouTube, Spotify, and Instagram links are not supported in the browser.
              </p>
            </div>
          )}
        </div>

        {loadError && (
          <p className="mt-3 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
            {loadError}
          </p>
        )}
      </div>

      {/* Interactive Waveform Clipper & Auto-Split */}
      {audioBuffer && (
        <div className="space-y-5 rounded-2xl border border-white/10 bg-[#13161F] p-5">
          {/* Timeline */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono tabular-nums text-white/75">
                Selection: <strong className="text-amber-300">{formatDuration(startSec)}</strong> →{' '}
                <strong className="text-amber-300">{formatDuration(endSec)}</strong>{' '}
                <span className="text-white/45">({(endSec - startSec).toFixed(1)}s)</span>
              </span>
              <span className="font-mono tabular-nums text-white/55">
                Playhead: {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>
            </div>

            <div
              ref={timelineRef}
              onPointerMove={handleTimelinePointerMove}
              onPointerUp={handleTimelinePointerUp}
              onPointerCancel={handleTimelinePointerUp}
              onClick={(e) => {
                if (!audioElRef.current || !duration) return;
                const sec = getRatioFromPointer(e.clientX) * duration;
                audioElRef.current.currentTime = sec;
                setCurrentTime(sec);
              }}
              className="relative flex h-28 cursor-pointer select-none items-center gap-[2px] overflow-hidden rounded-xl border border-white/10 bg-[#0B0D12] px-1"
            >
              {/* Auto-detected segment markers */}
              {detected.map((seg) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStartSec(seg.start);
                    setEndSec(seg.end);
                  }}
                  title={`Click to select ${formatDuration(seg.start)}–${formatDuration(seg.end)}`}
                  style={{
                    left: `${(seg.start / duration) * 100}%`,
                    width: `${Math.max(0.5, ((seg.end - seg.start) / duration) * 100)}%`,
                  }}
                  className="pointer-events-auto absolute inset-y-1 rounded-sm border border-cyan-400/25 bg-cyan-400/8 transition hover:bg-cyan-400/20"
                />
              ))}

              {/* Active Selection Overlay */}
              <div
                style={{
                  left: `${startPct}%`,
                  width: `${Math.max(0.5, endPct - startPct)}%`,
                }}
                className="pointer-events-none absolute inset-y-0 border-x-2 border-amber-400 bg-amber-500/18"
              />

              {/* Waveform Bars */}
              {waveform.map((amp, i) => {
                const barPct = (i / waveform.length) * 100;
                const inRange = barPct >= startPct && barPct <= endPct;
                return (
                  <span
                    key={i}
                    style={{ height: `${Math.max(10, Math.round(amp * 88))}%` }}
                    className={`pointer-events-none relative z-10 flex-1 rounded-full ${
                      inRange ? 'bg-amber-400' : 'bg-white/22'
                    }`}
                  />
                );
              })}

              {/* Draggable Start Handle */}
              <div
                role="slider"
                aria-label="Clip start handle"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  draggingHandleRef.current = 'start';
                }}
                style={{ left: `${startPct}%` }}
                className="absolute inset-y-0 z-20 w-3 -translate-x-1/2 cursor-ew-resize bg-amber-400/0 hover:bg-amber-400/25"
              >
                <div className="mx-auto h-full w-1 bg-amber-400" />
              </div>

              {/* Draggable End Handle */}
              <div
                role="slider"
                aria-label="Clip end handle"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  draggingHandleRef.current = 'end';
                }}
                style={{ left: `${endPct}%` }}
                className="absolute inset-y-0 z-20 w-3 -translate-x-1/2 cursor-ew-resize bg-amber-400/0 hover:bg-amber-400/25"
              >
                <div className="mx-auto h-full w-1 bg-amber-400" />
              </div>

              {/* Playhead Line */}
              <div
                aria-hidden="true"
                style={{ left: `${playheadPct}%` }}
                className="pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-white shadow"
              />
            </div>
          </div>

          {/* Transport + Start/End Controls + Auto-Split */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={playSelection}
                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 whitespace-nowrap"
              >
                {isPlaying && playingSelection ? (
                  <Pause className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                Preview Clip
              </button>
              <button
                type="button"
                onClick={playFull}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/6 px-3 py-2 text-xs font-semibold text-white hover:bg-white/12 whitespace-nowrap"
              >
                {isPlaying && !playingSelection ? (
                  <Pause className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                Play Full
              </button>
              <button
                type="button"
                onClick={stopPlayback}
                disabled={!isPlaying}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/8 text-white/80 hover:bg-white/15 disabled:opacity-35"
                aria-label="Stop preview"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => setStartSec(Number(Math.min(currentTime, endSec - 0.15).toFixed(2)))}
                className="flex items-center gap-1 rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-1.5 text-xs font-medium text-white/85 hover:border-amber-400/50"
              >
                <Flag className="h-3 w-3 text-amber-400" />
                Set Start
              </button>
              <button
                type="button"
                onClick={() => setEndSec(Number(Math.max(currentTime, startSec + 0.15).toFixed(2)))}
                className="flex items-center gap-1 rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-1.5 text-xs font-medium text-white/85 hover:border-amber-400/50"
              >
                <Flag className="h-3 w-3 text-cyan-400" />
                Set End
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Silence detection sensitivity"
                value={sensitivity}
                onChange={(e) => setSensitivity(e.target.value as SplitSensitivity)}
                className="rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                {(Object.keys(SENSITIVITY_PARAMS) as SplitSensitivity[]).map((k) => (
                  <option key={k} value={k}>
                    {SENSITIVITY_PARAMS[k].label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={runAutoDetect}
                className="flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-400/15 px-3 py-1.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-400/25 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Auto-Split by Silence
              </button>
            </div>
          </div>

          {/* Save Current Slice Form */}
          <form onSubmit={handleSaveCurrentClip} className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
            <div className="md:col-span-3">
              <label htmlFor="clip-name" className="mb-1 block text-xs font-medium text-white/75">
                Clip Name
              </label>
              <input
                id="clip-name"
                type="text"
                value={clipName}
                onChange={(e) => setClipName(e.target.value)}
                required
                maxLength={72}
                placeholder="e.g. Vadivelu Counter 1"
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="clip-cat" className="mb-1 block text-xs font-medium text-white/75">
                Category
              </label>
              <select
                id="clip-cat"
                value={category}
                onChange={(e) => {
                  const next = e.target.value as MainCategory;
                  setCategory(next);
                  setSubcategory(CATEGORIES[next].subcategories[0]);
                  setChannel(CATEGORIES[next].defaultChannel);
                }}
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                {CATEGORY_LIST.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="clip-sub" className="mb-1 block text-xs font-medium text-white/75">
                Subcategory
              </label>
              <select
                id="clip-sub"
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                {CATEGORIES[category].subcategories.map((s) => (
                  <option key={s} value={s}>
                    {getSubcategoryLabel(s)}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="clip-deck" className="mb-1 block text-xs font-medium text-white/75">
                Default Deck
              </label>
              <select
                id="clip-deck"
                value={channel}
                onChange={(e) => setChannel(e.target.value as AudioChannel)}
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="bgm">Deck A (BGM)</option>
                <option value="dialogue">Deck B (Dialogue)</option>
              </select>
            </div>

            <div className="md:col-span-1">
              <label htmlFor="clip-key" className="mb-1 block text-xs font-medium text-white/75">
                Key
              </label>
              <input
                id="clip-key"
                type="text"
                maxLength={1}
                value={shortcutKey}
                onChange={(e) => setShortcutKey(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
                placeholder="—"
                className="w-full rounded-lg border border-white/12 bg-[#0B0D12] px-2 py-2 text-center font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-[#0B0D12] transition hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
                Save Clip
              </button>
            </div>
          </form>

          {/* Auto-Detected Segments Strip */}
          {detected.length > 0 && (
            <div className="space-y-3 border-t border-white/8 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  Detected Segments ({detected.length})
                </h3>
                <button
                  type="button"
                  disabled={batchSaving}
                  onClick={handleBatchAddAll}
                  className="flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-[#0B0D12] transition hover:bg-cyan-300 disabled:opacity-50 whitespace-nowrap"
                >
                  {batchSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Add All {detected.length} as Pads
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {detected.map((seg, idx) => {
                  const selected =
                    Math.abs(startSec - seg.start) < 0.05 && Math.abs(endSec - seg.end) < 0.05;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        setStartSec(seg.start);
                        setEndSec(seg.end);
                        const base = sourceName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
                        setClipName(`${base} ${idx + 1}`);
                      }}
                      className={`rounded-lg border px-3 py-2 text-left transition ${
                        selected
                          ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                          : 'border-white/10 bg-[#0B0D12] text-white/75 hover:border-white/25'
                      }`}
                    >
                      <p className="text-xs font-bold">Clip {idx + 1}</p>
                      <p className="font-mono text-[11px] tabular-nums text-white/50">
                        {formatDuration(seg.start)}–{formatDuration(seg.end)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clips Created This Session */}
      {createdClips.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#13161F] p-5">
          <h2 className="mb-3 font-display text-base font-bold text-white">
            Clips Created This Session ({createdClips.length})
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {createdClips.map((clip) => (
              <div
                key={clip.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0B0D12] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{clip.name}</p>
                  <p className="text-[11px] text-white/50">
                    {getSubcategoryLabel(clip.subcategory)} ·{' '}
                    <span className="font-mono tabular-nums">{formatDuration(clip.duration)}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onTriggerTrack(clip)}
                    aria-label={`Play ${clip.name}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20"
                  >
                    <Play className="h-3 w-3 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadToDeck('bgm', clip)}
                    className="rounded-md border border-amber-400/30 bg-amber-500/12 px-2 py-1 font-mono text-[10px] font-bold text-amber-300 hover:bg-amber-500 hover:text-[#0B0D12]"
                  >
                    A
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadToDeck('dialogue', clip)}
                    className="rounded-md border border-cyan-400/30 bg-cyan-400/12 px-2 py-1 font-mono text-[10px] font-bold text-cyan-300 hover:bg-cyan-400 hover:text-[#0B0D12]"
                  >
                    B
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
