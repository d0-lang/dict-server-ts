import { FormSource } from "@dict/core/schema";
import type { FormOfLink } from "../../transform/types.ts";
import type { EntryStore } from "../store.ts";

/**
 * A "short for X: meaning" gloss whose X has no entry keeps its meaning as a
 * sense of the word's own entry of that part of speech (`Klausur`, "short for
 * Klausurarbeit: a formal written exam"). Where X has an entry, the link
 * reads it and the gloss is dropped as before. */
export const keepShortForGlosses = (
  store: EntryStore,
  links: ReadonlyArray<FormOfLink>,
) => {
  const { sqlite, counts } = store;
  const hasLemma = sqlite.prepare<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms WHERE form = ? AND source = ${FormSource.Lemma}`,
  );
  const ownEntry = sqlite.prepare<{ id: number }, [string, string]>(
    `SELECT min(e.id) AS id FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.source_pos = ?
     HAVING id IS NOT NULL`,
  );
  const senses = sqlite.prepare<{ idx: number; glosses: string }, [number]>(
    "SELECT idx, glosses FROM senses WHERE entry_id = ?",
  );
  const insert = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses) VALUES (?, ?, ?)",
  );
  let kept = 0;
  sqlite.transaction(() => {
    for (const link of links) {
      if (link.gloss === undefined) continue;
      if (hasLemma.get(link.lemma)!.n > 0) continue;
      const own = ownEntry.get(link.form, link.sourcePos);
      if (own === null) continue;
      const rows = senses.all(own.id);
      const json = JSON.stringify([link.gloss]);
      if (rows.some((row) => row.glosses === json)) continue;
      const idx = rows.reduce((max, row) => Math.max(max, row.idx), -1) + 1;
      insert.run(own.id, idx, json);
      counts.senses++;
      kept++;
    }
  })();
  counts.shortForSenses = kept;
};
