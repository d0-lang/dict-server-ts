import { formatFeatures, parseFeatures } from "@dict/core/features";
import type { EntryStore } from "../store.ts";

/** Writes `Referent=Person` on the entries that are people (`import.people`). */
export const markPeople = ({ sqlite, people }: EntryStore) => {
  const read = sqlite.query<{ features: string | null }, [number]>(
    "SELECT features FROM entries WHERE id = ?",
  );
  const update = sqlite.prepare("UPDATE entries SET features = ? WHERE id = ?");
  sqlite.transaction(() => {
    for (const id of people) {
      const row = read.get(id);
      if (row === null) continue;
      update.run(
        formatFeatures({
          ...parseFeatures(row.features),
          Referent: ["Person"],
        }) ?? null,
        id,
      );
    }
  })();
};
