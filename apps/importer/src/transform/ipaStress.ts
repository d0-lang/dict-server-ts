const ACUTE = "\u0301";
/** Under a vowel that is no syllable of its own (`[ei̯]`). */
const NON_SYLLABIC = "\u032F";
const WRITTEN_VOWEL = /[аеёиоуыэюяіїє]/iu;
const IPA_VOWEL = /[aeiouyæøœɐɑɒɔɘəɛɜɤɨɪɯɵʉʊʌʏ]/u;

/** How many vowels a word has, and which of them, from 0, have the stress. */
type Stress = { readonly vowels: number; readonly on: ReadonlyArray<number> };

/** Of a word as a dictionary writes it (`руки́`); `ё` is stressed where nothing else is. */
const writtenStress = (word: string): Stress => {
  const letters = word.normalize("NFC").match(/\P{M}\p{M}*/gu) ?? [];
  const vowels = letters.filter((letter) => WRITTEN_VOWEL.test(letter));
  const on = (stressed: (letter: string) => boolean) =>
    vowels.flatMap((letter, i) => (stressed(letter) ? [i] : []));
  const marked = on((letter) => letter.normalize("NFD").includes(ACUTE));
  return {
    vowels: vowels.length,
    on: marked.length > 0 ? marked : on((letter) => /ё/iu.test(letter)),
  };
};

/** Of an IPA with the stress before its syllable (`[rʊˈkʲi]`). */
const ipaStress = (ipa: string): Stress => {
  const sounds = ipa.normalize("NFD").match(/\P{M}\p{M}*/gu) ?? [];
  const on: Array<number> = [];
  let vowels = 0;
  let next = false;
  for (const sound of sounds) {
    if (sound.startsWith("ˈ")) next = true;
    if (!IPA_VOWEL.test(sound) || sound.includes(NON_SYLLABIC)) continue;
    if (next) on.push(vowels);
    next = false;
    vowels++;
  }
  return { vowels, on };
};

/** Whether `ipa` is stressed on another vowel than `word` is written with. */
export const isStressedElsewhere = (word: string, ipa: string): boolean => {
  const written = writtenStress(word);
  const said = ipaStress(ipa);
  return (
    written.on.length > 0 &&
    said.on.length > 0 &&
    written.vowels === said.vowels &&
    written.on.join(" ") !== said.on.join(" ")
  );
};

/**
 * `listed` without those stressed on another vowel than `word` is written
 * with (Russian `самого́`: `[səmɐˈvo]`, not `[ˈsaməvə]` of `са́мого`), where one
 * is as written; all of them for a word written without its stress.
 */
export const stressedAs = (
  word: string,
  listed: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const written = writtenStress(word);
  if (written.on.length === 0) return listed;
  const fits = listed.filter((ipa) => {
    const { vowels, on } = ipaStress(ipa);
    return vowels === written.vowels && on.join(" ") === written.on.join(" ");
  });
  return fits.length > 0 ? fits : listed;
};
