import { formatReadings, parseReadings } from "@dict/core/formGrammar";
import type { UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
import type { Sentence, Word } from "./sentence.ts";

/** Words that agree with the noun after them. */
const AGREES: ReadonlySet<UdPos> = new Set(["ADJ", "DET"]);

/** Most words before it that are read (`все эти новые книги`). */
const MAX_BEFORE = 3;

/** A small number in digits ends in one, but not `12`: `22 новые книги`. */
const isSmallNumber = (word: Word, small: ReadonlyArray<string>): boolean =>
  word.isOneOf(small) ||
  (/^\d+$/u.test(word.key) &&
    !/1\d$/u.test(word.key) &&
    small.includes(word.key.at(-1)!));

/**
 * A noun after an adjective or a determiner that is plural is plural too:
 * `книги` is `gen sg` or `nom/acc pl`, `новые книги` only the second. The
 * word before says so by the label `formGrammar.tagged` gives a plural
 * (`plural`), which the grammar file gives determiners too. A
 * number of `formGrammar.smallNumbers` before them unsays it: `две очень новые
 * книги` is `gen sg`; so do more words than are read, as one may be before
 * them. A noun with no plural reading keeps what it has, as a word's label can be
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
    const { wordsBefore } = s.words[s.clicked[0]!]!;
    let found = false;
    for (const [i, word] of wordsBefore.entries()) {
      if (isSmallNumber(word, formGrammar!.smallNumbers)) return false;
      const agreeing = word.rows.filter((row) => AGREES.has(row.pos));
      // An adverb is an adjective's own, which a number may be before.
      const isAdverb = found && word.rows.some((row) => row.pos === "ADV");
      if (agreeing.length === 0 && !isAdverb) return found;
      if (i === MAX_BEFORE) return false;
      found ||= agreeing.some((row) =>
        parseReadings(row.grammar, numbers).some(
          (r) => r.label !== undefined && says.has(r.label),
        ),
      );
    }
    return found;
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
