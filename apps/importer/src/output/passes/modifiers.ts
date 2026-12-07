import type { Database } from "bun:sqlite";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import type { CompoundModifier } from "../../transform/compounds.ts";

/**
 * Write the compounds' modifiers (`modifiers`), each with every entry of the
 * word its etymology names (`Recht`, the prefix `ober-`), once no entry is
 * dropped any more. A word with no entry gives no row.
 */
export const writeModifiers = (
  sqlite: Database,
  modifiers: ReadonlyArray<CompoundModifier>,
) => {
  const insert = sqlite.prepare(
    `INSERT OR IGNORE INTO modifiers (form, word, entry_id)
     SELECT ?1, ?2, e.id FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?3 AND f.source = ${FormSource.Lemma} AND e.lemma = ?4`,
  );
  sqlite.transaction(() => {
    for (const { form, word, base } of modifiers) {
      insert.run(form, word, lookupKey(base), cleanWord(base));
    }
  })();
};
