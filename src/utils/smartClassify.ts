import { guessColorForSubcategory } from '../data/categories';
import { AudioChannel, ColorKey, MainCategory, SoundTrack } from '../types/sound';

const EXT_REGEX = /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i;

export interface SmartClassification {
  category: MainCategory;
  subcategory: string;
  channel: AudioChannel;
  color: ColorKey;
}

const BGM_KEYWORDS = [
  'bgm',
  'background music',
  'theme',
  'beat',
  'kuthu',
  'dappankuthu',
  'bass',
  'drop',
  'entry',
  'intro',
  'mass',
  'music',
  'song',
  'remix',
  'mashup',
  'loop',
  'ost',
  'score',
  'ringtone',
  'violin',
  'flute',
  'piano',
  'guitar',
  'synth',
  'drum',
  'parai',
  'thavil',
  'nadaswaram',
  'instrumental',
  'interlude',
  'elevation',
  'title card',
  'slowmo',
  'slow mo',
  'trailer',
  'teaser',
  'promo',
  'anirudh',
  'yuvan',
  'u1',
  'rahman',
  'arr',
  'harris',
  'gv prakash',
  'santhosh narayanan',
  'sana',
  'deva',
  'vidyasagar',
  'ilayaraja',
  'ilaiyaraaja',
  'hiphop',
  'adithya',
  'vikram',
  'suriya',
  'lokesh',
  'leo',
  'jailer',
  'master',
  'kaithi',
  'mankatha',
  'kabali',
  'petta',
  'billa',
  'kaththi',
  'mersal',
  'bigil',
  'theri',
  'beast',
  'varisu',
  'goat',
];

const SITUATION_KEYWORDS = [
  'suspense',
  'mystery',
  'tension',
  'heartbeat',
  'timer',
  'countdown',
  'clock',
  'shock',
  'twist',
  'unexpected',
  'victory',
  'winner',
  'win',
  'champion',
  'award',
  'fanfare',
  'celebrat',
  'applause',
  'clap',
  'ovation',
  'cheer',
  'crowd',
  'fail',
  'failure',
  'lose',
  'sad',
  'emotion',
  'emotional',
  'crying',
  'cry',
  'buzzer',
  'siren',
  'airhorn',
  'horn',
  'alarm',
  'whistle',
  'boing',
  'rimshot',
  'scratch',
  'cymbal',
  'ding',
  'chime',
  'bell',
  'sfx',
  'sound effect',
  'wah wah',
  'trombone',
  'drum roll',
  'drumroll',
  'appreciation',
  'tribute',
];

// Spoken Tamil / Tanglish comedy & movie dialogue words
const TANGLISH_DIALOGUE_WORDS = [
  'dei',
  'deii',
  'da ',
  ' da',
  'di ',
  ' di',
  'machan',
  'machi',
  'nanba',
  'anna',
  'thambi',
  'akka',
  'mama',
  'mister',
  'sir',
  'boss',
  'bro',
  'nanga',
  'naanga',
  'nangala',
  'neenga',
  'enga',
  'ungaluku',
  'enaku',
  'enakku',
  'unaku',
  'unakku',
  'enna',
  'ennada',
  'ennamma',
  'ethu',
  'epdi',
  'eppadi',
  'yen',
  'yenda',
  'yaaru',
  'yarru',
  'yaru',
  'poda',
  'podi',
  'podu',
  'ponga',
  'vada',
  'vaada',
  'vaanga',
  'sollu',
  'solli',
  'solra',
  'sonna',
  'pannu',
  'pandra',
  'panra',
  'pannanum',
  'pandrono',
  'panni',
  'kudu',
  'kudunga',
  'paaru',
  'paru',
  'paathu',
  'iruku',
  'irukku',
  'iruken',
  'illa',
  'illai',
  'aana',
  'aprm',
  'approm',
  'appo',
  'ippo',
  'ithu',
  'athu',
  'atha',
  'itha',
  'konjam',
  'konjom',
  'romba',
  'roma',
  'sema',
  'vela',
  'building',
  'basement',
  'base ment',
  'strong',
  'weak',
  'built up',
  'buildup',
  'peela',
  'vitrano',
  'vitra',
  'athigari',
  'salute',
  'saluate',
  'korangu',
  'bomma',
  'otha',
  'othada',
  'tharai',
  'tharaiya',
  'aama',
  'aamaa',
  'seri',
  'sari',
  'vendam',
  'vena',
  'venam',
  'podhum',
  'pothum',
  'mudiyala',
  'theriyala',
  'puriyala',
  'vidu',
  'vidra',
  'keka',
  'satham',
  'avan',
  'ivan',
  'avaru',
  'ivaru',
  'evalo',
  'evlo',
  'onnum',
  'ellam',
  'varaan',
  'vaaran',
  'poran',
  'poguthu',
  'poitu',
  'ayyo',
  'aiyyo',
  'aiyo',
  'adei',
  'ada',
  'aii',
  'ahhh',
  'uhhh',
  'ohhh',
  'dialogue',
  'dialog',
  'counter',
  'punch',
  'meme',
  'troll',
  'voice',
  'vadivelu',
  'santhanam',
  'goundamani',
  'senthil',
  'vivek',
  'yogi babu',
  'soori',
  'comedy',
  'laugh',
  'joke',
  'angry',
  'scold',
];

function containsAny(haystack: string, list: string[]): boolean {
  for (const word of list) {
    if (haystack.includes(word)) return true;
  }
  return false;
}

function detectHeroActorSubcategory(lower: string, forCategory: MainCategory): string | null {
  if (forCategory === 'mass_bgm') {
    if (lower.includes('vijay') || lower.includes('thalapathy')) return 'Vijay BGMs';
    if (lower.includes('ajith') || lower.includes('thala ')) return 'Ajith BGMs';
    if (lower.includes('rajini') || lower.includes('superstar')) return 'Rajinikanth BGMs';
    if (lower.includes('suriya')) return 'Suriya BGMs';
    if (lower.includes('vikram')) return 'Vikram BGMs';
    if (lower.includes('anirudh')) return 'Anirudh BGMs';
    return null;
  }
  if (forCategory === 'counter_dialogue') {
    if (lower.includes('vadivelu')) return 'Vadivelu';
    if (lower.includes('santhanam')) return 'Santhanam';
    if (lower.includes('goundamani')) return 'Goundamani';
    if (lower.includes('senthil')) return 'Senthil';
    if (lower.includes('vijay') || lower.includes('thalapathy')) return 'Vijay';
    if (lower.includes('ajith') || lower.includes('thala ')) return 'Ajith';
    if (lower.includes('rajini') || lower.includes('superstar')) return 'Rajinikanth';
    return null;
  }
  return null;
}

function detectSituationSubcategory(lower: string): string {
  if (lower.includes('clap') || lower.includes('applause') || lower.includes('ovation') || lower.includes('cheer') || lower.includes('celebrat') || lower.includes('party') || lower.includes('appreciation') || lower.includes('tribute')) {
    return 'Celebration';
  }
  if (lower.includes('victory') || lower.includes('win') || lower.includes('champion') || lower.includes('award') || lower.includes('fanfare') || lower.includes('ding')) {
    return 'Victory';
  }
  if (lower.includes('fail') || lower.includes('lose') || lower.includes('buzzer') || lower.includes('wrong') || lower.includes('wah') || lower.includes('trombone')) {
    return 'Failure';
  }
  if (lower.includes('suspense') || lower.includes('mystery') || lower.includes('drum roll') || lower.includes('drumroll')) {
    return 'Suspense';
  }
  if (lower.includes('tension') || lower.includes('heartbeat') || lower.includes('timer') || lower.includes('countdown') || lower.includes('clock')) {
    return 'Tension';
  }
  if (lower.includes('shock') || lower.includes('airhorn') || lower.includes('alarm') || lower.includes('siren')) {
    return 'Shock';
  }
  if (lower.includes('sad') || lower.includes('emotion') || lower.includes('cry')) {
    return 'Emotional';
  }
  if (lower.includes('boing') || lower.includes('whistle') || lower.includes('rimshot') || lower.includes('funny') || lower.includes('comedy')) {
    return 'Comedy';
  }
  return 'Unexpected Moments';
}

/**
 * Classifies a file name + optional duration accurately between
 * Counter Dialogues (Deck B), Mass BGM (Deck A), and Situation BGMs/SFX (Deck A).
 */
export function smartClassifyAudio(nameOrFile: string, durationSec = 0): SmartClassification {
  const clean = nameOrFile
    .replace(EXT_REGEX, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const padded = ` ${clean} `;

  const explicitDialogue =
    clean.includes('dialogue') ||
    clean.includes('dialog') ||
    clean.includes('counter') ||
    clean.includes('punch') ||
    clean.includes('vadivelu') ||
    clean.includes('santhanam') ||
    clean.includes('goundamani') ||
    clean.includes('senthil') ||
    clean.includes('vivek') ||
    clean.includes('soori') ||
    clean.includes('yogi babu');

  const hasBgmKeyword = containsAny(clean, BGM_KEYWORDS);
  const hasSituationKeyword = containsAny(clean, SITUATION_KEYWORDS);
  const hasTanglishDialogue = containsAny(padded, TANGLISH_DIALOGUE_WORDS);

  let category: MainCategory;
  let subcategory: string;

  if (explicitDialogue || (hasTanglishDialogue && !hasBgmKeyword && !hasSituationKeyword)) {
    category = 'counter_dialogue';
    subcategory = detectHeroActorSubcategory(padded, 'counter_dialogue') ?? 'Other Tamil Movie Dialogues';
  } else if (hasBgmKeyword && !explicitDialogue) {
    category = 'mass_bgm';
    subcategory = detectHeroActorSubcategory(padded, 'mass_bgm') ?? 'Hero Entry BGMs';
  } else if (hasSituationKeyword && !explicitDialogue) {
    category = 'situation_bgm';
    subcategory = detectSituationSubcategory(clean);
  } else if (hasTanglishDialogue) {
    // Mixed keywords — short clips are overwhelmingly spoken dialogue reactions
    if (durationSec > 0 && durationSec <= 20) {
      category = 'counter_dialogue';
      subcategory = detectHeroActorSubcategory(padded, 'counter_dialogue') ?? 'Other Tamil Movie Dialogues';
    } else {
      category = 'mass_bgm';
      subcategory = detectHeroActorSubcategory(padded, 'mass_bgm') ?? 'Hero Entry BGMs';
    }
  } else if (durationSec > 0 && durationSec <= 18) {
    // Unlabelled short clip (≤ 18s) defaults cleanly to Dialogue so Deck B works out of the box
    category = 'counter_dialogue';
    subcategory = 'Other Tamil Movie Dialogues';
  } else if (durationSec > 18) {
    category = 'mass_bgm';
    subcategory = 'Hero Entry BGMs';
  } else {
    category = 'counter_dialogue';
    subcategory = 'Other Tamil Movie Dialogues';
  }

  const channel: AudioChannel = category === 'counter_dialogue' ? 'dialogue' : 'bgm';
  const color = guessColorForSubcategory(category, subcategory);

  return { category, subcategory, channel, color };
}

export function reclassifyTrackIfNeeded(track: SoundTrack): { track: SoundTrack; changed: boolean } {
  const result = smartClassifyAudio(track.name || track.fileName || '', track.duration);
  const changed =
    track.category !== result.category ||
    track.subcategory !== result.subcategory ||
    track.channel !== result.channel;

  if (!changed) return { track, changed: false };
  return {
    changed: true,
    track: {
      ...track,
      category: result.category,
      subcategory: result.subcategory,
      channel: result.channel,
      color: result.color,
    },
  };
}
