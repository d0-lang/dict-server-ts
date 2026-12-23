import { CaseClass } from "./schema.ts";

/** Canonical text of a word: NFC, trimmed, original case kept. */
export const cleanWord = (word: string): string => word.normalize("NFC").trim();

const CYRILLIC = /\p{Script=Cyrillic}/u;
/** Combining acute and grave: stress marks in Cyrillic dictionaries. */
const STRESS = /[̀́]/gu;
/**
 * Typographic apostrophes: right and left single quotation marks and the
 * modifier letter apostrophe (U+02BC, Ukrainian's recommended one). Texts write
 * any of them where the dump writes `'` (`п’ять`, `пʼять`, `п'ять`).
 */
const APOSTROPHES = /[\u2018\u2019\u02BC]/gu;

const ARABIC = /\p{Script=Arabic}/u;
/**
 * Arabic vowel points and the like (fatha to sukun, the small alef above) and
 * the tatweel that stretches a word: dictionaries write them (`كِتَاب`), running
 * text almost never does (`كتاب`), or only one of them (`شكرًا`, `أنّ`). The
 * hamza and madda above a letter are spelling and stay (`أ`, `آ`).
 */
const VOWEL_POINTS = /[\u064B-\u0652\u0656-\u065F\u0670\u0640]/gu;
/** Alef with a wasla, which only fully pointed text writes (`ٱلله`). */
const ALEF_WASLA = /\u0671/gu;

/** `word` without the vowel points of an Arabic word. */
export const withoutVowelPoints = (word: string): string =>
  ARABIC.test(word)
    ? word.replace(VOWEL_POINTS, "").replace(ALEF_WASLA, "\u0627")
    : word;

/** `word` without the stress marks of a Cyrillic word, capitals kept. */
export const withoutStress = (word: string): string =>
  CYRILLIC.test(word)
    ? word.normalize("NFD").replace(STRESS, "").normalize("NFC")
    : word;

/**
 * The spelling a word is indexed and searched by: `cleanWord`, lowercased.
 * Diacritics are kept on purpose (Polish "łza" and "lza" are different words),
 * except stress marks on Cyrillic words: Wiktionary writes Russian forms
 * stressed (`соба́ки`) and running text doesn't. `й` and `ё` keep their marks.
 * So are the vowel points of Arabic words (`كَتَبَ` is found as `كتب`).
 * Typographic apostrophes are written as `'`.
 *
 * Stored `forms` rows are built with this function, so changing it requires
 * bumping `SCHEMA_VERSION` and rebuilding every dictionary file; otherwise
 * lookups silently stop matching old rows.
 */
export const lookupKey = (word: string): string => {
  const clean = cleanWord(word).toLowerCase().replace(APOSTROPHES, "'");
  if (CYRILLIC.test(clean)) return withoutStress(clean).trim();
  return ARABIC.test(clean) ? withoutVowelPoints(clean).trim() : clean;
};

const letters = (word: string) => [...word].filter((c) => /\p{L}/u.test(c));

/**
 * `AllCaps` for two or more letters, all uppercase (`EU`, `AM`); `Lower` when
 * the first letter is lowercase; `Capitalised` otherwise, including words
 * without letters.
 */
export const caseClass = (word: string): CaseClass => {
  const ls = letters(word);
  if (
    ls.length >= 2 &&
    ls.every((c) => c !== c.toLowerCase() && c === c.toUpperCase())
  ) {
    return CaseClass.AllCaps;
  }
  const first = ls[0];
  return first !== undefined &&
    first === first.toLowerCase() &&
    first !== first.toUpperCase()
    ? CaseClass.Lower
    : CaseClass.Capitalised;
};
