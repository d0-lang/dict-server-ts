/** The marks of short vowels, which a long one has before its letter too (`كِتَاب`). */
const VOWEL_MARKS: ReadonlyMap<string, string> = new Map([
  ["\u064e", "a"],
  ["\u064b", "a"],
  ["\u0650", "i"],
  ["\u064d", "i"],
  ["\u064f", "u"],
  ["\u064c", "u"],
  ["آ", "a"],
]);
const SHADDA = /\u0651/gu;

/** The vowels of an IPA by the three Arabic tells apart, long or short. */
const IPA_VOWELS: ReadonlyMap<string, string> = new Map([
  ...[..."aɑæɐ"].map((letter) => [letter, "a"] as const),
  ...[..."iɪe"].map((letter) => [letter, "i"] as const),
  ...[..."uʊo"].map((letter) => [letter, "u"] as const),
]);

/** A consonant written twice, in one syllable or two (`/ʕam.ma.ra/`), or long (`mː`). */
const DOUBLED = /([^aɑæɐiɪeuʊo.ˈˌ/])[ˤʰ]?[.ˈˌ]?\1|[^aɑæɐiɪeuʊo]ː/gu;

const spelled = (text: string, letters: ReadonlyMap<string, string>): string =>
  [...text].map((letter) => letters.get(letter) ?? "").join("");

/**
 * The IPAs in `listed` with the vowels `word` is written with, and its doubled
 * consonants, if any have them: `مَرْكَز` is `/mar.kaz/`, and its page lists
 * the older `/mar.kiz/` first, as it does those of every word spelled `عمر`.
 * All of them for a word without vowel marks, or when none fits.
 */
export const vowelledAs = (
  word: string,
  listed: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const vowels = spelled(word, VOWEL_MARKS);
  if (vowels === "") return listed;
  const doubled = word.match(SHADDA)?.length ?? 0;
  const fits = listed.filter((ipa) => spelled(ipa, IPA_VOWELS) === vowels);
  const both = fits.filter(
    (ipa) => (ipa.match(DOUBLED)?.length ?? 0) === doubled,
  );
  return [both, fits, listed].find((some) => some.length > 0) ?? [];
};
