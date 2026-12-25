import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { formatReadings, parseReadings } from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import type { UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import type { Token } from "../common/tokenize.ts";

/** Words that agree with the noun after them. */
const AGREES: ReadonlySet<UdPos> = new Set(["ADJ", "DET"]);

/** Most of them in a row (`все эти новые книги`). */
const MAX_BEFORE = 3;

/**
 * A noun after an adjective or a determiner that is plural is plural too:
 * `книги` is `gen sg` or `nom/acc pl`, `новые книги` only the second. The
 * word before says so by the label `formGrammar.tagged` gives a plural
 * (`plural`), which the grammar file gives determiners too. A
 * noun with no plural reading keeps what it has, as a word's label can be
 * another word's (`все`, also a spelling of `всё`, in `все время`).
 */
export const narrowedByAgreement = (
  db: DictionaryDb,
  language: Language,
  tokens: ReadonlyArray<Token>,
  clicked: ReadonlyArray<number>,
  result: LookupResult,
): LookupResult => {
  const plural = language.formGrammar?.numbers["plural"];
  if (plural === undefined || clicked.length !== 1) return result;
  const numbers = new Set(Object.values(language.formGrammar!.numbers));
  const says = new Set(
    language.formGrammar!.tagged.flatMap((set) => set.tags["plural"] ?? []),
  );
  const at = clicked[0]!;
  const saysPlural = (): boolean => {
    for (let i = at - 1; i >= Math.max(0, at - MAX_BEFORE); i--) {
      if (tokens[i + 1]!.breakBefore) return false;
      const agreeing = formRows(db, tokens[i]!.key).filter((row) =>
        AGREES.has(row.pos),
      );
      if (agreeing.length === 0) return false;
      if (
        agreeing.some((row) =>
          parseReadings(row.grammar, numbers).some(
            (r) => r.label !== undefined && says.has(r.label),
          ),
        )
      ) {
        return true;
      }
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
