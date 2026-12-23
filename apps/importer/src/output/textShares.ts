import type { Database } from "bun:sqlite";
import type { CamelShares } from "./passes/camelMorph.ts";

const UNSEEN = Number(process.env.UNSEEN ?? 0.02);
const ABSENT = Number(process.env.ABSENT ?? 0.2);

/**
 * How common each word is in annotated text (`CamelShares`), in place of
 * the guess word counts make from its spellings (`addFrequencies`): with its
 * vowels left out most of a word's spellings are other words' too, and only
 * a person's reading of the text tells them apart. In the unit of the counts
 * (`tokens` words). A word Camel Morph has but never saw, or doesn't have,
 * keeps a part of its guess.
 */
export const addTextShares = (
  sqlite: Database,
  shares: CamelShares,
  tokens: number,
): void => {
  const update = sqlite.prepare<void, [number, number]>(
    "UPDATE entries SET frequency = ? WHERE id = ?",
  );
  sqlite.transaction(() => {
    for (const { id, frequency } of sqlite
      .query<{ id: number; frequency: number | null }, []>(
        "SELECT id, frequency FROM entries WHERE frequency IS NOT NULL",
      )
      .all()) {
      const share = shares.get(id);
      const guess = frequency ?? 0;
      update.run(
        Math.round(
          share === undefined
            ? guess * ABSENT
            : share === 0
              ? guess * UNSEEN
              : share * tokens,
        ),
        id,
      );
    }
  })();
};
