import { formatReadings, parseReadings } from "@dict/core/formGrammar";
import type { UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
import type { Sentence } from "./sentence.ts";

/** Words that agree with the noun after them. */
const AGREES: ReadonlySet<UdPos> = new Set(["ADJ", "DET"]);

/** Most of them in a row (`все эти новые книги`). */
const MAX_BEFORE = 3;

/**
 * A noun after an adjective or a determiner that is plural is plural too:
 * `книги` is `gen sg` or `nom/acc pl`, `новые книги` only the second. The
 * word before says so by the label `formGrammar.tagged` gives a plural
 * (`plural`), which the grammar file gives determiners too. A
 * number of `formGrammar.smallNumbers` before them unsays it: `две новые
 * книги` is `gen sg`. A
 * noun with no plural reading keeps what it has, as a word's label can be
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
    for (const word of wordsBefore.slice(0, MAX_BEFORE + 1)) {
      const { rows } = word;
      if (word.isOneOf(formGrammar!.smallNumbers)) return false;
      const agreeing = rows.filter((row) => AGREES.has(row.pos));
      if (agreeing.length === 0) break;
      found ||=
        word !== wordsBefore[MAX_BEFORE] &&
        agreeing.some((row) =>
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
