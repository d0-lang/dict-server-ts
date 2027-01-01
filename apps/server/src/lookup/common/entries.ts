import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { caseClass, cleanWord, lookupKey } from "@dict/core/lookupKey";
import { FormSource, type SenseExample, type UdPos } from "@dict/core/schema";
import {
  byWordFrequency,
  commonnesses,
  isAffixRow,
  isLetterRow,
  marksAllowRow,
} from "./byFrequency.ts";
import { archaicRows, rankedIds, rankedRows } from "./ranking.ts";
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
  /** Until `presentResult`: the form the entry was found by, where it is not its headword. */
  readonly form?: MatchedForm;
  /** The form of the headword that was looked up, one for each way of saying it. */
  readonly forms?: ReadonlyArray<EntryForm>;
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
    /**
     * Until `presentResult`: the sense only says what a form of its `see`
     * word is (`senses.form_gloss`: "went"), which that word's entry shows.
     */
    readonly formGloss?: string;
  }>;
  /**
   * Until `presentResult`: the titles of the Wiktionary pages the entry is
   * built from (`entries.pages`). After, `sources` links them.
   */
  readonly pages?: ReadonlyArray<string>;
  /** Links to the pages the entry is built from. */
  readonly sources?: ReadonlyArray<string>;
};

/** How a form sounds (`form_pronunciations`), for one way of saying it. */
export type FormSound = {
  /** As `forms.marks` writes it, "" where there is one way. */
  readonly marks: string;
  readonly ipa: ReadonlyArray<string>;
  readonly audio: ReadonlyArray<Audio>;
};

/** A form an entry was found by, and what its rows say of it. */
export type MatchedForm = {
  /** The word as looked up. */
  readonly word: string;
  /** `forms.marks`: how it is said. */
  readonly marks?: string;
  readonly sounds: ReadonlyArray<FormSound>;
};

/** An entry's `forms` item, as the protocol sends it. */
export type EntryForm = {
  readonly text: string;
  readonly labels?: ReadonlyArray<string>;
  readonly pron?: {
    readonly ipa?: ReadonlyArray<string>;
    readonly audio?: ReadonlyArray<Audio>;
  };
  readonly gloss?: string;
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

/** An archaic word's entry (`Style=Arch`), which lookups show last. */
export const isArchaic = (entry: LookupEntry): boolean =>
  entry.features?.split("|").includes("Style=Arch") === true;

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
  readonly formGloss: string | null;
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
        `SELECT entry_id AS entryId, glosses, see, examples, takes, form_gloss AS formGloss FROM senses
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
      .map((p) => recording(p.value));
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
          ...(s.formGloss !== null ? { formGloss: s.formGloss } : {}),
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

/**
 * The first recording of `audio`, in each format it was sent in (items with
 * the same `source` are one recording): the one the client plays, and so
 * the only one whose file page it credits. `Hund` has three on Wiktionary.
 */
export const firstRecording = (
  audio: ReadonlyArray<Audio>,
): ReadonlyArray<Audio> => {
  const first = audio[0];
  if (first === undefined) return [];
  return audio.filter((item) =>
    first.source === undefined
      ? item.url === first.url
      : item.source === first.source,
  );
};

const recording = (url: string): Audio => {
  const source = commonsFilePage(url);
  return source === undefined ? { url } : { url, source };
};

/** How the entries `word` is a form of say it, by `entries.id`; not those it is the headword of. */
const matchedForms = (
  db: DictionaryDb,
  word: string,
): ReadonlyMap<number, MatchedForm> => {
  const rows = db.$client
    .query<
      {
        id: number;
        marks: string | null;
        said: string | null;
        ipa: string | null;
        audio: string | null;
      },
      [string]
    >(
      `SELECT f.entry_id AS id, f.marks, p.marks AS said, p.ipa, p.audio
       FROM forms f
       LEFT JOIN form_pronunciations p ON p.form = f.form AND p.entry_id = f.entry_id
       WHERE f.form = ?1 AND f.source NOT IN (${FormSource.Lemma}, ${FormSource.Redirect}, ${FormSource.Abbreviation})`,
    )
    .all(lookupKey(word));
  const forms = new Map<
    number,
    MatchedForm & { readonly sounds: Array<FormSound> }
  >();
  for (const { id, marks, said, ipa, audio } of rows) {
    const form = forms.get(id) ?? {
      word: cleanWord(word),
      ...(marks === null ? {} : { marks }),
      sounds: [],
    };
    forms.set(id, form);
    if (said === null) continue;
    const list = (json: string | null) =>
      json === null ? [] : (JSON.parse(json) as ReadonlyArray<string>);
    form.sounds.push({
      marks: said,
      ipa: list(ipa),
      audio: list(audio).map(recording),
    });
  }
  return forms;
};

/**
 * Entries by id, each with what the form `word` is in its grammar
 * (`formGrammar`) and how it is said (`form`).
 */
const loadForms = (
  db: DictionaryDb,
  word: string,
  rows: ReadonlyArray<{ readonly id: number; readonly grammar: string | null }>,
): ReadonlyArray<LookupEntry> => {
  if (rows.length === 0) return [];
  const forms = matchedForms(db, word);
  return loadEntries(
    db,
    rows.map((row) => row.id),
  ).map((entry, i) => {
    const { id, grammar } = rows[i]!;
    const form = forms.get(id);
    if (grammar === null && form === undefined) return entry;
    return sameEntry(entry, {
      ...entry,
      ...(grammar === null ? {} : { formGrammar: grammar }),
      ...(form === undefined ? {} : { form }),
    });
  });
};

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
    loadForms(
      db,
      word,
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
  return loadForms(db, word, rows).map((entry, i) => ({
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
  loadForms(db, word, archaicRows(db, lookupKey(word)));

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
  /** The word with its stress marks (`spaced/marked.ts`). */
  readonly marked?: string;
};
