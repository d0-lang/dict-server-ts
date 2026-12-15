import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { SupplementEntry } from "../../source/supplement.ts";
import type { ImportEntry } from "../../transform/types.ts";
import type { EntryStore } from "../store.ts";

/** What `supplementSenses` did, for the import's summary. */
export type SupplementSensesTally = {
  /** Wiktionary entries whose senses the supplement's replaced. */
  replaced: number;
  /** Supplement entries added under a headword Wiktionary has: a homograph or a part of speech it lacks. */
  added: number;
};

type Row = {
  readonly id: number;
  readonly pos: string;
  readonly glosses: string;
};

/**
 * Parts of speech left as Wiktionary has them: particles and endings, whose
 * grammar notes the supplement's short glosses lack (KRDict's `-는` is
 * "neun"), and which the grammar file replaces.
 */
const FUNCTION_POS = new Set(["PART", "AUX", "ADP"]);

/** Words too common to tell two senses' glosses apart. */
const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "used",
  "something",
  "someone",
  "one",
  "act",
  "state",
  "thing",
]);

/** The words of some glosses that say what they mean. */
const wordsOf = (glosses: ReadonlyArray<string>): ReadonlySet<string> =>
  new Set(
    glosses
      .join(" ")
      .toLowerCase()
      .match(/\p{L}{3,}/gu)
      ?.filter((w) => !STOP.has(w)) ?? [],
  );

const shared = (a: ReadonlySet<string>, b: ReadonlySet<string>): number =>
  [...a].filter((w) => b.has(w)).length;

/**
 * The supplement's senses on Wiktionary's entries (`import.supplementSenses`,
 * KRDict): for a word both have, by headword and part of speech, the
 * supplement's senses replace Wiktionary's, word for word, and the entry
 * keeps the rest of Wiktionary's (headword, forms, pronunciations, page),
 * credited to the supplement's page as well. Where either has homographs
 * (`차` "tea", "car", "difference"), each pairs with the entry whose glosses
 * share the most words with its own; a lone pair left over pairs whatever
 * its glosses (`다음` "next", `다음` "the next, the following"). A homograph
 * or a part of speech Wiktionary lacks (`차` the counter "-th") is an entry
 * of its own under the headword. Particles and endings (`-면` "if", whose
 * KRDict homograph is the particle "connecting objects") stay Wiktionary's.
 * Nor does an entry out of use take the supplement's senses, since it is
 * dropped later: the word is then an entry of its own too, written here, as
 * `writeSupplement` keeps out every word Wiktionary has a headword of.
 * Returns the items under no Wiktionary headword, for `writeSupplement`.
 */
export const supplementSenses = (
  store: EntryStore,
  supplement: ReadonlyArray<SupplementEntry>,
): {
  readonly rest: ReadonlyArray<SupplementEntry>;
  readonly tally: SupplementSensesTally;
} => {
  const { sqlite } = store;
  const tally: SupplementSensesTally = { replaced: 0, added: 0 };
  const rowsOf = sqlite.query<Row, [string]>(
    `SELECT e.id, e.pos,
       (SELECT group_concat(s.glosses, char(9)) FROM senses s
        WHERE s.entry_id = e.id) AS glosses
     FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma}
       AND e.source_pos <> '${GRAMMAR_SOURCE_POS}'
       AND e.id NOT IN (SELECT id FROM out_of_use)
     ORDER BY e.id`,
  );
  const hasHeadword = sqlite.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma}
       AND e.source_pos <> '${GRAMMAR_SOURCE_POS}'`,
  );
  const deleteSenses = sqlite.prepare("DELETE FROM senses WHERE entry_id = ?");
  const insertSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses) VALUES (?, ?, ?)",
  );
  const writeSenses = (id: number, entry: ImportEntry) => {
    entry.senses.forEach((sense, i) =>
      insertSense.run(id, i, JSON.stringify(sense.glosses)),
    );
    store.counts.senses += entry.senses.length;
  };
  const glossesOf = (entry: ImportEntry) =>
    entry.senses.flatMap((sense) => sense.glosses);

  const replace = (row: Row, entry: ImportEntry) => {
    store.counts.senses -= deleteSenses.run(row.id).changes;
    writeSenses(row.id, entry);
    store.addPages(row.id, [entry.page]);
    tally.replaced++;
  };
  const insert = (entry: ImportEntry) => {
    const id = store.nextId();
    store.insertEntry.run(
      id,
      entry.lemma,
      entry.pos,
      entry.sourcePos,
      entry.etymology,
      caseClass(entry.lemma),
      entry.features ?? null,
      JSON.stringify([entry.page]),
    );
    writeSenses(id, entry);
    store.insertForm.run(lookupKey(entry.lemma), id, FormSource.Lemma);
    for (const form of entry.forms) {
      store.insertForm.run(form, id, FormSource.Inflection);
    }
    store.counts.entries++;
    tally.added++;
  };

  // The items by headword and part of speech, in the file's order.
  const groups = new Map<string, Array<ImportEntry>>();
  const rest: Array<SupplementEntry> = [];
  for (const item of supplement) {
    const entry = item.entries[0];
    if (item.entries.length !== 1 || entry === undefined) {
      rest.push(item);
      continue;
    }
    const key = `${lookupKey(entry.lemma)}\u0000${entry.pos}`;
    const group = groups.get(key);
    if (group === undefined) {
      if (hasHeadword.get(lookupKey(entry.lemma))!.n === 0) {
        rest.push(item);
        continue;
      }
      groups.set(key, [entry]);
    } else group.push(entry);
  }

  sqlite.transaction(() => {
    for (const entries of groups.values()) {
      const { lemma, pos } = entries[0]!;
      const rows = rowsOf
        .all(lookupKey(lemma))
        .filter((row) => row.pos === pos);
      // Particles and endings (`-면`, written with a hyphen) stay Wiktionary's.
      if ((FUNCTION_POS.has(pos) || lemma.startsWith("-")) && rows.length > 0) {
        continue;
      }
      // Pairs by the words their glosses share, most first.
      const pairs = entries
        .flatMap((entry) => {
          const own = wordsOf(glossesOf(entry));
          return rows.map((row) => ({
            entry,
            row,
            score: shared(own, wordsOf(row.glosses.split("\t"))),
          }));
        })
        .filter((pair) => pair.score > 0)
        .sort((a, b) => b.score - a.score);
      const paired = new Map<ImportEntry, Row>();
      const rowsTaken = new Set<number>();
      for (const { entry, row } of pairs) {
        if (paired.has(entry) || rowsTaken.has(row.id)) continue;
        paired.set(entry, row);
        rowsTaken.add(row.id);
      }
      const freeEntries = entries.filter((entry) => !paired.has(entry));
      const freeRows = rows.filter((row) => !rowsTaken.has(row.id));
      if (freeEntries.length === 1 && freeRows.length === 1) {
        paired.set(freeEntries[0]!, freeRows[0]!);
      }
      for (const entry of entries) {
        const row = paired.get(entry);
        if (row !== undefined) replace(row, entry);
        else insert(entry);
      }
    }
  })();
  return { rest, tally };
};
