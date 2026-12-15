/**
 * What the code knows about Japanese writing, in one place: kana, the two
 * scripts that spell a word by its sound, and kanji. Japanese alone needs
 * this, and no other language's code should: a rule that asks about kana is a
 * rule for Japanese.
 */

const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
const KANJI = /\p{Script=Han}/u;

/** The word is written in kana alone (`ところ`, `ワクワク`, `コーヒー`). */
export const isKana = (text: string): boolean => KANA.test(text);

/** The word has a kanji in it (`所`, `食べる`). */
export const hasKanji = (text: string): boolean => KANJI.test(text);

/**
 * Katakana as hiragana (`サン` as `さん`, `ワクワク` as `わくわく`), so a
 * word or a reading compares alike in either script.
 */
export const hiragana = (text: string): string =>
  text.replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** The kana rows that change where words meet, by their consonant. */
const ROWS: Readonly<Record<string, string>> = {
  k: "かきくけこ",
  g: "がぎぐげご",
  s: "さしすせそ",
  z: "ざじずぜぞ",
  t: "たちつてと",
  d: "だぢづでど",
  h: "はひふへほ",
  b: "ばびぶべぼ",
  p: "ぱぴぷぺぽ",
};

/** The consonant of the row a kana is in (`ほ`, `ホ`: `h`), or undefined for a kana of another row. */
export const kanaRow = (kana: string): string | undefined => {
  const plain = hiragana(kana);
  return Object.keys(ROWS).find((row) => ROWS[row]!.includes(plain));
};

/** A hiragana moved to its place in another row (`ほ` to `p`: `ぽ`), or undefined when either row is not one that changes. */
export const inRow = (kana: string, row: string): string | undefined => {
  const from = kanaRow(kana);
  const to = ROWS[row];
  if (from === undefined || to === undefined) return undefined;
  return to[ROWS[from]!.indexOf(hiragana(kana))];
};
