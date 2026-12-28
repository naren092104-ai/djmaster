import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioChannel,
  ChannelPlaybackState,
  DeckEqSettings,
  DeckFxSettings,
  DeckLoopRegion,
  SoundSettings,
  SoundTrack,
  VocalKillSettings,
} from '../types/sound';
import { getAudioBlob, getBlobOrRegenerateSample, saveTrack } from '../utils/db';
import { DjFxId, getSharedAudioContext, resumeSharedAudioContext, triggerDjFx } from '../utils/djFx';
import { transcodeToBrowserAudio } from '../utils/browserAudioDecoder';

const SETTINGS_KEY = 'tamil_sound_box_settings_v3';
const LOADED_DECKS_KEY = 'dj_master_loaded_decks_v1';
const DECK_OUTPUTS_KEY = 'dj_master_deck_outputs_v1';

export const DEFAULT_EQ: DeckEqSettings = {
  low: 0,
  mid: 0,
  high: 0,
  filter: 0,
  gain: 1,
};

export const DEFAULT_FX: DeckFxSettings = {
  echo: false,
  reverb: false,
};

export const DEFAULT_VOCAL_KILL: VocalKillSettings = {
  enabled: false,
  mode: 'normal',
  intensity: 65,
};

const EMPTY_LOOP: DeckLoopRegion = {
  start: null,
  end: null,
  active: false,
};

const DEFAULT_SETTINGS: SoundSettings = {
  masterVolume: 0.9,
  masterMuted: false,
  bgmVolume: 0.9,
  dialogueVolume: 1.0,
  bgmLoop: false,
  dialogueLoop: false,
  autoPlayBgmOnLoad: false,
  autoPlayDialogueOnLoad: false,
  duckBgmOnDialogue: false,
  soloMode: false,
  crossfader: 0,
  bgmRate: 1,
  dialogueRate: 1,
  bgmEq: { ...DEFAULT_EQ },
  dialogueEq: { ...DEFAULT_EQ },
  bgmFx: { ...DEFAULT_FX },
  dialogueFx: { ...DEFAULT_FX },
  headphoneCue: null,
  bgmVocalKill: { ...DEFAULT_VOCAL_KILL },
  dialogueVocalKill: { ...DEFAULT_VOCAL_KILL },
};

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      masterVolume: Number.isFinite(Number(parsed.masterVolume))
        ? clamp(Number(parsed.masterVolume))
        : DEFAULT_SETTINGS.masterVolume,
      bgmEq: { ...DEFAULT_EQ, ...(parsed.bgmEq ?? {}) },
      dialogueEq: { ...DEFAULT_EQ, ...(parsed.dialogueEq ?? {}) },
      bgmFx: { ...DEFAULT_FX, ...(parsed.bgmFx ?? {}) },
      dialogueFx: { ...DEFAULT_FX, ...(parsed.dialogueFx ?? {}) },
      bgmVocalKill: { ...DEFAULT_VOCAL_KILL, ...(parsed.bgmVocalKill ?? {}) },
      dialogueVocalKill: { ...DEFAULT_VOCAL_KILL, ...(parsed.dialogueVocalKill ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function clamp(v: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, v));
}

function loadDeckOutputIds(): Record<AudioChannel, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(DECK_OUTPUTS_KEY) ?? '{}') as Partial<Record<AudioChannel, string>>;
    return {
      bgm: typeof saved.bgm === 'string' ? saved.bgm : '',
      dialogue: typeof saved.dialogue === 'string' ? saved.dialogue : '',
    };
  } catch {
    return { bgm: '', dialogue: '' };
  }
}

function makeEmptyChannel(volume: number, loop = false): ChannelPlaybackState {
  return {
    trackId: null,
    status: 'idle',
    currentTime: 0,
    duration: 0,
    volume,
    muted: false,
    loop,
  };
}

interface DeckAudioGraph {
  source: MediaElementAudioSourceNode;
  trim: GainNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  sweep: BiquadFilterNode;
  echoSend: GainNode;
  reverbSend: GainNode;
  gain: GainNode;
  outputGain: GainNode;
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
  vocalSplitter: ChannelSplitterNode;
  vocalMerger: ChannelMergerNode;
  vocalDryLeft: GainNode;
  vocalDryRight: GainNode;
  vocalMidLeft: GainNode;
  vocalMidRight: GainNode;
  vocalSideLeft: GainNode;
  vocalSideRight: GainNode;
}

interface MasterAudioGraph {
  ctx: AudioContext;
  bgm: DeckAudioGraph;
  dialogue: DeckAudioGraph;
  bgmOutput: MediaStreamAudioDestinationNode;
  dialogueOutput: MediaStreamAudioDestinationNode;
  bgmOutputLimiter: DynamicsCompressorNode;
  dialogueOutputLimiter: DynamicsCompressorNode;
  bgmOutputSink: HTMLAudioElement;
  dialogueOutputSink: HTMLAudioElement;
  masterGain: GainNode;
  masterAnalyser: AnalyserNode;
  masterData: Uint8Array<ArrayBuffer>;
  recordDest: MediaStreamAudioDestinationNode | null;
}

function createReverbImpulse(ctx: AudioContext, seconds = 1.9, decay = 2.6): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return impulse;
}

function createDeckGraph(
  ctx: AudioContext,
  el: HTMLAudioElement,
  destination: AudioNode,
  outputGain: GainNode
): DeckAudioGraph {
  const source = ctx.createMediaElementSource(el);
  const trim = ctx.createGain();
  trim.gain.value = 1;

  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 250;

  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1200;
  mid.Q.value = 1.1;

  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 4000;

  const sweep = ctx.createBiquadFilter();
  sweep.type = 'lowpass';
  sweep.frequency.value = 20000;
  sweep.Q.value = 0.7;

  // Channel FX: Stereo-feel Dub Echo + Club Reverb sends
  const echoSend = ctx.createGain();
  echoSend.gain.value = 0;
  const echoDelay = ctx.createDelay(1.0);
  echoDelay.delayTime.value = 0.28;
  const echoFb = ctx.createGain();
  echoFb.gain.value = 0.48;
  const echoLp = ctx.createBiquadFilter();
  echoLp.type = 'lowpass';
  echoLp.frequency.value = 3200;

  const reverbSend = ctx.createGain();
  reverbSend.gain.value = 0;
  const convolver = ctx.createConvolver();
  convolver.buffer = createReverbImpulse(ctx, 1.8, 2.5);
  const reverbWet = ctx.createGain();
  reverbWet.gain.value = 0.45;

  const gain = ctx.createGain();
  gain.gain.value = 1;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;
  const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

  const vocalSplitter = ctx.createChannelSplitter(2);
  const vocalMerger = ctx.createChannelMerger(2);
  const vocalDryLeft = ctx.createGain();
  const vocalDryRight = ctx.createGain();
  const vocalMidLeft = ctx.createGain();
  const vocalMidRight = ctx.createGain();
  const vocalSideLeft = ctx.createGain();
  const vocalSideRight = ctx.createGain();

  // Main EQ/filter chain feeds the mid-side processor.
  source.connect(trim);
  trim.connect(low);
  low.connect(mid);
  mid.connect(high);
  high.connect(sweep);
  sweep.connect(vocalSplitter);

  // Dry stereo, center-mid, and side channels are mixed by the merger.
  vocalSplitter.connect(vocalDryLeft, 0, 0);
  vocalSplitter.connect(vocalDryRight, 1, 0);
  vocalSplitter.connect(vocalMidLeft, 0, 0);
  vocalSplitter.connect(vocalMidRight, 1, 0);
  vocalSplitter.connect(vocalSideLeft, 0, 0);
  vocalSplitter.connect(vocalSideRight, 1, 0);

  vocalDryLeft.connect(vocalMerger, 0, 0);
  vocalMidLeft.connect(vocalMerger, 0, 0);
  vocalSideLeft.connect(vocalMerger, 0, 0);

  vocalDryRight.connect(vocalMerger, 0, 1);
  vocalMidRight.connect(vocalMerger, 0, 1);
  vocalSideRight.connect(vocalMerger, 0, 1);

  vocalMerger.connect(gain);
  gain.connect(analyser);
  analyser.connect(destination);
  analyser.connect(outputGain);

  // Echo/reverb process the final mid-side output.
  vocalMerger.connect(echoSend);
  echoSend.connect(echoDelay);
  echoDelay.connect(echoLp);
  echoLp.connect(echoFb);
  echoFb.connect(echoDelay);
  echoLp.connect(gain);

  vocalMerger.connect(reverbSend);
  reverbSend.connect(convolver);
  convolver.connect(reverbWet);
  reverbWet.connect(gain);

  return {
    source,
    trim,
    low,
    mid,
    high,
    sweep,
    echoSend,
    reverbSend,
    gain,
    outputGain,
    analyser,
    data,
    vocalSplitter,
    vocalMerger,
    vocalDryLeft,
    vocalDryRight,
    vocalMidLeft,
    vocalMidRight,
    vocalSideLeft,
    vocalSideRight,
  };
}

function applyEqToGraph(
  graph: DeckAudioGraph,
  eq: DeckEqSettings,
  fx: DeckFxSettings,
  vocalKill: VocalKillSettings,
  now: number
) {
  graph.trim.gain.setTargetAtTime(Math.max(0.25, Math.min(2.0, eq.gain ?? 1)), now, 0.02);
  graph.low.gain.setTargetAtTime(Math.max(-12, Math.min(12, eq.low)), now, 0.02);
  graph.mid.gain.setTargetAtTime(Math.max(-12, Math.min(12, eq.mid)), now, 0.02);
  graph.high.gain.setTargetAtTime(Math.max(-12, Math.min(12, eq.high)), now, 0.02);
  graph.echoSend.gain.setTargetAtTime(fx.echo ? 0.42 : 0, now, 0.03);
  graph.reverbSend.gain.setTargetAtTime(fx.reverb ? 0.55 : 0, now, 0.03);

  const f = Math.max(-1, Math.min(1, eq.filter));
  if (Math.abs(f) < 0.04) {
    graph.sweep.type = 'lowpass';
    graph.sweep.frequency.setTargetAtTime(20000, now, 0.02);
    graph.sweep.Q.setTargetAtTime(0.7, now, 0.02);
  } else if (f < 0) {
    const norm = 1 + f;
    const freq = 180 * Math.pow(18000 / 180, norm * norm);
    graph.sweep.type = 'lowpass';
    graph.sweep.frequency.setTargetAtTime(freq, now, 0.02);
    graph.sweep.Q.setTargetAtTime(1.6, now, 0.02);
  } else {
    const freq = 60 * Math.pow(4800 / 60, f * f);
    graph.sweep.type = 'highpass';
    graph.sweep.frequency.setTargetAtTime(freq, now, 0.02);
    graph.sweep.Q.setTargetAtTime(1.6, now, 0.02);
  }

  const vk = Math.max(0, Math.min(1, vocalKill.intensity ?? 0));
  const vkBlend = Math.max(0, Math.min(1, vocalKill.enabled ? 1 : 0));
  const dryWet = Math.min(1, 0.7 + vk * 0.3);
  const midSide = Math.min(1, 0.5 + vk * 0.5);
  graph.vocalDryLeft.gain.setTargetAtTime(1 - dryWet, now, 0.03);
  graph.vocalDryRight.gain.setTargetAtTime(1 - dryWet, now, 0.03);
  graph.vocalMidLeft.gain.setTargetAtTime(midSide, now, 0.03);
  graph.vocalMidRight.gain.setTargetAtTime(midSide, now, 0.03);
  graph.vocalSideLeft.gain.setTargetAtTime(vkBlend, now, 0.03);
  graph.vocalSideRight.gain.setTargetAtTime(vkBlend, now, 0.03);

  const enabled = vocalKill.enabled && vocalKill.mode !== 'normal';
  const blend = enabled ? Math.max(0, Math.min(1, (vocalKill.intensity ?? 65) / 100)) : 0;
  const midFactor = !enabled
    ? 1
    : vocalKill.mode === 'instrumental'
      ? 0.08
      : 0.42;

  graph.vocalDryLeft.gain.setTargetAtTime(1 - blend, now, 0.018);
  graph.vocalDryRight.gain.setTargetAtTime(1 - blend, now, 0.018);
  graph.vocalMidLeft.gain.setTargetAtTime(0.5 * blend * midFactor, now, 0.018);
  graph.vocalMidRight.gain.setTargetAtTime(0.5 * blend * midFactor, now, 0.018);
  graph.vocalSideLeft.gain.setTargetAtTime(0.5 * blend, now, 0.018);
  graph.vocalSideRight.gain.setTargetAtTime(-0.5 * blend, now, 0.018);
}

function computeRmsLevel(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / buf.length);
  return Math.min(1, rms * 2.4);
}

export interface UseSoundEngineOptions {
  tracks: SoundTrack[];
  onTrackPlayed: (trackId: string) => void;
  onError?: (message: string) => void;
}

export function useSoundEngine({ tracks, onTrackPlayed, onError }: UseSoundEngineOptions) {
  const [settings, setSettings] = useState<SoundSettings>(loadSettings);
  const [bgmState, setBgmState] = useState<ChannelPlaybackState>(() =>
    makeEmptyChannel(loadSettings().bgmVolume, loadSettings().bgmLoop)
  );
  const [dialogueState, setDialogueState] = useState<ChannelPlaybackState>(() =>
    makeEmptyChannel(loadSettings().dialogueVolume, loadSettings().dialogueLoop)
  );
  const [cuePoints, setCuePoints] = useState<{ bgm: number | null; dialogue: number | null }>({
    bgm: null,
    dialogue: null,
  });
  const [hotCues, setHotCues] = useState<{
    bgm: Array<number | null>;
    dialogue: Array<number | null>;
  }>({
    bgm: [null, null, null, null],
    dialogue: [null, null, null, null],
  });
  const [loopRegions, setLoopRegions] = useState<{
    bgm: DeckLoopRegion;
    dialogue: DeckLoopRegion;
  }>({
    bgm: { ...EMPTY_LOOP },
    dialogue: { ...EMPTY_LOOP },
  });
  const [lastActiveChannel, setLastActiveChannel] = useState<AudioChannel>('bgm');

  // Independent track browser preview player (never overwrites Deck A or Deck B)
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);

  // Mix Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [lastRecordingUrl, setLastRecordingUrl] = useState<string | null>(null);
  const [isAutoFading, setIsAutoFading] = useState(false);

  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const dialogueAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewTrackIdRef = useRef<string | null>(null);
  const decksRestoredRef = useRef(false);
  const graphRef = useRef<MasterAudioGraph | null>(null);
  const outputDeviceIdsRef = useRef<Record<AudioChannel, string>>(loadDeckOutputIds());
  const loadTrackToDeckRef = useRef<((
    channel: AudioChannel,
    track: SoundTrack,
    options?: { autoPlay?: boolean; toggleIfPlaying?: boolean; restartIfPaused?: boolean }
  ) => Promise<void>) | null>(null);
  const urlCacheRef = useRef<Map<string, string>>(new Map());
  const tracksRef = useRef<SoundTrack[]>(tracks);
  const settingsRef = useRef<SoundSettings>(settings);
  const bgmStateRef = useRef<ChannelPlaybackState>(bgmState);
  const dialogueStateRef = useRef<ChannelPlaybackState>(dialogueState);
  const cuePointsRef = useRef(cuePoints);
  const hotCuesRef = useRef(hotCues);
  const loopRegionsRef = useRef(loopRegions);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const outputDeviceIdRef = useRef('');
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const lastRecordingUrlRef = useRef<string | null>(null);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  useEffect(() => {
    settingsRef.current = settings;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }, [settings]);

  useEffect(() => {
    bgmStateRef.current = bgmState;
  }, [bgmState]);

  useEffect(() => {
    dialogueStateRef.current = dialogueState;
  }, [dialogueState]);

  useEffect(() => {
    cuePointsRef.current = cuePoints;
  }, [cuePoints]);

  useEffect(() => {
    hotCuesRef.current = hotCues;
  }, [hotCues]);

  useEffect(() => {
    loopRegionsRef.current = loopRegions;
  }, [loopRegions]);

  useEffect(() => {
    lastRecordingUrlRef.current = lastRecordingUrl;
  }, [lastRecordingUrl]);

  useEffect(() => {
    previewTrackIdRef.current = previewTrackId;
  }, [previewTrackId]);

  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.volume = settings.masterMuted ? 0 : clamp(settings.masterVolume);
    }
  }, [settings.masterMuted, settings.masterVolume]);

  const ensureAudioGraph = useCallback((): MasterAudioGraph | null => {
    if (graphRef.current) {
      const legacyGraph = graphRef.current as MasterAudioGraph & {
        bgmOutput?: MediaStreamAudioDestinationNode;
        dialogueOutput?: MediaStreamAudioDestinationNode;
        bgmOutputLimiter?: DynamicsCompressorNode;
        dialogueOutputLimiter?: DynamicsCompressorNode;
        bgmOutputSink?: HTMLAudioElement;
        dialogueOutputSink?: HTMLAudioElement;
      };
      if (!legacyGraph.bgmOutput || !legacyGraph.dialogueOutput || !legacyGraph.bgmOutputSink || !legacyGraph.dialogueOutputSink) {
        const createOutputRoute = (deck: DeckAudioGraph) => {
          const output = legacyGraph.ctx.createMediaStreamDestination();
          const limiter = legacyGraph.ctx.createDynamicsCompressor();
          limiter.threshold.value = -3;
          limiter.knee.value = 6;
          limiter.ratio.value = 8;
          limiter.attack.value = 0.003;
          limiter.release.value = 0.15;
          deck.outputGain.disconnect();
          deck.outputGain.connect(limiter);
          limiter.connect(output);
          const sink = new Audio();
          sink.srcObject = output.stream;
          sink.volume = 1;
          return { output, limiter, sink };
        };
        legacyGraph.bgmOutputSink?.pause();
        legacyGraph.dialogueOutputSink?.pause();
        if (legacyGraph.bgmOutputSink) legacyGraph.bgmOutputSink.srcObject = null;
        if (legacyGraph.dialogueOutputSink) legacyGraph.dialogueOutputSink.srcObject = null;
        const bgmRoute = createOutputRoute(legacyGraph.bgm);
        const dialogueRoute = createOutputRoute(legacyGraph.dialogue);
        legacyGraph.bgmOutput = bgmRoute.output;
        legacyGraph.dialogueOutput = dialogueRoute.output;
        legacyGraph.bgmOutputLimiter = bgmRoute.limiter;
        legacyGraph.dialogueOutputLimiter = dialogueRoute.limiter;
        legacyGraph.bgmOutputSink = bgmRoute.sink;
        legacyGraph.dialogueOutputSink = dialogueRoute.sink;
        const saved = outputDeviceIdsRef.current;
        const applySavedDevice = (sink: HTMLAudioElement, deviceId: string, channel: AudioChannel) => {
          const sinkWithId = sink as HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };
          if (deviceId && sinkWithId.setSinkId) {
            void sinkWithId.setSinkId(deviceId).catch(() => {
              outputDeviceIdsRef.current = { ...outputDeviceIdsRef.current, [channel]: '' };
            });
          }
        };
        applySavedDevice(bgmRoute.sink, saved.bgm, 'bgm');
        applySavedDevice(dialogueRoute.sink, saved.dialogue, 'dialogue');
      }
      return graphRef.current;
    }

    const bgmEl = bgmAudioRef.current;
    const dlgEl = dialogueAudioRef.current;
    if (!bgmEl || !dlgEl) return null;

    const ctx = getSharedAudioContext();
    if (!ctx) return null;

    try {
      const masterGain = ctx.createGain();
      masterGain.gain.value = 1;

      const masterAnalyser = ctx.createAnalyser();
      masterAnalyser.fftSize = 256;
      masterAnalyser.smoothingTimeConstant = 0.78;
      const masterData = new Uint8Array(new ArrayBuffer(masterAnalyser.frequencyBinCount));

      masterGain.connect(masterAnalyser);

      const bgmOutput = ctx.createMediaStreamDestination();
      const dialogueOutput = ctx.createMediaStreamDestination();
      const bgmOutputGain = ctx.createGain();
      const dialogueOutputGain = ctx.createGain();
      const bgmOutputLimiter = ctx.createDynamicsCompressor();
      const dialogueOutputLimiter = ctx.createDynamicsCompressor();
      for (const limiter of [bgmOutputLimiter, dialogueOutputLimiter]) {
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.15;
      }
      bgmOutputGain.connect(bgmOutputLimiter);
      dialogueOutputGain.connect(dialogueOutputLimiter);
      bgmOutputLimiter.connect(bgmOutput);
      dialogueOutputLimiter.connect(dialogueOutput);

      const bgmOutputSink = new Audio();
      const dialogueOutputSink = new Audio();
      bgmOutputSink.srcObject = bgmOutput.stream;
      dialogueOutputSink.srcObject = dialogueOutput.stream;
      bgmOutputSink.volume = 1;
      dialogueOutputSink.volume = 1;

      let recordDest: MediaStreamAudioDestinationNode | null = null;
      if (typeof ctx.createMediaStreamDestination === 'function') {
        recordDest = ctx.createMediaStreamDestination();
        masterGain.connect(recordDest);
      }

      const bgm = createDeckGraph(ctx, bgmEl, masterGain, bgmOutputGain);
      const dialogue = createDeckGraph(ctx, dlgEl, masterGain, dialogueOutputGain);

      const savedOutputIds = outputDeviceIdsRef.current;
      const setSavedSink = (sink: HTMLAudioElement, deviceId: string) => {
        const sinkWithId = sink as HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };
        if (deviceId && sinkWithId.setSinkId) {
          void sinkWithId.setSinkId(deviceId).catch(() => {
            outputDeviceIdsRef.current = { ...outputDeviceIdsRef.current, [sink === bgmOutputSink ? 'bgm' : 'dialogue']: '' };
          });
        }
      };
      setSavedSink(bgmOutputSink, savedOutputIds.bgm);
      setSavedSink(dialogueOutputSink, savedOutputIds.dialogue);

      // Once routed through Web Audio, keep HTMLAudioElement volumes at 1.0
      bgmEl.volume = 1;
      dlgEl.volume = 1;

      graphRef.current = {
        ctx,
        bgm,
        dialogue,
        bgmOutput,
        dialogueOutput,
        bgmOutputLimiter,
        dialogueOutputLimiter,
        bgmOutputSink,
        dialogueOutputSink,
        masterGain,
        masterAnalyser,
        masterData,
        recordDest,
      };
      return graphRef.current;
    } catch {
      return null;
    }
  }, []);

  const setDeckAudioOutput = useCallback(async (channel: AudioChannel, deviceId: string) => {
    const graph = ensureAudioGraph() as (MasterAudioGraph & {
      bgmOutputSink?: HTMLAudioElement;
      dialogueOutputSink?: HTMLAudioElement;
      bgmOutput?: MediaStreamAudioDestinationNode;
      dialogueOutput?: MediaStreamAudioDestinationNode;
    }) | null;
    if (!graph) throw new Error('Audio is not ready. Press Play once, then select the output again.');
    const sink = channel === 'bgm' ? graph.bgmOutputSink : graph.dialogueOutputSink;
    const output = channel === 'bgm' ? graph.bgmOutput : graph.dialogueOutput;
    if (!sink || !output) throw new Error('Audio graph changed; refresh the page, then select the output again.');

    const sinkWithId = sink as HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };
    if (!sinkWithId.setSinkId) {
      throw new Error('This browser does not support choosing a separate output for each deck.');
    }
    await sinkWithId.setSinkId(deviceId);
    sink.srcObject = output.stream;
    await sink.play();

    outputDeviceIdsRef.current = { ...outputDeviceIdsRef.current, [channel]: deviceId };
    try {
      localStorage.setItem(DECK_OUTPUTS_KEY, JSON.stringify(outputDeviceIdsRef.current));
    } catch {
      // Retain the route for this session if storage is unavailable.
    }
  }, [ensureAudioGraph]);

  const testDeckAudioOutput = useCallback(async (channel: AudioChannel, deviceId: string) => {
    const graph = ensureAudioGraph() as (MasterAudioGraph & {
      bgmOutputSink?: HTMLAudioElement;
      dialogueOutputSink?: HTMLAudioElement;
      bgmOutput?: MediaStreamAudioDestinationNode;
      dialogueOutput?: MediaStreamAudioDestinationNode;
    }) | null;
    if (!graph) throw new Error('Audio is not ready. Press Play once, then test the output again.');
    const sink = channel === 'bgm' ? graph.bgmOutputSink : graph.dialogueOutputSink;
    const output = channel === 'bgm' ? graph.bgmOutput : graph.dialogueOutput;
    if (!sink || !output) throw new Error('Audio graph changed; refresh the page, then test the output again.');

    const sinkWithId = sink as HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };
    if (!sinkWithId.setSinkId) {
      throw new Error('This browser does not support testing separate deck outputs.');
    }

    const previousDeviceId = outputDeviceIdsRef.current[channel];
    await graph.ctx.resume();
    try {
      await sinkWithId.setSinkId(deviceId);
      sink.srcObject = output.stream;
      await sink.play();
      const oscillator = graph.ctx.createOscillator();
      const gain = graph.ctx.createGain();
      const startAt = graph.ctx.currentTime;
      oscillator.frequency.value = 440;
      gain.gain.setValueAtTime(0, startAt);
      gain.gain.linearRampToValueAtTime(0.12, startAt + 0.04);
      gain.gain.setValueAtTime(0.12, startAt + 0.42);
      gain.gain.linearRampToValueAtTime(0, startAt + 0.5);
      oscillator.connect(gain);
      gain.connect(output);
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.52);
      await new Promise<void>((resolve) => {
        oscillator.addEventListener('ended', () => {
          oscillator.disconnect();
          gain.disconnect();
          resolve();
        }, { once: true });
      });
    } finally {
      await sinkWithId.setSinkId(previousDeviceId);
      sink.srcObject = output.stream;
    }
  }, [ensureAudioGraph]);

  const applyMixParams = useCallback(() => {
    const s = settingsRef.current;
    const bState = bgmStateRef.current;
    const dState = dialogueStateRef.current;

    // Equal-power / DJ blender crossfader: -1 => A=1,B=0; 0 => A=1,B=1; +1 => A=0,B=1
    const cf = Math.max(-1, Math.min(1, s.crossfader ?? 0));
    const gainA = cf <= 0 ? 1 : Math.max(0, 1 - cf);
    const gainB = cf >= 0 ? 1 : Math.max(0, 1 + cf);

    const dialoguePlaying =
      dState.status === 'playing' && !dState.muted && !s.masterMuted && gainB > 0.05;
    const duckFactor = s.duckBgmOnDialogue && dialoguePlaying ? 0.3 : 1;

    const bgmTrack = tracksRef.current.find((t) => t.id === bState.trackId);
    const dlgTrack = tracksRef.current.find((t) => t.id === dState.trackId);
    const bgmTrackVol = bgmTrack ? bgmTrack.volume : 1;
    const dlgTrackVol = dlgTrack ? dlgTrack.volume : 1;

    const bgmEffective =
      s.masterMuted || bState.muted ? 0 : clamp(s.bgmVolume * bgmTrackVol * gainA * duckFactor);
    const dlgEffective =
      s.masterMuted || dState.muted ? 0 : clamp(s.dialogueVolume * dlgTrackVol * gainB);
    const masterEffective = s.masterMuted ? 0 : clamp(s.masterVolume);

    const graph = graphRef.current;
    if (graph) {
      const now = graph.ctx.currentTime;
      graph.masterGain.gain.setTargetAtTime(masterEffective, now, 0.018);
      graph.bgm.gain.gain.setTargetAtTime(bgmEffective, now, 0.018);
      graph.dialogue.gain.gain.setTargetAtTime(dlgEffective, now, 0.018);
      graph.bgm.outputGain.gain.setTargetAtTime(masterEffective, now, 0.018);
      graph.dialogue.outputGain.gain.setTargetAtTime(masterEffective, now, 0.018);
      applyEqToGraph(graph.bgm, s.bgmEq ?? DEFAULT_EQ, s.bgmFx ?? DEFAULT_FX, s.bgmVocalKill, now);
      applyEqToGraph(
        graph.dialogue,
        s.dialogueEq ?? DEFAULT_EQ,
        s.dialogueFx ?? DEFAULT_FX,
        s.dialogueVocalKill,
        now
      );
    }

    if (bgmAudioRef.current) {
      if (!graph) {
        bgmAudioRef.current.volume = clamp(masterEffective * bgmEffective);
      }
      bgmAudioRef.current.loop = s.bgmLoop;
      bgmAudioRef.current.playbackRate = Math.max(0.5, Math.min(1.75, s.bgmRate ?? 1));
    }

    if (dialogueAudioRef.current) {
      if (!graph) {
        dialogueAudioRef.current.volume = clamp(masterEffective * dlgEffective);
      }
      dialogueAudioRef.current.loop = s.dialogueLoop;
      dialogueAudioRef.current.playbackRate = Math.max(0.5, Math.min(1.75, s.dialogueRate ?? 1));
    }
  }, []);

  useEffect(() => {
    applyMixParams();
  }, [
    settings,
    bgmState.status,
    bgmState.muted,
    bgmState.trackId,
    dialogueState.status,
    dialogueState.muted,
    dialogueState.trackId,
    tracks,
    applyMixParams,
  ]);

  // Initialize HTMLAudioElements once
  useEffect(() => {
    const bgmEl = new Audio();
    const dlgEl = new Audio();
    const prevEl = new Audio();
    bgmEl.crossOrigin = 'anonymous';
    dlgEl.crossOrigin = 'anonymous';
    prevEl.crossOrigin = 'anonymous';
    bgmEl.preload = 'auto';
    dlgEl.preload = 'auto';
    prevEl.preload = 'auto';
    prevEl.loop = false;
    bgmAudioRef.current = bgmEl;
    dialogueAudioRef.current = dlgEl;
    previewAudioRef.current = prevEl;

    prevEl.onended = () => {
      setPreviewTrackId(null);
    };
    prevEl.onerror = () => {
      setPreviewTrackId(null);
    };

    const bindEvents = (channel: AudioChannel, el: HTMLAudioElement) => {
      const setState = channel === 'bgm' ? setBgmState : setDialogueState;

      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setState((prev) => ({ ...prev, duration: el.duration }));
        }
      };

      el.onended = () => {
        const trackId = (channel === 'bgm' ? bgmStateRef.current : dialogueStateRef.current).trackId;
        const autoAdvance = channel === 'bgm'
          ? settingsRef.current.autoPlayBgmOnLoad
          : settingsRef.current.autoPlayDialogueOnLoad;
        if (autoAdvance && trackId) {
          const playlist = tracksRef.current;
          const currentIndex = playlist.findIndex((track) => track.id === trackId);
          const nextTrack = currentIndex >= 0 ? playlist[currentIndex + 1] : undefined;
          if (nextTrack && loadTrackToDeckRef.current) {
            void loadTrackToDeckRef.current(channel, nextTrack, { autoPlay: true });
            return;
          }
        }

        // Keep the loaded track intact and visibly parked at the end unless auto-advance is enabled.
        setState((prev) => ({
          ...prev,
          status: 'idle',
          currentTime:
            Number.isFinite(el.duration) && el.duration > 0 ? el.duration : prev.duration,
        }));
      };

      el.onerror = () => {
        setState((prev) => ({ ...prev, status: 'idle', currentTime: 0 }));
      };
    };

    bindEvents('bgm', bgmEl);
    bindEvents('dialogue', dlgEl);

    const cache = urlCacheRef.current;
    return () => {
      if (fadeRafRef.current !== null) cancelAnimationFrame(fadeRafRef.current);
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (lastRecordingUrlRef.current) {
        URL.revokeObjectURL(lastRecordingUrlRef.current);
      }
      bgmEl.pause();
      dlgEl.pause();
      prevEl.pause();
      bgmEl.src = '';
      dlgEl.src = '';
      prevEl.src = '';
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  // Smooth RAF progress updates while either deck is playing
  useEffect(() => {
    if (bgmState.status !== 'playing' && dialogueState.status !== 'playing') {
      return;
    }

    let rafId = 0;
    const tick = () => {
      if (bgmStateRef.current.status === 'playing' && bgmAudioRef.current) {
        const lr = loopRegionsRef.current.bgm;
        if (lr.active && lr.start !== null && lr.end !== null && lr.end > lr.start + 0.1) {
          if (bgmAudioRef.current.currentTime >= lr.end) {
            bgmAudioRef.current.currentTime = lr.start;
          }
        }
        const ct = bgmAudioRef.current.currentTime;
        const dur = Number.isFinite(bgmAudioRef.current.duration)
          ? bgmAudioRef.current.duration
          : bgmStateRef.current.duration;
        setBgmState((prev) =>
          prev.status === 'playing'
            ? { ...prev, currentTime: ct, duration: dur > 0 ? dur : prev.duration }
            : prev
        );
      }
      if (dialogueStateRef.current.status === 'playing' && dialogueAudioRef.current) {
        const lr = loopRegionsRef.current.dialogue;
        if (lr.active && lr.start !== null && lr.end !== null && lr.end > lr.start + 0.1) {
          if (dialogueAudioRef.current.currentTime >= lr.end) {
            dialogueAudioRef.current.currentTime = lr.start;
          }
        }
        const ct = dialogueAudioRef.current.currentTime;
        const dur = Number.isFinite(dialogueAudioRef.current.duration)
          ? dialogueAudioRef.current.duration
          : dialogueStateRef.current.duration;
        setDialogueState((prev) =>
          prev.status === 'playing'
            ? { ...prev, currentTime: ct, duration: dur > 0 ? dur : prev.duration }
            : prev
        );
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [bgmState.status, dialogueState.status]);

  const getLevels = useCallback((): { bgm: number; dialogue: number; master: number } => {
    const graph = graphRef.current;
    if (!graph) {
      return { bgm: 0, dialogue: 0, master: 0 };
    }
    return {
      bgm: computeRmsLevel(graph.bgm.analyser, graph.bgm.data),
      dialogue: computeRmsLevel(graph.dialogue.analyser, graph.dialogue.data),
      master: computeRmsLevel(graph.masterAnalyser, graph.masterData),
    };
  }, []);

  const stopChannel = useCallback((channel: AudioChannel) => {
    const el = channel === 'bgm' ? bgmAudioRef.current : dialogueAudioRef.current;
    const setState = channel === 'bgm' ? setBgmState : setDialogueState;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // ignore seek error when no source loaded
      }
    }
    setState((prev) => ({
      ...prev,
      status: 'idle',
      currentTime: 0,
    }));
  }, []);

  const stopPreview = useCallback(() => {
    const el = previewAudioRef.current;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // ignore
      }
    }
    setPreviewTrackId(null);
  }, []);

  const stopAll = useCallback(() => {
    stopChannel('bgm');
    stopChannel('dialogue');
    stopPreview();
  }, [stopChannel, stopPreview]);

  const resolveBlobUrl = useCallback(async (track: SoundTrack): Promise<string | null> => {
    const cached = urlCacheRef.current.get(track.id);
    if (cached) {
      // Refresh insertion order so frequently used tracks stay resident.
      urlCacheRef.current.delete(track.id);
      urlCacheRef.current.set(track.id, cached);
      return cached;
    }

    const blob = await getBlobOrRegenerateSample(track);
    if (!blob) return null;

    const url = URL.createObjectURL(blob);

    // Keep only a small LRU set. Large libraries can otherwise accumulate one
    // browser blob URL per played track and make deployed sessions sluggish.
    const MAX_BLOB_URLS = 12;
    if (urlCacheRef.current.size >= MAX_BLOB_URLS) {
      const oldest = urlCacheRef.current.keys().next().value as string | undefined;
      if (oldest) {
        const oldUrl = urlCacheRef.current.get(oldest);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        urlCacheRef.current.delete(oldest);
      }
    }

    urlCacheRef.current.set(track.id, url);
    return url;
  }, []);

  const recoverUnsupportedAudio = useCallback(async (track: SoundTrack, el: HTMLAudioElement) => {
    const sourceBlob = await getAudioBlob(track.id);
    if (!sourceBlob) throw new Error(`The audio file for "${track.name}" is missing from local storage.`);

    const playableBlob = await transcodeToBrowserAudio(sourceBlob, track.fileName);
    const repairedTrack: SoundTrack = {
      ...track,
      fileName: `${track.name || 'audio'}.mp3`,
      mimeType: 'audio/mpeg',
      sizeBytes: playableBlob.size,
    };
    await saveTrack(repairedTrack, playableBlob);

    const oldUrl = urlCacheRef.current.get(track.id);
    const playableUrl = URL.createObjectURL(playableBlob);
    urlCacheRef.current.delete(track.id);
    urlCacheRef.current.set(track.id, playableUrl);
    el.pause();
    el.src = playableUrl;
    el.load();

    if (
      oldUrl &&
      ![bgmAudioRef.current?.src, dialogueAudioRef.current?.src, previewAudioRef.current?.src].includes(oldUrl)
    ) {
      URL.revokeObjectURL(oldUrl);
    }
  }, []);

  const isAudioDecodeFailure = (el: HTMLAudioElement, error: DOMException | null) =>
    error?.name === 'NotSupportedError' ||
    el.error?.code === MediaError.MEDIA_ERR_DECODE ||
    el.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED;

  const loadTrackToDeck = useCallback(
    async (
      channel: AudioChannel,
      track: SoundTrack,
      options?: { autoPlay?: boolean; toggleIfPlaying?: boolean; restartIfPaused?: boolean }
    ) => {
      const el = channel === 'bgm' ? bgmAudioRef.current : dialogueAudioRef.current;
      const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
      const setState = channel === 'bgm' ? setBgmState : setDialogueState;
      if (!el) return;

      const autoPlay = options?.autoPlay !== false;
      const isSameTrack = stateRef.current.trackId === track.id;

      if (
        autoPlay &&
        isSameTrack &&
        stateRef.current.status === 'playing' &&
        options?.toggleIfPlaying
      ) {
        stopChannel(channel);
        return;
      }

      if (
        autoPlay &&
        isSameTrack &&
        stateRef.current.status === 'paused' &&
        !options?.restartIfPaused
      ) {
        ensureAudioGraph();
        if (settingsRef.current.soloMode) {
          stopChannel(channel === 'bgm' ? 'dialogue' : 'bgm');
        }
        try {
          await el.play();
          setState((prev) => ({ ...prev, status: 'playing' }));
          setLastActiveChannel(channel);
          applyMixParams();
        } catch (error) {
          const domError = error instanceof DOMException ? error : null;
          if (domError?.name === 'AbortError') return;
          if (domError?.name === 'NotAllowedError' || domError?.name === 'SecurityError') {
            setState((prev) => ({ ...prev, status: 'paused' }));
            if (domError.name === 'SecurityError') {
              onError?.('The browser denied access to this audio source. Re-import the local audio file and try again.');
            }
          } else if (isAudioDecodeFailure(el, domError)) {
            try {
              await recoverUnsupportedAudio(track, el);
              applyMixParams();
              await el.play();
              setState((prev) => ({ ...prev, status: 'playing' }));
              setLastActiveChannel(channel);
              onTrackPlayed(track.id);
            } catch (recoveryError) {
              const recoveryDomError = recoveryError instanceof DOMException ? recoveryError : null;
              if (recoveryDomError?.name === 'NotAllowedError') {
                setState((prev) => ({ ...prev, status: 'paused' }));
              } else {
                setState((prev) => ({ ...prev, status: 'idle', currentTime: 0 }));
                onError?.(recoveryError instanceof Error ? recoveryError.message : 'This audio could not be decoded in the browser.');
              }
            }
          } else if (el.error && el.error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
            onError?.('The browser cannot decode this audio. It may use an unsupported codec or be damaged; try an MP3, WAV, M4A, AAC, or OGG file.');
          } else {
            onError?.('Unable to resume playback. The loaded audio file may be damaged or missing.');
          }
        }
        return;
      }

      if (autoPlay) ensureAudioGraph();
      const url = await resolveBlobUrl(track);
      if (!url) {
        onError?.(`Audio file for "${track.name}" is missing from local storage.`);
        return;
      }

      if (autoPlay && settingsRef.current.soloMode) {
        stopChannel(channel === 'bgm' ? 'dialogue' : 'bgm');
      }

      el.pause();
      const sourceChanged = el.src !== url;
      if (sourceChanged) {
        el.src = url;
        el.load();
        // A newly assigned blob URL starts at its beginning. Seeking before
        // metadata is available can make Chromium request an invalid byte range.
      } else if (isSameTrack && el.currentTime > 0) {
        // Only seek an already-loaded source. For a fresh source, let the
        // media element initialize naturally from byte zero.
        try {
          el.currentTime = 0;
        } catch {
          // Ignore a transient seek error while the browser is still loading metadata.
        }
      }
      el.loop = channel === 'bgm' ? settingsRef.current.bgmLoop : settingsRef.current.dialogueLoop;

      if (!isSameTrack) {
        setCuePoints((prev) => ({ ...prev, [channel]: null }));
        setHotCues((prev) => ({ ...prev, [channel]: [null, null, null, null] }));
        setLoopRegions((prev) => ({ ...prev, [channel]: { ...EMPTY_LOOP } }));
      }

      // Persist loaded track so refreshing never clears a user's loaded decks
      try {
        const nextLoaded = {
          bgm: channel === 'bgm' ? track.id : bgmStateRef.current.trackId,
          dialogue: channel === 'dialogue' ? track.id : dialogueStateRef.current.trackId,
        };
        localStorage.setItem(LOADED_DECKS_KEY, JSON.stringify(nextLoaded));
      } catch {
        // ignore storage errors
      }

      setState((prev) => ({
        ...prev,
        trackId: track.id,
        status: autoPlay ? 'playing' : 'paused',
        currentTime: 0,
        duration: track.duration || prev.duration,
      }));

      if (!autoPlay) {
        applyMixParams();
        return;
      }

      ensureAudioGraph();
      applyMixParams();
      setLastActiveChannel(channel);

      try {
        await el.play();
        applyMixParams();
        onTrackPlayed(track.id);
      } catch (error) {
        const domError = error instanceof DOMException ? error : null;
        if (domError?.name === 'AbortError') return;
        if (domError?.name === 'NotAllowedError' || domError?.name === 'SecurityError') {
          setState((prev) => ({ ...prev, status: 'paused' }));
          if (domError.name === 'SecurityError') {
            onError?.('The browser denied access to this audio source. Re-import the local audio file and try again.');
          }
        } else if (isAudioDecodeFailure(el, domError)) {
          try {
            await recoverUnsupportedAudio(track, el);
            applyMixParams();
            await el.play();
            setState((prev) => ({ ...prev, status: 'playing' }));
            setLastActiveChannel(channel);
            onTrackPlayed(track.id);
          } catch (recoveryError) {
            const recoveryDomError = recoveryError instanceof DOMException ? recoveryError : null;
            if (recoveryDomError?.name === 'NotAllowedError') {
              setState((prev) => ({ ...prev, status: 'paused' }));
            } else {
              setState((prev) => ({ ...prev, status: 'idle', currentTime: 0 }));
              onError?.(recoveryError instanceof Error ? recoveryError.message : 'This audio could not be decoded in the browser.');
            }
          }
        } else if (el.error && el.error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
          onError?.('The browser cannot decode this audio. It may use an unsupported codec or be damaged; try an MP3, WAV, M4A, AAC, or OGG file.');
        } else {
          onError?.('Unable to play the track. The audio file may be damaged or missing.');
        }
        if (domError?.name !== 'NotAllowedError' && !isAudioDecodeFailure(el, domError)) {
          setState((prev) => ({ ...prev, status: 'idle', currentTime: 0 }));
        }
      }
    },
    [applyMixParams, ensureAudioGraph, onError, onTrackPlayed, recoverUnsupportedAudio, resolveBlobUrl, stopChannel]
  );

  loadTrackToDeckRef.current = loadTrackToDeck;

  const togglePreviewTrack = useCallback(
    async (track: SoundTrack) => {
      const el = previewAudioRef.current;
      if (!el) return;
      if (previewTrackIdRef.current === track.id) {
        stopPreview();
        return;
      }
      ensureAudioGraph();
      const url = await resolveBlobUrl(track);
      if (!url) {
        onError?.(`Audio file for "${track.name}" is missing from local storage.`);
        return;
      }
      el.pause();
      if (el.src !== url) {
        el.src = url;
        // A new blob resource is already positioned at zero; don't seek until
        // its metadata/range map has been initialized by the browser.
      }
      el.loop = false;
      el.volume = settingsRef.current.masterMuted ? 0 : clamp(settingsRef.current.masterVolume);
      setPreviewTrackId(track.id);
      try {
        await el.play();
      } catch (error) {
        setPreviewTrackId(null);
        const domError = error instanceof DOMException ? error : null;
        if (domError?.name === 'AbortError') return;
        if (domError?.name === 'NotAllowedError' || domError?.name === 'SecurityError') {
          if (domError.name === 'SecurityError') {
            onError?.(`The browser denied access to "${track.name}". Re-import the audio file and try again.`);
          }
        } else if (el.error && el.error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
          onError?.(`The browser cannot decode "${track.name}". It may use an unsupported codec or be damaged; try an MP3, WAV, M4A, AAC, or OGG file.`);
        } else {
          onError?.(`Could not preview "${track.name}". The audio file may be damaged or missing.`);
        }
      }
    },
    [ensureAudioGraph, onError, resolveBlobUrl, stopPreview]
  );

  // Restore last loaded Deck A & Deck B tracks once after IndexedDB finishes loading
  useEffect(() => {
    if (decksRestoredRef.current || tracks.length === 0) return;
    decksRestoredRef.current = true;
    try {
      const raw = localStorage.getItem(LOADED_DECKS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { bgm?: string | null; dialogue?: string | null };
      if (saved.bgm) {
        const trackA = tracks.find((t) => t.id === saved.bgm);
        if (trackA) {
          loadTrackToDeck('bgm', trackA, { autoPlay: false });
        }
      }
      if (saved.dialogue) {
        const trackB = tracks.find((t) => t.id === saved.dialogue);
        if (trackB) {
          loadTrackToDeck('dialogue', trackB, { autoPlay: false });
        }
      }
    } catch {
      // ignore invalid saved state
    }
  }, [loadTrackToDeck, tracks]);

  const playTrack = useCallback(
    async (track: SoundTrack, options?: { toggleIfPlaying?: boolean; restartIfPaused?: boolean }) => {
      await loadTrackToDeck(track.channel, track, {
        autoPlay: true,
        toggleIfPlaying: options?.toggleIfPlaying !== false,
        restartIfPaused: options?.restartIfPaused,
      });
    },
    [loadTrackToDeck]
  );

  const pauseChannel = useCallback((channel: AudioChannel) => {
    const el = channel === 'bgm' ? bgmAudioRef.current : dialogueAudioRef.current;
    const setState = channel === 'bgm' ? setBgmState : setDialogueState;
    if (!el) return;
    el.pause();
    setState((prev) => (prev.status === 'playing' ? { ...prev, status: 'paused' } : prev));
  }, []);

  const resumeChannel = useCallback(
    async (channel: AudioChannel) => {
      const el = channel === 'bgm' ? bgmAudioRef.current : dialogueAudioRef.current;
      const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
      const setState = channel === 'bgm' ? setBgmState : setDialogueState;
      if (!el || !stateRef.current.trackId) return;

      if (settingsRef.current.soloMode) {
        stopChannel(channel === 'bgm' ? 'dialogue' : 'bgm');
      }

      ensureAudioGraph();
      applyMixParams();

      try {
        await el.play();
        setState((prev) => ({ ...prev, status: 'playing' }));
        setLastActiveChannel(channel);
      } catch (error) {
        const domError = error instanceof DOMException ? error : null;
        if (domError?.name === 'AbortError') return;
        if (domError?.name === 'NotAllowedError' || domError?.name === 'SecurityError') {
          setState((prev) => ({ ...prev, status: 'paused' }));
          if (domError.name === 'SecurityError') {
            onError?.('The browser denied access to this audio source. Re-import the local audio file and try again.');
          }
        } else if (isAudioDecodeFailure(el, domError)) {
          const track = tracksRef.current.find((item) => item.id === stateRef.current.trackId);
          if (!track) {
            onError?.('The loaded audio is missing from the library.');
            return;
          }
          try {
            await recoverUnsupportedAudio(track, el);
            setState((prev) => ({ ...prev, status: 'paused', currentTime: 0 }));
          } catch (recoveryError) {
            setState((prev) => ({ ...prev, status: 'idle', currentTime: 0 }));
            onError?.(recoveryError instanceof Error ? recoveryError.message : 'This audio could not be decoded in the browser.');
          }
        } else if (el.error && el.error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
          onError?.('The browser cannot decode this audio. It may use an unsupported codec or be damaged; try an MP3, WAV, M4A, AAC, or OGG file.');
        } else {
          onError?.('Unable to resume playback. The loaded audio file may be damaged or missing.');
        }
      }
    },
    [applyMixParams, ensureAudioGraph, onError, recoverUnsupportedAudio, stopChannel]
  );

  const togglePlayPauseChannel = useCallback(
    (channel: AudioChannel) => {
      const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
      if (stateRef.current.status === 'playing') {
        pauseChannel(channel);
      } else if (stateRef.current.status === 'paused') {
        resumeChannel(channel);
      } else if (stateRef.current.trackId) {
        const track = tracksRef.current.find((t) => t.id === stateRef.current.trackId);
        if (track) loadTrackToDeck(channel, track, { autoPlay: true, restartIfPaused: true });
      }
    },
    [loadTrackToDeck, pauseChannel, resumeChannel]
  );

  const seekChannel = useCallback((channel: AudioChannel, seconds: number) => {
    const el = channel === 'bgm' ? bgmAudioRef.current : dialogueAudioRef.current;
    const setState = channel === 'bgm' ? setBgmState : setDialogueState;
    if (!el) return;
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
    const safe = Math.max(0, Math.min(seconds, maxDur));
    try {
      el.currentTime = safe;
    } catch {
      // ignore if metadata not ready
    }
    setState((prev) => ({ ...prev, currentTime: safe }));
  }, []);

  const nudgeDeck = useCallback(
    (channel: AudioChannel, deltaSeconds: number) => {
      const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
      if (!stateRef.current.trackId) return;
      seekChannel(channel, stateRef.current.currentTime + deltaSeconds);
    },
    [seekChannel]
  );

  const setDeckCue = useCallback((channel: AudioChannel) => {
    const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
    if (!stateRef.current.trackId) return;
    setCuePoints((prev) => ({ ...prev, [channel]: stateRef.current.currentTime }));
  }, []);

  const jumpToCue = useCallback(
    async (channel: AudioChannel, playIfPaused = true) => {
      const cue = cuePointsRef.current[channel] ?? 0;
      seekChannel(channel, cue);
      const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
      if (playIfPaused && stateRef.current.status !== 'playing' && stateRef.current.trackId) {
        await resumeChannel(channel);
      }
    },
    [resumeChannel, seekChannel]
  );

  const toggleChannelMute = useCallback((channel: AudioChannel) => {
    const setState = channel === 'bgm' ? setBgmState : setDialogueState;
    setState((prev) => ({ ...prev, muted: !prev.muted }));
  }, []);

  const toggleDeckFx = useCallback((channel: AudioChannel, fxKey: keyof DeckFxSettings) => {
    const key = channel === 'bgm' ? 'bgmFx' : 'dialogueFx';
    setSettings((prev) => ({
      ...prev,
      [key]: { ...prev[key], [fxKey]: !prev[key][fxKey] },
    }));
  }, []);

  const triggerHotCue = useCallback(
    async (channel: AudioChannel, index: number) => {
      const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
      if (!stateRef.current.trackId) return;
      const existing = hotCuesRef.current[channel][index];
      if (existing === null) {
        setHotCues((prev) => {
          const nextArr = [...prev[channel]];
          nextArr[index] = stateRef.current.currentTime;
          return { ...prev, [channel]: nextArr };
        });
      } else {
        seekChannel(channel, existing);
        if (stateRef.current.status !== 'playing') {
          await resumeChannel(channel);
        }
      }
    },
    [resumeChannel, seekChannel]
  );

  const clearHotCue = useCallback((channel: AudioChannel, index: number) => {
    setHotCues((prev) => {
      const nextArr = [...prev[channel]];
      nextArr[index] = null;
      return { ...prev, [channel]: nextArr };
    });
  }, []);

  const setLoopIn = useCallback((channel: AudioChannel) => {
    const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
    if (!stateRef.current.trackId) return;
    const t = stateRef.current.currentTime;
    setLoopRegions((prev) => ({
      ...prev,
      [channel]: { start: t, end: null, active: false },
    }));
  }, []);

  const setLoopOut = useCallback((channel: AudioChannel) => {
    const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
    if (!stateRef.current.trackId) return;
    const t = stateRef.current.currentTime;
    setLoopRegions((prev) => {
      const start = prev[channel].start ?? Math.max(0, t - 2);
      if (t <= start + 0.15) return prev;
      return {
        ...prev,
        [channel]: { start, end: t, active: true },
      };
    });
  }, []);

  const toggleLoopRegion = useCallback((channel: AudioChannel) => {
    const stateRef = channel === 'bgm' ? bgmStateRef : dialogueStateRef;
    if (!stateRef.current.trackId) return;
    setLoopRegions((prev) => {
      const curr = prev[channel];
      if (curr.start !== null && curr.end !== null) {
        return { ...prev, [channel]: { ...curr, active: !curr.active } };
      }
      // Quick auto-4-second loop around current position when no IN/OUT set yet
      const s = Math.max(0, stateRef.current.currentTime);
      const maxD = stateRef.current.duration || s + 4;
      const e = Math.min(maxD, s + 4);
      if (e - s < 0.25) return prev;
      return { ...prev, [channel]: { start: s, end: e, active: true } };
    });
  }, []);

  const clearLoopRegion = useCallback((channel: AudioChannel) => {
    setLoopRegions((prev) => ({ ...prev, [channel]: { ...EMPTY_LOOP } }));
  }, []);

  const syncDeckBpm = useCallback((channel: AudioChannel) => {
    const other: AudioChannel = channel === 'bgm' ? 'dialogue' : 'bgm';
    const thisTrack = tracksRef.current.find(
      (t) => t.id === (channel === 'bgm' ? bgmStateRef : dialogueStateRef).current.trackId
    );
    const otherTrack = tracksRef.current.find(
      (t) => t.id === (other === 'bgm' ? bgmStateRef : dialogueStateRef).current.trackId
    );
    const otherRate = other === 'bgm' ? settingsRef.current.bgmRate : settingsRef.current.dialogueRate;

    if (thisTrack?.bpm && otherTrack?.bpm && thisTrack.bpm > 0) {
      const targetEffectiveBpm = otherTrack.bpm * otherRate;
      const nextRate = Math.max(0.5, Math.min(1.75, targetEffectiveBpm / thisTrack.bpm));
      setSettings((prev) =>
        channel === 'bgm'
          ? { ...prev, bgmRate: Number(nextRate.toFixed(2)) }
          : { ...prev, dialogueRate: Number(nextRate.toFixed(2)) }
      );
      return Number(nextRate.toFixed(2));
    }
    // Fallback when BPM isn't detected: match the other deck's speed ratio directly
    setSettings((prev) =>
      channel === 'bgm' ? { ...prev, bgmRate: otherRate } : { ...prev, dialogueRate: otherRate }
    );
    return otherRate;
  }, []);

  const toggleDeckEq = useCallback((channel: AudioChannel, patch: Partial<DeckEqSettings>) => {
    const key = channel === 'bgm' ? 'bgmEq' : 'dialogueEq';
    setSettings((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  }, []);

  const resetDeckEq = useCallback((channel: AudioChannel) => {
    const key = channel === 'bgm' ? 'bgmEq' : 'dialogueEq';
    setSettings((prev) => ({
      ...prev,
      [key]: { ...DEFAULT_EQ },
    }));
  }, []);

  const autoCrossfadeTo = useCallback(
    (target: 'bgm' | 'dialogue' | 'center', durationMs = 2400) => {
      if (fadeRafRef.current !== null) {
        cancelAnimationFrame(fadeRafRef.current);
      }
      const startVal = settingsRef.current.crossfader ?? 0;
      const endVal = target === 'bgm' ? -1 : target === 'dialogue' ? 1 : 0;
      if (Math.abs(endVal - startVal) < 0.01) return;

      const startTime = performance.now();
      setIsAutoFading(true);

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        // Smooth ease-in-out curve
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const val = startVal + (endVal - startVal) * eased;
        setSettings((prev) => ({ ...prev, crossfader: Number(val.toFixed(3)) }));
        if (t < 1) {
          fadeRafRef.current = requestAnimationFrame(step);
        } else {
          fadeRafRef.current = null;
          setIsAutoFading(false);
        }
      };

      fadeRafRef.current = requestAnimationFrame(step);
    },
    []
  );

  const playRandomFromList = useCallback(
    (pool: SoundTrack[]) => {
      if (pool.length === 0) return;
      const currentBgm = bgmStateRef.current.trackId;
      const currentDlg = dialogueStateRef.current.trackId;
      const filtered = pool.filter((t) => t.id !== currentBgm && t.id !== currentDlg);
      const source = filtered.length > 0 ? filtered : pool;
      const pick = source[Math.floor(Math.random() * source.length)];
      playTrack(pick, { toggleIfPlaying: false, restartIfPaused: true });
    },
    [playTrack]
  );

  const evictTrack = useCallback(
    (trackId: string) => {
      if (bgmStateRef.current.trackId === trackId) {
        stopChannel('bgm');
        setBgmState((prev) => ({ ...prev, trackId: null, duration: 0, currentTime: 0 }));
        setCuePoints((prev) => ({ ...prev, bgm: null }));
      }
      if (dialogueStateRef.current.trackId === trackId) {
        stopChannel('dialogue');
        setDialogueState((prev) => ({ ...prev, trackId: null, duration: 0, currentTime: 0 }));
        setCuePoints((prev) => ({ ...prev, dialogue: null }));
      }
      if (previewTrackIdRef.current === trackId) {
        stopPreview();
      }
      const url = urlCacheRef.current.get(trackId);
      if (url) {
        URL.revokeObjectURL(url);
        urlCacheRef.current.delete(trackId);
      }
      try {
        const raw = localStorage.getItem(LOADED_DECKS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { bgm?: string | null; dialogue?: string | null };
          const next = {
            bgm: parsed.bgm === trackId ? null : parsed.bgm ?? null,
            dialogue: parsed.dialogue === trackId ? null : parsed.dialogue ?? null,
          };
          localStorage.setItem(LOADED_DECKS_KEY, JSON.stringify(next));
        }
      } catch {
        // ignore
      }
    },
    [stopChannel, stopPreview]
  );

  const updateSettings = useCallback((patch: Partial<SoundSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...patch,
      ...(patch.masterVolume === undefined ? {} : { masterVolume: clamp(patch.masterVolume) }),
    }));
  }, []);

  const playDjFx = useCallback(
    (id: DjFxId) => {
      const s = settingsRef.current;
      if (s.masterMuted) return;
      const graph = ensureAudioGraph();
      if (!graph) return;

      void triggerDjFx(id, s.masterVolume, graph.ctx, graph.recordDest ?? graph.bgm.outputGain);
    },
    [ensureAudioGraph]
  );

  const startRecording = useCallback(() => {
    if (isRecording || typeof MediaRecorder === 'undefined') return;
    const graph = ensureAudioGraph();
    if (!graph?.recordDest) {
      onError?.('Recording is not supported by this browser.');
      return;
    }

    try {
      const recorder = new MediaRecorder(graph.recordDest.stream);
      mediaRecorderRef.current = recorder;
      recordChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (lastRecordingUrlRef.current) URL.revokeObjectURL(lastRecordingUrlRef.current);
        const url = URL.createObjectURL(blob);
        lastRecordingUrlRef.current = url;
        setLastRecordingUrl(url);
        recordChunksRef.current = [];
      };
      recorder.start(1000);
      setRecordingSeconds(0);
      setIsRecording(true);
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((seconds) => seconds + 1);
      }, 1000);
    } catch {
      onError?.('Unable to start mix recording.');
    }
  }, [ensureAudioGraph, isRecording, onError]);

  const stopRecording = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    mediaRecorderRef.current = null;
    setIsRecording(false);
  }, []);

  const clearRecording = useCallback(() => {
    if (lastRecordingUrlRef.current) {
      URL.revokeObjectURL(lastRecordingUrlRef.current);
      lastRecordingUrlRef.current = null;
    }
    setLastRecordingUrl(null);
  }, []);

  // First unlock of audio context and HTML audio elements
  useEffect(() => {
    let unlocked = false;
    const unlockAudio = () => {
      void resumeSharedAudioContext();
      const graph = ensureAudioGraph() as (MasterAudioGraph & {
        bgmOutputSink?: HTMLAudioElement;
        dialogueOutputSink?: HTMLAudioElement;
      }) | null;
      void graph?.bgmOutputSink?.play().catch(() => {});
      void graph?.dialogueOutputSink?.play().catch(() => {});

      if (unlocked) return;
      unlocked = true;
      const elements = [
        bgmAudioRef.current,
        dialogueAudioRef.current,
        previewAudioRef.current,
      ].filter((element): element is HTMLAudioElement => Boolean(element));

      for (const element of elements) {
        if (!element.paused || !element.src) continue;
        const wasMuted = element.muted;
        element.muted = true;
        const playPromise = element.play();
        void playPromise
          .then(() => {
            element.pause();
            element.muted = wasMuted;
          })
          .catch(() => {
            element.muted = wasMuted;
          });
      }
    };

    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    window.addEventListener('click', unlockAudio);
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('click', unlockAudio);
    };
  }, [ensureAudioGraph]);

  return {
    settings,
    bgmState,
    dialogueState,
    cuePoints,
    hotCues,
    loopRegions,
    previewTrackId,
    isRecording,
    recordingSeconds,
    lastRecordingUrl,
    isAutoFading,
    lastActiveChannel,
    isBgmDucked: settings.duckBgmOnDialogue && dialogueState.status === 'playing',
    getLevels,
    togglePreviewTrack,
    togglePlayPauseChannel,
    startRecording,
    stopRecording,
    clearRecording,
    setSettings,
    setBgmState,
    setDialogueState,
    setCuePoints,
    setHotCues,
    setLoopRegions,
    setPreviewTrackId,
    setIsRecording,
    setRecordingSeconds,
    setLastRecordingUrl,
    setIsAutoFading,
    loadTrackToDeck,
    playTrack,
    stopChannel,
    stopPreview,
    stopAll,
    seekChannel,
    nudgeDeck,
    setDeckCue,
    jumpToCue,
    toggleChannelMute,
    toggleDeckFx,
    triggerHotCue,
    clearHotCue,
    setLoopIn,
    setLoopOut,
    toggleLoopRegion,
    clearLoopRegion,
    syncDeckBpm,
    toggleDeckEq,
    resetDeckEq,
    autoCrossfadeTo,
    playRandomFromList,
    evictTrack,
    updateSettings,
    setDeckAudioOutput,
    testDeckAudioOutput,
    playDjFx,
    updateDeckEq: toggleDeckEq,
  };
}
