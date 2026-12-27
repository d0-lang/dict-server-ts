import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { lookupKey } from "@dict/core/lookupKey";
import type { FirstSense } from "../../firstSenses.ts";
import { parseTaken } from "@dict/core/takes";
import type { LanguageRules } from "../../transform/languages.ts";
import {
  withoutPrepositions,
  withPrepositions,
} from "../../transform/prepositionNotes.ts";
import type { WriterContext } from "./context.ts";

/** Tables with rows of an entry, by `entry_id`. */
const ENTRY_TABLES = [
  "archaic_forms",
  "forms",
  "old_senses",
  "pronunciations",
  "senses",
];

/** Gives entry `from` the id `to`, which no entry may have, everywhere. */
const renumberer = (sqlite: WriterContext["sqlite"]) => {
  const moves = [
    sqlite.prepare("UPDATE entries SET id = ?2 WHERE id = ?1"),
    ...ENTRY_TABLES.map((table) =>
      sqlite.prepare(`UPDATE ${table} SET entry_id = ?2 WHERE entry_id = ?1`),
    ),
  ];
  return (from: number, to: number) => {
    for (const move of moves) move.run(from, to);
  };
};

/**
 * Entries of one word by the order the supplement gives its senses, the
 * commonest first, whatever their part of speech (`supplementFirst`'s
 * `orders`): `今` "now", the noun, before "another; more", the adverb, though
 * Wiktionary lists the adverb first. They trade ids among themselves, which
 * rank a word's entries. Run as `putFirstSenses` is, before it.
 */
export const putInSenseOrder = (
  { sqlite }: WriterContext,
  orders: ReadonlyArray<ReadonlyArray<number>>,
) => {
  const exists = sqlite.query<{ id: number }, [number]>(
    "SELECT id FROM entries WHERE id = ?",
  );
  const renumber = renumberer(sqlite);
  for (const order of orders) {
    const ids = order.filter((id) => exists.get(id) !== null);
    const slots = [...ids].sort((a, b) => a - b);
    if (slots.every((id, i) => id === ids[i])) continue;
    ids.forEach((id, i) => renumber(id, -1 - i));
    ids.forEach((_, i) => renumber(-1 - i, slots[i]!));
  }
};

/**
 * Puts the sense a line of `firstSenses.tsv` names first: in its entry, and,
 * where the word has several of that part of speech (`droite` "straight line"
 * and "right"), its entry in the place of the first, by trading their ids,
 * which rank a word's entries. A line with prepositions only notes them on the
 * sense (`senses.takes`), for lookups in a sentence that has one, and in its
 * text where the language says so (`import.prepositionNotes`). Run while `forms_entry_tmp` finds an entry's
 * forms, after the last pass that remembers an entry by its id.
 */
export const putFirstSenses = (
  { sqlite, counts }: WriterContext,
  lines: ReadonlyArray<FirstSense>,
  rules: LanguageRules,
) => {
  if (lines.length === 0) return;
  const senses = sqlite.query<
    { id: number; idx: number; glosses: string },
    [string, string, string]
  >(
    `SELECT e.id, s.idx, s.glosses FROM forms f
     JOIN entries e ON e.id = f.entry_id JOIN senses s ON s.entry_id = e.id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.lemma = ? AND e.pos = ?
       AND e.source_pos <> '${GRAMMAR_SOURCE_POS}'
     ORDER BY e.id, s.idx`,
  );
  const shift = sqlite.prepare(
    "UPDATE senses SET idx = -1 - idx WHERE entry_id = ? AND idx <= ?",
  );
  // -1 - idx back to idx + 1, and the named one, the last of them, to 0.
  const restore = sqlite.prepare(
    `UPDATE senses SET idx = CASE WHEN idx = -1 - ?2 THEN 0 ELSE -idx END
     WHERE entry_id = ?1 AND idx < 0`,
  );
  // A sense with several lines, one for each preposition, keeps them all.
  const addTakes = sqlite.prepare(
    `UPDATE senses SET takes = (
       SELECT json_group_array(value) FROM (
         SELECT value FROM json_each(COALESCE(senses.takes, '[]'))
         UNION ALL SELECT value FROM json_each(?3)
       )
     ) WHERE entry_id = ?1 AND idx = ?2`,
  );
  const setGlosses = sqlite.prepare(
    "UPDATE senses SET glosses = ?3 WHERE entry_id = ?1 AND idx = ?2",
  );
  const renumber = renumberer(sqlite);
  for (const { lemma, pos, gloss, takes } of lines) {
    const rows = senses.all(lookupKey(lemma), lemma, pos);
    // As the lines have them, without the note an earlier line or the
    // transform added.
    const glosses = rows.map((row) =>
      (JSON.parse(row.glosses) as ReadonlyArray<string>).map((text) =>
        withoutPrepositions(rules, text),
      ),
    );
    const texts = glosses.map((lines) => lines.join("; "));
    // The whole sense before one that only starts so: `toilet`, not
    // `toilet bowl`.
    const whole = texts.indexOf(gloss);
    const start = texts.findIndex((text) => text.startsWith(gloss));
    // What a made word means stands after how it is made here: `better` in
    // "comparative degree of до́брий: better", or as a gloss of its own.
    const later = glosses.findIndex((lines) =>
      lines.some(
        (line) => line.startsWith(gloss) || line.includes(`: ${gloss}`),
      ),
    );
    const named = rows[[whole, start, later].find((i) => i >= 0) ?? -1];
    if (named === undefined) {
      counts.firstSensesUnmatched++;
      continue;
    }
    if (takes !== undefined) {
      addTakes.run(named.id, named.idx, JSON.stringify(takes));
      const plain = [
        ...new Set(takes.map((one) => parseTaken(one)!.preposition)),
      ].filter((one) => rules.prepositionNotes?.prepositions.includes(one));
      if (plain.length > 0) {
        const all = JSON.parse(named.glosses) as ReadonlyArray<string>;
        const last = withPrepositions(rules, lemma, all.at(-1)!, {
          prepositions: plain,
          optional: false,
        });
        setGlosses.run(
          named.id,
          named.idx,
          JSON.stringify([...all.slice(0, -1), last]),
        );
      }
      continue;
    }
    if (named.idx > 0) {
      shift.run(named.id, named.idx);
      restore.run(named.id, named.idx);
    }
    const first = rows[0]!.id;
    if (named.id !== first) {
      renumber(first, -1);
      renumber(named.id, first);
      renumber(-1, named.id);
    }
  }
};
