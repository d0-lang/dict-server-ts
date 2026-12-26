import type { Database } from "bun:sqlite";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";

/**
 * What `usualWords` and `context.nextWord` open a word on that the word has no
 * entry for: such a line does nothing, and nothing else says so. Mostly the
 * dump or the grammar file has lost the entry since.
 */
export const unmatchedReadings = (
  sqlite: Database,
  {
    usualWords,
    context: { nextWord },
  }: Pick<Language, "usualWords" | "context">,
): ReadonlyArray<string> => {
  const entries = sqlite.query<{ lemma: string; pos: string }, [string]>(
    // As lookups find them: archaic words too, and no form a word made from
    // the entry has taken over.
    `SELECT e.lemma, e.pos FROM entries e WHERE e.id IN (
       SELECT entry_id FROM forms WHERE form = ?1 AND source <> ${FormSource.Spelled}
       UNION SELECT entry_id FROM archaic_forms WHERE form = ?1
     )`,
  );
  const has = (
    word: string,
    pos: string | undefined,
    isLemma: (lemma: string) => boolean,
  ) =>
    entries
      .all(lookupKey(word))
      .some(
        (entry) =>
          isLemma(entry.lemma) && (pos === undefined || entry.pos === pos),
      );
  return [
    ...Object.entries(usualWords).flatMap(([word, usual]) => {
      const [lemma = "", pos] = usual.split(" ");
      const key = lookupKey(lemma);
      return has(word, pos, (one) => lookupKey(one) === key)
        ? []
        : [`${word}: ${usual}`];
    }),
    ...nextWord.flatMap(({ words, opens, pos }) =>
      words.flatMap((word) =>
        has(word, pos, (one) => one === opens)
          ? []
          : [`${word}: ${opens}${pos === undefined ? "" : ` ${pos}`}`],
      ),
    ),
  ];
};
