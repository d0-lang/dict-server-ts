import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { GRAMMAR_POS } from "../../grammar.ts";
import type { WriterContext } from "./context.ts";
import { MAX_CHAIN_STEPS } from "./context.ts";

/**
 * `e` is a grammar-file line of a content word (`pris VERB`, the past
 * participle's line), not of a grammar word or an ending (`X`).
 */
const contentGrammarLine = `(e.source_pos = '${GRAMMAR_SOURCE_POS}' AND e.pos NOT IN (${[...GRAMMAR_POS, "X"].map((p) => `'${p}'`).join(", ")}))`;

/**
 * `tańsi -> tańszy` and `tańszy -> tani` also give `tańsi -> tani`. A chain
 * stops at a word with an entry. With `verbChainsThroughEntries`, a verb's
 * goes on through a word with no verb entry, by that word's verb links (off
 * elsewhere, as the verb then ranks with the adjective a participle also is:
 * German `naheliegende`, Russian `удаленный`). The verb form `partie` is
 * "feminine singular of parti", whose own entries are an adjective and a
 * noun, and whose verb line says "past participle of partir", so `partie`
 * also reaches `partir`. (`resolveFormOf` still gives it those entries of
 * `parti`, for want of a verb.) Only verbs, whose participles decline: the
 * noun `Spielens` is the genitive of `Spielen` "playing", which is spelled
 * like a dative plural of `Spiel` and has only the verb's entry. A word the
 * grammar file lists is an entry of every part of speech (`нее` is `неё`,
 * not also `она`, `он` and `они`, which `неё` is a form of), unless its line
 * is a content word's: `prise` "feminine of pris" goes on to `prendre`
 * through the line for `pris`, the past participle.
 */
export const followLinkChains = ({
  sqlite,
  verbChainsThroughEntries,
}: WriterContext) => {
  // A chain goes past an out-of-use entry, which answers only what nothing
  // else does.
  const entryOf = (pos: string) =>
    `SELECT 1 FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = p.lemma AND f.source = ${FormSource.Lemma}
       AND e.id NOT IN (SELECT id FROM out_of_use)${pos}`;
  const goesOn = verbChainsThroughEntries
    ? `NOT EXISTS (${entryOf(` AND (e.source_pos = p.source_pos OR (e.source_pos = '${GRAMMAR_SOURCE_POS}' AND NOT ${contentGrammarLine}))`)})
         AND (
           (p.source_pos = 'verb' AND q.source_pos = 'verb')
           OR NOT EXISTS (${entryOf("")})
         )`
    : `NOT EXISTS (${entryOf("")})`;
  for (let step = 1; step < MAX_CHAIN_STEPS; step++) {
    const added = sqlite.run(
      `INSERT OR IGNORE INTO form_of_pending (form, lemma, written, source_pos, pointer, marked)
       SELECT p.form, q.lemma, q.written, p.source_pos, max(p.pointer, q.pointer), max(p.marked, q.marked)
       FROM form_of_pending p
       JOIN form_of_pending q ON q.form = p.lemma
       WHERE q.lemma <> p.form AND ${goesOn}`,
    ).changes;
    if (added === 0) break;
  }
};

/** Words with a link, directly or through a chain, to no entry in this file. */
export const countUnresolvedLinks = ({ sqlite }: WriterContext): number =>
  sqlite
    .query<{ n: number }, []>(
      `SELECT count(DISTINCT p.form) AS n FROM form_of_pending p
       WHERE NOT EXISTS (
         SELECT 1 FROM form_of_pending p2
         JOIN forms f ON f.form = p2.lemma AND f.source = ${FormSource.Lemma}
         WHERE p2.form = p.form
       )`,
    )
    .get()?.n ?? 0;

/**
 * Turn staged links into `forms` rows; returns how many were added. A link
 * resolves to the entries whose lemma matches and whose source pos is the
 * link's pos; if the lemma has no entry with that pos, to all its entries
 * spelled as the link writes it, or to all of them when none is: Italian
 * `al`, "contraction of a + il", reaches the preposition `a`, not also the
 * noun `A` "abbreviation of alfiere". An entry of the link's pos that is out
 * of use still counts, unless the form reaches no word in use otherwise:
 * `merita` "feminine of merito", the adjective, is `meritare`'s and not
 * also the noun `merito`'s, but `dwiema` "instrumental of dwa", the obsolete
 * noun, is the numeral `dwa`.
 * Rows already present (the usual case: the form is in the lemma's table)
 * are ignored by the primary key, so `changes` is exactly the number of rows
 * the fallback added. Pointer links only take the same pos, and skip a form
 * that already reaches the lemma, so `prostu` doesn't add `prosty` the noun
 * next to the adjective. Marked links (obsolete or dialect spellings)
 * resolve last, and only for forms that reached no entry any other way.
 * A verb with only reflexive senses has no entry but its reflexive, whose
 * links these are: `souvenait` "of souvenir" is `se souvenir`'s, not the noun
 * `souvenir`'s.
 * What the page says the form is (`past`) goes only to an entry of its part of
 * speech: `чли`, a verb's, is no past of the noun `честь`.
 */
export const resolveFormOf = ({
  sqlite,
  insertForm,
  hasEntry,
  reflexiveVerbs,
  verbalNouns,
}: WriterContext): number => {
  sqlite.run(
    `CREATE TEMP TABLE only_reflexive AS
     SELECT e.id AS entry_id, r.value ->> 1 AS verb, e.source_pos
     FROM json_each(?) r JOIN entries e ON e.id = r.value ->> 0
     WHERE NOT EXISTS (
       SELECT 1 FROM forms f JOIN entries e2 ON e2.id = f.entry_id
       WHERE f.form = r.value ->> 1 AND f.source = ${FormSource.Lemma}
         AND e2.source_pos = e.source_pos
     )`,
    [JSON.stringify([...reflexiveVerbs])],
  );
  sqlite.transaction(() => {
    for (const { form, entryId } of verbalNouns) {
      if (!hasEntry(form)) insertForm.run(form, entryId, FormSource.FormOf);
    }
  })();
  // `lemma_rows` leaves out an out-of-use entry another is spelled like;
  // every lemma row counts it.
  const resolveLinks = (where: string, posRows = "lemma_rows f2") =>
    sqlite.run(
      `INSERT OR IGNORE INTO forms (form, entry_id, source, grammar)
       SELECT p.form, f.entry_id, ${FormSource.FormOf},
         CASE WHEN e.source_pos = p.source_pos THEN p.grammar END
       FROM form_of_pending p
       JOIN lemma_rows f ON f.form = p.lemma
       JOIN entries e ON e.id = f.entry_id
       WHERE ${where} AND ((p.pointer = 0 AND (
           e.source_pos = p.source_pos
           OR (NOT EXISTS (
             SELECT 1 FROM ${posRows} JOIN entries e2 ON e2.id = f2.entry_id
             WHERE f2.form = p.lemma
               AND e2.source_pos = p.source_pos
           ) AND NOT EXISTS (
             SELECT 1 FROM only_reflexive r
             WHERE r.verb = p.lemma AND r.source_pos = p.source_pos
           ) AND (
             p.written IS NULL OR e.lemma = p.written OR NOT EXISTS (
               SELECT 1 FROM lemma_rows f3 JOIN entries e3 ON e3.id = f3.entry_id
               WHERE f3.form = p.lemma AND e3.lemma = p.written
             )
           ))
         ))
         OR (p.pointer = 1 AND e.source_pos = p.source_pos AND NOT EXISTS (
           SELECT 1 FROM forms reached
           JOIN lemma_rows target ON target.entry_id = reached.entry_id
           WHERE reached.form = p.form AND target.form = p.lemma
         )))
       -- a link that says what the form is before one that doesn't
       ORDER BY e.source_pos = p.source_pos AND p.grammar IS NOT NULL DESC`,
    ).changes;
  const allLemmaRows = `(SELECT form, entry_id FROM forms WHERE source = ${FormSource.Lemma}) f2`;
  let added = resolveLinks("p.marked = 0", allLemmaRows);
  added += sqlite.run(
    `INSERT OR IGNORE INTO forms (form, entry_id, source, grammar)
     SELECT p.form, r.entry_id, ${FormSource.FormOf}, p.grammar
     FROM form_of_pending p
     JOIN only_reflexive r ON r.verb = p.lemma AND r.source_pos = p.source_pos
     WHERE p.marked = 0 AND p.pointer = 0`,
  ).changes;
  // A link whose part of speech has only an out-of-use entry goes to
  // another only for a form that reaches no word in use.
  sqlite.run(`CREATE TEMP TABLE unreached AS
    SELECT DISTINCT form FROM form_of_pending p
    WHERE p.marked = 0 AND NOT EXISTS (
      SELECT 1 FROM forms f
      WHERE f.form = p.form AND f.entry_id NOT IN (SELECT id FROM out_of_use)
    )`);
  added += resolveLinks(
    "p.marked = 0 AND p.form IN (SELECT form FROM unreached)",
  );
  sqlite.run("DROP TABLE unreached");
  // Decided before any marked row is added, so a word with two marked
  // spellings gets both targets.
  sqlite.run(`CREATE TEMP TABLE unreached AS
    SELECT DISTINCT form FROM form_of_pending p
    WHERE p.marked = 1 AND NOT EXISTS (
      SELECT 1 FROM forms f
      WHERE f.form = p.form AND f.entry_id NOT IN (SELECT id FROM out_of_use)
    )`);
  added += resolveLinks(
    "p.marked = 1 AND p.form IN (SELECT form FROM unreached)",
  );
  sqlite.run("DROP TABLE unreached");
  sqlite.run("DROP TABLE only_reflexive");
  return added;
};

/**
 * Links to a word that is only a soft redirect (Japanese `上げる`, whose
 * page sends the reader to `あげる`): its spelling is no lemma when the links
 * resolve, so a form of it (`上げ`, "stem form of 上げる") would reach
 * nothing. Once the redirects are rows (`addRedirects`), a form a pointer
 * gloss names takes the entries of the link's part of speech that the target
 * redirects to, or the target's own, split from a kana page by its notes
 * (`取る` of `とる`). Only a form that reaches neither the target nor an
 * entry of that part of speech, as `resolveFormOf` leaves `prostu` on
 * `prosty` the adjective, not the noun; its other entries stay (a noun `上げ`
 * beside the verb's form). Only pointers: a word another link leaves
 * unreached may still get an entry of its own from a supplement (`蟻んこ`
 * from JMdict, not `蟻`). Returns how many rows were added.
 */
export const resolveRedirectedLinks = ({ sqlite }: WriterContext): number =>
  sqlite.run(
    `INSERT OR IGNORE INTO forms (form, entry_id, source)
     SELECT p.form, f.entry_id, ${FormSource.FormOf}
     FROM form_of_pending p
     JOIN forms f ON f.form = p.lemma
     JOIN entries e ON e.id = f.entry_id AND e.source_pos = p.source_pos
       AND (f.source = ${FormSource.Redirect} OR e.lemma = p.lemma)
     WHERE p.pointer = 1
       AND NOT EXISTS (
         SELECT 1 FROM forms r JOIN entries re ON re.id = r.entry_id
         WHERE r.form = p.form
           AND (re.source_pos = p.source_pos OR re.lemma = p.lemma)
       )`,
  ).changes;
