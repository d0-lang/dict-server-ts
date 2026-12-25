import { lookupKey } from "@dict/core/lookupKey";

/** The vowel points `lookupKey` drops from an Arabic word; the tatweel is no letter either. */
const MARK = /[\u064B-\u0652\u0656-\u065F\u0670\u0640]/u;
const ANY_MARK = /[\u064B\u064E-\u0652]/u;
const SHADDA = "\u0651";
const SUKUN = "\u0652";
const DAMMA = "\u064F";
/**
 * Fatha, damma, kasra and sukun: the vowel after a letter, or that there is
 * none; and fathatan, `-an` (`إِذًا` "so", not `إِذَا` "when").
 */
const VOWEL = /[\u064B\u064E-\u0650\u0652]/u;

type Letter = {
  readonly letter: string;
  readonly doubled: boolean;
  readonly vowel?: string;
};

const lettersOf = (word: string): ReadonlyArray<Letter> => {
  const letters: Array<Letter> = [];
  // Fathatan is written before the alef or on it (`إذًا`, `إذاً`).
  const spelled = word
    .normalize("NFC")
    .replace(/\u0627\u064B/gu, "\u064B\u0627");
  for (const char of spelled) {
    const last = letters.at(-1);
    if (!MARK.test(char)) {
      letters.push({ letter: lookupKey(char), doubled: false });
    } else if (last !== undefined) {
      if (char === SHADDA) letters.splice(-1, 1, { ...last, doubled: true });
      else if (VOWEL.test(char))
        letters.splice(-1, 1, { ...last, vowel: char });
    }
  }
  return letters;
};

/** `word` as written after an article, less the doubling that makes of its first letter (`الشّمس`). */
export const afterArticle = (word: string): string =>
  word.replace(/^(\P{M}\p{M}*?)\u0651/u, "$1");

/** The vowel written on the first letter, if any. */
export const firstVowel = (word: string): string | undefined =>
  ANY_MARK.test(word) ? lettersOf(word)[0]?.vowel : undefined;

/**
 * A verb whose own `تَ` comes before a doubled letter or an alef (`تَقَدَّمَ`,
 * `تَعَاوَنَ`): written with a damma, the ta is another verb's "she" or "you"
 * (`تُقدم` "presents", of `قَدَّمَ`).
 */
const startsWithTa = (headword: ReadonlyArray<Letter>): boolean =>
  headword[0]?.letter === "ت" &&
  headword.length >= 4 &&
  (headword[2]!.doubled || headword[2]!.letter === "ا");

/**
 * Whether a plural may double `letter` though its headword doesn't: one of a
 * long a (`حُكَّام`, `حَاكِم`), or of a letter written twice (`أَطِبَّاء`,
 * `طَبِيب`).
 */
const doubledInPlural = (
  headword: ReadonlyArray<Letter>,
  letter: string,
): boolean =>
  headword[1]?.letter === "ا" ||
  headword.filter((other) => other.letter === letter).length > 1;

/**
 * Whether the vowel marks a text writes on a word allow the word `lemma`:
 * `إنْ` is `إِنْ` "if" and not `إِنَّ`, `قدّم` is `قَدَّمَ` "to present" and not
 * `قَدَم` "foot". Texts write only the marks that help, so one that is left
 * out says nothing, not even that a letter isn't doubled (`كلُ`, `حتَى`),
 * unless it is written to have no vowel (`إنْ`). Where the word is spelled as
 * its headword, each mark is compared; in another form of it, whose vowels
 * aren't stored, only that a doubled letter is doubled in the headword too
 * (`يقدّم`). Left out of the comparison:
 *
 * - the last letter's vowel, which is the case, or what follows (`مِنَ`);
 * - a doubled first letter after the article, which makes it so (`الشّمس`);
 * - a doubled last ya in another form: the ending "my" on a ya;
 * - the vowels of a verb written with a damma first: its passive (`قُتل` "was
 *   killed", of `قَتَلَ`), unless it `startsWithTa`; a letter without a vowel
 *   counts still (`شُرْب` "drinking");
 * - a letter only the plural doubles (`doubledInPlural`).
 */
export const marksAllow = (
  written: string,
  lemma: string,
  { pos, plural }: { readonly pos: string; readonly plural: boolean },
): boolean => {
  if (!ANY_MARK.test(written)) return true;
  const word = lettersOf(written);
  const headword = lettersOf(lemma);
  const spelled = (letters: ReadonlyArray<Letter>) =>
    letters.map(({ letter }) => letter).join("");
  // The article may be written onto it: `الكِتاب`.
  const skipped = spelled(word) === `ال${spelled(headword)}` ? 2 : 0;
  const own = word.slice(skipped);
  const articled = spelled(word).startsWith("ال") ? 2 - skipped : -1;
  if (spelled(own) !== spelled(headword)) {
    return own.every(
      ({ letter, doubled }, i) =>
        !doubled ||
        i === articled ||
        (i === own.length - 1 && letter === "ي") ||
        headword.some((other) => other.doubled && other.letter === letter) ||
        (plural && doubledInPlural(headword, letter)),
    );
  }
  const passive =
    pos === "VERB" && own[0]?.vowel === DAMMA && !startsWithTa(headword);
  return own.every((a, i) => {
    const b = headword[i]!;
    if (a.doubled && !b.doubled && i !== articled) return false;
    if (b.doubled && !a.doubled && a.vowel === SUKUN) return false;
    return (
      i === own.length - 1 ||
      (passive && a.vowel !== SUKUN) ||
      a.vowel === undefined ||
      b.vowel === undefined ||
      a.vowel === b.vowel
    );
  });
};
