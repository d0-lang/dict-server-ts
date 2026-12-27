import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { caseClass, cleanWord, lookupKey } from "@dict/core/lookupKey";
import {
  CaseClass,
  FormSource,
  GRAMMAR_SOURCE_POS,
  MORE_COMMON_THAN_SPELLED_KEY,
  MOST_COMMON_FIRST_KEY,
  type SenseExample,
  type UdPos,
} from "@dict/core/schema";
import { notAnAcronym } from "./forms.ts";
import { commonsFilePage } from "./sources.ts";
import { marksAllow } from "./vowelMarks.ts";

/**
 * Entry in the shape of the protocol's `/v1/lookup` response. Until
 * `presentResult` turns it into a headword, `lemma` is the stored lemma,
 * `features` its grammar (`Gender=Masc`) and `labels` what the lookup adds
 * (`て form`); after, `lemma` is the headword and `labels` its grammar and
 * those, and `features` is gone.
 */
export type LookupEntry = {
  readonly lemma: string;
  readonly pos: UdPos;
  readonly features?: string;
  /**
   * Until `presentResult`: the forms learned with the lemma
   * (`entries.principal_parts`), which the headword shows after it.
   */
  readonly principalParts?: ReadonlyArray<string>;
  /**
   * Until `presentResult`: set on an entry for what a character means, as a
   * character or in compounds (wiktextract's `character` and `affix`: `的`
   * "target; bright" in `目的`). It merges only with such entries, never
   * with the word spelled and read alike (`的` "-ic").
   */
  readonly characterMeaning?: true;
  readonly labels?: ReadonlyArray<string>;
  /**
   * Until `presentResult`: what the clicked form is in the entry's grammar
   * (`forms.grammar`: `gen sg, acc sg`), which it shows as labels.
   */
  readonly formGrammar?: string;
  /** For an entry the context adds: the parts of `context` it covers. */
  readonly match?: ReadonlyArray<string>;
  readonly pron?: {
    readonly ipa?: ReadonlyArray<string>;
    readonly audio?: ReadonlyArray<Audio>;
    readonly reading?: string;
  };
  readonly senses: ReadonlyArray<{
    readonly glosses: ReadonlyArray<string>;
    readonly see?: ReadonlyArray<string>;
    readonly examples?: ReadonlyArray<SenseExample>;
  }>;
  /**
   * Until `presentResult`: the titles of the Wiktionary pages the entry is
   * built from (`entries.pages`). After, `sources` links them.
   */
  readonly pages?: ReadonlyArray<string>;
  /** Links to the pages the entry is built from. */
  readonly sources?: ReadonlyArray<string>;
};

/** A recording: the file, and the page that credits it. */
export type Audio = {
  readonly url: string;
  readonly source?: string;
};

export type LookupSense = LookupEntry["senses"][number];

/** "synonym of x" with nothing else to read: no meaning in brackets, no parent. */
const isBareSynonym = (sense: LookupSense): boolean =>
  sense.see !== undefined &&
  sense.glosses.length === 1 &&
  /^synonym of [^(“]*$/i.test(sense.glosses[0]!);

/**
 * Wiktionary's pointer from an idiom to its literal reading ("Used other than
 * figuratively or idiomatically: see w, ten."). The words' own entries say
 * more, and context lookups show them right after the phrase.
 */
const isLiteralPointer = (sense: LookupSense): boolean =>
  sense.glosses.length === 1 &&
  sense.glosses[0]!.startsWith("Used other than figuratively or idiomatically");

/**
 * `result` without literal pointers in entries that have other senses: an
 * analyzer's answer shows the words in its segments, and an entry with
 * nothing else stays, so no entry or segment index moves.
 */
export const dropLiteralSenses = (result: LookupResult): LookupResult => ({
  ...result,
  entries: result.entries.map((entry) => {
    const senses = entry.senses.filter((sense) => !isLiteralPointer(sense));
    return senses.length > 0 && senses.length < entry.senses.length
      ? { ...entry, senses }
      : entry;
  }),
});

/** `entries` without literal pointers, and without entries left with no senses. */
export const dropLiteralPointers = (
  results: ReadonlyArray<LookupEntry>,
): ReadonlyArray<LookupEntry> =>
  results.flatMap((entry) => {
    const senses = entry.senses.filter((sense) => !isLiteralPointer(sense));
    return senses.length > 0 ? [{ ...entry, senses }] : [];
  });

/**
 * Drop literal pointers, bare synonyms of a word the result already shows, and
 * entries left with no senses (`razu` -> "synonym of raz" next to `raz`). Keeps
 * everything if that would empty the result, as when two words only point at
 * each other.
 */
const dropRedundantSynonyms = (
  results: ReadonlyArray<LookupEntry>,
): ReadonlyArray<LookupEntry> => {
  const shown = new Set(results.map((entry) => lookupKey(entry.lemma)));
  const kept = results.flatMap((entry) => {
    const senses = entry.senses.filter(
      (sense) =>
        !isLiteralPointer(sense) &&
        (!isBareSynonym(sense) ||
          !sense.see!.every((word) => shown.has(lookupKey(word)))),
    );
    if (senses.length === entry.senses.length) return [entry];
    return senses.length > 0 ? [sameEntry(entry, { ...entry, senses })] : [];
  });
  return kept.length > 0 ? kept : results;
};

/** A form's entry, with what `rankedRows` ranked it by. */
type RankedRow = {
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
const rankedRows = (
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

/** Whether `form` reaches entry `id`: is it one of that entry's forms. */
const isFormOf = (db: DictionaryDb, form: string, id: number): boolean =>
  db.$client
    .query<{ one: number }, [string, number]>(
      "SELECT 1 AS one FROM forms WHERE form = ? AND entry_id = ?",
    )
    .get(form, id) !== null;

/**
 * Whether two of the entries of form `key` are forms of one word: the
 * headword of either is a form of the other (`люди` of `человек`, the noun
 * `следующее` of the adjective `следующий`, which is a participle of
 * `следовать`), other than by being `key` itself (`как` is a form of `ка́ка`
 * only as the word looked up). Their counts can't be told apart, since they
 * share their forms.
 */
const related = (
  db: DictionaryDb,
  key: string,
  a: RankedRow,
  b: RankedRow,
): boolean => {
  // One spelling capitalised two ways (`alpha`, the name `Alpha`) is two
  // words with their own counts, each a form of the other only by spelling.
  if (lookupKey(a.lemma) === lookupKey(b.lemma)) return false;
  const formOf = (x: RankedRow, y: RankedRow) => {
    const headword = lookupKey(x.lemma);
    return headword !== key && isFormOf(db, headword, y.id);
  };
  return formOf(a, b) || formOf(b, a);
};

/**
 * How many times as common a word must be to go before another of a tier,
 * each word's count divided by the square root of its number of forms (a
 * verb has many more forms than a noun, but its common ones are as common).
 * Measured on fr, es and ru swaps (2026-12-02): by whole words, `notions`
 * "notions" went to `noter` (11 times as common) and `actuales` to `actuar`;
 * per form, `soutiens` to `soutien` (14 times) and `m'inquiète` to `inquiet`.
 * By the square root the wrong ones were all under 3 times and the right ones
 * (`лет` as `год`, `cuestiones` as `cuestión`, `versions` as `version`)
 * nearly all over 5.
 */
const CLEARLY_MORE_COMMON = 5;

const spelledFactors = new WeakMap<DictionaryDb, number>();

/**
 * How many times as common a word must be to go before a word spelled as the
 * form is (`rankedRows`' steps 3 and 4), which it otherwise follows: the
 * file's `MORE_COMMON_THAN_SPELLED_KEY` (Latvian: `laika` is `laiks` "time",
 * 3,550, before the dog breed `laika`, 3), else never. Far over
 * `CLEARLY_MORE_COMMON`, since the spelling is the better guess between words
 * about as common (`passe` "pass" before `passer`, which the sentence moves).
 */
const moreCommonThanSpelled = (db: DictionaryDb): number => {
  let factor = spelledFactors.get(db);
  if (factor === undefined) {
    const row = db.$client
      .query<{ value: string }, [string]>(
        "SELECT value FROM meta WHERE key = ?1",
      )
      .get(MORE_COMMON_THAN_SPELLED_KEY);
    // anything but a finite number (a file written by hand) is no setting
    const value = row === null ? Infinity : Number(row.value);
    factor = Number.isFinite(value) ? value : Infinity;
    spelledFactors.set(db, factor);
  }
  return factor;
};

const commonFirstFiles = new WeakMap<DictionaryDb, boolean>();

/** Whether the file orders a form's words by how common they are (`MOST_COMMON_FIRST_KEY`). */
const mostCommonFirst = (db: DictionaryDb): boolean => {
  let set = commonFirstFiles.get(db);
  if (set === undefined) {
    set =
      db.$client
        .query<{ value: string }, [string]>(
          "SELECT value FROM meta WHERE key = ?1",
        )
        .get(MOST_COMMON_FIRST_KEY)?.value === "1";
    commonFirstFiles.set(db, set);
  }
  return set;
};

/** What a name's count is worth beside another word's: the counts are of spellings, which it shares. */
const NAME_SHARE = 0.05;

/** The forms a word is taken to have whose count is only a guess from its headword; a grammar line is weighed as its own form only. */
const GUESSED_FORMS = 12;

/** Whether `key` is the headword, or it with the article written on (`الكتاب`). */
const isHeadword = (key: string, lemma: string): boolean => {
  const headword = lookupKey(lemma);
  return key === headword || key === `ال${headword}`;
};

/** How much likelier a word is met as its headword than as each other form, on average. */
const AS_HEADWORD = 4;

/**
 * What a word counts for when the vowel marks the text writes are another
 * word's (`marksAllow`). Not nothing: a text may have them wrong.
 */
const OTHER_MARKS = 0.001;

/** Fewest forms of a verb with its whole table, not an entry for one form (`تَعَالَ` "come here"). */
const WHOLE_TABLE = 20;

/** Whether the marks of the word as the text `written` it allow `row`'s word. */
const marksAllowRow = (
  written: string,
  row: Pick<RankedRow, "lemma" | "pos" | "grammar">,
): boolean =>
  marksAllow(written, row.lemma, {
    pos: row.pos,
    plural: isPluralLabel(row.grammar),
  });

/**
 * How common one form of a word is, by its count: over the square root of
 * its number of forms, as `CLEARLY_MORE_COMMON` weighs them. Never zero, so
 * the readings of a word nobody counted keep an order. `written` is the form
 * with the marks the text writes.
 */
const commonness = (key: string, written: string, row: RankedRow): number =>
  (((row.frequency ?? 0) + 0.5) /
    Math.sqrt(
      row.line === 1 ? 1 : Math.max(1, row.formCount ?? GUESSED_FORMS),
    )) *
  (isHeadword(key, row.lemma) ? AS_HEADWORD : 1) *
  (row.pos === "PROPN" ? NAME_SHARE : 1) *
  (marksAllowRow(written, row) ? 1 : OTHER_MARKS);

/**
 * `commonness` of each row. A word the text's marks don't allow weighs less
 * than every one they do. Two verbs the form is the headword of are weighed
 * by their counts alone, and trade places by them: how many forms each has
 * listed says more of its page than of the verb (`وَقَعَ` "to happen" has 102,
 * `وَقَّعَ` "to sign" 46, and is the rarer).
 */
const commonnesses = (
  key: string,
  written: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyMap<RankedRow, number> => {
  const weights = new Map(
    rows.map((row) => [row, commonness(key, written, row)]),
  );
  const allowed = rows.filter((row) => marksAllowRow(written, row));
  const least = Math.min(...allowed.map((row) => weights.get(row)!));
  for (const row of rows) {
    if (allowed.includes(row)) continue;
    weights.set(row, Math.min(weights.get(row)!, least / 2));
  }
  const verbs = allowed.filter(
    (row) =>
      row.pos === "VERB" &&
      row.line === 0 &&
      row.frequency !== null &&
      (row.formCount ?? 0) >= WHOLE_TABLE &&
      lookupKey(row.lemma) === key,
  );
  const places = verbs.map((row) => weights.get(row)!).sort((a, b) => b - a);
  verbs
    .sort((a, b) => b.frequency! - a.frequency!)
    .forEach((row, i) => weights.set(row, places[i]!));
  return weights;
};

/** A letter's own entry and the like come last whatever their count (`rankedRows`' step 2). */
const isLetterRow = (row: RankedRow): boolean =>
  row.tier.slice(row.tier.indexOf(",") + 1).startsWith("1");

/** A piece written onto another word (`ـهُمْ` "them"), which the word alone (`هم` "they") is not. */
const isAffixRow = (row: RankedRow): boolean => /^[-ـ]|[-ـ]$/u.test(row.lemma);

/**
 * `rows` for a file with `mostCommonFirst`: a phrase the word is a form of
 * after the words, then letters and affixes.
 */
const byCommonness = (
  key: string,
  written: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  // One letter is only ever written onto a word: its affix is what it is,
  // unless the grammar file has the letter by itself (`م` "AD").
  const last = (row: RankedRow) =>
    key.length === 1 && row.line === 1 && !isAffixRow(row)
      ? -2
      : isAffixRow(row)
        ? key.length === 1
          ? -1
          : 2
        : isLetterRow(row)
          ? 2
          : row.lemma.includes(" ")
            ? 1
            : 0;
  const weights = commonnesses(key, written, rows);
  return rows
    .map((row, i) => ({ row, i }))
    .sort(
      (a, b) =>
        last(a.row) - last(b.row) ||
        weights.get(b.row)! - weights.get(a.row)! ||
        a.i - b.i,
    )
    .map(({ row }) => row);
};

/** The rank's characters of steps 3 and 4, spelling (`rankedRows`' `tier`: `case,t1t2t3t4…`). */
const SPELLING_AT = 3;

const spellingOf = (tier: string): string => {
  const at = tier.indexOf(",") + SPELLING_AT;
  return tier.slice(at, at + 2);
};

/**
 * The tier words are weighed together in: with the spelling steps left out
 * where the file has `moreCommonThanSpelled`, else the whole tier (merging
 * them moves more than the spelling: a verb split from another of the group
 * goes after it, `браться` after `брать`).
 */
const groupOf = (tier: string, acrossSpelling: boolean): string => {
  if (!acrossSpelling) return tier;
  const at = tier.indexOf(",") + SPELLING_AT;
  return tier.slice(0, at) + tier.slice(at + 2);
};

/**
 * A word whose weighed count is under this is barely written at all, so a
 * word it shares forms with may pass it all the same: `jumtu` is `jumts`
 * "roof" (203) before `jumt` "to thatch" (1), though `jumts` is also `jumt`'s
 * participle and `jumt` the noun's vocative. Only a count of the word's own
 * forms says so, and not a name's: `У Миколаєві` stays the city
 * `Миколаїв` (0), not the name `Микола` (34). Half an occurrence per form,
 * since counts of shared forms are estimates: `vācu` "German" stays `vāci`
 * (2 over 5 forms, 0.9), not `vākt` "to collect".
 */
const BARELY_WRITTEN = 0.5;

/**
 * Step 6, with word counts (`entries.frequency`): within a tier, a word the
 * form belongs to goes before the ones the import put first when it is
 * `CLEARLY_MORE_COMMON` and capitalised alike, and before a word spelled as
 * the form (steps 3 and 4) when it is `moreCommonThanSpelled` (the counts are
 * lowercased), so `лет` gives `год` "year" before `лето` "summer", and
 * `подам` `подать` "to give" before `под` "hearth". A word goes past no
 * word it is a form of, or that is a form of it (`related`): `armi` is
 * `arma` "weapon" before `arme` "blazon", though `arma` is also a form of
 * `armare`, which stays after it, unless the word is barely written
 * (`BARELY_WRITTEN`). A word's own entries
 * keep theirs (Wiktionary's, by etymology and part of speech): the counts
 * are of spellings, which they share.
 */
const byWordFrequency = (
  db: DictionaryDb,
  key: string,
  written: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  if (mostCommonFirst(db)) return byCommonness(key, written, rows);
  // A group's rows need not be next to each other once the spelling steps
  // are left out (a grammar line spelled otherwise sorts between them): each
  // group is weighed whole, and its words, each with all its rows, take the
  // places its words had, in their new order.
  const acrossSpelling = moreCommonThanSpelled(db) !== Infinity;
  const groups = new Map<string, Array<RankedRow>>();
  for (const row of rows) {
    const group = groupOf(row.tier, acrossSpelling);
    const list = groups.get(group);
    if (list === undefined) groups.set(group, [row]);
    else list.push(row);
  }
  const place = new Map(rows.map((row, i) => [row, i]));
  const at = new Map<number, ReadonlyArray<RankedRow>>();
  for (const groupRows of groups.values()) {
    const words = weighed(db, key, groupRows);
    const places = words
      .map((word) => Math.min(...word.map((row) => place.get(row)!)))
      .sort((a, b) => a - b);
    words.forEach((word, i) => at.set(places[i]!, word));
  }
  return usualWordFirst(
    db,
    key,
    rows.flatMap((_, i) => at.get(i) ?? []),
  );
};

/** Whether a form's stored label (`forms.grammar`) says it is a plural: `=plural`, or with a case `nom pl`; not `=or plural`, a singular too. */
const isPluralLabel = (grammar: string | null): boolean =>
  grammar !== null && /(?<!=or )\bpl(ural)?\b/.test(grammar);

/** `CLEARLY_MORE_COMMON` for a rare word with forms besides the one looked up (`usualWordFirst`). */
const FAR_MORE_COMMON = 20;

/** Whether entry `id` has a form besides `key` that says what it is (a plural); only those have an index by entry. */
const hasOtherForms = (db: DictionaryDb, key: string, id: number): boolean =>
  db.$client
    .query<{ one: number }, [number, string]>(
      "SELECT 1 AS one FROM forms WHERE entry_id = ? AND grammar IS NOT NULL AND form <> ? LIMIT 1",
    )
    .get(id, key) !== null;

/** An entry's glosses, as stored. */
const glossesOf = (db: DictionaryDb, id: number): string =>
  db.$client
    .query<{ text: string }, [number]>(
      "SELECT group_concat(glosses, ' ') AS text FROM senses WHERE entry_id = ?",
    )
    .get(id)?.text ?? "";

/**
 * A word whose own entry has a rare meaning goes after the common word it is
 * a form of, of the same part of speech: Spanish `partes` is `parte` "part"
 * before "genitalia", `escucho` `escuchar` "to listen" before "I'm all
 * ears". Only an entry with no other form of its own (`formCount` null, so
 * `casarse` and Italian `sete` "thirst" stay), only for a noun's plural or a
 * verb's form, and only when the other word is `CLEARLY_MORE_COMMON`. Its
 * count may be a guess here: a noun whose plural has an entry too has no form
 * to itself (`flor`, `flores`). A noun with a plural of its own (`sole` "sun",
 * beside `sola`) gives way only to a `FAR_MORE_COMMON` one (`vite` "screw" to
 * `vita`). A line of the grammar file stays first: it says more than the word
 * it is a form of (French `pourrait` "could, might" before `pouvoir` "can",
 * `courses` "shopping" before `course` "race"). A word the rare entry itself
 * is a form of comes after the others: Italian `amo`, "Rome form of abbiamo …
 * of avere", is `amare` "to love" first.
 */
const usualWordFirst = (
  db: DictionaryDb,
  key: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  const weight = (row: RankedRow) =>
    (row.frequency ?? 0) / Math.sqrt(row.formCount ?? 1);
  const out = [...rows];
  for (const own of rows) {
    if (
      (own.pos !== "NOUN" && own.pos !== "VERB") ||
      own.grammarLine === 1 ||
      own.formCount !== null ||
      own.frequency === null ||
      lookupKey(own.lemma) !== key
    ) {
      continue;
    }
    const passes = (row: RankedRow, factor: number) =>
      weight(row) >= Math.max(1, factor * own.frequency!);
    let usual = out.filter(
      (row, i) =>
        i > out.indexOf(own) &&
        row.pos === own.pos &&
        row.caseClass === own.caseClass &&
        lookupKey(row.lemma) !== key &&
        (row.pos === "VERB" || isPluralLabel(row.grammar)) &&
        passes(row, CLEARLY_MORE_COMMON),
    );
    if (usual.length > 0 && hasOtherForms(db, key, own.id)) {
      usual = usual.filter((row) => passes(row, FAR_MORE_COMMON));
    }
    if (usual.length === 0) continue;
    if (usual.length > 1) {
      const glosses = lookupKey(glossesOf(db, own.id));
      const named = (row: RankedRow) =>
        glosses.includes(`of ${lookupKey(row.lemma)}`);
      usual.sort((a, b) => Number(named(a)) - Number(named(b)));
    }
    const rest = out.filter((row) => !usual.includes(row));
    rest.splice(rest.indexOf(own), 0, ...usual);
    out.splice(0, out.length, ...rest);
  }
  return out;
};

/** A form's stored label that says it is a participle: `=pass ptcp`. */
const PARTICIPLE_LABEL = /\bptcp\b/;

/** `byWordFrequency` within one group of rows: its words in order, each with its rows. */
const weighed = (
  db: DictionaryDb,
  key: string,
  groupRows: ReadonlyArray<RankedRow>,
): Array<ReadonlyArray<RankedRow>> => {
  const out: Array<ReadonlyArray<RankedRow>> = [];
  const words = new Map<string, Array<RankedRow>>();
  const lemmas = new Set(groupRows.map((row) => lookupKey(row.lemma)));
  // A verb split from another here (`creerse` from `creer`, whose forms it
  // shares) goes after the tier's words, and doesn't count as a word of
  // its own: `cree` is `creer`, then `crear`, then `creerse`.
  const splitRows: Array<RankedRow> = [];
  const tierRows: Array<RankedRow> = [];
  for (const row of groupRows) {
    // A verb's own page has its headword without the stress marks (`чути` of
    // `чу́ти`), which is no other word's: only its participle goes after an
    // adjective of its own (`разрушенный` "ruined").
    if (
      row.splitFrom !== null &&
      lemmas.has(lookupKey(row.splitFrom)) &&
      (lookupKey(row.splitFrom) !== lookupKey(row.lemma) ||
        PARTICIPLE_LABEL.test(row.grammar ?? ""))
    ) {
      splitRows.push(row);
      continue;
    }
    tierRows.push(row);
    // Capitals make another word: the name `Vale` is not `vale`.
    const word = `${row.caseClass} ${lookupKey(row.lemma)}`;
    const list = words.get(word);
    if (list === undefined) words.set(word, [row]);
    else list.push(row);
  }
  const lists = [...words.values()];
  // A word's weighed count; a guess from its headword (no form count) is
  // no reason to rank it up past a word with a count of its own, but, at
  // most the whole headword's, can be passed. Between two guesses the
  // guesses decide: `armi` is `arma` "weapon" before `arme` "blazon",
  // though neither has a form to itself.
  const weight = (list: ReadonlyArray<RankedRow>, guess: boolean) =>
    Math.max(
      0,
      ...list.map((row) =>
        row.frequency === null || (row.formCount === null && !guess)
          ? 0
          : row.frequency / Math.sqrt(row.formCount ?? 1),
      ),
    );
  // Only a word after the first with a count, its own or a guess, can
  // move up (none without word counts); else no `related` queries.
  const counted = (list: ReadonlyArray<RankedRow>) =>
    list.some((row) => row.formCount !== null);
  // A word counted on its own forms that hardly occur, and no name, whose
  // count may be low only because subtitles seldom name it.
  const barelyWritten = (list: ReadonlyArray<RankedRow>) =>
    list.every(
      (row) =>
        row.pos !== "PROPN" && row.frequency !== null && row.formCount !== null,
    ) && weight(list, false) < BARELY_WRITTEN;
  const canMove = lists.slice(1).some((list) => weight(list, true) > 0);
  if (!canMove) {
    out.push(...tierRows.map((row) => [row]));
  } else {
    // Whether two words are forms of one another, by their place in
    // `lists`: asked only of a word that would move, and once.
    const known = new Map<number, boolean>();
    const linked = (i: number, j: number) => {
      const pair = Math.min(i, j) * lists.length + Math.max(i, j);
      let answer = known.get(pair);
      if (answer === undefined) {
        answer = lists[i]!.some((a) =>
          lists[j]!.some((b) => related(db, key, a, b)),
        );
        known.set(pair, answer);
      }
      return answer;
    };
    // Next, the import order's next word, unless another of its case is
    // clearly more common and no form of a word it would pass. A guess
    // counts only to pass guesses: a word with a count of its own stays
    // ahead of every word that has none.
    const left = lists.map((_, i) => i);
    while (left.length > 0) {
      let next = 0;
      for (let i = 1; i < left.length; i++) {
        const word = left[i]!;
        const passed = left.slice(0, i);
        // Past a word spelled as the form, only with a count of its own:
        // `pirms` "before", counted only as a headword, stays after `pirmā`.
        const spelledAlike =
          spellingOf(lists[word]![0]!.tier) ===
          spellingOf(lists[left[next]!]![0]!.tier);
        const factor = spelledAlike
          ? CLEARLY_MORE_COMMON
          : moreCommonThanSpelled(db);
        if (
          lists[word]![0]!.caseClass === lists[left[next]!]![0]!.caseClass &&
          weight(
            lists[word]!,
            spelledAlike && !passed.some((before) => counted(lists[before]!)),
          ) >= Math.max(1, factor * weight(lists[left[next]!]!, true)) &&
          !passed.some(
            (before) => linked(word, before) && !barelyWritten(lists[before]!),
          )
        ) {
          next = i;
        }
      }
      out.push(lists[left.splice(next, 1)[0]!]!);
    }
  }
  out.push(...splitRows.map((row) => [row]));
  return out;
};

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
const archaicRows = (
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

/** An archaic word's entry (`Style=Arch`), which lookups show last. */
export const isArchaic = (entry: LookupEntry): boolean =>
  entry.features?.split("|").includes("Style=Arch") === true;

/**
 * Entry ids for a normalized form, with what the form is in each one's
 * grammar, best first: `rankedRows`, then, with
 * word counts, by how common the words are.
 */
const rankedIds = (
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

/** `entries.source_pos` of entries for what a character means (`LookupEntry.characterMeaning`). */
export const CHARACTER_MEANING: ReadonlySet<string> = new Set([
  "character",
  "affix",
]);

/** Row shapes of `loadEntries`' queries; the JSON columns still as text. */
type HeadRow = {
  readonly id: number;
  readonly lemma: string;
  readonly pos: UdPos;
  readonly features: string | null;
  readonly principalParts: string | null;
  readonly pages: string | null;
  readonly sourcePos: string;
};
type SenseRow = {
  readonly entryId: number;
  readonly glosses: string;
  readonly see: string | null;
  readonly examples: string | null;
  readonly takes: string | null;
};
type PronRow = {
  readonly entryId: number;
  readonly kind: string;
  readonly value: string;
};

/** `rows` by their entry, each entry's in the order given. */
const byEntry = <R extends { readonly entryId: number }>(
  rows: ReadonlyArray<R>,
): ReadonlyMap<number, ReadonlyArray<R>> => {
  const grouped = new Map<number, Array<R>>();
  for (const row of rows) {
    const list = grouped.get(row.entryId);
    if (list === undefined) grouped.set(row.entryId, [row]);
    else list.push(row);
  }
  return grouped;
};

/**
 * Entries by id, in the order given, in the shape of the protocol. The ids go
 * in as one JSON list (`json_each`), so each query is prepared once and kept
 * (`query`), whatever the number of ids.
 */
const entryIds = new WeakMap<LookupEntry, number>();

/**
 * The `entries.id` an entry was read from, while it is the object
 * `loadEntries` or `findEntriesByForm` gave: compound parts read the rows
 * kept for an entry (`old_senses`) by it. Kept off the entry itself, so no
 * response carries it.
 */
export const entryIdOf = (entry: LookupEntry): number | undefined =>
  entryIds.get(entry);

const senseTakes = new WeakMap<LookupSense, ReadonlyArray<string>>();

/**
 * The prepositions after the word that say a sense `loadEntries` gave is
 * meant (`senses.takes`: `za+acc`). Kept off the sense, as `entryIdOf` is.
 */
export const takenBy = (sense: LookupSense): ReadonlyArray<string> =>
  senseTakes.get(sense) ?? [];

/** `copy`, an altered copy of `entry`, read from the same row. */
export const sameEntry = (
  entry: LookupEntry,
  copy: LookupEntry,
): LookupEntry => {
  const id = entryIds.get(entry);
  if (id !== undefined) entryIds.set(copy, id);
  return copy;
};

export const loadEntries = (
  db: DictionaryDb,
  ids: ReadonlyArray<number>,
): ReadonlyArray<LookupEntry> => {
  if (ids.length === 0) return [];
  const list = JSON.stringify(ids);
  const heads = db.$client
    .query<HeadRow, [string]>(
      `SELECT id, lemma, pos, features, principal_parts AS principalParts, pages,
         source_pos AS sourcePos FROM entries
       WHERE id IN (SELECT value FROM json_each(?1))`,
    )
    .all(list);
  const senseRows = byEntry(
    db.$client
      .query<SenseRow, [string]>(
        `SELECT entry_id AS entryId, glosses, see, examples, takes FROM senses
         WHERE entry_id IN (SELECT value FROM json_each(?1)) ORDER BY entry_id, idx`,
      )
      .all(list),
  );
  const pronRows = byEntry(
    db.$client
      .query<PronRow, [string]>(
        `SELECT entry_id AS entryId, kind, value FROM pronunciations
         WHERE entry_id IN (SELECT value FROM json_each(?1)) ORDER BY entry_id, idx`,
      )
      .all(list),
  );

  const byId = new Map(heads.map((head) => [head.id, head]));
  return ids.map((id) => {
    const head = byId.get(id)!;
    const prons = pronRows.get(id) ?? [];
    const ipa = prons.filter((p) => p.kind === "ipa").map((p) => p.value);
    const audio = prons
      .filter((p) => p.kind === "audio")
      .map((p): Audio => {
        const source = commonsFilePage(p.value);
        return source === undefined
          ? { url: p.value }
          : { url: p.value, source };
      });
    const reading = prons.find((p) => p.kind === "reading")?.value;
    const pron = {
      ...(ipa.length > 0 ? { ipa } : {}),
      ...(audio.length > 0 ? { audio } : {}),
      ...(reading !== undefined ? { reading } : {}),
    };
    const pages =
      head.pages === null
        ? []
        : (JSON.parse(head.pages) as ReadonlyArray<string>);
    const entry: LookupEntry = {
      lemma: head.lemma,
      pos: head.pos,
      ...(head.features !== null ? { features: head.features } : {}),
      ...(head.principalParts !== null
        ? {
            principalParts: JSON.parse(
              head.principalParts,
            ) as ReadonlyArray<string>,
          }
        : {}),
      ...(CHARACTER_MEANING.has(head.sourcePos)
        ? { characterMeaning: true as const }
        : {}),
      ...(pages.length > 0 ? { pages } : {}),
      ...(Object.keys(pron).length > 0 ? { pron } : {}),
      senses: (senseRows.get(id) ?? []).map((s) => {
        const examples =
          s.examples === null
            ? []
            : (JSON.parse(s.examples) as ReadonlyArray<SenseExample>);
        const sense: LookupSense = {
          glosses: JSON.parse(s.glosses) as ReadonlyArray<string>,
          ...(s.see !== null
            ? { see: JSON.parse(s.see) as ReadonlyArray<string> }
            : {}),
          ...(examples.length > 0 ? { examples } : {}),
        };
        if (s.takes !== null) {
          senseTakes.set(sense, JSON.parse(s.takes) as ReadonlyArray<string>);
        }
        return sense;
      }),
    };
    entryIds.set(entry, id);
    return entry;
  });
};

/** Entries by id, each with what the form is in its grammar (`formGrammar`). */
const loadWithGrammar = (
  db: DictionaryDb,
  rows: ReadonlyArray<{ readonly id: number; readonly grammar: string | null }>,
): ReadonlyArray<LookupEntry> =>
  loadEntries(
    db,
    rows.map((row) => row.id),
  ).map((entry, i) => {
    const grammar = rows[i]!.grammar;
    if (grammar === null) return entry;
    return sameEntry(entry, { ...entry, formGrammar: grammar });
  });

/**
 * All entries a surface word resolves to (deinflection included), ranked by
 * `rankedIds`. `abbreviations: false` leaves out `bzw` -> `bzw.` rows, for
 * compound parts. `capitalInside`: the context shows the capitalised word
 * inside a sentence, not at its start; `capitalNext`: and the next word is
 * capitalised too; `nominalized`: and the word before is a nominalizer.
 * Each entry carries what the form is in its grammar (`formGrammar`).
 * Archaic words the form is also a form of are `archaicEntries`.
 */
export const findEntriesByForm = (
  db: DictionaryDb,
  word: string,
  {
    abbreviations = true,
    capitalInside = false,
    capitalNext = false,
    nominalized = false,
  }: {
    readonly abbreviations?: boolean;
    readonly capitalInside?: boolean;
    readonly capitalNext?: boolean;
    readonly nominalized?: boolean;
  } = {},
): ReadonlyArray<LookupEntry> =>
  dropRedundantSynonyms(
    loadWithGrammar(
      db,
      rankedIds(
        db,
        lookupKey(word),
        cleanWord(word),
        caseClass(cleanWord(word)),
        abbreviations,
        capitalInside,
        capitalNext,
        nominalized,
      ),
    ),
  );

/**
 * The entries of `word`'s form, each with how common the word is
 * (`commonness`), for a reading of a longer word to be weighed against
 * another (`word/attached.ts`); only entries `keep` holds. `written` is the
 * word with the vowel marks the text writes.
 */
export const weighedEntries = (
  db: DictionaryDb,
  word: string,
  written: string,
  keep: (pos: UdPos, lemma: string) => boolean = () => true,
): ReadonlyArray<{
  readonly entry: LookupEntry;
  readonly weight: number;
  /** A line of the grammar file, for a word the marks allow. */
  readonly line: boolean;
}> => {
  const key = lookupKey(word);
  const ranked = byWordFrequency(
    db,
    key,
    written,
    rankedRows(db, key, caseClass(cleanWord(word)), false, false, false, false),
  );
  const weights = commonnesses(key, written, ranked);
  const rows = ranked.filter(
    (row) =>
      keep(row.pos as UdPos, row.lemma) &&
      !isLetterRow(row) &&
      !isAffixRow(row),
  );
  return loadWithGrammar(db, rows).map((entry, i) => ({
    entry,
    weight: weights.get(rows[i]!)!,
    line: rows[i]!.line === 1 && marksAllowRow(written, rows[i]!),
  }));
};

/**
 * The archaic words `word` is also a form of (`archaic_forms`), which go
 * after the words in use (`findEntriesByForm`) and don't make a living
 * synonym of theirs redundant. Only for the clicked word itself, never a
 * part of a compound or of a phrase, which the sentence features read.
 */
export const archaicEntries = (
  db: DictionaryDb,
  word: string,
): ReadonlyArray<LookupEntry> =>
  loadWithGrammar(db, archaicRows(db, lookupKey(word)));

/** How the word as sent splits into parts; see `segments` in the protocol. */
export type Segment = {
  readonly text: string;
  /** Indexes into the result's `entries`. */
  readonly entries?: ReadonlyArray<number>;
  /** The word it belongs to, when the split covers several words: the second is 1. None is 0. */
  readonly word?: number;
};

export type LookupResult = {
  readonly entries: ReadonlyArray<LookupEntry>;
  readonly segments?: ReadonlyArray<Segment>;
};
