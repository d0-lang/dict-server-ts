import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { CaseClass, FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { byWordFrequency } from "./byFrequency.ts";
import { notAnAcronym } from "./forms.ts";

/** A form's entry, with what `rankedRows` ranked it by. */
export type RankedRow = {
  readonly id: number;
  readonly lemma: string;
  readonly pos: string;
  readonly frequency: number | null;
  readonly formCount: number | null;
  readonly caseClass: CaseClass;
  /**
   * The word a verb was split from, by `lookupKey`: the Wiktionary page it
   * was built from, when that is another word's (`creerse` from `creer`).
   * Null otherwise.
   */
  readonly splitFrom: string | null;
  /** Whether it is a line of the grammar file (1) or not (0). */
  readonly line: number;
  /** Steps 1 to 5, joined: rows with the same tier tie. */
  readonly tier: string;
  /** `forms.grammar`: what the form is in the entry's grammar. */
  readonly grammar: string | null;
  /** 1 for a line of the grammar file, else 0. */
  readonly grammarLine: number;
};

/**
 * The entries of a normalized form, best first. One query, using what the
 * import stored. A lowercase word is no acronym, so all-caps lemmas are left
 * out when it has another entry (`notAnAcronym`: `ne` without `NE`).
 *
 * 1. Case: `rank` is 0 for a lemma whose `case_class` suits the word as written,
 *    1 for one that suits it less, 2 for an acronym the word doesn't spell in
 *    capitals. A lowercase word rarely is a noun in German or a name anywhere,
 *    so `oder` gets "or" before the river `Oder`. A capitalised word may only
 *    start a sentence (`Als`, `Ich`), so it pushes back acronyms alone (`Am`
 *    gets `an` before `AM`). An all-caps word puts acronyms first. In a
 *    language that capitalises nouns, a capitalised word the context shows
 *    inside a sentence (`capitalInside`) is capitalised for its own sake, so
 *    `Tagen` gets `der Tag` before the verb `tagen`. Before another
 *    capitalised word (`capitalNext`) it may be an adjective of a name
 *    (`der Deutschen Bahn`), so adjectives keep their place. After one of the
 *    language's `nominalizers` (`nominalized`), an infinitive may be the verb
 *    used as a noun (`zum Binden`), so the verb whose lemma it is keeps its
 *    place too.
 * 2. Letters: an entry for the letter itself, or a one-letter noun that only
 *    names it, comes after the word's others, so `в` gives "in" before "the
 *    third letter of the alphabet" and `и` gives "and" before "the name of
 *    the letter И". So does a grammar-file `X` line, which only adds: `な`
 *    gives the particle before "the form of だ before a noun". So does a word
 *    its dictionary gives no part of speech or calls foreign (Tēzaurs' terms,
 *    regional words, place names and Latin): `tika` gives `tikt` before the yoga mark
 *    `tika`, and `ko` the pronoun `kas` before Tēzaurs' pointer to it.
 * 3. Spelling: the entry whose own lemma is this form (`forms.source` =
 *    lemma) before the entries it is a form of, so the noun `Frage` comes
 *    before the verb `fragen`. For one word, an entry of several words it is a
 *    form of comes after one of a single word (`bawię` gives `bawić` before
 *    `bawić się`); context puts the second first when the sentence has `się`.
 *    A degree entry an irregular comparative or superlative also reaches
 *    comes after its base (`größte` gives `groß`, then `größten`). A form
 *    reached only with an optional letter written plainly comes last (`все`
 *    gives `весь` before `всё`).
 * 4. Participles: a participle entry (a verb whose senses name it a
 *    "participle of" its verb) comes after an adjective entry of this form
 *    with the same lemma, so `поширені` gives `поширений` "widespread" before
 *    "participle of поширити: to widen". A verb that is no participle keeps
 *    its place: German `erhalten` "to receive" before the adjective, and
 *    Russian `звучать`, which the dump also lists as an adjective. An entry
 *    with the `Participle` feature comes after the form's other words:
 *    Latvian `gribētos` gives `gribēties` "would like" before `gribēts`.
 * 5. The grammar file's lines, then the rest.
 * 6. Import order (`entries.id`): the grammar file's, then the dump's order.
 *    With word counts, `byWordFrequency` first puts the words a form
 *    belongs to in the order of how common they are.
 */
export const rankedRows = (
  db: DictionaryDb,
  key: string,
  wordClass: CaseClass,
  abbreviations: boolean,
  capitalInside: boolean,
  capitalNext: boolean,
  nominalized: boolean,
): ReadonlyArray<RankedRow> =>
  db.$client
    .query<RankedRow, [string, number, number, number, number, number]>(
      `SELECT id, lemma, pos, frequency, formCount, caseClass, grammar, grammarLine,
         CASE WHEN pos = 'VERB' AND json_array_length(pages) = 1
           AND pages ->> 0 <> lemma THEN pages ->> 0 END AS splitFrom,
         1 - t10 AS line,
         caseRank || ',' || t1 || t2 || t3 || t4 || t5 || t6 || t7 || t8 || t9 || t10 AS tier
       FROM (SELECT f.entry_id AS id, e.lemma, f.grammar AS grammar,
         e.source_pos = '${GRAMMAR_SOURCE_POS}' AS grammarLine,
         e.pos, e.pages,
         e.frequency, e.form_count AS formCount,
         e.case_class AS caseClass,
         CASE
           WHEN ?2 = ${CaseClass.AllCaps} THEN e.case_class <> ${CaseClass.AllCaps}
           WHEN e.case_class = ${CaseClass.AllCaps} THEN 2
           WHEN ?2 = ${CaseClass.Lower} THEN e.case_class <> ${CaseClass.Lower}
           WHEN ?4 = 1 THEN e.case_class <> ${CaseClass.Capitalised}
             AND NOT (?5 = 1 AND e.pos = 'ADJ')
             AND NOT (?6 = 1 AND e.pos = 'VERB' AND f.source = ${FormSource.Lemma})
           ELSE 0
         END AS caseRank,
         -- a letter, or a word its dictionary gives no part of speech or
         -- calls foreign (Tēzaurs' terms, regional words and place names)
         e.source_pos IN ('character', 'letter-name', 'syllable', 'unknown', 'residual', 'untyped-name') AS t1,
         -- a grammar-file ending that only adds (な after a な-adjective)
         e.source_pos = '${GRAMMAR_SOURCE_POS}' AND e.pos = 'X' AS t2,
         -- a redirect spells the word itself, in kana, so it ranks with the lemma
         f.source NOT IN (${FormSource.Lemma}, ${FormSource.Redirect}) AS t3,
         -- of those, a word spelled so (採る, from とる's notes) before
         -- the words it is a form of
         f.source IN (${FormSource.Lemma}, ${FormSource.Redirect}) OR e.lemma <> f.form AS t4,
         instr(?1, ' ') = 0 AND instr(e.lemma, ' ') > 0 AS t5,
         f.source = ${FormSource.Degree} AS t6,
         f.source = ${FormSource.LetterVariant} AS t7,
         e.pos = 'VERB'
           AND EXISTS (
             SELECT 1 FROM senses ps
             WHERE ps.entry_id = e.id AND ps.glosses LIKE '%participle of %'
           )
           AND EXISTS (
             SELECT 1 FROM forms af JOIN entries ae ON ae.id = af.entry_id
             WHERE af.form = ?1 AND ae.pos = 'ADJ' AND ae.lemma = e.lemma
           ) AS t8,
         -- a participle after the other words the form belongs to
         COALESCE(e.features, '') LIKE '%Participle=%' AS t9,
         -- the grammar file's lines before the dump's entries
         e.source_pos <> '${GRAMMAR_SOURCE_POS}' AS t10
       FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND (?3 = 1 OR f.source <> ${FormSource.Abbreviation})
         AND f.source <> ${FormSource.Spelled}
         AND ${notAnAcronym("?1", "?2", `(?3 = 1 OR o.source <> ${FormSource.Abbreviation}) AND o.source <> ${FormSource.Spelled}`)})
       ORDER BY caseRank, t1, t2, t3, t4, t5, t6, t7, t8, t9, t10, id`,
    )
    .all(
      key,
      wordClass,
      abbreviations ? 1 : 0,
      capitalInside ? 1 : 0,
      capitalNext ? 1 : 0,
      nominalized ? 1 : 0,
    );

/**
 * Entry ids for a normalized form, with what the form is in each one's
 * grammar, best first: `rankedRows`, then, with
 * word counts, by how common the words are.
 */
export const rankedIds = (
  db: DictionaryDb,
  key: string,
  written: string,
  wordClass: CaseClass,
  abbreviations: boolean,
  capitalInside: boolean,
  capitalNext: boolean,
  nominalized: boolean,
): ReadonlyArray<{ readonly id: number; readonly grammar: string | null }> =>
  byWordFrequency(
    db,
    key,
    written,
    rankedRows(
      db,
      key,
      wordClass,
      abbreviations,
      capitalInside,
      capitalNext,
      nominalized,
    ),
  ).map(({ id, grammar }) => ({ id, grammar }));

/** The forms of each open file's `archaic_forms`, read once: a few hundred. */
const archaicFormSets = new WeakMap<DictionaryDb, ReadonlySet<string>>();

const archaicFormsOf = (db: DictionaryDb): ReadonlySet<string> => {
  let forms = archaicFormSets.get(db);
  if (forms === undefined) {
    forms = new Set(
      db.$client
        .query<{ form: string }, []>("SELECT DISTINCT form FROM archaic_forms")
        .all()
        .map((row) => row.form),
    );
    archaicFormSets.set(db, forms);
  }
  return forms;
};

/**
 * The archaic words a form is also a form of (`archaic_forms`), which go
 * after every word in use: `tuszę` gives `tusza` "carcass", then `tuszyć`
 * "to hope".
 */
export const archaicRows = (
  db: DictionaryDb,
  key: string,
): ReadonlyArray<{ readonly id: number; readonly grammar: string | null }> =>
  archaicFormsOf(db).has(key)
    ? db.$client
        .query<{ id: number; grammar: string | null }, [string]>(
          "SELECT entry_id AS id, grammar FROM archaic_forms WHERE form = ? ORDER BY entry_id",
        )
        .all(key)
    : [];
