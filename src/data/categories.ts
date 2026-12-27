import { AudioChannel, ColorKey, MainCategory } from '../types/sound';

export interface CategoryMeta {
  id: MainCategory;
  label: string;
  shortLabel: string;
  description: string;
  defaultChannel: AudioChannel;
  defaultColor: ColorKey;
  subcategories: string[];
}

export const CATEGORIES: Record<MainCategory, CategoryMeta> = {
  mass_bgm: {
    id: 'mass_bgm',
    label: 'Mass BGM',
    shortLabel: 'Mass BGM',
    description: 'High-energy hero entries, bass drops, and theatre-style background themes.',
    defaultChannel: 'bgm',
    defaultColor: 'amber',
    subcategories: [
      'Hero Entry BGMs',
      'Vijay BGMs',
      'Ajith BGMs',
      'Rajinikanth BGMs',
      'Suriya BGMs',
      'Vikram BGMs',
      'Anirudh BGMs',
    ],
  },
  situation_bgm: {
    id: 'situation_bgm',
    label: 'Situation BGMs',
    shortLabel: 'Situations',
    description: 'Instant mood cues for comedy, suspense, victory, fails, and plot twists.',
    defaultChannel: 'bgm',
    defaultColor: 'teal',
    subcategories: [
      'Comedy',
      'Suspense',
      'Shock',
      'Victory',
      'Failure',
      'Celebration',
      'Emotional',
      'Tension',
      'Unexpected Moments',
    ],
  },
  counter_dialogue: {
    id: 'counter_dialogue',
    label: 'Counter Dialogues',
    shortLabel: 'Dialogues',
    description: 'Punchlines, comebacks, and comedic reactions layered cleanly over BGM.',
    defaultChannel: 'dialogue',
    defaultColor: 'coral',
    subcategories: [
      'Vijay',
      'Ajith',
      'Rajinikanth',
      'Vadivelu',
      'Santhanam',
      'Goundamani',
      'Senthil',
      'Other Tamil Movie Dialogues',
    ],
  },
};

export function getSubcategoryLabel(sub: string): string {
  return sub;
}

export const CATEGORY_LIST: CategoryMeta[] = [
  CATEGORIES.mass_bgm,
  CATEGORIES.situation_bgm,
  CATEGORIES.counter_dialogue,
];

export interface PadPalette {
  bg: string;
  bgActive: string;
  border: string;
  borderActive: string;
  accentText: string;
  bar: string;
  swatch: string;
  label: string;
}

export const PAD_PALETTES: Record<ColorKey, PadPalette> = {
  amber: {
    bg: 'bg-gradient-to-br from-[#3A280B] via-[#271C0B] to-[#17130D]',
    bgActive: 'bg-gradient-to-br from-[#61400E] via-[#3E2A0B] to-[#1E160C]',
    border: 'border-amber-500/28 hover:border-amber-400/65',
    borderActive: 'border-amber-300',
    accentText: 'text-amber-300',
    bar: 'bg-amber-400',
    swatch: 'bg-amber-500',
    label: 'Amber',
  },
  crimson: {
    bg: 'bg-gradient-to-br from-[#3E1318] via-[#280F13] to-[#180E11]',
    bgActive: 'bg-gradient-to-br from-[#671A24] via-[#411218] to-[#1F0F12]',
    border: 'border-red-500/28 hover:border-red-400/65',
    borderActive: 'border-red-300',
    accentText: 'text-red-300',
    bar: 'bg-red-400',
    swatch: 'bg-red-500',
    label: 'Crimson',
  },
  cobalt: {
    bg: 'bg-gradient-to-br from-[#122646] via-[#0F1B30] to-[#0D131E]',
    bgActive: 'bg-gradient-to-br from-[#1A3E73] via-[#12294B] to-[#0F1725]',
    border: 'border-blue-500/28 hover:border-blue-400/65',
    borderActive: 'border-blue-300',
    accentText: 'text-blue-300',
    bar: 'bg-blue-400',
    swatch: 'bg-blue-500',
    label: 'Cobalt',
  },
  emerald: {
    bg: 'bg-gradient-to-br from-[#0E3124] via-[#0D211A] to-[#0C1412]',
    bgActive: 'bg-gradient-to-br from-[#12523A] via-[#0F3326] to-[#0D1A16]',
    border: 'border-emerald-500/28 hover:border-emerald-400/65',
    borderActive: 'border-emerald-300',
    accentText: 'text-emerald-300',
    bar: 'bg-emerald-400',
    swatch: 'bg-emerald-500',
    label: 'Emerald',
  },
  coral: {
    bg: 'bg-gradient-to-br from-[#3D1F14] via-[#27150F] to-[#17100E]',
    bgActive: 'bg-gradient-to-br from-[#652F1B] via-[#402014] to-[#1E130F]',
    border: 'border-orange-500/28 hover:border-orange-400/65',
    borderActive: 'border-orange-300',
    accentText: 'text-orange-300',
    bar: 'bg-orange-400',
    swatch: 'bg-orange-500',
    label: 'Coral',
  },
  violet: {
    bg: 'bg-gradient-to-br from-[#271947] via-[#1A132F] to-[#12101D]',
    bgActive: 'bg-gradient-to-br from-[#432677] via-[#2B1B4F] to-[#171225]',
    border: 'border-violet-500/28 hover:border-violet-400/65',
    borderActive: 'border-violet-300',
    accentText: 'text-violet-300',
    bar: 'bg-violet-400',
    swatch: 'bg-violet-500',
    label: 'Violet',
  },
  teal: {
    bg: 'bg-gradient-to-br from-[#0F2F36] via-[#0E2025] to-[#0C1417]',
    bgActive: 'bg-gradient-to-br from-[#144E5A] via-[#10323B] to-[#0E191C]',
    border: 'border-cyan-500/28 hover:border-cyan-400/65',
    borderActive: 'border-cyan-300',
    accentText: 'text-cyan-300',
    bar: 'bg-cyan-400',
    swatch: 'bg-cyan-500',
    label: 'Teal',
  },
  rose: {
    bg: 'bg-gradient-to-br from-[#3D152C] via-[#26101E] to-[#170E14]',
    bgActive: 'bg-gradient-to-br from-[#641F48] via-[#3F1630] to-[#1E1019]',
    border: 'border-pink-500/28 hover:border-pink-400/65',
    borderActive: 'border-pink-300',
    accentText: 'text-pink-300',
    bar: 'bg-pink-400',
    swatch: 'bg-pink-500',
    label: 'Rose',
  },
};

export const COLOR_KEYS: ColorKey[] = [
  'amber',
  'crimson',
  'cobalt',
  'emerald',
  'coral',
  'violet',
  'teal',
  'rose',
];

export function guessColorForSubcategory(
  category: MainCategory,
  subcategory: string
): ColorKey {
  const s = subcategory.toLowerCase();
  if (s.includes('vijay')) return 'amber';
  if (s.includes('ajith')) return 'cobalt';
  if (s.includes('rajini')) return 'crimson';
  if (s.includes('suriya')) return 'teal';
  if (s.includes('vikram')) return 'rose';
  if (s.includes('anirudh')) return 'violet';
  if (s.includes('hero')) return 'amber';

  if (s.includes('victory') || s.includes('celebration')) return 'emerald';
  if (s.includes('comedy') || s.includes('vadivelu')) return 'coral';
  if (s.includes('suspense') || s.includes('tension')) return 'violet';
  if (s.includes('shock') || s.includes('failure')) return 'crimson';
  if (s.includes('emotional')) return 'cobalt';
  if (s.includes('unexpected')) return 'rose';
  if (s.includes('santhanam')) return 'teal';
  if (s.includes('goundamani')) return 'amber';
  if (s.includes('senthil')) return 'emerald';

  return CATEGORIES[category].defaultColor;
}

export function guessMetadataFromFilename(fileName: string): {
  cleanName: string;
  category: MainCategory;
  subcategory: string;
  channel: AudioChannel;
  color: ColorKey;
} {
  const base = fileName.replace(/\.[^/.]+$/, '');
  const cleanName =
    base
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 64) || 'Imported Audio';

  const lower = cleanName.toLowerCase();

  let category: MainCategory = 'situation_bgm';
  let subcategory = 'Unexpected Moments';

  const isDialogueHint =
    lower.includes('dialogue') ||
    lower.includes('dialog') ||
    lower.includes('counter') ||
    lower.includes('punch') ||
    lower.includes('vadivelu') ||
    lower.includes('santhanam') ||
    lower.includes('goundamani') ||
    lower.includes('senthil') ||
    lower.includes('voice');

  if (isDialogueHint) {
    category = 'counter_dialogue';
    if (lower.includes('vadivelu')) subcategory = 'Vadivelu';
    else if (lower.includes('santhanam')) subcategory = 'Santhanam';
    else if (lower.includes('goundamani')) subcategory = 'Goundamani';
    else if (lower.includes('senthil')) subcategory = 'Senthil';
    else if (lower.includes('vijay') || lower.includes('thalapathy')) subcategory = 'Vijay';
    else if (lower.includes('ajith') || lower.includes('thala')) subcategory = 'Ajith';
    else if (lower.includes('rajini') || lower.includes('superstar')) subcategory = 'Rajinikanth';
    else subcategory = 'Other Tamil Movie Dialogues';
  } else if (
    lower.includes('vijay') ||
    lower.includes('thalapathy') ||
    lower.includes('ajith') ||
    lower.includes('thala') ||
    lower.includes('rajini') ||
    lower.includes('superstar') ||
    lower.includes('suriya') ||
    lower.includes('vikram') ||
    lower.includes('anirudh') ||
    lower.includes('entry') ||
    lower.includes('mass') ||
    lower.includes('intro') ||
    lower.includes('theme')
  ) {
    category = 'mass_bgm';
    if (lower.includes('vijay') || lower.includes('thalapathy')) subcategory = 'Vijay BGMs';
    else if (lower.includes('ajith') || lower.includes('thala')) subcategory = 'Ajith BGMs';
    else if (lower.includes('rajini') || lower.includes('superstar')) subcategory = 'Rajinikanth BGMs';
    else if (lower.includes('suriya')) subcategory = 'Suriya BGMs';
    else if (lower.includes('vikram')) subcategory = 'Vikram BGMs';
    else if (lower.includes('anirudh')) subcategory = 'Anirudh BGMs';
    else subcategory = 'Hero Entry BGMs';
  } else {
    category = 'situation_bgm';
    if (lower.includes('comedy') || lower.includes('funny') || lower.includes('laugh')) subcategory = 'Comedy';
    else if (lower.includes('suspense') || lower.includes('mystery')) subcategory = 'Suspense';
    else if (lower.includes('shock') || lower.includes('omg') || lower.includes('what')) subcategory = 'Shock';
    else if (lower.includes('victory') || lower.includes('win') || lower.includes('champion')) subcategory = 'Victory';
    else if (lower.includes('fail') || lower.includes('lose')) subcategory = 'Failure';
    else if (lower.includes('celebrat') || lower.includes('party') || lower.includes('clap')) subcategory = 'Celebration';
    else if (lower.includes('emotion') || lower.includes('sad') || lower.includes('piano')) subcategory = 'Emotional';
    else if (lower.includes('tension') || lower.includes('heart') || lower.includes('timer')) subcategory = 'Tension';
    else if (lower.includes('twist') || lower.includes('unexpected') || lower.includes('scratch')) subcategory = 'Unexpected Moments';
    else subcategory = 'Comedy';
  }

  const channel: AudioChannel = category === 'counter_dialogue' ? 'dialogue' : 'bgm';
  const color = guessColorForSubcategory(category, subcategory);

  return { cleanName, category, subcategory, channel, color };
}
