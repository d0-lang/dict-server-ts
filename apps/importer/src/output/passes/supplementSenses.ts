import { caseClass, lookupKey } from "@dict/core/lookupKey";
import {
  FormSource,
  GRAMMAR_SOURCE_POS,
  type SenseExample,
} from "@dict/core/schema";
import type { SupplementEntry } from "../../source/supplement.ts";
import type { ImportEntry } from "../../transform/types.ts";
import type { EntryStore } from "../store.ts";
import { definingWords, isRepeated } from "./repeatedSenses.ts";

/** What `supplementSenses` did, for the import's summary. */
export type SupplementSensesTally = {
  /** Wiktionary entries whose senses the supplement's replaced, or came before. */
  replaced: number;
  /** Supplement entries added under a headword Wiktionary has: a homograph or a part of speech it lacks. */
  added: number;
  /** Wiktionary senses taken out because one put before them says the same. */
  repeated: number;
};

type Row = {
  readonly id: number;
  readonly pos: string;
  readonly caseClass: number;
  readonly glosses: string;
};

/**
 * Parts of speech left as Wiktionary has them, unless the supplement
 * comes before them (`SupplementEntry.before`): particles and endings, whose grammar notes the supplement's short glosses lack (KRDict's `-는` is
 * "neun"), and which the grammar file replaces.
 */
const FUNCTION_POS = new Set(["PART", "AUX", "ADP"]);

/** More senses than an entry has: where its own wait while others are written before them. */
const MOVED = 100_000;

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
 * keeps the rest of Wiktionary's (headword, forms, pronunciations, page, and
 * the examples of senses the supplement has too),
 * credited to the supplement's page as well. Where either has homographs
 * (`차` "tea", "car", "difference"), each pairs with the entry whose glosses
 * share the most words with its own; a lone pair left over pairs whatever
 * its glosses (`다음` "next", `다음` "the next, the following"). A homograph
 * or a part of speech Wiktionary lacks (`차` the counter "-th") is an entry
 * of its own under the headword. Particles and endings (`-면` "if", whose
 * KRDict homograph is the particle "connecting objects") stay Wiktionary's,
 * but for a supplement whose senses replace none (`SupplementEntry.before`:
 * Simple Wiktionary's), which come before Wiktionary's on every word, less
 * those of Wiktionary's that only repeat one (`isRepeated`). Capitals make another word (`march`, `March`).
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
  const tally: SupplementSensesTally = {
    replaced: 0,
    added: 0,
    repeated: 0,
  };
  const rowsOf = sqlite.query<Row, [string]>(
    `SELECT e.id, e.pos, e.case_class AS caseClass,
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
  const moveSenses = sqlite.prepare(
    "UPDATE senses SET idx = idx + ? WHERE entry_id = ? AND idx >= ?",
  );
  const sensesOf = sqlite.query<{ idx: number; glosses: string }, [number]>(
    "SELECT idx, glosses FROM senses WHERE entry_id = ? ORDER BY idx",
  );
  const moveSense = sqlite.prepare(
    "UPDATE senses SET idx = ? WHERE entry_id = ? AND idx = ?",
  );
  const deleteSense = sqlite.prepare(
    "DELETE FROM senses WHERE entry_id = ? AND idx = ?",
  );
  /** Take out the senses that only repeat one of `entry`'s (`isRepeated`), and close the gaps. */
  const dropRepeated = (id: number, entry: ImportEntry) => {
    const given = entry.senses.map((sense) =>
      definingWords(sense.glosses.join(" "), entry.lemma),
    );
    let dropped = 0;
    for (const { idx, glosses } of sensesOf.all(id)) {
      const own = definingWords(
        (JSON.parse(glosses) as ReadonlyArray<string>).join(" "),
        entry.lemma,
      );
      if (given.some((words) => isRepeated(words, own))) {
        deleteSense.run(id, idx);
        dropped++;
      } else if (dropped > 0) {
        moveSense.run(idx - dropped, id, idx);
      }
    }
    store.counts.senses -= dropped;
    tally.repeated += dropped;
  };
  const examplesOf = sqlite.query<
    { glosses: string; examples: string },
    [number]
  >(
    "SELECT glosses, examples FROM senses WHERE entry_id = ? AND examples IS NOT NULL ORDER BY idx",
  );
  /**
   * `entry`, with the examples of Wiktionary's senses it replaces, each on
   * the sense whose glosses share the most words with its own ("eat; have"
   * for "to eat"), the first on a tie, one a sense; one that shares none is dropped,
   * unless the entry has a single sense.
   */
  const withExamples = (id: number, entry: ImportEntry): ImportEntry => {
    const given = new Map<number, ReadonlyArray<SenseExample>>();
    for (const { glosses, examples } of examplesOf.all(id)) {
      const own = wordsOf(JSON.parse(glosses) as ReadonlyArray<string>);
      const scores = entry.senses.map((sense) =>
        shared(own, wordsOf(sense.glosses)),
      );
      const best = Math.max(...scores);
      if (best === 0 && entry.senses.length > 1) continue;
      const i = scores.indexOf(best);
      if (given.has(i) || entry.senses[i]?.examples !== undefined) continue;
      given.set(
        i,
        (JSON.parse(examples) as ReadonlyArray<SenseExample>).slice(0, 1),
      );
    }
    if (given.size === 0) return entry;
    return {
      ...entry,
      senses: entry.senses.map((sense, i) => {
        const examples = given.get(i);
        return examples === undefined ? sense : { ...sense, examples };
      }),
    };
  };
  const writeSenses = (id: number, entry: ImportEntry) => {
    entry.senses.forEach((sense, i) =>
      store.insertSourceSense.run(
        id,
        i,
        JSON.stringify(sense.glosses),
        null,
        null,
        sense.examples === undefined ? null : JSON.stringify(sense.examples),
      ),
    );
    store.counts.senses += entry.senses.length;
  };
  /**
   * `entry` without the senses whose every meaning an earlier sense has
   * (`가다`: "go; travel", …, "go"): they tell the reader nothing, and a verb
   * has thirty. A sense that alone has an example keeps its place.
   */
  const withoutEchoes = (entry: ImportEntry): ImportEntry => {
    const said = new Set<string>();
    const senses = entry.senses.filter((sense) => {
      const meanings = sense.glosses
        .flatMap((gloss) => gloss.split(/;\s*/u))
        .map((meaning) => meaning.trim().toLowerCase());
      const echo =
        sense.examples === undefined && meanings.every((m) => said.has(m));
      for (const meaning of meanings) said.add(meaning);
      return !echo;
    });
    return senses.length === entry.senses.length ? entry : { ...entry, senses };
  };
  const glossesOf = (entry: ImportEntry) =>
    entry.senses.flatMap((sense) => sense.glosses);

  const replace = (row: Row, entry: ImportEntry, before: boolean) => {
    if (before) {
      dropRepeated(row.id, entry);
      // Past every index in use, then back to follow the new ones.
      moveSenses.run(MOVED, row.id, 0);
      writeSenses(row.id, entry);
      moveSenses.run(entry.senses.length - MOVED, row.id, MOVED);
    } else {
      const kept = withoutEchoes(withExamples(row.id, entry));
      store.counts.senses -= deleteSenses.run(row.id).changes;
      writeSenses(row.id, kept);
    }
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
  const groups = new Map<
    string,
    { readonly entries: Array<ImportEntry>; readonly before: boolean }
  >();
  const rest: Array<SupplementEntry> = [];
  for (const item of supplement) {
    const entry = item.entries[0];
    if (item.entries.length !== 1 || entry === undefined) {
      rest.push(item);
      continue;
    }
    const key = `${lookupKey(entry.lemma)}\u0000${entry.pos}\u0000${caseClass(entry.lemma)}`;
    const group = groups.get(key);
    if (group === undefined) {
      if (hasHeadword.get(lookupKey(entry.lemma))!.n === 0) {
        rest.push(item);
        continue;
      }
      groups.set(key, {
        entries: [entry],
        before: item.before === true,
      });
    } else group.entries.push(entry);
  }

  sqlite.transaction(() => {
    for (const { entries, before } of groups.values()) {
      const { lemma, pos } = entries[0]!;
      const rows = rowsOf
        .all(lookupKey(lemma))
        .filter((row) => row.pos === pos && row.caseClass === caseClass(lemma));
      // Particles and endings (`-면`, written with a hyphen) stay Wiktionary's.
      if (
        !before &&
        (FUNCTION_POS.has(pos) || lemma.startsWith("-")) &&
        rows.length > 0
      ) {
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
        if (row !== undefined) replace(row, entry, before);
        else insert(entry);
      }
    }
  })();
  return { rest, tally };
};
