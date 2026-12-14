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
  sqlite.run(
    "CREATE TEMP TABLE before_supplement (form TEXT PRIMARY KEY) WITHOUT ROWID",
  );
  sqlite.run("INSERT OR IGNORE INTO before_supplement SELECT form FROM forms");
};

/**
 * A supplement's entries (`supplements`: JMdict) for words Wiktionary has
 * no form of under any of their spellings, after every Wiktionary form is
 * in (redirects included); not one that is a Wiktionary word and a particle
 * (`ここに`, `何を`). Before the grammar file replaces words, which then
 * replaces theirs too.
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
    const before = counts.entries;
    for (const item of supplement) {
      const known = (form: string) => had.get(form)!.n > 0;
      if (item.spellings.some(known) || item.stems.some(known)) continue;
      for (const entry of item.entries) writeEntry(entry);
    }
    counts.supplementEntries = counts.entries - before;
    sqlite.run("DROP TABLE before_supplement");
  })();
};
