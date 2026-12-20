import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import type { WriterContext } from "./context.ts";

/**
 * Keep only `see` targets that have an entry, now that all entries exist,
 * and not the words of a kept target of several (`iskrzyć` and `się` of
 * `iskrzyć się`). Where the glosses are definitions (`Pair.definitions`), a
 * word they write in another form goes to its one lemma (a plural, "Uzacis",
 * to `uzacs`), but not to the entry's own (`agave` "Agaves").
 */
export const resolveSee = ({ sqlite, counts, definitions }: WriterContext) =>
  sqlite.transaction(() => {
    // An out-of-use entry is a target where no other entry is the word.
    const lemma = sqlite.query<{ n: number }, [string]>(
      "SELECT count(*) AS n FROM lemma_rows WHERE form = ?",
    );
    const formOf = sqlite.query<{ lemma: string }, [string]>(
      `SELECT DISTINCT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? AND f.source <> ${FormSource.Spelled}`,
    );
    const target = (word: string): string | undefined => {
      if (lemma.get(lookupKey(word))!.n > 0) return word;
      if (!definitions) return undefined;
      const lemmas = formOf.all(lookupKey(word));
      return lemmas.length === 1 ? lemmas[0]!.lemma : undefined;
    };
    const update = sqlite.prepare(
      "UPDATE senses SET see = ? WHERE entry_id = ? AND idx = ?",
    );
    const rows = sqlite
      .query<{ entry_id: number; idx: number; see: string; lemma: string }, []>(
        `SELECT s.entry_id, s.idx, s.see, e.lemma FROM senses s
         JOIN entries e ON e.id = s.entry_id WHERE s.see IS NOT NULL`,
      )
      .all();
    for (const row of rows) {
      const found = [
        ...new Set(
          (JSON.parse(row.see) as Array<string>).flatMap(
            (word) => target(word) ?? [],
          ),
        ),
      ];
      const partOfFound = new Set(
        found.flatMap((word) => {
          const parts = word.split(" ");
          return parts.length > 1 ? parts : [];
        }),
      );
      const see = found.filter(
        (word) => !partOfFound.has(word) && word !== row.lemma,
      );
      update.run(
        see.length > 0 ? JSON.stringify(see) : null,
        row.entry_id,
        row.idx,
      );
      counts.seeLinks += see.length;
    }
  })();
