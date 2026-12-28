export type MainCategory = 'mass_bgm' | 'situation_bgm' | 'counter_dialogue';

export type AudioChannel = 'bgm' | 'dialogue';

export type ColorKey =
  | 'amber'
  | 'crimson'
  | 'cobalt'
  | 'emerald'
  | 'coral'
  | 'violet'
  | 'teal'
  | 'rose';

export type ViewId =
  | 'dashboard'
  | 'dj_mixer'
  | 'clipper'
  | 'mass_bgm'
  | 'situation_bgm'
  | 'counter_dialogue'
  | 'library';

export type BrowserCategory =
  | 'all'
  | 'mass_bgm'
  | 'situation_bgm'
  | 'counter_dialogue'
  | 'comedy'
  | 'favorites';

export interface DeckEqSettings {
  low: number; // -12 to +12 dB
  mid: number; // -12 to +12 dB
  high: number; // -12 to +12 dB
  filter: number; // -1 = low-pass sweep, 0 = neutral, +1 = high-pass sweep
  gain: number; // 0.25 to 2.0 (trim gain multiplier)
}

export type VocalKillMode = 'normal' | 'reduce' | 'instrumental';

export interface VocalKillSettings {
  enabled: boolean;
  mode: VocalKillMode;
  intensity: number;
}

export interface DeckFxSettings {
  echo: boolean;
  reverb: boolean;
}

export interface DeckLoopRegion {
  start: number | null;
  end: number | null;
  active: boolean;
}

export interface SoundTrack {
  id: string;
  name: string;
  category: MainCategory;
  subcategory: string;
  channel: AudioChannel;
  volume: number;
  duration: number;
  waveform: number[];
  bpm?: number;
  isFavorite: boolean;
  isSample: boolean;
  samplePresetId?: string;
  shortcutKey?: string;
  color: ColorKey;
  fileName?: string;
  externalUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  audioHash?: string;
  playCount: number;
  lastPlayedAt?: number;
  createdAt: number;
  description?: string;
  folderId?: string;
}

export interface TrackFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface ChannelPlaybackState {
  trackId: string | null;
  status: 'idle' | 'playing' | 'paused';
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  loop: boolean;
}

export interface SoundSettings {
  masterVolume: number;
  masterMuted: boolean;
  bgmVolume: number;
  dialogueVolume: number;
  bgmLoop: boolean;
  dialogueLoop: boolean;
  autoPlayBgmOnLoad: boolean;
  autoPlayDialogueOnLoad: boolean;
  duckBgmOnDialogue: boolean;
  soloMode: boolean;
  crossfader: number; // -1 = full Deck A, 0 = center, +1 = full Deck B
  bgmRate: number; // 0.5 to 1.75
  dialogueRate: number; // 0.5 to 1.75
  bgmEq: DeckEqSettings;
  dialogueEq: DeckEqSettings;
  bgmFx: DeckFxSettings;
  dialogueFx: DeckFxSettings;
  headphoneCue: AudioChannel | null;
  bgmVocalKill: VocalKillSettings;
  dialogueVocalKill: VocalKillSettings;
}
