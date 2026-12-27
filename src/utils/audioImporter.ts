import { guessMetadataFromFilename } from '../data/categories';
import { AudioChannel, ColorKey, MainCategory, SoundTrack } from '../types/sound';
import { estimateBpmFromSamples } from './bpmDetector';
import { computeBlobAudioHash } from './dedupe';
import { smartClassifyAudio } from './smartClassify';
import { computeWaveformFromSamples } from './synthSamples';
import { transcodeToBrowserAudio } from './browserAudioDecoder';

const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i;
const MEDIA_FILE_EXTENSIONS = /\.(mp3|wav|wave|ogg|oga|m4a|m4b|m4p|mp4|aac|adts|flac|webm|opus|aif|aiff|aifc|ape|wv|wma|asf|ac3|dts|amr|awb|caf|au|snd|mid|midi|mka|mkv|mp2|mpga|oga|ra|ram|voc|3gp|3g2|mov|avi|wmv|m4v|mpeg|mpg|flv)$/i;

function isAppleDoubleArtifact(file: File): boolean {
  const path = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
  const parts = path.split('/');
  const baseName = parts[parts.length - 1] ?? '';
  return parts.includes('__MACOSX') || baseName.startsWith('._') || baseName === '.DS_Store';
}

export function isSupportedAudioFile(file: File): boolean {
  if (isAppleDoubleArtifact(file)) return false;
  if (file.type?.startsWith('audio/') || file.type?.startsWith('video/')) return true;
  return MEDIA_FILE_EXTENSIONS.test(file.name);
}

function readEntryFiles(entry: FileSystemEntry): Promise<File[]> {
  return new Promise((resolve) => {
    if (entry.isFile) {
      (entry as FileSystemFileEntry).file(
        (file) => resolve(isSupportedAudioFile(file) ? [file] : []),
        () => resolve([])
      );
      return;
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const allEntries: FileSystemEntry[] = [];

      const readBatch = () => {
        reader.readEntries(
          async (entries) => {
            if (entries.length === 0) {
              const nested = await Promise.all(allEntries.map(readEntryFiles));
              resolve(nested.flat());
            } else {
              allEntries.push(...entries);
              readBatch();
            }
          },
          () => resolve([])
        );
      };
      readBatch();
      return;
    }
    resolve([]);
  });
}

export async function extractFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const items = dt.items;
  if (items && items.length > 0) {
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as DataTransferItem & {
        webkitGetAsEntry?: () => FileSystemEntry | null;
      };
      if (item.webkitGetAsEntry) {
        const entry = item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }
    if (entries.length > 0) {
      const nested = await Promise.all(entries.map(readEntryFiles));
      const found = nested.flat();
      if (found.length > 0) return found;
    }
  }

  return Array.from(dt.files).filter(isSupportedAudioFile);
}

function getDurationViaAudioElement(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';

    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(0);
    }, 4500);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      cleanup();
      resolve(Number(dur.toFixed(2)));
    };

    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(0);
    };

    audio.src = url;
  });
}

export async function analyzeAudioFile(file: Blob): Promise<{
  duration: number;
  waveform: number[];
  bpm?: number;
}> {
  // Only decode via Web Audio API for reasonably sized files (< 25MB) so browser stays snappy
  if (file.size <= 25 * 1024 * 1024) {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        try {
          const arrayBuffer = await file.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuffer);
          const channelData = decoded.getChannelData(0);
          const waveform = computeWaveformFromSamples(channelData, 40);
          const duration = Number(decoded.duration.toFixed(2));
          const bpm = estimateBpmFromSamples(channelData, decoded.sampleRate);
          await ctx.close();
          return { duration, waveform, bpm };
        } catch {
          await ctx.close().catch(() => {});
        }
      }
    } catch {
      // fall through to HTMLAudioElement metadata scan
    }
  }

  const duration = await getDurationViaAudioElement(file);
  const fallbackWave = Array.from({ length: 40 }, (_, i) =>
    Number((0.32 + Math.abs(Math.sin(i * 0.42)) * 0.44).toFixed(3))
  );
  return { duration, waveform: fallbackWave };
}

export interface ImportOverride {
  category?: MainCategory;
  subcategory?: string;
  channel?: AudioChannel;
  color?: ColorKey;
}

export async function buildTrackFromFile(
  file: File,
  override?: ImportOverride
): Promise<{ track: SoundTrack; blob: Blob }> {
  if (isAppleDoubleArtifact(file)) {
    throw new Error(`Skipped macOS metadata file "${file.name}"; it is not an audio track.`);
  }
  const guessed = guessMetadataFromFilename(file.name);
  let audioBlob: Blob = file;
  let audioFileName = file.name;
  let analysis = await analyzeAudioFile(audioBlob);
  if (analysis.duration <= 0) {
    audioBlob = await transcodeToBrowserAudio(file, file.name);
    audioFileName = `${file.name.replace(/\.[^.]+$/, '')}.mp3`;
    analysis = await analyzeAudioFile(audioBlob);
  }
  const { duration, waveform, bpm } = analysis;
  if (duration <= 0) {
    throw new Error(
      `The browser could not read "${file.name}". The audio may be damaged or use an unsupported codec; convert it to MP3, WAV, M4A, AAC, or OGG and import it again.`
    );
  }
  const audioHash = await computeBlobAudioHash(audioBlob).catch(() => undefined);
  const smart = smartClassifyAudio(guessed.cleanName || file.name, duration);

  const category = override?.category ?? smart.category;
  const subcategory = override?.subcategory ?? smart.subcategory;
  const channel = override?.channel ?? smart.channel;
  const color = override?.color ?? smart.color;

  const id = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const track: SoundTrack = {
    id,
    name: guessed.cleanName,
    category,
    subcategory,
    channel,
    volume: 1,
    duration,
    waveform,
    bpm,
    isFavorite: false,
    isSample: false,
    color,
    fileName: audioFileName,
    mimeType: audioBlob.type || file.type || undefined,
    sizeBytes: audioBlob.size,
    audioHash,
    playCount: 0,
    createdAt: Date.now(),
  };

  return { track, blob: audioBlob };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface ExternalUrlImportOptions extends ImportOverride {
  customName?: string;
}

export async function fetchAudioFromExternalUrl(
  rawUrl: string,
  options?: ExternalUrlImportOptions
): Promise<{ track: SoundTrack; blob: Blob }> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Please enter a valid http:// or https:// direct audio URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// audio links are supported.');
  }

  // Friendly check for webpage links like YouTube/Spotify/Instagram
  const host = parsed.hostname.toLowerCase();
  if (
    host.includes('youtube.com') ||
    host.includes('youtu.be') ||
    host.includes('spotify.com') ||
    host.includes('instagram.com')
  ) {
    throw new Error(
      'Webpage links (YouTube/Spotify/Instagram) cannot be fetched directly. Use a direct .mp3/.wav/.ogg URL or import the downloaded file.'
    );
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);

  let response: Response;
  try {
    response = await fetch(parsed.toString(), {
      method: 'GET',
      mode: 'cors',
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timeout);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Download timed out. Check your connection or try a smaller audio file.');
    }
    throw new Error(
      'Could not download from this URL (CORS blocked or network unreachable). Download the audio file and drag it into the library instead.'
    );
  }
  window.clearTimeout(timeout);

  if (!response.ok) {
    throw new Error(`Server returned HTTP ${response.status}. Check that the audio link is public.`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new Error('That link returned a webpage, not an audio file. Paste a direct .mp3, .wav, .ogg, or .m4a URL.');
  }

  const blob = await response.blob();
  if (blob.size === 0) {
    throw new Error('The downloaded file was empty.');
  }
  if (blob.size > 35 * 1024 * 1024) {
    throw new Error('External file is over 35 MB. Import a shorter clip for smooth offline DJ mixing.');
  }

  const rawSegment = decodeURIComponent(parsed.pathname.split('/').pop() || 'external-audio.mp3');
  const fileName = AUDIO_EXTENSIONS.test(rawSegment) ? rawSegment : `${rawSegment}.mp3`;
  const guessedMime =
    contentType.startsWith('audio/')
      ? contentType.split(';')[0]
      : blob.type.startsWith('audio/')
        ? blob.type
        : 'audio/mpeg';

  const file = new File([blob], fileName, { type: guessedMime });
  const { track } = await buildTrackFromFile(file, options);

  const customName = options?.customName?.trim();
  const smartCustom = customName ? smartClassifyAudio(customName, track.duration) : null;
  const finalTrack: SoundTrack = {
    ...track,
    name: customName || track.name,
    category: options?.category ?? smartCustom?.category ?? track.category,
    subcategory: options?.subcategory ?? smartCustom?.subcategory ?? track.subcategory,
    channel: options?.channel ?? smartCustom?.channel ?? track.channel,
    color: options?.color ?? smartCustom?.color ?? track.color,
    externalUrl: parsed.toString(),
    description: `Imported from ${parsed.hostname}`,
  };

  return { track: finalTrack, blob: file };
}
