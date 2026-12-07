import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import type { ImportEntry } from "../../transform/types.ts";
import type { EntryStore } from "../store.ts";

/**
 * Keep the out-of-use senses (archaic, obsolete) of words that have living
 * ones apart (`old_senses`), for a compound's parts: `Wehr` is a weir, but
 * `Gegenwehr` keeps its old "defence". Each goes on the living entry of its
 * line, or else on the word's first living entry of that part of speech
 * (`Wehr` "defence" has a line of its own). An out-of-use entry written for
 * a word nothing else answers already shows its senses. Written last, so no
 * pass copies them as the word's own senses; glosses the entry has are left out.
 */
export const writeOldSenses = (
  store: EntryStore,
  outOfUse: ReadonlyArray<ImportEntry>,
) => {
  const { sqlite, idOf, counts } = store;
  const living = sqlite.prepare<{ id: number }, [number]>(
    "SELECT id FROM entries WHERE id = ? AND id NOT IN (SELECT id FROM out_of_use)",
  );
  // Written, and still found by its lemma (no later pass dropped its row).
  const written = sqlite.prepare<{ id: number }, [number, string]>(
    `SELECT o.id FROM out_of_use o JOIN forms f ON f.entry_id = o.id
     WHERE o.id = ?1 AND f.form = ?2 AND f.source = ${FormSource.Lemma}`,
  );
  const wordEntry = sqlite.prepare<{ id: number }, [string, string, string]>(
    `SELECT min(e.id) AS id FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.lemma = ?
       AND e.pos = ? AND e.id NOT IN (SELECT id FROM out_of_use)
     HAVING id IS NOT NULL`,
  );
  const glossesOf = sqlite.prepare<{ glosses: string }, [number, number]>(
    "SELECT glosses FROM senses WHERE entry_id = ? UNION ALL SELECT glosses FROM old_senses WHERE entry_id = ?",
  );
  const last = sqlite.prepare<{ n: number | null }, [number]>(
    "SELECT max(idx) AS n FROM old_senses WHERE entry_id = ?",
  );
  const insert = sqlite.prepare(
    "INSERT INTO old_senses (entry_id, idx, glosses) VALUES (?, ?, ?)",
  );
  let kept = 0;
  sqlite.transaction(() => {
    for (const entry of outOfUse) {
      const own = idOf(entry);
      if (
        own !== undefined &&
        written.get(own, lookupKey(entry.lemma)) !== null
      )
        continue;
      const id =
        (own !== undefined ? living.get(own)?.id : undefined) ??
        wordEntry.get(lookupKey(entry.lemma), entry.lemma, entry.pos)?.id;
      if (id === undefined) continue;
      const seen = new Set(glossesOf.all(id, id).map((row) => row.glosses));
      let idx = (last.get(id)?.n ?? -1) + 1;
      for (const { glosses } of entry.senses) {
        const json = JSON.stringify(glosses);
        if (seen.has(json)) continue;
        seen.add(json);
        insert.run(id, idx++, json);
        kept++;
      }
    }
  })();
  counts.oldSenses = kept;
};
