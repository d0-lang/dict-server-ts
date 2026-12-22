import { formatFeatures, parseFeatures } from "@dict/core/features";
import type { WriterContext } from "./context.ts";

/** The first word of a phrase or a hyphen-joined word. */
const FIRST_WORD = /^(\p{L}+)[ '’-]/u;

/**
 * A noun of several words elides an article as its first word does, where
 * Wiktionary marks only that one (`hockey sur table` by `hockey`). Only words
 * whose spelling doesn't tell (`headword.elision.unsure`) need it. So does a
 * noun as the one spelled alike, marked under another etymology (`herbier`).
 */
export const elideAsFirstWord = ({ sqlite, naming }: WriterContext) => {
  if (naming.elision?.unsure === undefined) return;
  const unsure = new RegExp(`^(?:${naming.elision.unsure})`, "iu");
  const nouns = sqlite
    .query<{ id: number; lemma: string; features: string | null }, []>(
      "SELECT id, lemma, features FROM entries WHERE pos = 'NOUN' ORDER BY id",
    )
    .all()
    .filter((row) => unsure.test(row.lemma))
    .map((row) => ({ ...row, features: parseFeatures(row.features) }));
  const known = new Map<string, ReadonlyArray<string>>();
  for (const { lemma, features } of nouns) {
    if (features.Elision !== undefined && !known.has(lemma)) {
      known.set(lemma, features.Elision);
    }
  }
  const update = sqlite.prepare("UPDATE entries SET features = ? WHERE id = ?");
  for (const { id, lemma, features } of nouns) {
    if (features.Elision !== undefined) continue;
    const first = FIRST_WORD.exec(lemma)?.[1];
    const Elision =
      known.get(lemma) ?? (first === undefined ? undefined : known.get(first));
    if (Elision === undefined) continue;
    update.run(formatFeatures({ ...features, Elision }) ?? null, id);
  }
};
