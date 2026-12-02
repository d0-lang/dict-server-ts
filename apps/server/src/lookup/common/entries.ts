import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { caseClass, cleanWord, lookupKey } from "@dict/core/lookupKey";
import {
  CaseClass,
  FormSource,
  GRAMMAR_SOURCE_POS,
  type UdPos,
} from "@dict/core/schema";
import { notAnAcronym } from "./forms.ts";
import { commonsFilePage } from "./sources.ts";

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
   * Until `presentResult`: set on an entry for what a character means, as a
   * character or in compounds (wiktextract's `character` and `affix`: `的`
   * "target; bright" in `目的`). It merges only with such entries, never
   * with the word spelled and read alike (`的` "-ic").
   */
  readonly characterMeaning?: true;
  readonly labels?: ReadonlyArray<string>;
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

type LookupSense = LookupEntry["senses"][number];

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
    return senses.length > 0 ? [{ ...entry, senses }] : [];
  });
  return kept.length > 0 ? kept : results;
};

/** A form's entry, with what `rankedRows` ranked it by. */
type RankedRow = {
  readonly id: number;
  readonly lemma: string;
  readonly sourcePos: string;
  readonly source: FormSource;
  readonly frequency: number | null;
  readonly formCount: number | null;
  readonly caseClass: CaseClass;
  /** The case rank (step 1): 0 suits the word best. */
  readonly caseRank: number;
  /** Steps 1 to 5, joined: rows with the same tier tie. */
  readonly tier: string;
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
 *    gives the particle before "the form of だ before a noun".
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
      `SELECT id, lemma, sourcePos, source, frequency, formCount, caseClass,
         caseRank,
         caseRank || ',' || t1 || t2 || t3 || t4 || t5 || t6 || t7 || t8 || t9 || t10 AS tier
       FROM (SELECT f.entry_id AS id, e.lemma, e.source_pos AS sourcePos,
         f.source, e.frequency, e.form_count AS formCount,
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
         e.source_pos IN ('character', 'letter-name', 'syllable') AS t1,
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

/**
 * Step 6, with word counts (`entries.frequency`): within a tier, a word the
 * form belongs to goes before the ones the import put first when it is
 * `CLEARLY_MORE_COMMON` and capitalised alike (the counts are
 * lowercased), so `лет` gives `год` "year" before `лето` "summer", and
 * `подам` `подать` "to give" before `под` "hearth". A tier with words that
 * are forms of one another (`related`) keeps its order. A word's own entries
 * keep theirs (Wiktionary's, by etymology and part of speech): the counts
 * are of spellings, which they share.
 */
const byWordFrequency = (
  db: DictionaryDb,
  key: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  const out: Array<RankedRow> = [];
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    while (end < rows.length && rows[end]!.tier === rows[start]!.tier) end++;
    const words = new Map<string, Array<RankedRow>>();
    for (const row of rows.slice(start, end)) {
      const word = lookupKey(row.lemma);
      const list = words.get(word);
      if (list === undefined) words.set(word, [row]);
      else list.push(row);
    }
    const lists = [...words.values()];
    const anyRelated = lists.some((list, i) =>
      lists
        .slice(i + 1)
        .some((other) =>
          list.some((a) => other.some((b) => related(db, key, a, b))),
        ),
    );
    if (lists.length < 2 || anyRelated) {
      out.push(...rows.slice(start, end));
    } else {
      // A word's weighed count; a guess from its headword (no form count) is
      // no reason to rank it up, but, at most the whole headword's, can be
      // passed.
      const weight = (list: ReadonlyArray<RankedRow>, guess: boolean) =>
        Math.max(
          0,
          ...list.map((row) =>
            row.frequency === null || (row.formCount === null && !guess)
              ? 0
              : row.frequency / Math.sqrt(row.formCount ?? 1),
          ),
        );
      // Next, the import order's next word, unless another of its case is
      // clearly more common.
      while (lists.length > 0) {
        let next = 0;
        for (let i = 1; i < lists.length; i++) {
          if (
            lists[i]![0]!.caseClass === lists[next]![0]!.caseClass &&
            weight(lists[i]!, false) >=
              Math.max(1, CLEARLY_MORE_COMMON * weight(lists[next]!, true))
          ) {
            next = i;
          }
        }
        out.push(...lists.splice(next, 1)[0]!);
      }
    }
    start = end;
  }
  return out;
};

/**
 * A spelling's letters without their marks and the punctuation between them:
 * `все` is `всё` written plainly, `м` the abbreviation `м.`, `ne` `N.-É.`.
 */
const letters = (key: string): string =>
  key.normalize("NFD").replace(/[\p{M}\p{P}\s]/gu, "");

/**
 * With word counts, `rows` without the rare words that only share a spelling
 * with a common one (`language.rareEntries`): an entry the form reaches only
 * as an inflected form of another headword, when the form occurs at least
 * `ratio` times as often as the entry's word is estimated to, and another
 * of the form's entries, ranked no lower by case, is more common. `как`
 * "how" leaves out `ка́ка` "poo", whose genitive plural it is. Kept: an entry
 * `related` to that more common one (`люди` to `человек`, `следующий` to
 * `следующее`), the word itself spelled with other marks or
 * punctuation (`всё` for `все`, `м.` for `м`), entries of several words and
 * the grammar file's.
 */
const withoutRareEntries = (
  db: DictionaryDb,
  key: string,
  rows: ReadonlyArray<RankedRow>,
  ratio: number,
): ReadonlyArray<RankedRow> => {
  if (ratio <= 0 || rows.length < 2) return rows;
  const count =
    db.$client
      .query<{ count: number }, [string]>(
        "SELECT count FROM form_counts WHERE form = ?",
      )
      .get(key)?.count ?? 0;
  if (count === 0) return rows;
  return rows.filter((row) => {
    const lemmaKey = lookupKey(row.lemma);
    const rare =
      row.frequency !== null &&
      (row.frequency + 1) * ratio <= count &&
      row.source !== FormSource.Lemma &&
      row.source !== FormSource.Redirect &&
      letters(lemmaKey) !== letters(key) &&
      !lemmaKey.includes(" ") &&
      row.sourcePos !== GRAMMAR_SOURCE_POS;
    return (
      !rare ||
      !rows.some(
        (other) =>
          other.id !== row.id &&
          other.frequency !== null &&
          other.frequency > row.frequency! &&
          other.caseRank <= row.caseRank &&
          !related(db, key, row, other),
      )
    );
  });
};

/**
 * Entry ids for a normalized form, best first: `rankedRows`, then, with
 * word counts, by how common the words are, without rare ones.
 */
const rankedIds = (
  db: DictionaryDb,
  key: string,
  wordClass: CaseClass,
  abbreviations: boolean,
  capitalInside: boolean,
  capitalNext: boolean,
  nominalized: boolean,
  rareEntries: number,
): ReadonlyArray<number> =>
  withoutRareEntries(
    db,
    key,
    byWordFrequency(
      db,
      key,
      rankedRows(
        db,
        key,
        wordClass,
        abbreviations,
        capitalInside,
        capitalNext,
        nominalized,
      ),
    ),
    rareEntries,
  ).map((row) => row.id);

/** `entries.source_pos` of entries for what a character means (`LookupEntry.characterMeaning`). */
const CHARACTER_MEANING: ReadonlySet<string> = new Set(["character", "affix"]);

/** Row shapes of `loadEntries`' queries; the JSON columns still as text. */
type HeadRow = {
  readonly id: number;
  readonly lemma: string;
  readonly pos: UdPos;
  readonly features: string | null;
  readonly pages: string | null;
  readonly sourcePos: string;
};
type SenseRow = {
  readonly entryId: number;
  readonly glosses: string;
  readonly see: string | null;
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
export const loadEntries = (
  db: DictionaryDb,
  ids: ReadonlyArray<number>,
): ReadonlyArray<LookupEntry> => {
  if (ids.length === 0) return [];
  const list = JSON.stringify(ids);
  const heads = db.$client
    .query<HeadRow, [string]>(
      `SELECT id, lemma, pos, features, pages, source_pos AS sourcePos FROM entries
       WHERE id IN (SELECT value FROM json_each(?1))`,
    )
    .all(list);
  const senseRows = byEntry(
    db.$client
      .query<SenseRow, [string]>(
        `SELECT entry_id AS entryId, glosses, see FROM senses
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
    return {
      lemma: head.lemma,
      pos: head.pos,
      ...(head.features !== null ? { features: head.features } : {}),
      ...(CHARACTER_MEANING.has(head.sourcePos)
        ? { characterMeaning: true as const }
        : {}),
      ...(pages.length > 0 ? { pages } : {}),
      ...(Object.keys(pron).length > 0 ? { pron } : {}),
      senses: (senseRows.get(id) ?? []).map((s) => ({
        glosses: JSON.parse(s.glosses) as ReadonlyArray<string>,
        ...(s.see !== null
          ? { see: JSON.parse(s.see) as ReadonlyArray<string> }
          : {}),
      })),
    };
  });
};

/**
 * All entries a surface word resolves to (deinflection included), ranked by
 * `rankedIds`. `abbreviations: false` leaves out `bzw` -> `bzw.` rows, for
 * compound parts. `rareEntries` leaves out rare words (`withoutRareEntries`),
 * for the clicked word. `capitalInside`: the context shows the capitalised word
 * inside a sentence, not at its start; `capitalNext`: and the next word is
 * capitalised too; `nominalized`: and the word before is a nominalizer.
 */
export const findEntriesByForm = (
  db: DictionaryDb,
  word: string,
  {
    abbreviations = true,
    capitalInside = false,
    capitalNext = false,
    nominalized = false,
    rareEntries = 0,
  }: {
    readonly abbreviations?: boolean;
    readonly capitalInside?: boolean;
    readonly capitalNext?: boolean;
    readonly nominalized?: boolean;
    /** `language.rareEntries`; 0 (the default) leaves no entry out. */
    readonly rareEntries?: number;
  } = {},
): ReadonlyArray<LookupEntry> =>
  dropRedundantSynonyms(
    loadEntries(
      db,
      rankedIds(
        db,
        lookupKey(word),
        caseClass(cleanWord(word)),
        abbreviations,
        capitalInside,
        capitalNext,
        nominalized,
        rareEntries,
      ),
    ),
  );

/** How the word as sent splits into parts; see `segments` in the protocol. */
export type Segment = {
  readonly text: string;
  /** Indexes into the result's `entries`. */
  readonly entries?: ReadonlyArray<number>;
};

export type LookupResult = {
  readonly entries: ReadonlyArray<LookupEntry>;
  readonly segments?: ReadonlyArray<Segment>;
};
