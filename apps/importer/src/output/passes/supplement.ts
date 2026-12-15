import { FormSource } from "@dict/core/schema";
import type { SupplementEntry } from "../../source/supplement.ts";
import type { EntryStore } from "../store.ts";

/**
 * The forms Wiktionary's entries have, which `writeSupplement` checks a
 * supplement entry against: taken before `supplementFirst` too, so a form
 * that pass adds (another spelling of a JMdict word) keeps out no entry it
 * would not keep out without it. Taken once.
 */
export const snapshotForms = (store: EntryStore) => {
  const { sqlite } = store;
  const made = sqlite
    .query<{ n: number }, []>(
      "SELECT count(*) AS n FROM temp.sqlite_master WHERE name = 'before_supplement'",
    )
    .get()!.n;
  if (made > 0) return;
  // A form, with the part of speech of an entry it reaches (`pos`), and
  // whether it is that entry's headword (`lemma`).
  sqlite.run(
    `CREATE TEMP TABLE before_supplement (
       form TEXT NOT NULL, pos TEXT NOT NULL, lemma INTEGER NOT NULL,
       PRIMARY KEY (form, pos, lemma)
     ) WITHOUT ROWID`,
  );
  sqlite.run(
    `INSERT OR IGNORE INTO before_supplement
     SELECT f.form, e.pos, f.source = ${FormSource.Lemma}
     FROM forms f JOIN entries e ON e.id = f.entry_id`,
  );
};

/**
 * A supplement's entries (`supplements`: JMdict) for words Wiktionary has
 * no form of under any of their spellings, after every Wiktionary form is
 * in (redirects included); not one that is a Wiktionary word and a particle
 * (`ここに`, `何を`). An item with a part of speech (`pos`: KRDict) is kept
 * out only by a headword or a form of that part of speech, not by another
 * word's inflection (`거리낌` the noun, a form of `거리끼다`). Before the
 * grammar file replaces words, which then replaces theirs too. A loanword
 * kept out gives its kanji (`rareKanji`) to the nouns its katakana reaches.
 */
export const writeSupplement = (
  store: EntryStore,
  supplement: ReadonlyArray<SupplementEntry>,
) => {
  const { sqlite, counts, writeEntry } = store;
  sqlite.transaction(() => {
    snapshotForms(store);
    const had = sqlite.query<{ n: number }, [string]>(
      "SELECT count(*) AS n FROM before_supplement WHERE form = ?",
    );
    const hadAs = sqlite.query<{ n: number }, [string, string]>(
      `SELECT count(*) AS n FROM before_supplement
       WHERE form = ?1 AND (lemma = 1 OR pos = ?2)`,
    );
    // Wiktionary's nouns a spelling reaches (its katakana: `とん` is no `トン`).
    const nounsOf = sqlite.query<{ id: number }, [string]>(
      `SELECT DISTINCT e.id FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? AND e.pos IN ('NOUN', 'PROPN')`,
    );
    const before = counts.entries;
    for (const item of supplement) {
      const { pos } = item;
      const known = (form: string) =>
        (pos === undefined ? had.get(form) : hadAs.get(form, pos))!.n > 0;
      if (item.spellings.some(known) || item.stems.some(known)) {
        // A loanword's kanji find Wiktionary's word read otherwise (巴格達,
        // バグダッド, of Wiktionary's バグダード).
        const katakana = item.spellings.filter((key) =>
          /\p{Script=Katakana}/u.test(key),
        );
        for (const form of item.rareKanji ?? []) {
          for (const { id } of katakana.flatMap((key) => nounsOf.all(key))) {
            store.insertForm.run(form, id, FormSource.Inflection);
          }
        }
        continue;
      }
      for (const entry of item.entries) writeEntry(entry);
    }
    counts.supplementEntries = counts.entries - before;
    sqlite.run("DROP TABLE before_supplement");
  })();
};
