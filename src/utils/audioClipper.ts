export interface AudioSegment {
  id: string;
  start: number;
  end: number;
}

export async function decodeBlobToAudioBuffer(blob: Blob): Promise<AudioBuffer> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function computeDetailedWaveform(buffer: AudioBuffer, buckets = 160): number[] {
  const channel = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / buckets));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(channel[j]);
      if (abs > peak) peak = abs;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Number(Math.max(0.06, Math.min(1, p / maxPeak)).toFixed(3)));
}

export function encodeBufferSliceToWav(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number
): Blob {
  const sampleRate = buffer.sampleRate;
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const safeStart = Math.max(0, Math.min(buffer.duration, startSec));
  const safeEnd = Math.max(safeStart + 0.05, Math.min(buffer.duration, endSec));

  const startFrame = Math.floor(safeStart * sampleRate);
  const endFrame = Math.min(buffer.length, Math.ceil(safeEnd * sampleRate));
  const numFrames = Math.max(1, endFrame - startFrame);

  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // Standard RIFF/WAVE header
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  // Tiny 8ms fade-in/out to prevent clicks/pops on hard cuts
  const fadeFrames = Math.min(Math.floor(sampleRate * 0.008), Math.floor(numFrames / 4));
  let offset = 44;

  for (let i = 0; i < numFrames; i++) {
    let env = 1;
    if (fadeFrames > 0) {
      if (i < fadeFrames) env = i / fadeFrames;
      else if (i > numFrames - fadeFrames) env = (numFrames - i) / fadeFrames;
    }

    const srcIdx = startFrame + i;
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][srcIdx] * env));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export function detectSilenceSegments(
  buffer: AudioBuffer,
  options?: {
    silenceDb?: number; // e.g., -34 dB
    minSilenceSec?: number; // e.g., 0.45s gap splits clips
    minClipSec?: number; // e.g., 0.8s minimum clip length
    paddingSec?: number;
  }
): AudioSegment[] {
  const silenceDb = options?.silenceDb ?? -32;
  const minSilenceSec = options?.minSilenceSec ?? 0.45;
  const minClipSec = options?.minClipSec ?? 0.7;
  const paddingSec = options?.paddingSec ?? 0.08;

  const threshold = Math.pow(10, silenceDb / 20);
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const windowSize = Math.max(1, Math.floor(sampleRate * 0.05)); // 50ms analysis window
  const totalWindows = Math.floor(data.length / windowSize);

  const isLoud: boolean[] = new Array(totalWindows);
  for (let w = 0; w < totalWindows; w++) {
    const start = w * windowSize;
    let sumSq = 0;
    for (let j = 0; j < windowSize; j++) {
      const v = data[start + j];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / windowSize);
    isLoud[w] = rms >= threshold;
  }

  const minSilenceWindows = Math.max(1, Math.round(minSilenceSec / 0.05));
  const rawSegments: AudioSegment[] = [];

  let inSeg = false;
  let segStartW = 0;
  let silentRun = 0;
  let lastLoudW = 0;

  for (let w = 0; w < totalWindows; w++) {
    if (isLoud[w]) {
      if (!inSeg) {
        inSeg = true;
        segStartW = w;
      }
      silentRun = 0;
      lastLoudW = w;
    } else if (inSeg) {
      silentRun++;
      if (silentRun >= minSilenceWindows) {
        const start = Math.max(0, segStartW * 0.05 - paddingSec);
        const end = Math.min(buffer.duration, (lastLoudW + 1) * 0.05 + paddingSec);
        if (end - start >= minClipSec) {
          rawSegments.push({
            id: `seg_${rawSegments.length + 1}_${Math.round(start * 100)}`,
            start: Number(start.toFixed(2)),
            end: Number(end.toFixed(2)),
          });
        }
        inSeg = false;
        silentRun = 0;
      }
    }
  }

  if (inSeg) {
    const start = Math.max(0, segStartW * 0.05 - paddingSec);
    const end = Math.min(buffer.duration, (lastLoudW + 1) * 0.05 + paddingSec);
    if (end - start >= minClipSec) {
      rawSegments.push({
        id: `seg_${rawSegments.length + 1}_${Math.round(start * 100)}`,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
      });
    }
  }

  return rawSegments;
}
