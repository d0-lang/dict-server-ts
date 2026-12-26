import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { parseFeatures } from "@dict/core/features";
import { parseReadings } from "@dict/core/formGrammar";
import { type FormRow, formRows } from "../common/forms.ts";

/** A person (`import.people`) or an animal, or a pronoun for one of them (`niego` of `on`). */
const isLiving = (row: FormRow, numbers: ReadonlySet<string>): boolean => {
  if (row.pos === "PRON") {
    return parseReadings(row.grammar, numbers).some(
      (reading) => reading.of !== undefined,
    );
  }
  const { Referent, Animacy } = parseFeatures(row.features);
  return Referent !== undefined || Animacy?.includes("Anim") === true;
};

/**
 * Whether the word `key` is someone where it stands in `kase`: the first
 * noun, name or pronoun with that form in it is (`za muzyka`: accusative of
 * `muzyk` "musician", not `muzyka` "music").
 */
export const isSomeone = (
  db: DictionaryDb,
  numbers: ReadonlySet<string>,
  key: string,
  kase: string | undefined,
): boolean => {
  const row = formRows(db, key).find(
    ({ pos, grammar }) =>
      (pos === "NOUN" || pos === "PROPN" || pos === "PRON") &&
      (kase === undefined ||
        parseReadings(grammar, numbers).some(
          (reading) => reading.case === kase,
        )),
  );
  return row !== undefined && isLiving(row, numbers);
};
