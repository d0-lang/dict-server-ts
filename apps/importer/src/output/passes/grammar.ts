import { lookupKey, withoutStress } from "@dict/core/lookupKey";
import {
  FormSource,
  GRAMMAR_SOURCE_POS,
  NUMERAL_SOURCE_POS,
} from "@dict/core/schema";
import { GRAMMAR_POS } from "../../grammar.ts";
import type { WriterContext } from "./context.ts";

/** A lemma without its stress marks: a line's `→ хотіти` is `хоті́ти`. */
const unstressed = (sql: string) => `replace(${sql}, char(769), '')`;

/**
 * A word in the grammar file shows none of Wiktionary's grammar-word entries,
 * nor its entries with a part of speech the file gives that word (`здесь ADV`
 * replaces Wiktionary's adverb `здесь`; `всё`, listed as a pronoun and a
 * determiner, keeps its adverb "still"). A word the line points at (`→`)
 * keeps its entry, and so do phrases made from it: `va VERB` "goes … → aller"
 * replaces Wiktionary's verbs for `va` (`vader`) but keeps `aller`, and
 * `mam VERB` "I have … → mieć" keeps `mieć się`. `X` lines (endings like `-го`, and
 * `な` after a な-adjective) only add: `な` keeps Wiktionary's particle.
 * A contraction of grammar words is one too (`n'` "Prevocalic form of ne.",
 * which Wiktionary files under neither a pronoun nor a particle).
 * Nor does it keep Wiktionary's form-of links to another word the file lists:
 * `des` is "plural of un" and "de + les" there, and the file's own lines for
 * `des` say both, so it shows them and not the lines for `un` and `de`. Of
 * the other word's own entries it keeps only those of the link's part of
 * speech: the article `l'` is "apocopic form of le, la", and `la` has no
 * article entry, so the link's fallback gave it `la` the note. A link that
 * spells the other word with its optional letters written plainly stays
 * (Russian `все` is also `всё` without its ё). Reads `form_of_pending`.
 *
 * Wiktionary's entry of the word a line is for goes from the line's other
 * spellings and forms too, or they would show its senses after the line's
 * (`tradīcijas`: "tradition", "tradition"). It stays on forms the line lacks.
 */
export const replaceGrammarWords = ({
  sqlite,
  counts,
  optionalLetters,
}: WriterContext) => {
  // The other word's lemma with its optional letters written plainly.
  const plainLemma = optionalLetters.reduce(
    (sql, [letter, plain]) =>
      `replace(${sql}, '${letter.replaceAll("'", "''")}', '${plain.replaceAll("'", "''")}')`,
    "e.lemma",
  );
  counts.grammarReplaced = sqlite.run(
    `DELETE FROM forms
     WHERE form IN (
       SELECT f.form FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source = ${FormSource.Lemma} AND e.source_pos = '${GRAMMAR_SOURCE_POS}'
         AND e.pos <> 'X'
     )
     AND EXISTS (
       SELECT 1 FROM entries
       WHERE id = forms.entry_id
         AND source_pos <> '${GRAMMAR_SOURCE_POS}'
         AND (
           pos IN (${[...GRAMMAR_POS].map((p) => `'${p}'`).join(", ")})
           OR source_pos = 'contraction'
           OR (pos <> 'X' AND pos IN (
             SELECT g.pos FROM forms gf JOIN entries g ON g.id = gf.entry_id
             WHERE gf.source = ${FormSource.Lemma} AND g.source_pos = '${GRAMMAR_SOURCE_POS}'
               AND gf.form = forms.form
               AND NOT EXISTS (
                 SELECT 1 FROM senses gs, json_each(gs.see) target
                 WHERE gs.entry_id = g.id
                   AND (${unstressed("entries.lemma")} = ${unstressed("target.value")}
                     OR ${unstressed("entries.lemma")} LIKE ${unstressed("target.value")} || ' %')
               )
           ))
         )
     )`,
  ).changes;
  // The entry left the line's lemma above, unless the line points at it.
  counts.grammarReplaced += sqlite.run(
    `DELETE FROM forms WHERE (form, entry_id) IN (
       SELECT f.form, e.id FROM entries g
       CROSS JOIN forms gf ON gf.entry_id = g.id
       CROSS JOIN forms f ON f.form = gf.form
       CROSS JOIN entries e ON e.id = f.entry_id
       WHERE g.source_pos = '${GRAMMAR_SOURCE_POS}' AND g.pos <> 'X'
         AND e.source_pos <> '${GRAMMAR_SOURCE_POS}' AND e.lemma = g.lemma
         AND (e.pos = g.pos OR e.source_pos = 'contraction'
           OR e.pos IN (${[...GRAMMAR_POS].map((p) => `'${p}'`).join(", ")}))
         AND NOT EXISTS (
           SELECT 1 FROM forms own JOIN forms word ON word.form = own.form
           WHERE own.entry_id = e.id AND own.source = ${FormSource.Lemma}
             AND word.entry_id = g.id AND word.source = ${FormSource.Lemma}
         )
     )`,
  ).changes;
  sqlite.run(`CREATE TEMP TABLE listed AS
    SELECT DISTINCT f.form AS form FROM forms f JOIN entries e ON e.id = f.entry_id
    WHERE f.source = ${FormSource.Lemma} AND e.source_pos = '${GRAMMAR_SOURCE_POS}'
      AND e.pos <> 'X'`);
  counts.grammarReplaced += sqlite.run(
    `DELETE FROM forms WHERE (form, entry_id) IN (
       SELECT f.form, e.id FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source = ${FormSource.FormOf}
         AND f.form IN (SELECT form FROM listed)
         AND (${plainLemma} = e.lemma OR ${plainLemma} <> f.form)
         AND (
           (e.source_pos = '${GRAMMAR_SOURCE_POS}'
             AND e.pos IN (${[...GRAMMAR_POS].map((p) => `'${p}'`).join(", ")}))
           OR EXISTS (
             SELECT 1 FROM listed other
             JOIN forms lf ON lf.form = other.form AND lf.entry_id = e.id
             WHERE lf.source = ${FormSource.Lemma} AND other.form <> f.form
               AND NOT EXISTS (
                 SELECT 1 FROM form_of_pending p
                 WHERE p.form = f.form AND p.lemma = other.form AND p.source_pos = e.source_pos
               )
           )
         )
     )`,
  ).changes;
  sqlite.run("DROP TABLE listed");
};

/**
 * A `+` line's senses (`spēle NOUN+` "game") go on Wiktionary's entry of the
 * same word and part of speech, the first it has (one stressed alike before
 * another), before the entry's own; so
 * do the line's other spellings. A line without such an entry stays one.
 * `lines` are the entries of the `+` lines.
 */
export const addGrammarSenses = (
  { sqlite, counts }: WriterContext,
  lines: ReadonlyArray<number>,
) => {
  const target = sqlite.query<{ id: number }, [number]>(
    `SELECT e.id FROM entries g
     JOIN forms gf ON gf.entry_id = g.id AND gf.source = ${FormSource.Lemma}
     JOIN forms f ON f.form = gf.form AND f.source = ${FormSource.Lemma}
     JOIN entries e ON e.id = f.entry_id
     WHERE g.id = ? AND e.pos = g.pos
       AND ${unstressed("e.lemma")} = ${unstressed("g.lemma")}
       AND e.source_pos NOT IN ('${GRAMMAR_SOURCE_POS}', '${NUMERAL_SOURCE_POS}')
     ORDER BY e.lemma <> g.lemma, e.id LIMIT 1`,
  );
  // By way of negative numbers, so no two senses have one number on the way.
  const makeRoom = sqlite.prepare(
    `UPDATE senses SET idx = -1 - idx - (SELECT count(*) FROM senses WHERE entry_id = ?1)
     WHERE entry_id = ?2`,
  );
  const renumber = sqlite.prepare(
    "UPDATE senses SET idx = -1 - idx WHERE entry_id = ? AND idx < 0",
  );
  const moveSenses = sqlite.prepare(
    "UPDATE senses SET entry_id = ?2 WHERE entry_id = ?1",
  );
  const moveForms = sqlite.prepare(
    `INSERT OR IGNORE INTO forms (form, entry_id, source)
     SELECT form, ?2, source FROM forms WHERE entry_id = ?1`,
  );
  const dropForms = sqlite.prepare("DELETE FROM forms WHERE entry_id = ?");
  const dropEntry = sqlite.prepare("DELETE FROM entries WHERE id = ?");
  for (const line of lines) {
    const entry = target.get(line)?.id;
    if (entry === undefined) {
      counts.grammarUnmatched++;
      continue;
    }
    makeRoom.run(line, entry);
    renumber.run(entry);
    moveSenses.run(line, entry);
    moveForms.run(line, entry);
    dropForms.run(line);
    dropEntry.run(line);
    counts.entries--;
    counts.grammarEntries--;
  }
};

/** Entries no form reaches any more (Wiktionary's replaced grammar words). */
export const dropUnreachedEntries = ({ sqlite, counts }: WriterContext) => {
  const unreached = `NOT IN (SELECT entry_id FROM forms)`;
  counts.senses -= sqlite.run(
    `DELETE FROM senses WHERE entry_id ${unreached}`,
  ).changes;
  counts.pronunciations -= sqlite.run(
    `DELETE FROM pronunciations WHERE entry_id ${unreached}`,
  ).changes;
  counts.entries -= sqlite.run(
    `DELETE FROM entries WHERE id ${unreached}`,
  ).changes;
};

/**
 * A grammar-file line sounds like Wiktionary's word of its part of speech:
 * it takes the pronunciations (IPA, recordings, a reading or romanization) of
 * the entries it shares its word and part of speech with (`저` PRON: `jeo`),
 * then of the form-of lines of that word (`va`, "inflection of aller": /va/),
 * which have no entry to keep them. An `AUX` line also takes a verb's (`est`
 * "is": /ɛ/, the verb form, not `est` "east", the noun: /ɛst/). A word whose
 * part of speech Wiktionary doesn't give it is left without: another entry
 * spelled alike may sound otherwise. Of these it takes one's IPA, as an entry
 * has: the first written as the line is (`أَنْتِ`, not `أَنْتَ`), else the first.
 * Runs before `replaceGrammarWords` drops
 * the entries the lines replace. Reads `form_of_sounds`.
 */
export const copyGrammarPronunciations = ({
  sqlite,
  counts,
}: WriterContext) => {
  const lines = sqlite
    .query<{ id: number; lemma: string; pos: string }, []>(
      `SELECT id, lemma, pos FROM entries
       WHERE source_pos = '${GRAMMAR_SOURCE_POS}'
         AND id NOT IN (SELECT entry_id FROM pronunciations)
       ORDER BY id`,
    )
    .all();
  type Sound = {
    readonly source: number;
    readonly lemma: string;
    readonly kind: string;
    readonly value: string;
  };
  const own = sqlite.query<Sound, [string, string]>(
    `SELECT e.id AS source, e.lemma, p.kind, p.value FROM forms f
     JOIN entries e ON e.id = f.entry_id
     JOIN pronunciations p ON p.entry_id = e.id
     WHERE f.form = ?1 AND f.source = ${FormSource.Lemma}
       AND e.source_pos NOT IN ('${GRAMMAR_SOURCE_POS}', '${NUMERAL_SOURCE_POS}')
       AND e.pos IN (SELECT value FROM json_each(?2))
     ORDER BY e.id, p.idx`,
  );
  const formOf = sqlite.query<Sound, [string, string]>(
    `SELECT -line AS source, lemma, kind, value FROM form_of_sounds
     WHERE form = ?1 AND pos IN (SELECT value FROM json_each(?2))
     ORDER BY rowid`,
  );
  const insert = sqlite.prepare(
    "INSERT INTO pronunciations (entry_id, idx, kind, value) VALUES (?, ?, ?, ?)",
  );
  for (const line of lines) {
    const key = lookupKey(line.lemma);
    const pos = JSON.stringify(
      line.pos === "AUX" ? ["AUX", "VERB"] : [line.pos],
    );
    const seen = new Set<string>();
    const sounds = [...own.all(key, pos), ...formOf.all(key, pos)];
    const ipa = sounds.filter(({ kind }) => kind === "ipa");
    const said = ipa.find(({ lemma }) => lemma === line.lemma) ?? ipa[0];
    for (const pron of sounds) {
      if (pron.kind === "ipa" && pron.source !== said!.source) continue;
      const k = `${pron.kind}\u0000${pron.value}`;
      // One reading: the first, as an entry has.
      if (
        seen.has(k) ||
        (pron.kind === "reading" &&
          [...seen].some((s) => s.startsWith("reading\u0000")))
      ) {
        continue;
      }
      insert.run(line.id, seen.size, pron.kind, pron.value);
      seen.add(k);
      counts.pronunciations++;
    }
  }
};

/**
 * A grammar-file line is shown as its word: it takes the principal parts
 * (`import.principalParts`) the entries it shares its word and part of
 * speech with have, when they have one set (`piekrist (piekrīt, piekrita)`;
 * not `tikt`, whose two words have `tiek, tika` and `tīk, tika`), so a
 * lookup shows it with the word's entry, not beside it. Runs before
 * `replaceGrammarWords` drops the entries the lines replace.
 */
export const copyGrammarPrincipalParts = ({ sqlite }: WriterContext) => {
  const lines = sqlite
    .query<{ id: number; lemma: string; pos: string }, []>(
      `SELECT id, lemma, pos FROM entries
       WHERE source_pos = '${GRAMMAR_SOURCE_POS}' AND principal_parts IS NULL
       ORDER BY id`,
    )
    .all();
  const own = sqlite.query<{ parts: string; lemma: string }, [string, string]>(
    `SELECT DISTINCT e.principal_parts AS parts, e.lemma FROM forms f
     JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?1 AND f.source = ${FormSource.Lemma}
       AND e.source_pos NOT IN ('${GRAMMAR_SOURCE_POS}', '${NUMERAL_SOURCE_POS}')
       AND e.pos = ?2 AND e.principal_parts IS NOT NULL`,
  );
  const update = sqlite.prepare(
    "UPDATE entries SET principal_parts = ? WHERE id = ?",
  );
  for (const line of lines) {
    // Not a word stressed elsewhere (`поноси́ть`, not `поно́сить`), and the one
    // stressed as the line is, where there is one.
    const isUnstressed = (lemma: string) => withoutStress(lemma) === lemma;
    const all = own
      .all(lookupKey(line.lemma), line.pos)
      .filter(
        ({ lemma }) =>
          lemma === line.lemma ||
          isUnstressed(lemma) ||
          isUnstressed(line.lemma),
      );
    const same = all.filter(({ lemma }) => lemma === line.lemma);
    const parts = new Set(
      (same.length > 0 ? same : all).map(({ parts }) => parts),
    );
    if (parts.size === 1) update.run([...parts][0]!, line.id);
  }
};

/**
 * An entry without a table takes the principal parts of the word's other
 * entries with its grammar, when those have one set, so a lookup shows it
 * with them, not beside them: Polish `stać` "can afford" with `stać (stanę,
 * staniesz)`. A verb and its reflexives share them as they share forms, for
 * the table may stand on the reflexive's line only (`znaleźć się`). A verb
 * stressed elsewhere is another one (`поно́сить`, `поноси́ть`).
 */
export const copyEntryPrincipalParts = (
  { sqlite }: WriterContext,
  /** Each reflexive entry's verb, by `lookupKey`. */
  reflexiveVerbs: ReadonlyMap<number, string>,
) => {
  const rows = sqlite
    .query<
      {
        id: number;
        lemma: string;
        pos: string;
        features: string | null;
        parts: string | null;
      },
      []
    >(
      `SELECT id, lemma, pos, features, principal_parts AS parts FROM entries
       WHERE source_pos <> '${GRAMMAR_SOURCE_POS}' ORDER BY id`,
    )
    .all();
  const update = sqlite.prepare(
    "UPDATE entries SET principal_parts = ? WHERE id = ?",
  );
  const verbOf = (row: (typeof rows)[number]) =>
    reflexiveVerbs.get(row.id) ?? row.lemma;
  for (const wordOf of [(row: (typeof rows)[number]) => row.lemma, verbOf]) {
    const keyOf = (row: (typeof rows)[number]) =>
      `${wordOf(row)}\u0000${row.pos}\u0000${row.features ?? ""}`;
    const sets = new Map<string, Set<string>>();
    for (const row of rows) {
      if (row.parts === null) continue;
      const key = keyOf(row);
      sets.set(key, (sets.get(key) ?? new Set()).add(row.parts));
    }
    for (const row of rows) {
      const own = sets.get(keyOf(row));
      if (row.parts !== null || own?.size !== 1) continue;
      row.parts = [...own][0]!;
      update.run(row.parts, row.id);
    }
  }
};
