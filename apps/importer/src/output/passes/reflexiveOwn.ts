import { FormSource } from "@dict/core/schema";
import type { EntryStore } from "../store.ts";

/**
 * A reflexive's own forms with its pronoun (`reflexive_own`: `levántate`)
 * are not its verb's, whichever line, pass or form-of link gave them to
 * it: the verb of its page and etymology, not another verb spelled alike,
 * which keeps them (a link resolves to every etymology). Forms the two
 * readings share (`levantándote`, `levantarte`) are not listed there, so
 * they stay on both.
 */
export const takeReflexiveOwnForms = (store: EntryStore) => {
  const { sqlite, reflexiveVerbs } = store;
  sqlite.run(
    `DELETE FROM forms WHERE source <> ${FormSource.Lemma}
         AND (form, entry_id) IN (
           SELECT r.form, e.id FROM reflexive_own r
           JOIN forms l ON l.form = r.verb AND l.source = ${FormSource.Lemma}
           JOIN entries e ON e.id = l.entry_id AND e.pos = 'VERB'
             AND e.etymology = r.etymology
           WHERE e.id NOT IN (SELECT value FROM json_each(?1))
         )`,
    [JSON.stringify([...reflexiveVerbs.keys()])],
  );
  sqlite.run("DROP TABLE reflexive_own");
};
