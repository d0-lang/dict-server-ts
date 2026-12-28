import type { Database } from "bun:sqlite";
import { lookupKey, withoutStress } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { LanguageRules } from "../transform/languages.ts";

/**
 * The commonest words of a part of speech lose their principal parts
 * (`import.principalParts`: `common`), every entry of the word alike. Not
 * verbs of one infinitive whose forms differ by more than stress, which show
 * apart by them: `stać (stoję, stoisz)` "to stand", `stać (stanę, staniesz)` "to become".
 * Runs after `addFrequencies`. A word of several has no frequency: Polish
 * `bać się` counts as often as its forms occur (`boję`), of its entries the most.
 */
export const dropCommonPrincipalParts = (
  sqlite: Database,
  rules: NonNullable<LanguageRules["principalParts"]>,
  counts: ReadonlyMap<string, number>,
): void => {
  const formsOf = sqlite.query<{ form: string }, [number]>(
    "SELECT form FROM forms WHERE entry_id = ?",
  );
  const drop = sqlite.prepare(
    "UPDATE entries SET principal_parts = NULL WHERE id = ?",
  );
  for (const { pos, common } of rules) {
    if (common === 0) continue;
    const rows = sqlite
      .query<
        {
          id: number;
          lemma: string;
          sourcePos: string;
          frequency: number | null;
          parts: string | null;
        },
        [string]
      >(
        `SELECT id, lemma, source_pos AS sourcePos, frequency,
                principal_parts AS parts
         FROM entries WHERE pos = ?`,
      )
      .all(pos);
    const sets = new Map<string, Set<string>>();
    for (const { lemma, sourcePos, parts } of rows) {
      if (parts === null || sourcePos === GRAMMAR_SOURCE_POS) continue;
      sets.set(lemma, (sets.get(lemma) ?? new Set()).add(withoutStress(parts)));
    }
    const words = new Map<string, number>();
    for (const { lemma, sourcePos, frequency } of rows) {
      if (frequency === null || sourcePos === GRAMMAR_SOURCE_POS) continue;
      const key = lookupKey(lemma);
      words.set(key, Math.max(words.get(key) ?? 0, frequency));
    }
    const least =
      [...words.values()].toSorted((a, b) => b - a)[common - 1] ?? 0;
    const several = new Map<string, number>();
    for (const { id, lemma, parts } of rows) {
      const key = lookupKey(lemma);
      if (parts === null || words.has(key)) continue;
      const count = formsOf
        .all(id)
        .reduce((sum, { form }) => sum + (counts.get(form) ?? 0), 0);
      several.set(key, Math.max(several.get(key) ?? 0, count));
    }
    for (const { id, lemma, parts } of rows) {
      if (parts === null || (sets.get(lemma)?.size ?? 0) > 1) continue;
      const key = lookupKey(lemma);
      if ((words.get(key) ?? several.get(key) ?? 0) >= least) drop.run(id);
    }
  }
};

/** Entries whose forms follow from the lemma, an empty list until here, have none to show. */
export const dropEmptyPrincipalParts = (sqlite: Database): void => {
  sqlite.run(
    "UPDATE entries SET principal_parts = NULL WHERE principal_parts = '[]'",
  );
};
