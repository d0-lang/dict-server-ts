import { hasKanji } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { Statement } from "bun:sqlite";
import { particleStems } from "../../source/jmdict.ts";
import type { WriterContext } from "./context.ts";

/**
 * A sense's note naming the spellings it holds for, in kanji (`取る, 脱る:
 * to remove`): Wiktionary writes one on a kana page that gathers words read
 * alike (とる for 取る, 撮る, 採る).
 */
const NOTE = /^([^\s:,(]+(?:, [^\s:,(]+)*): /u;
const LATIN = /[A-Za-z]/;

/** The spellings a gloss's note names, or none when it has no note. */
export const notedSpellings = (gloss: string): ReadonlyArray<string> => {
  const match = NOTE.exec(gloss);
  if (match === null) return [];
  const spellings = match[1]!.split(", ");
  return spellings.every((s) => hasKanji(s) && !LATIN.test(s)) ? spellings : [];
};

/** The gloss without its note (`取る: to take` -> `to take`). */
export const withoutNote = (gloss: string): string =>
  notedSpellings(gloss).length > 0 ? gloss.replace(NOTE, "") : gloss;

/**
 * A sense's glosses as `spelling` has them, without notes: all of a sense
 * with no note; else the glosses that name it or nothing (a sub-sense list
 * notes each sub-sense: `to exist | 有る: (inanimate) to exist | 在る: to be
 * located`), and none when no note names it.
 */
export const glossesFor = (
  glosses: ReadonlyArray<string>,
  spelling: string,
): ReadonlyArray<string> => {
  const notes = glosses.map(notedSpellings);
  if (notes.every((n) => n.length === 0)) return glosses;
  if (!notes.some((n) => n.includes(spelling))) return [];
  return glosses.flatMap((gloss, i) =>
    notes[i]!.length === 0 || notes[i]!.includes(spelling)
      ? [withoutNote(gloss)]
      : [],
  );
};

type Sense = { idx: number; glosses: string; see: string | null };

/**
 * A spelling a note names, which reaches the noting entry as a form (採る of
 * とる), gets an entry of its own: its senses (`glossesFor`), without the
 * notes, read as the noting entry is. Looked up, 採る shows its
 * own senses, not every word read とる; the kana word keeps the notes, which
 * tell its spellings apart. Where the spelling's own entry is read so too
 * (貴方 あなた), it takes its form back instead.
 */
export const splitSpellingNotes = (
  { sqlite, counts, insertSense, insertForm, hasEntry }: WriterContext,
  {
    nextId,
    insertEntry,
    insertPron,
  }: {
    readonly nextId: () => number;
    readonly insertEntry: Statement;
    readonly insertPron: Statement;
  },
): void => {
  const noting = sqlite
    .query<{ id: number }, []>(
      `SELECT DISTINCT s.entry_id AS id FROM senses s JOIN entries e ON e.id = s.entry_id
       WHERE e.source_pos <> '${GRAMMAR_SOURCE_POS}'
         AND (e.pages IS NULL OR e.pages NOT LIKE '%edrdg.org%')
         AND s.glosses LIKE '["%: %'
       ORDER BY s.entry_id`,
    )
    .all();
  const entryOf = sqlite.query<
    {
      lemma: string;
      pos: string;
      source_pos: string;
      etymology: number;
      case_class: number;
      features: string | null;
      pages: string | null;
    },
    [number]
  >("SELECT * FROM entries WHERE id = ?");
  const sensesOf = sqlite.query<Sense, [number]>(
    "SELECT idx, glosses, see FROM senses WHERE entry_id = ? ORDER BY idx",
  );
  const pronsOf = sqlite.query<{ kind: string; value: string }, [number]>(
    "SELECT kind, value FROM pronunciations WHERE entry_id = ? ORDER BY idx",
  );
  const formRow = sqlite.query<{ source: number }, [string, number]>(
    "SELECT source FROM forms WHERE form = ? AND entry_id = ?",
  );
  // The spelling's own entry, read as the noting entry is; not a name read
  // so (春 the name はる, for the noun はる's 春), nor one out of use.
  const ownReadAs = sqlite.query<{ id: number }, [string, number, string]>(
    `SELECT f.entry_id AS id FROM forms f
     JOIN entries e ON e.id = f.entry_id AND e.pos <> 'PROPN'
     JOIN pronunciations p ON p.entry_id = f.entry_id AND p.kind = 'reading' AND p.value = ?3
     WHERE f.form = ?1 AND f.source = ${FormSource.Lemma} AND f.entry_id <> ?2
       AND f.entry_id NOT IN (SELECT id FROM out_of_use)`,
  );
  // Out of use as the noting entry is, so it yields to live words as that
  // one does.
  const copyOutOfUse = sqlite.prepare(
    "INSERT INTO out_of_use (id, archaic) SELECT ?1, archaic FROM out_of_use WHERE id = ?2",
  );
  const dropForm = sqlite.prepare(
    "DELETE FROM forms WHERE form = ? AND entry_id = ?",
  );
  // A soft redirect from the spelling to the kana word reaches all its
  // entries (有る to ある "certain", which is 或る): the notes say which one
  // it spells, so the others lose it, unless their own notes name it.
  const dropRedirects = sqlite.prepare(
    `DELETE FROM forms WHERE form = ?1 AND source = ${FormSource.Redirect}
       AND entry_id IN (SELECT id FROM entries WHERE lemma = ?2 AND id <> ?3)
       AND NOT EXISTS (
         SELECT 1 FROM senses s WHERE s.entry_id = forms.entry_id
           AND s.glosses LIKE '%' || ?1 || '%: %'
       )`,
  );

  // A grammar-file line the spelling also reaches (と言う, as という
  // "called"): the line says what the word does, so the spelling stays.
  const reachesLine = sqlite.query<{ id: number }, [string, string, number]>(
    `SELECT e.id FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?1 AND e.lemma = ?2 AND e.id <> ?3
       AND e.source_pos = '${GRAMMAR_SOURCE_POS}'`,
  );

  sqlite.transaction(() => {
    for (const { id } of noting) {
      const senses = sensesOf.all(id);
      const glosses = senses.map(
        (sense) => JSON.parse(sense.glosses) as ReadonlyArray<string>,
      );
      const entry = entryOf.get(id)!;
      // A name's spellings are names of their own (程 as the surname チョン).
      if (entry.pos === "PROPN") continue;
      const spellings = new Set(glosses.flat().flatMap(notedSpellings));
      spellings.delete(entry.lemma);
      if (spellings.size === 0) continue;
      const prons = pronsOf.all(id);
      const readings = prons.flatMap((p) =>
        p.kind === "reading" ? [p.value] : [],
      );
      const reading = readings[0] ?? entry.lemma;
      for (const spelling of spellings) {
        const form = lookupKey(spelling);
        const row = formRow.get(form, id);
        if (row === null) continue;
        // A word and a particle (方に, まさに: 方 + に) would take the click
        // from the word it is spelled with.
        if (particleStems(spelling).some((stem) => hasEntry(lookupKey(stem)))) {
          continue;
        }
        if (reachesLine.get(form, entry.lemma, id) !== null) continue;
        dropForm.run(form, id);
        dropRedirects.run(form, entry.lemma, id);
        if (ownReadAs.get(form, id, reading) !== null) continue;
        const newId = nextId();
        insertEntry.run(
          newId,
          spelling,
          entry.pos,
          entry.source_pos,
          entry.etymology,
          entry.case_class,
          entry.features,
          entry.pages,
        );
        // As the spelling reached the word (a head form, a redirect): matched
        // and ranked as before, only with its own senses.
        insertForm.run(form, newId, row.source);
        copyOutOfUse.run(newId, id);
        const pronunciations =
          readings.length > 0 ? prons : [{ kind: "reading", value: reading }];
        pronunciations.forEach((p, idx) => {
          insertPron.run(newId, idx, p.kind, p.value);
          counts.pronunciations++;
        });
        let idx = 0;
        senses.forEach((sense, i) => {
          const own = glossesFor(glosses[i]!, spelling);
          if (own.length === 0) return;
          insertSense.run(newId, idx++, JSON.stringify(own), sense.see);
          counts.senses++;
        });
        counts.entries++;
        counts.spellingEntries++;
      }
    }
  })();
};
