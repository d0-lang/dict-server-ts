import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "@dict/core/language";
import { cleanWord } from "@dict/core/lookupKey";
import { UD_POS, type UdPos } from "@dict/core/schema";
import { parseTaken } from "@dict/core/takes";

/**
 * The sense a word should open on, in `languages/<lang>/firstSenses.tsv`, for
 * words whose first one on Wiktionary, which often orders them by age, is not
 * what a reader meets: French `fête` "winter holidays" before "party",
 * Spanish `casar` "to overturn" before "to marry".
 *
 * One line per word and part of speech, tab-separated, with the sense as
 * Wiktionary writes it, or how it starts:
 *
 *     fête	NOUN	party, celebration
 *
 * A fourth column names the prepositions that say it is meant, split by `|`,
 * each with the case and the nouns after it where those decide
 * (`@dict/core/takes`):
 *
 *     wyjść	VERB	to get married	za+acc!:someone
 *     tratar	VERB	to try, to seek	de:verb
 *
 * Such a line moves nothing in the file: a lookup puts the sense second,
 * after the plain one, where the sentence has one of them with the word
 * (`wyszła za kolegę`, not `wyszedł za drzwi`). A word may have one line
 * without prepositions, and one for each it takes.
 *
 * A sense written whole goes before one that only starts so (`toilet`, not
 * `toilet bowl`). `#` starts a comment line. The other senses keep their order after it. A
 * line whose sense the dump no longer has is counted (`firstSensesUnmatched`)
 * and does nothing.
 */
export type FirstSense = {
  readonly lemma: string;
  readonly pos: UdPos;
  /** How the sense's glosses start, joined with `; `. */
  readonly gloss: string;
  /** The prepositions that say it is meant (`za+acc!:someone`); without them it always comes first. */
  readonly takes?: ReadonlyArray<string>;
};

const POS: ReadonlySet<string> = new Set(UD_POS);

export const parseFirstSenses = (
  text: string,
  file: string,
): ReadonlyArray<FirstSense> => {
  const seen = new Set<string>();
  return text.split("\n").flatMap((raw, i) => {
    const line = raw.trimEnd();
    if (line.trim() === "" || line.trimStart().startsWith("#")) return [];
    const where = `${file}:${i + 1}`;
    const columns = line.split("\t");
    if (columns.length !== 3 && columns.length !== 4) {
      throw new Error(`${where}: expected 3 or 4 tab-separated columns`);
    }
    const [word, pos, sense, prepositions] = columns as [
      string,
      string,
      string,
      string?,
    ];
    const takes = prepositions?.split("|").map((one) => one.trim());
    const wrong = takes?.find((one) => parseTaken(one) === undefined);
    if (wrong !== undefined) {
      throw new Error(`${where}: not a preposition: "${wrong}"`);
    }
    const lemma = cleanWord(word);
    const gloss = sense.trim();
    if (lemma === "" || gloss === "") {
      throw new Error(`${where}: empty word or sense`);
    }
    if (!POS.has(pos))
      throw new Error(`${where}: unknown part of speech ${pos}`);
    for (const taken of takes ?? [""]) {
      const key = `${lemma}\u0000${pos}\u0000${taken}`;
      if (seen.has(key)) {
        throw new Error(
          `${where}: ${[lemma, pos, taken].join(" ").trim()} is listed twice`,
        );
      }
      seen.add(key);
    }
    return [
      {
        lemma,
        pos: pos as UdPos,
        gloss,
        ...(takes === undefined ? {} : { takes }),
      },
    ];
  });
};

/** The lines of a language; none when it has no file. */
export const loadFirstSenses = (
  lang: string,
  dir = LANGUAGES_DIR,
): ReadonlyArray<FirstSense> => {
  const file = join(dir, lang, "firstSenses.tsv");
  return existsSync(file)
    ? parseFirstSenses(
        readFileSync(file, "utf8"),
        `languages/${lang}/firstSenses.tsv`,
      )
    : [];
};
