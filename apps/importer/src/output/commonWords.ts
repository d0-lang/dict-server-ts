import type { Database } from "bun:sqlite";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { LanguageRules } from "../transform/languages.ts";

/**
 * The commonest words of a part of speech lose their principal parts
 * (`import.principalParts`: `common`), every entry of the word alike. Runs
 * after `addFrequencies`. A word of several has no frequency: Polish `bać się`
 * counts as often as its forms occur (`boję`).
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
    const words = new Map<string, number>();
    for (const { lemma, sourcePos, frequency } of rows) {
      if (frequency === null || sourcePos === GRAMMAR_SOURCE_POS) continue;
      const key = lookupKey(lemma);
      words.set(key, Math.max(words.get(key) ?? 0, frequency));
    }
    const least =
      [...words.values()].toSorted((a, b) => b - a)[common - 1] ?? 0;
    for (const { id, lemma, parts } of rows) {
      if (parts === null) continue;
      const frequency =
        words.get(lookupKey(lemma)) ??
        formsOf
          .all(id)
          .reduce((sum, { form }) => sum + (counts.get(form) ?? 0), 0);
      if (frequency >= least) drop.run(id);
    }
  }
};
