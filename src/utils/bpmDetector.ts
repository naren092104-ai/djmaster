/**
 * Lightweight real-time BPM estimator using energy-onset autocorrelation.
 * Returns null for very short clips (< 4s) or non-rhythmic spoken dialogue.
 */
export function estimateBpmFromSamples(samples: Float32Array, sampleRate: number): number | undefined {
  const duration = samples.length / sampleRate;
  if (duration < 4.5 || samples.length < 4096) return undefined;

  // Analyze up to the first 35 seconds for speed
  const maxSamples = Math.min(samples.length, Math.floor(sampleRate * 35));
  const hop = Math.max(256, Math.floor(sampleRate / 100)); // ~100 Hz envelope
  const envLen = Math.floor(maxSamples / hop);
  if (envLen < 250) return undefined;

  // Compute RMS energy per hop, then positive onset difference (spectral flux proxy)
  const energy = new Float32Array(envLen);
  for (let i = 0; i < envLen; i++) {
    const start = i * hop;
    const end = Math.min(maxSamples, start + hop);
    let sq = 0;
    for (let j = start; j < end; j++) {
      const s = samples[j];
      sq += s * s;
    }
    energy[i] = Math.sqrt(sq / Math.max(1, end - start));
  }

  const onset = new Float32Array(envLen);
  for (let i = 1; i < envLen; i++) {
    const d = energy[i] - energy[i - 1];
    onset[i] = d > 0 ? d : 0;
  }

  // Normalize onset
  let mean = 0;
  for (let i = 0; i < envLen; i++) mean += onset[i];
  mean /= envLen;
  if (mean < 0.002) return undefined;

  const envRate = sampleRate / hop;
  const minBpm = 72;
  const maxBpm = 172;
  const minLag = Math.floor((60 / maxBpm) * envRate);
  const maxLag = Math.ceil((60 / minBpm) * envRate);

  let bestLag = 0;
  let bestScore = -1;
  let totalScore = 0;
  let lagCount = 0;

  for (let lag = minLag; lag <= maxLag && lag < envLen / 2; lag++) {
    let score = 0;
    const count = envLen - lag;
    for (let i = 0; i < count; i++) {
      score += onset[i] * onset[i + lag];
    }
    score /= count;
    totalScore += score;
    lagCount++;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || lagCount === 0) return undefined;
  const avgScore = totalScore / lagCount;
  // Weak periodicity indicates spoken dialogue rather than rhythmic music
  if (bestScore < avgScore * 1.18) return undefined;

  const bpm = (60 * envRate) / bestLag;
  if (!Number.isFinite(bpm) || bpm < minBpm || bpm > maxBpm) return undefined;
  return Number(bpm.toFixed(1));
}
