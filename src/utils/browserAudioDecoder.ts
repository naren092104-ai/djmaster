import type { FFmpeg } from '@ffmpeg/ffmpeg';

const FFMPEG_CORE_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/esm';
let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoad: Promise<FFmpeg> | null = null;
let conversionQueue: Promise<void> = Promise.resolve();
let ffmpegLogs: string[] = [];

async function getFfmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance) return ffmpegInstance;
  if (!ffmpegLoad) {
    ffmpegLoad = (async () => {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg');
      const ffmpeg = new FFmpeg();
      ffmpeg.on('log', ({ message }) => {
        ffmpegLogs.push(message);
        if (ffmpegLogs.length > 40) ffmpegLogs.shift();
      });
      const [coreURL, wasmURL] = await Promise.all([
        fetch(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, { mode: 'cors' }),
        fetch(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, { mode: 'cors' }),
      ]).then(async ([coreResponse, wasmResponse]) => {
        if (!coreResponse.ok || !wasmResponse.ok) {
          throw new Error('Could not download the browser audio decoder. Check your internet connection and try again.');
        }
        const [coreBlob, wasmBlob] = await Promise.all([coreResponse.blob(), wasmResponse.blob()]);
        return [URL.createObjectURL(coreBlob), URL.createObjectURL(wasmBlob)] as const;
      });
      try {
        await ffmpeg.load({ coreURL, wasmURL });
      } finally {
        URL.revokeObjectURL(coreURL);
        URL.revokeObjectURL(wasmURL);
      }
      ffmpegInstance = ffmpeg;
      return ffmpeg;
    })().catch((error: unknown) => {
      ffmpegLoad = null;
      throw error;
    });
  }
  return ffmpegLoad;
}

export function transcodeToBrowserAudio(blob: Blob, fileName?: string): Promise<Blob> {
  const job = conversionQueue.then(async () => {
    if (blob.size < 64) {
      throw new Error(`"${fileName || 'Audio file'}" is empty or incomplete.`);
    }
    const ffmpeg = await getFfmpeg();
    const extension = fileName?.match(/\.([a-z\d]{1,8})$/i)?.[1]?.toLowerCase() ?? 'bin';
    const inputName = `source.${extension}`;
    const outputName = 'browser-playable.mp3';

    try {
      ffmpegLogs = [];
      await ffmpeg.writeFile(inputName, new Uint8Array(await blob.arrayBuffer()));
      const exitCode = await ffmpeg.exec([
        '-i', inputName,
        '-map', '0:a:0',
        '-vn',
        '-ac', '2',
        '-ar', '44100',
        '-c:a', 'libmp3lame',
        '-b:a', '192k',
        outputName,
      ]);
      if (exitCode !== 0) {
        const detail = ffmpegLogs
          .filter((line) => /error|invalid|unsupported|failed|not found|decoder|stream|audio/i.test(line))
          .slice(-2)
          .join(' ')
          .slice(0, 320);
        throw new Error(
          `Could not decode "${fileName || 'audio file'}"${detail ? `: ${detail}` : '. The file may be incomplete, DRM-protected, or use an unsupported codec.'}`
        );
      }
      const output = await ffmpeg.readFile(outputName);
      if (typeof output === 'string' || output.length === 0) {
        throw new Error('The browser decoder produced an empty audio file.');
      }
      const bytes = new Uint8Array(output);
      return new Blob([bytes.buffer], { type: 'audio/mpeg' });
    } finally {
      await ffmpeg.deleteFile(inputName).catch(() => {});
      await ffmpeg.deleteFile(outputName).catch(() => {});
    }
  });

  conversionQueue = job.then(() => undefined, () => undefined);
  return job;
}
