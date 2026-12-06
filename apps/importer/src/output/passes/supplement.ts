import type { SupplementEntry } from "../../source/jmdict.ts";
import type { EntryStore } from "../store.ts";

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
    sqlite.run(
      "CREATE TEMP TABLE before_supplement (form TEXT PRIMARY KEY) WITHOUT ROWID",
    );
    sqlite.run(
      "INSERT OR IGNORE INTO before_supplement SELECT form FROM forms",
    );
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
