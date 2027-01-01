import { formatReadings, parseReadings } from "@dict/core/formGrammar";
import type { UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
import type { Sentence, Word } from "./sentence.ts";

/** Words that agree with the noun after them. */
const AGREES: ReadonlySet<UdPos> = new Set(["ADJ", "DET"]);

/** Most words before it that are read (`все эти новые книги`). */
const MAX_BEFORE = 3;

/** A small number in digits ends in one, but not `12`: `22 новые книги`. */
export const isSmallNumber = (
  word: Word,
  small: ReadonlyArray<string>,
): boolean =>
  word.isOneOf(small) ||
  (/^\d+$/u.test(word.key) &&
    !/1\d$/u.test(word.key) &&
    small.includes(word.key.at(-1)!));

/** Most words between a number and the noun it counts that are read. */
const MAX_AMONG = 8;

const isNoun = ({ rows }: Word): boolean =>
  rows.length > 0 && rows.every(({ pos }) => pos === "NOUN" || pos === "PROPN");

/**
 * Whether a small number may count the noun `word`: one stands before it in
 * its sentence, past commas and any words (`две недавно построенные, самые
 * высокие трубы`) but another noun, which the number counts then (`две сестры
 * и грязные руки`). Not that of `две с половиной`.
 */
const isCounted = (
  { words }: Sentence,
  word: Word,
  small: ReadonlyArray<string>,
): boolean => {
  const isSmall = (i: number) =>
    words[i] !== undefined && isSmallNumber(words[i], small);
  for (let i = word.index; !words[i]!.opensSentence; i--) {
    const before = words[i - 1]!;
    if (isSmall(i - 1) || word.index - i >= MAX_AMONG) return true;
    if (isNoun(before)) {
      return isSmall(i - 3) && words[i - 2]!.canBe("ADP");
    }
  }
  return false;
};

/**
 * A noun after an adjective or a determiner that is plural is plural too:
 * `книги` is `gen sg` or `nom/acc pl`, `новые книги` only the second. The
 * word before says so by the label `formGrammar.tagged` gives a plural
 * (`plural`), which the grammar file gives determiners too. A
 * number of `formGrammar.smallNumbers` before them unsays it (`isCounted`):
 * `две очень новые книги` is `gen sg`. A noun with no plural reading keeps what it has, as a word's label can be
 * another word's (`все`, also a spelling of `всё`, in `все время`).
 */
export const narrowedByAgreement = (
  s: Sentence,
  result: LookupResult,
): LookupResult => {
  const { formGrammar } = s.language;
  const plural = formGrammar?.numbers["plural"];
  if (plural === undefined || s.clicked.length !== 1) return result;
  const numbers = new Set(Object.values(formGrammar!.numbers));
  const says = new Set(
    formGrammar!.tagged.flatMap((set) => set.tags["plural"] ?? []),
  );
  const saysPlural = (): boolean => {
    const clicked = s.words[s.clicked[0]!]!;
    for (const word of clicked.wordsBefore.slice(0, MAX_BEFORE)) {
      const agreeing = word.rows.filter((row) => AGREES.has(row.pos));
      if (agreeing.length === 0) return false;
      const isPlural = agreeing.some((row) =>
        parseReadings(row.grammar, numbers).some(
          (r) => r.label !== undefined && says.has(r.label),
        ),
      );
      if (isPlural) return !isCounted(s, clicked, formGrammar!.smallNumbers);
    }
    return false;
  };
  const several = result.entries.some((entry) => {
    const found = new Set(
      parseReadings(entry.formGrammar, numbers).map((r) => r.number),
    );
    return found.has(plural) && found.size > 1;
  });
  if (!several || !saysPlural()) return result;
  return {
    ...result,
    entries: result.entries.map((entry) => {
      const kept = parseReadings(entry.formGrammar, numbers).filter(
        (r) => r.number === plural,
      );
      return kept.length === 0
        ? entry
        : { ...entry, formGrammar: formatReadings(kept) };
    }),
  };
};
