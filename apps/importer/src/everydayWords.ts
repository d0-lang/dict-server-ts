import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "@dict/core/language";
import { cleanWord } from "@dict/core/lookupKey";
import { UD_POS, type UdPos } from "@dict/core/schema";

/**
 * A word people use every day that the text its commonness was counted in
 * hardly has, in `languages/<lang>/everydayWords.tsv`: Camel Morph's shares
 * are from news, which has Arabic `مِلْح` "salt" twice and `مُلِحّ` "insistent",
 * spelled the same, 26 times. `addTextShares` counts it for at least as much
 * as an everyday word.
 *
 * One line per word: the headword as the dictionary writes it, a tab, its
 * part of speech, and, after another tab if need be, a word spelled like some of
 * its forms that it is commoner than (`فَعَلَ` "to do", not `فَعَّلَ` "to
 * activate"). `#` starts a comment line.
 */
export type EverydayWord = {
  readonly lemma: string;
  readonly pos: UdPos;
  /** The headword it comes before. */
  readonly before?: string;
};

const POS: ReadonlySet<string> = new Set(UD_POS);

export const parseEverydayWords = (
  text: string,
  file: string,
): ReadonlyArray<EverydayWord> => {
  const seen = new Set<string>();
  return text.split("\n").flatMap((raw, i) => {
    const line = raw.trimEnd();
    if (line.trim() === "" || line.trimStart().startsWith("#")) return [];
    const where = `${file}:${i + 1}`;
    const [word = "", pos = "", other, ...rest] = line.split("\t");
    const lemma = cleanWord(word);
    const before = other === undefined ? undefined : cleanWord(other);
    if (lemma === "" || before === "" || rest.length > 0) {
      throw new Error(
        `${where}: expected a word, its part of speech and maybe a word it comes before`,
      );
    }
    if (!POS.has(pos)) {
      throw new Error(`${where}: unknown part of speech ${pos}`);
    }
    const key = `${lemma}\t${pos}`;
    if (seen.has(key)) throw new Error(`${where}: ${key} is listed twice`);
    seen.add(key);
    return [
      { lemma, pos: pos as UdPos, ...(before === undefined ? {} : { before }) },
    ];
  });
};

/** The words of a language; none when it has no file. */
export const loadEverydayWords = (
  lang: string,
  dir = LANGUAGES_DIR,
): ReadonlyArray<EverydayWord> => {
  const file = join(dir, lang, "everydayWords.tsv");
  return existsSync(file)
    ? parseEverydayWords(
        readFileSync(file, "utf8"),
        `languages/${lang}/everydayWords.tsv`,
      )
    : [];
};
