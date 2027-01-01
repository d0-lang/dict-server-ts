import { stressedAs } from "./ipaStress.ts";
import { vowelledAs } from "./ipaVowels.ts";
import { hiragana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { isHistorical, type LanguageRules } from "./languages.ts";
import type {
  WiktextractForm,
  WiktextractSound,
} from "../source/wiktextract.ts";
import type { ImportEntry } from "./types.ts";
import type { WiktextractEntry } from "../source/wiktextract.ts";

/** A line's reading (ruby, a tagged form, or a sound) and the pronunciations its entry keeps. */

/**
 * The word in kana: the first form with ruby that spells `word` (or `word`
 * and kana after it), with each
 * base replaced by its reading (`食べる` with `[["食", "た"]]` is `たべる`).
 * Words without ruby (kana, or no kanji reading given) have none. A small
 * `ヶ` or `ヵ`, which ruby leaves bare, is read by the romanization
 * (`smallKe`).
 */
export const rubyReading = (
  word: string,
  forms: ReadonlyArray<WiktextractForm>,
): string | undefined => {
  for (const form of forms) {
    // The canonical form may add kana after the word: `勉強する` for the
    // する-verb `勉強`. The reading then drops the same kana.
    if (
      !form.form.startsWith(word) ||
      form.ruby === undefined ||
      form.ruby.length === 0
    )
      continue;
    const added = form.form.slice(word.length);
    if (form.ruby.some(([base]) => base !== undefined && added.includes(base)))
      continue;
    let rest = word;
    let reading = "";
    const fits = form.ruby.every((pair) => {
      const [base, kana] = pair;
      const at =
        base === undefined || pair.length !== 2 ? -1 : rest.indexOf(base);
      if (at < 0) return false;
      reading += rest.slice(0, at) + kana;
      rest = rest.slice(at + base!.length);
      return true;
    });
    if (fits) return smallKe(reading + rest, forms);
  }
  return undefined;
};

/**
 * `reading` with each small `ヶ` or `ヵ` as it is read: か in a counter
 * (`三ヶ月` is さんかげつ), が in a name (`関ヶ原` is せきがはら). Ruby gives
 * it no reading, but the romanization tells which: read が, it has one more
 * `g` than the rest of the reading has kana of the が row (`Chigasaki` for
 * ち + さき; `sankagetsu` for さん + げつ has only げ's). か without a
 * romanization: the counter is the common word.
 */
const smallKe = (
  reading: string,
  forms: ReadonlyArray<WiktextractForm>,
): string => {
  if (!/[ヶヵ]/u.test(reading)) return reading;
  const romanization = forms.find((form) =>
    form.tags?.includes("romanization"),
  )?.form;
  const count = (text: string, letters: RegExp) =>
    text.match(letters)?.length ?? 0;
  let voiced =
    romanization === undefined
      ? 0
      : count(romanization, /g/giu) -
        count(hiragana(reading), /[がぎぐげご]/gu);
  return reading.replace(/[ヶヵ]/gu, () => (voiced-- > 0 ? "が" : "か"));
};

/**
 * The headword's reading from a form tagged as one (`readingTags`: Korean
 * `romanization`, `meokda` for `먹다`), the first such form.
 */
const taggedReading = (
  rules: LanguageRules,
  forms: ReadonlyArray<WiktextractForm>,
): string | undefined => {
  const tags = rules.readingTags ?? [];
  if (tags.length === 0) return undefined;
  const form = forms.find(
    (f) =>
      f.form.trim() !== "" && (f.tags ?? []).some((tag) => tags.includes(tag)),
  );
  return form?.form.trim();
};

/** `shuō` of `shuō (shuo¹)`, and `měnggǔ` of `měnggǔ [Phonetic: ménggǔ`. */
const withoutNumbers = (zhPron: string | undefined): string | undefined =>
  zhPron?.replace(/\s*[([].*$/u, "").trim() || undefined;

const IPA_TAG = "Sinological-IPA";

/** The reading a sound gives, if it is one (`readingSounds`): `shuō` of `shuō (shuo¹)`. */
const readingOf = (
  rules: LanguageRules,
  { zh_pron, tags = [] }: WiktextractSound,
): string | undefined => {
  const isReading = rules.readingSounds?.some(
    (set) => tags.length === set.length && set.every((t) => tags.includes(t)),
  );
  return isReading ? withoutNumbers(zh_pron) : undefined;
};

/**
 * The headword's reading from its sounds (`readingSounds`: Chinese pinyin,
 * `shuō` of `shuō (shuo¹)`), each distinct one in order, joined with `, `.
 */
const soundReading = (
  rules: LanguageRules,
  sounds: ReadonlyArray<WiktextractSound>,
  earlier: ReadonlySet<string>,
  etymologyReading: string | undefined,
): string | undefined => {
  if ((rules.readingSounds ?? []).length === 0) return undefined;
  const readings = (all: boolean) =>
    sounds.flatMap((sound) => {
      const text = readingOf(rules, sound);
      return text !== undefined && (all || !earlier.has(sound.zh_pron!))
        ? [text]
        : [];
    });
  const own = readings(false);
  if (own.length > 0) return [...new Set(own)].join(", ");
  // A line whose every sound an earlier one gave: another part of speech of
  // an etymology read already (`安全` the verb after the noun), or an
  // etymology with no sounds of its own, which the page's sounds read only
  // when they are one (`喬` "to negotiate", qiáo; not `底` "which", of dǐ,
  // de, di).
  if (etymologyReading !== undefined) return etymologyReading;
  const all = [...new Set(readings(true))];
  return all.length === 1 ? all[0] : undefined;
};

/** Stress marks, which may move with a sound (`/pisˈθina/`, `/piˈsina/`). */
const STRESS = /[ˈˌ]/gu;

/**
 * The first pronunciation, which is the standard's where others follow
 * untagged (German `lösen`: `[ˈløːzn̩]`, then the south's `/ˈløːsɛn/`), then
 * the listed one `alsoReplacing` spells from it, stress marks aside
 * (`import.ipaAlsoReplacing`).
 */
const firstIpa = (
  listed: ReadonlyArray<string>,
  alsoReplacing: ReadonlyArray<readonly [string, string]>,
): ReadonlyArray<string> => {
  const first = listed[0];
  if (first === undefined || alsoReplacing.length === 0) {
    return first === undefined ? [] : [first];
  }
  const spell = (ipa: string) =>
    alsoReplacing.reduce((text, [from, to]) => text.replaceAll(from, to), ipa);
  // Stressed where the first is, when listed (`/saˈɡɾeb/`, not `/ˈsaɡɾeb/`),
  // else wherever the stress falls (`/piˈsina/` for `/pisˈθina/`).
  const same = spell(first);
  const bare = spell(first.replace(STRESS, ""));
  const other =
    same === first
      ? undefined
      : (listed.find((ipa) => ipa === same) ??
        listed.find((ipa) => ipa.replace(STRESS, "") === bare));
  return other === undefined ? [first] : [first, other];
};

/** How many vowels a Japanese IPA has, a long one two. */
const vowelsOf = (ipa: string): number =>
  ipa
    .match(/[aeiouɯɨ]\p{M}*ː?/gu)
    ?.reduce((sum, vowel) => sum + (vowel.endsWith("ː") ? 2 : 1), 0) ?? 0;

/** The same for kana: each has one but ん, っ and the small ones of `きゃ`. */
const vowelsOfKana = (kana: string): number =>
  hiragana(kana).replace(/[んっゃゅょぁぃぅぇぉ]/gu, "").length;

const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

/** Kana as it sounds, to compare: `いう` is said `ゆう` (`言う`). */
const soundsLike = (kana: string): string =>
  hiragana(kana).replaceAll("いう", "ゆう");

/** A kana and the one that makes its vowel long, which pages write `ー`. */
const LONG_VOWEL =
  /(?<=[あかさたなはまやらわがざだばぱゃぁ])あ|(?<=[いきしちにひみりぎじびぴぃ])い|(?<=[うくすつぬふむゆるぐずぶぷゅぅゔ])う|(?<=[えけせてねへめれげぜでべぺぇ])[えい]|(?<=[おこそとのほもよろごぞどぼぽょぉ])[おう]/gu;

/** The same for two spellings of one sound: `しょうじ` and `しょーじ`, `づ` and `ず`. */
const spelledAlike = (kana: string): string =>
  soundsLike(kana)
    .replaceAll("づ", "ず")
    .replaceAll("ぢ", "じ")
    .replace(LONG_VOWEL, "ー");

/**
 * The IPAs of `reading`, where the page writes after a run of them what each
 * spells, in the same order (Japanese `人力`: `[…ɾʲikʲi]`, `[…ɾʲo̞kɯ̟]`, then
 * じんりき, じんりょく). Where some of the kana are missing, the first IPA
 * with as many vowels (`外`: `[to̞]`, `[so̞to̞]`, then そと). Undefined when none
 * is its.
 */
const ipaOfKana = (
  sounds: ReadonlyArray<WiktextractSound>,
  reading: string,
): ReadonlyArray<string> | undefined => {
  const runs: Array<{ ipa: Array<string>; kana: Array<string> }> = [];
  for (const { ipa, other } of sounds) {
    if (ipa !== undefined) {
      if (runs.at(-1)?.kana.length !== 0) runs.push({ ipa: [], kana: [] });
      runs.at(-1)!.ipa.push(ipa);
    } else if (other !== undefined && KANA.test(other)) {
      const kana = soundsLike(other);
      if (runs.at(-1)?.kana.includes(kana) === false) {
        runs.at(-1)!.kana.push(kana);
      }
    }
  }
  const ownBy = (spell: (kana: string) => string) =>
    runs.flatMap(({ ipa, kana }) => {
      const at = kana.map(spell).indexOf(spell(reading));
      if (at < 0) return [];
      const said =
        kana.length < ipa.length
          ? ipa.find((one) => vowelsOf(one) === vowelsOfKana(reading))
          : (ipa[at] ?? ipa.at(-1));
      return said === undefined ? [] : [said];
    });
  // As written first: `せいぎ` is not the `せーぎ` its page lists too.
  return [soundsLike, spelledAlike].map(ownBy).find((own) => own.length > 0);
};

/** Readings that only say how another sounds in speech: `suóyǐ` of `所以` suǒyǐ. */
const SPOKEN_READING: ReadonlyArray<string> = [
  "phonetic",
  "toneless-final-syllable-variant",
];

/**
 * The IPA of `reading` (`shuō`, or `zhuàn, chuán`: of the first that has one),
 * where each follows the reading it spells (`readingSounds`: Chinese pinyin):
 * `傳` "biography" is zhuàn, and its page reads chuán first. A reading whose
 * tags say more (`Taiwan`, `variant`) has its own IPA too, and of several in a
 * row each has the IPA in its place (`地質學`: dìzhìxué, dìzhixué, then their
 * two IPAs). Undefined when none is its.
 */
const ipaAfterReading = (
  rules: LanguageRules,
  sounds: ReadonlyArray<WiktextractSound>,
  reading: string,
  isStandard: (sound: WiktextractSound) => boolean,
): ReadonlyArray<string> | undefined => {
  const kinds = new Set([...(rules.readingSounds ?? []).flat(), IPA_TAG]);
  const required = new Set(rules.standardPronTags);
  // Where it is said (`Taiwan`), which a reading and its IPA share.
  const where = ({ tags = [] }: WiktextractSound) =>
    tags.filter((tag) => required.has(tag) || !kinds.has(tag)).join();
  const runs: Array<{
    readings: Array<{ text: string; where: string }>;
    ipas: Array<WiktextractSound & { readonly ipa: string }>;
  }> = [];
  for (const sound of sounds) {
    const { zh_pron, tags = [], ipa } = sound;
    const text = withoutNumbers(zh_pron);
    if (ipa !== undefined) {
      runs.at(-1)?.ipas.push({ ...sound, ipa });
    } else if (
      text !== undefined &&
      !SPOKEN_READING.some((tag) => tags.includes(tag)) &&
      rules.readingSounds?.some((set) => set.every((t) => tags.includes(t)))
    ) {
      if (runs.at(-1)?.ipas.length !== 0) runs.push({ readings: [], ipas: [] });
      runs.at(-1)!.readings.push({ text, where: where(sound) });
    }
  }
  const said = runs.flatMap(({ readings, ipas }) =>
    ipas.map((sound) => {
      const there = readings.filter((one) => one.where === where(sound));
      const beside = ipas.filter((one) => where(one) === where(sound));
      const at = there.length - beside.length + beside.indexOf(sound);
      const of = there[Math.max(at, 0)] ?? readings.at(-1)!;
      return { of: of.text, ipa: sound.ipa, standard: isStandard(sound) };
    }),
  );
  const own = reading
    .split(", ")
    .flatMap((one) =>
      said.filter(({ of }) => of.toLowerCase() === one.toLowerCase()),
    );
  const first = own.find(({ standard }) => standard);
  if (first !== undefined) return [first.ipa];
  return own.length > 0 ? own.map(({ ipa }) => ipa) : undefined;
};

/** A URL's last part, decoded; undefined when its escapes are malformed. */
const fileName = (url: string): string | undefined => {
  try {
    return decodeURIComponent(url.split("/").at(-1)!);
  } catch {
    return undefined;
  }
};

/**
 * Whether a recording's file name says it is of `word` alone
 * (`wordRecordings`): the language and the speaker stand before the word, with
 * one hyphen between them. More are a longer word's (`…-hôtel de la
 * Croix-Laval` isn't of `Laval`), or the speaker's own.
 */
const saysOnlyWord = (
  rules: LanguageRules,
  word: string,
  url: string,
): boolean => {
  if (rules.wordRecordings === undefined) return false;
  const { prefix, hyphenatedSpeakers = [] } = rules.wordRecordings;
  const file = fileName(url)
    ?.replace(/(?:\.\w{3,4})+$/, "")
    .replaceAll("_", " ");
  if (file?.startsWith(prefix) !== true) return false;
  const name = lookupKey(file.slice(prefix.length));
  const ending = `-${lookupKey(word)}`;
  if (!name.endsWith(ending)) return false;
  const before = hyphenatedSpeakers.reduce(
    (text, speaker) => text.replace(`-${lookupKey(speaker)}`, "-"),
    name.slice(0, -ending.length),
  );
  return before.split("-").length === 2;
};

/** The first phonemic (`/…/`) pronunciation in each of `accents`, as `import.ipaAccents` says. */
const accentIpa = (
  sounds: ReadonlyArray<WiktextractSound>,
  accents: ReadonlyArray<ReadonlyArray<string>>,
): ReadonlyArray<string> => {
  const phonemic = sounds.filter((s) => s.ipa!.startsWith("/"));
  const found = accents.flatMap(
    (accent) =>
      phonemic.find((s) => s.tags?.some((tag) => accent.includes(tag)))?.ipa ??
      [],
  );
  if (found.length > 0) return found;
  const first =
    phonemic.find((s) => s.tags === undefined) ?? phonemic[0] ?? sounds[0];
  return first === undefined ? [] : [first.ipa!];
};

/** A phonemic and a phonetic form in one value (`/ˈsɪt.i/ [ˈsɪɾ.i]`). */
const BOTH_FORMS = /^(\/[^/[\]]+\/)\s*(\[[^/[\]]+\])$/u;

/** The two forms of such a value as two sounds, as most pages list them. */
const splitForms = (
  sound: WiktextractSound,
): ReadonlyArray<WiktextractSound> => {
  const both = sound.ipa === undefined ? null : BOTH_FORMS.exec(sound.ipa);
  return both === null
    ? [sound]
    : [
        { ...sound, ipa: both[1]! },
        { ...sound, ipa: both[2]! },
      ];
};

/** Only a word's beginning or end, how else it may sound (`[-mn̩]`, `[ˈʃpʁɛ-]`). */
const PART_OF_WORD = /^[/[]-|-[\]/]$/u;

/**
 * An entry's pronunciations: one IPA (`import.ipaAlsoReplacing`,
 * `import.ipaAccents`), one recording, its `reading`. `shown` is `word` as its
 * entry shows it, with the stress or the vowels the IPA has then too.
 */
export const pickPronunciations = (
  rules: LanguageRules,
  word: string,
  sounds: ReadonlyArray<WiktextractSound>,
  reading?: string,
  shown = word,
): ImportEntry["pronunciations"] => {
  const usable = sounds.filter((s) => !isHistorical(rules, s.tags));
  const required = rules.standardPronTags ?? [];
  const hasRequired = (s: WiktextractSound) =>
    required.every((t) => s.tags?.includes(t) === true);
  const isStandard = (s: WiktextractSound) =>
    (s.note === undefined || rules.standardPronNotes.includes(s.note)) &&
    (required.length > 0
      ? hasRequired(s) && !(s.tags ?? []).includes("variant")
      : (s.tags ?? []).every((t) => /^standard$/iu.test(t)));
  const ofReading =
    reading === undefined
      ? undefined
      : (rules.readingSounds ?? []).length === 0
        ? ipaOfKana(usable, reading)
        : ipaAfterReading(rules, usable, reading, hasRequired);
  const withIpa = usable
    .filter(
      ({ ipa }) =>
        ofReading === undefined ||
        (ipa !== undefined && ofReading.includes(ipa)),
    )
    .filter((s) => s.ipa !== undefined && s.ipa !== "")
    .flatMap(splitForms)
    // A suffix is written so whole (`-lich`), and Arabic `ال`, which has no
    // other (`/al-/`).
    .filter(
      (s, _, all) =>
        word.includes("-") ||
        !PART_OF_WORD.test(s.ipa!) ||
        all.every(({ ipa }) => PART_OF_WORD.test(ipa!)),
    );
  // Else the accent taught, else any of the standard's (Chinese `名字`, all
  // tagged `variant`: the mainland's comes first), else another's.
  const listed = (
    [
      isStandard,
      (s: WiktextractSound) =>
        s.note === undefined &&
        (s.tags ?? []).length > 0 &&
        s.tags!.every((t) => rules.homePronTags?.includes(t)),
      hasRequired,
    ]
      .map((fits) => withIpa.filter(fits))
      .find((some) => some.length > 0) ?? []
  ).map((s) => s.ipa!);
  const accents = rules.ipaAccents ?? [];
  const ipa =
    accents.length > 0
      ? accentIpa(withIpa, accents)
      : firstIpa(
          vowelledAs(shown, stressedAs(shown, listed)),
          rules.ipaAlsoReplacing ?? [],
        );
  // One recording, the first unless `wordRecordings` says, in each format: lookups send no other
  // (`firstRecording` in the server's `headword.ts`), and `water` has 15.
  const recordings = usable
    .map((s) => ({
      tags: s.tags,
      urls: [s.ogg_url, s.mp3_url].filter(
        (u): u is string => u !== undefined && u.startsWith("https://"),
      ),
    }))
    .filter(({ urls }) => urls.length > 0);
  const ofWord = recordings.filter(({ urls }) =>
    saysOnlyWord(rules, word, urls[0]!),
  );
  const accent = rules.wordRecordings?.accent;
  const audio =
    (
      ofWord.find(
        ({ tags }) => accent !== undefined && tags?.includes(accent) === true,
      ) ??
      ofWord[0] ??
      recordings[0]
    )?.urls ?? [];
  return [
    ...[...new Set(ipa)].map((value) => ({ kind: "ipa" as const, value })),
    ...[...new Set(audio)].map((value) => ({ kind: "audio" as const, value })),
    ...(reading !== undefined
      ? [{ kind: "reading" as const, value: reading }]
      : []),
  ];
};

/**
 * The line's reading: from ruby (`rubyReading`), a tagged form, or a sound;
 * `earlierSounds` are those earlier lines of the page gave, and
 * `etymologyReading` the one an earlier line of this etymology got
 * (`readingSounds`).
 */
export const lineReading = (
  rules: LanguageRules,
  raw: WiktextractEntry,
  earlierSounds: ReadonlySet<string>,
  etymologyReading: string | undefined,
): string | undefined =>
  rubyReading(raw.word, raw.forms ?? []) ??
  taggedReading(rules, raw.forms ?? []) ??
  soundReading(rules, raw.sounds ?? [], earlierSounds, etymologyReading);
