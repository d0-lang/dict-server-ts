import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import {
  CaseClass,
  FormSource,
  GRAMMAR_SOURCE_POS,
  type UdPos,
} from "@dict/core/schema";

/** Parts of speech that make a word worth anchoring a phrase on. */
const CONTENT_POS: ReadonlySet<UdPos> = new Set([
  "NOUN",
  "PROPN",
  "ADJ",
  "NUM",
  "VERB",
]);

/** What the dictionary knows about a word of the context. */
export type TokenInfo = {
  /** Every word this form belongs to. */
  readonly words: ReadonlyArray<Pick<FormRow, "pos" | "lemma">>;
  /** `lookupKey` of every lemma this form belongs to. */
  readonly lemmas: ReadonlySet<string>;
  /** Of those, the lemmas of nouns, which the form may be (`transport` of `transports`). */
  readonly nounLemmas: ReadonlySet<string>;
  /** Of those, the lemmas of adjectives. */
  readonly adjectiveLemmas: ReadonlySet<string>;
  /** The form's best reading, ranked as lookups rank, is a content word. */
  readonly content: boolean;
  /** The form is itself the lemma of a verb, so it can be a phrase's verb. */
  readonly verbLemma: boolean;
  /**
   * The form is a verb's lemma from Wiktionary, so an infinitive: `ridere`,
   * `levantar`, not `devi` or `está`, which grammar lines give entries of
   * their own (`isInfinitive`).
   */
  readonly infinitive: boolean;
  /** The form can be a conjunction (`что`, `как`, `dass`). */
  readonly conjunction: boolean;
  /** The form's best reading is a conjunction (`że`, not `nim`, "him"). */
  readonly conjunctionFirst: boolean;
  /** The form's best reading is a preposition (`nel`). */
  readonly preposition: boolean;
  /** The form can be a verb (`будет`, `могу`). */
  readonly verb: boolean;
  /** The form's best reading, ranked as lookups rank, is a verb (`faire`, not `dość`, whose rarest reading is one). */
  readonly verbFirst: boolean;
  /** The form's best reading is an adverb (`sempre`). */
  readonly adverbFirst: boolean;
};

export type FormRow = {
  readonly id: number;
  readonly lemma: string;
  readonly pos: UdPos;
  /** `entries.source_pos`: wiktextract's part of speech (`prefix`, `syllable`, ...). */
  readonly sourcePos: string;
  readonly source: number;
  /** `forms.grammar`: what the form is in the entry's grammar (`dat sg`). */
  readonly grammar: string | null;
};

/**
 * SQL that leaves out an acronym (an all-caps lemma, `e`) for a word written
 * in lowercase, when the word has another entry: `ne` is not `NE`
 * (Neuchâtel), nor `ces` `CES`, while `onu` with nothing else still finds
 * `ONU`. Capitalised lemmas stay, since people type names in lowercase.
 * `form` and `wordClass` are the query's parameters, `sources` a condition
 * on the other entry's form row `o`.
 */
export const notAnAcronym = (
  form: string,
  wordClass: string,
  sources: string,
): string =>
  `NOT (${wordClass} = ${CaseClass.Lower} AND e.case_class = ${CaseClass.AllCaps} AND EXISTS (
     SELECT 1 FROM forms o JOIN entries oe ON oe.id = o.entry_id
     WHERE o.form = ${form} AND oe.case_class <> ${CaseClass.AllCaps} AND ${sources}
   ))`;

/**
 * Most forms whose rows are kept per file. Their rows don't change while the
 * file is open, and the commonest words come back in nearly every sentence:
 * a phrase lookup asks for every word of it. Past this many, the kept rows
 * are dropped and gathered again.
 */
const KEPT_FORMS = 50_000;

const keptRows = new WeakMap<
  DictionaryDb,
  Map<string, ReadonlyArray<FormRow>>
>();

/**
 * Entries a normalized form belongs to, without the abbreviation fallback,
 * ranked like `rankedIds` in `entries.ts` for a word written as `wordClass`,
 * and like it without acronyms for a lowercase word (`notAnAcronym`). Kept
 * per file (`KEPT_FORMS`), so callers must not change the rows.
 */
export const formRows = (
  db: DictionaryDb,
  key: string,
  wordClass: CaseClass = CaseClass.Capitalised,
): ReadonlyArray<FormRow> => {
  let kept = keptRows.get(db);
  if (kept === undefined) {
    kept = new Map();
    keptRows.set(db, kept);
  }
  const keptKey = `${wordClass}\u0000${key}`;
  const found = kept.get(keptKey);
  if (found !== undefined) return found;
  if (kept.size >= KEPT_FORMS) kept.clear();
  const rows = queryFormRows(db, key, wordClass);
  kept.set(keptKey, rows);
  return rows;
};

const queryFormRows = (
  db: DictionaryDb,
  key: string,
  wordClass: CaseClass,
): ReadonlyArray<FormRow> =>
  db.$client
    .query<FormRow, [string, number]>(
      `SELECT e.id AS id, e.lemma AS lemma, e.pos AS pos, e.source_pos AS sourcePos, f.source AS source, f.grammar AS grammar FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND f.source <> ${FormSource.Abbreviation}
         AND ${notAnAcronym("?1", "?2", `o.source <> ${FormSource.Abbreviation}`)}
       ORDER BY
         CASE
           WHEN ?2 = ${CaseClass.AllCaps} THEN e.case_class <> ${CaseClass.AllCaps}
           WHEN e.case_class = ${CaseClass.AllCaps} THEN 2
           WHEN ?2 = ${CaseClass.Lower} THEN e.case_class <> ${CaseClass.Lower}
           ELSE 0
         END,
         e.source_pos IN ('character', 'letter-name', 'syllable'),
         -- a grammar-file ending that only adds (な after a な-adjective)
         e.source_pos = '${GRAMMAR_SOURCE_POS}' AND e.pos = 'X',
         -- a redirect spells the word itself, in kana, so it ranks with the lemma
         f.source NOT IN (${FormSource.Lemma}, ${FormSource.Redirect}),
         -- of those, a word spelled so (採る, from とる's notes) before
         -- the words it is a form of
         f.source IN (${FormSource.Lemma}, ${FormSource.Redirect}) OR e.lemma <> f.form,
         f.source = ${FormSource.LetterVariant},
         e.id`,
    )
    .all(key, wordClass);

const isVerbRow = (row: FormRow) => row.pos === "VERB" || row.pos === "AUX";

/**
 * `TokenInfo.infinitive`: a verb's lemma from Wiktionary (`notare`, though
 * also a form of `nuotare`; `levantar`, also `levantarse`'s). A grammar
 * line's verb is a finite form (`devi`, `fa`, `está`), which it gives an
 * entry of its own.
 */
const isInfinitive = (rows: ReadonlyArray<FormRow>, key: string): boolean =>
  rows.some(
    (row) =>
      isVerbRow(row) &&
      lookupKey(row.lemma) === key &&
      row.sourcePos !== GRAMMAR_SOURCE_POS,
  );

const lemmasOf = (
  rows: ReadonlyArray<FormRow>,
  pos: UdPos,
): ReadonlySet<string> =>
  new Set(
    rows.flatMap((row) => (row.pos === pos ? [lookupKey(row.lemma)] : [])),
  );

/**
 * `TokenInfo` per word and capitalisation, cached for one lookup. A verb the
 * dictionary has only with one of `particles` (Polish `bać się`; there is no
 * `bać`) counts as the verb without it, which the sentence's word is a form
 * of (`boję się`).
 */
export const tokenInfos = (
  db: DictionaryDb,
  particles: ReadonlyArray<string> = [],
) => {
  const endings = particles.map((particle) => ` ${lookupKey(particle)}`);
  const bare = (rows: ReadonlyArray<FormRow>): ReadonlyArray<FormRow> =>
    endings.length === 0
      ? rows
      : rows.flatMap((row) => {
          const ending =
            row.pos === "VERB"
              ? endings.find((one) => lookupKey(row.lemma).endsWith(one))
              : undefined;
          return ending === undefined
            ? [row]
            : [row, { ...row, lemma: row.lemma.slice(0, -ending.length) }];
        });
  const cache = new Map<string, TokenInfo>();
  return (
    key: string,
    wordClass: CaseClass = CaseClass.Capitalised,
  ): TokenInfo => {
    const cacheKey = `${wordClass}${key}`;
    let info = cache.get(cacheKey);
    if (info === undefined) {
      const rows = bare(formRows(db, key, wordClass));
      info = {
        words: rows,
        lemmas: new Set(rows.map((row) => lookupKey(row.lemma))),
        nounLemmas: lemmasOf(rows, "NOUN"),
        adjectiveLemmas: lemmasOf(rows, "ADJ"),
        content: rows[0] !== undefined && CONTENT_POS.has(rows[0].pos),
        verbLemma: rows.some(
          (row) =>
            (row.pos === "VERB" || row.pos === "AUX") &&
            lookupKey(row.lemma) === key,
        ),
        infinitive: isInfinitive(rows, key),
        conjunction: rows.some(
          (row) => row.pos === "SCONJ" || row.pos === "CCONJ",
        ),
        conjunctionFirst: rows[0]?.pos === "SCONJ" || rows[0]?.pos === "CCONJ",
        preposition: rows[0]?.pos === "ADP",
        verb: rows.some((row) => row.pos === "VERB" || row.pos === "AUX"),
        verbFirst: rows[0]?.pos === "VERB" || rows[0]?.pos === "AUX",
        adverbFirst: rows[0]?.pos === "ADV",
      };
      cache.set(cacheKey, info);
    }
    return info;
  };
};

/**
 * Entry ids of the grammar file's lines for `form` (`-го`), and no others:
 * the lines for that word itself, or when it has none, the lines it is
 * another spelling or a form of (`とく` finds `ておく`). `て` has a line, so
 * it is not `ている`, which Wiktionary makes it a form of by the stem of `てる`.
 */
export const grammarIds = (
  db: DictionaryDb,
  form: string,
  keep: (id: number) => boolean = () => true,
): ReadonlyArray<number> => {
  const rows = db.$client
    .query<{ id: number; source: number }, [string]>(
      `SELECT e.id AS id, f.source AS source FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND e.source_pos = '${GRAMMAR_SOURCE_POS}' ORDER BY e.id`,
    )
    .all(form)
    .filter((row) => keep(row.id));
  const own = rows.filter((row) => row.source === FormSource.Lemma);
  return (own.length > 0 ? own : rows).map((row) => row.id);
};
