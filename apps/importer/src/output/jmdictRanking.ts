import type { Database } from "bun:sqlite";
import { hasKanji } from "@dict/core/kana";
import { FormSource } from "@dict/core/schema";
import { countOf, type Priority } from "../source/jmdictPriority.ts";

/**
 * JMdict's priority counts (`jmdictPriority.ts`) into the finished file, for
 * a language with JMdict and no word counts: each entry whose headword, read
 * as its `reading`, JMdict tags gets that `frequency`, over one form (the
 * count is of the word, not spread over its forms). Lookups then rank words
 * read alike by it. Returns how many entries got one.
 *
 * A kana entry whose every sense names its kanji (`生く: to be alive`, on
 * `いく`) is those words, and gets their count: the count of `いく` is 行く's.
 */
export const addPriorityFrequencies = (
  sqlite: Database,
  priorities: ReadonlyMap<string, ReadonlyArray<Priority>>,
): number => {
  const rows = sqlite
    .query<
      {
        id: number;
        lemma: string;
        reading: string | null;
        glosses: string | null;
      },
      []
    >(
      `SELECT e.id, e.lemma,
         (SELECT group_concat(json_extract(s.glosses, '$[0]'), char(10))
          FROM senses s WHERE s.entry_id = e.id) AS glosses,
         (SELECT p.value FROM pronunciations p
          WHERE p.entry_id = e.id AND p.kind = 'reading'
          ORDER BY p.idx LIMIT 1) AS reading
       FROM entries e WHERE e.frequency IS NULL`,
    )
    .all();
  const set = sqlite.prepare(
    "UPDATE entries SET frequency = ?, form_count = 1 WHERE id = ?",
  );
  let added = 0;
  sqlite.transaction(() => {
    for (const row of rows) {
      const spelled = hasKanji(row.lemma)
        ? undefined
        : spellingsNamed(row.glosses ?? "");
      const counts = (spelled ?? [row.lemma]).flatMap((spelling) => {
        const count = countOf(
          priorities,
          spelling,
          spelled === undefined ? (row.reading ?? undefined) : row.lemma,
        );
        return count === undefined ? [] : [count];
      });
      const count = counts.length === 0 ? undefined : Math.max(...counts);
      if (count === undefined) continue;
      set.run(count, row.id);
      added++;
    }
  })();
  return added;
};

/** The kanji spellings the senses name, one per line (`採る, 取る: to adopt`), or undefined when one names none. */
const spellingsNamed = (senses: string): ReadonlyArray<string> | undefined => {
  const named = senses.split("\n").map((sense) => {
    const note = /^([^:]{1,40}): /u.exec(sense)?.[1]?.split(", ") ?? [];
    return note.every(
      (word) => hasKanji(word) && !/[\s\p{Script=Latin}]/u.test(word),
    )
      ? note
      : [];
  });
  return named.every((words) => words.length > 0) ? named.flat() : undefined;
};

/**
 * A common kanji word's kana spelling, for a language with JMdict: when
 * JMdict writes the word in kana as a rule (`addKanaUsual`: かかる is 掛かる)
 * and counts it (`jmdictPriority.ts`), the kana spelling is the word itself,
 * so lookups rank it with words spelled so (a `Redirect`, not an
 * `Inflection`): 掛かる before 斯かる. It goes before words read alike that
 * JMdict writes in kanji however common they are (掻く before 書く for かく,
 * 優しい before 易しい): written in kana, it is more likely the word. Making
 * that wait for counts lost more than it won. A rare word
 * written in kana (刳る) keeps its place after a common one read alike
 * (来る), and a word's own entries keep their order (the suffix 捲る, then
 * the verb). Returns how many forms moved.
 */
export const rankKanaSpellings = (
  sqlite: Database,
  kanaUsual: ReadonlyMap<string, boolean>,
  priorities: ReadonlyMap<string, ReadonlyArray<Priority>>,
): number => {
  const rows = sqlite
    .query<{ id: number; lemma: string; reading: string }, [number]>(
      `SELECT e.id, e.lemma, p.value AS reading
       FROM entries e
       JOIN pronunciations p ON p.entry_id = e.id AND p.kind = 'reading'
       JOIN forms f ON f.entry_id = e.id AND f.form = p.value
       WHERE f.source = ?1
         AND NOT EXISTS (
           SELECT 1 FROM forms o JOIN entries oe ON oe.id = o.entry_id
           WHERE o.form = f.form AND oe.lemma = e.lemma AND oe.id <> e.id
         )`,
    )
    .all(FormSource.Inflection);
  const set = sqlite.prepare(
    "UPDATE forms SET source = ? WHERE entry_id = ? AND form = ?",
  );
  let moved = 0;
  sqlite.transaction(() => {
    for (const row of rows) {
      if (!hasKanji(row.lemma)) continue;
      if (kanaUsual.get(`${row.lemma}\t${row.reading}`) !== true) continue;
      if (countOf(priorities, row.lemma, row.reading) === undefined) continue;
      set.run(FormSource.Redirect, row.id, row.reading);
      moved++;
    }
  })();
  return moved;
};
