import { formatReadings } from "@dict/core/formGrammar";
import { formatFeatures, parseFeatures } from "@dict/core/features";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import {
  CONSTRUCTION_SOURCE_POS,
  type ConstructionEntry,
} from "@dict/core/constructions";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import {
  FormSource,
  GRAMMAR_SOURCE_POS,
  NUMERAL_SOURCE_POS,
} from "@dict/core/schema";
import type { GrammarEntry } from "../grammar.ts";
import type { NumeralEntry } from "../numerals.ts";
import type { Degree } from "../transform/rules.ts";
import type {
  DerivedSense,
  FormOfLink,
  ImportEntry,
  TransformResult,
} from "../transform/transform.ts";
import type { Naming, Redirect, WriterContext } from "./passes/context.ts";
import { addRedirects } from "./passes/redirects.ts";
import { splitSpellingNotes } from "./passes/spellingNotes.ts";
import type { SupplementEntry } from "../source/jmdict.ts";
import { addDegreeForms, settleDegreeEntries } from "./passes/degrees.ts";
import { copyDerivedMeanings } from "./passes/derived.ts";
import {
  copyGrammarPronunciations,
  dropUnreachedEntries,
  replaceGrammarWords,
} from "./passes/grammar.ts";
import {
  countUnresolvedLinks,
  followLinkChains,
  resolveFormOf,
} from "./passes/links.ts";
import { addParticipleForms } from "./passes/participles.ts";
import { replaceNumerals } from "./passes/numerals.ts";
import { copySameAsSenses } from "./passes/sameAs.ts";
import { resolveSee } from "./passes/see.ts";
import {
  addAbbreviations,
  addLetterVariants,
  addUnspacedAbbreviations,
} from "./passes/spellings.ts";

export type WriterCounts = {
  entries: number;
  /** wiktextract lines merged into an earlier entry with the same word + etymology + pos */
  mergedLines: number;
  senses: number;
  pronunciations: number;
  /** distinct form-of / alt-of links staged for the fallback */
  formOfLinks: number;
  /** entries kept although all their senses belong to a historical stage */
  historicalEntries: number;
  /** entries of out-of-use senses alone, for words nothing else answers */
  outOfUseEntries: number;
  /** derived senses that got the meaning of their base */
  derivedCopied: number;
  /** derived senses left as a bare gloss, because no meaning was found */
  derivedBare: number;
  /** comparative-only entries folded into the same word's other entry */
  degreeMerged: number;
  /** comparative-only entries spelled like a plain form of their base, left to the base */
  degreeDropped: number;
  /** irregular declined comparatives and superlatives that also reach their degree entry */
  degreeForms: number;
  /** declined participles indexed, where no other entry had the form */
  participleForms: number;
  /** `see` targets that have an entry */
  seeLinks: number;
  /** entries from the language's grammar file */
  grammarEntries: number;
  /** Wiktionary grammar-word rows replaced by those entries */
  grammarReplaced: number;
  /** reflexive verbs spelled from a verb's table (`reflexiveSuffix`) */
  suffixReflexives: number;
  /** words spelled from another by a rule (`derivedWords`) */
  derivedWords: number;
  /** abbreviations also reachable without their period */
  abbreviations: number;
  /** forms also reachable with an optional letter written plainly */
  letterVariants: number;
  /** spaced abbreviations also reachable without the spaces */
  unspacedAbbreviations: number;
  /** Kana spellings added as forms of the lemmas their soft redirect names (`つまり` -> `詰まり`). */
  redirectForms: number;
  /** Entries from a supplement (`supplements`: JMdict) for words Wiktionary lacks. */
  supplementEntries: number;
  /** Entries for a spelling a kana word's sense notes name (`採る: to take, to adopt` on とる). */
  spellingEntries: number;
};

export type FormOfResult = {
  /** fallback rows actually added to `forms` (not already covered by an inflection table) */
  readonly added: number;
  /** words with a link, directly or through a chain, to no entry in this file */
  readonly unresolved: number;
};

type EntryState = {
  readonly id: number;
  readonly glosses: Set<string>;
  readonly prons: Set<string>;
  readonly pages: Set<string>;
};

/**
 * Batched writer over prepared statements on the raw bun:sqlite client (the
 * hot path; Drizzle's query builder is used for reads). The grammar file's
 * entries are written on creation, so they come first in import order. Call
 * `writeBatch` once per batch (each call is one transaction), then `finish`
 * once.
 *
 * Forms are deduplicated by the `forms` primary key with `INSERT OR IGNORE`,
 * not in memory. The only in-memory state is one small record per entry, to
 * merge wiktextract lines that share word + etymology + pos.
 */
export const makeWriter = (
  db: DictionaryDb,
  grammar: ReadonlyArray<GrammarEntry>,
  optionalLetters: ReadonlyArray<readonly [string, string]> = [],
  /** The language has reflexive entries (`bawić się`), which share their verb's forms. */
  reflexive = false,
  /** `participleDeclension.sharedWithParticiple`. */
  participlesSharedWithOwn = false,
  /** `verbChainsThroughEntries`. */
  verbChainsThroughEntries = false,
  /** The language's numerals file (`replaceNumerals`). */
  numerals: ReadonlyArray<NumeralEntry> = [],
  /** The language is written in two scripts (`otherScriptTags`): soft redirects are lemmas. */
  otherScript = false,
  /** How the language writes a word a sense names (`copyDerivedMeanings`). */
  naming: Naming = {},
  /** The server reads the language with an analyzer (`yieldToOtherEntries`). */
  analyzed = false,
  /** The language's construction cards, an entry per card and person. */
  constructions: ReadonlyArray<ConstructionEntry> = [],
) => {
  const sqlite = db.$client;
  sqlite.run(`CREATE TEMP TABLE form_of_pending (
    form       TEXT NOT NULL,
    lemma      TEXT NOT NULL,
    source_pos TEXT NOT NULL,
    pointer    INTEGER NOT NULL,
    marked     INTEGER NOT NULL,
    PRIMARY KEY (form, lemma, source_pos)
  ) WITHOUT ROWID`);

  // A reflexive's own forms with its pronoun, by the verb it belongs to: a
  // form-of page linking one to the verb ("imperative of levantar combined
  // with te") gives the verb nothing the reflexive doesn't show.
  sqlite.run(`CREATE TEMP TABLE reflexive_own (
    form TEXT NOT NULL,
    verb TEXT NOT NULL,
    etymology INTEGER NOT NULL,
    PRIMARY KEY (form, verb, etymology)
  ) WITHOUT ROWID`);
  const insertReflexiveOwn = sqlite.prepare(
    "INSERT OR IGNORE INTO reflexive_own (form, verb, etymology) VALUES (?, ?, ?)",
  );
  // Each reflexive entry's verb, by `lookupKey` (`creerse` -> `creer`): word
  // counts give the verb the forms they share (`addFrequencies`).
  const reflexiveVerbs = new Map<number, string>();

  // Sounds of form-of-only lines (`va`), for the words the grammar file lists.
  sqlite.run(`CREATE TEMP TABLE form_of_sounds (
    form  TEXT NOT NULL,
    pos   TEXT NOT NULL,
    kind  TEXT NOT NULL,
    value TEXT NOT NULL
  )`);
  const insertSound = sqlite.prepare(
    "INSERT INTO form_of_sounds (form, pos, kind, value) VALUES (?, ?, ?, ?)",
  );
  const grammarKeys = new Set(grammar.map((entry) => lookupKey(entry.lemma)));

  const insertEntry = sqlite.prepare(
    "INSERT INTO entries (id, lemma, pos, source_pos, etymology, case_class, features, pages) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const selectPages = sqlite.query<{ pages: string | null }, [number]>(
    "SELECT pages FROM entries WHERE id = ?",
  );
  const updatePages = sqlite.prepare(
    "UPDATE entries SET pages = ? WHERE id = ?",
  );
  /** Add Wiktionary pages to the ones entry `id` credits, after them, without repeats. */
  const addPages = (id: number, pages: Iterable<string>) => {
    const stored = selectPages.get(id)?.pages;
    const old: ReadonlyArray<string> =
      stored === null || stored === undefined ? [] : JSON.parse(stored);
    const all = [...new Set([...old, ...pages])];
    if (all.length > old.length) updatePages.run(JSON.stringify(all), id);
  };
  const insertSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses, see) VALUES (?, ?, ?, ?)",
  );
  const insertPron = sqlite.prepare(
    "INSERT INTO pronunciations (entry_id, idx, kind, value) VALUES (?, ?, ?, ?)",
  );
  const insertForm = sqlite.prepare(
    "INSERT OR IGNORE INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
  );
  /** entry id -> form -> what the form is in the grammar (`gen sg`), in order. */
  const formGrammar = new Map<number, Map<string, Array<string>>>();
  const addReadings = (
    id: number,
    readings: ReadonlyArray<{
      readonly form: string;
      readonly reading: string;
    }>,
  ) => {
    if (readings.length === 0) return;
    const byForm = formGrammar.get(id) ?? new Map<string, Array<string>>();
    for (const { form, reading } of readings) {
      const list = byForm.get(form) ?? [];
      if (!list.includes(reading)) list.push(reading);
      byForm.set(form, list);
    }
    formGrammar.set(id, byForm);
  };
  /** `forms.grammar` of the rows still there, before their spelling variants copy it. */
  const writeFormGrammar = () => {
    const update = sqlite.prepare(
      "UPDATE forms SET grammar = ?3 WHERE form = ?1 AND entry_id = ?2",
    );
    for (const [id, byForm] of formGrammar) {
      for (const [form, readings] of byForm) {
        update.run(form, id, readings.join(", "));
      }
    }
  };
  // Two links between the same words: the less weak one wins whole, as in
  // `dedupeLinks`, so a marked link and a pointer link don't merge into a
  // plain one. (A chain instead takes the weaker value of each flag.)
  const insertPending = sqlite.prepare(
    `INSERT INTO form_of_pending (form, lemma, source_pos, pointer, marked) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET pointer = excluded.pointer, marked = excluded.marked
     WHERE excluded.pointer + excluded.marked < pointer + marked`,
  );

  const counts: WriterCounts = {
    entries: 0,
    mergedLines: 0,
    senses: 0,
    pronunciations: 0,
    formOfLinks: 0,
    historicalEntries: 0,
    outOfUseEntries: 0,
    derivedCopied: 0,
    derivedBare: 0,
    degreeMerged: 0,
    degreeDropped: 0,
    degreeForms: 0,
    participleForms: 0,
    seeLinks: 0,
    grammarEntries: 0,
    grammarReplaced: 0,
    suffixReflexives: 0,
    derivedWords: 0,
    abbreviations: 0,
    letterVariants: 0,
    unspacedAbbreviations: 0,
    redirectForms: 0,
    supplementEntries: 0,
    spellingEntries: 0,
  };
  let lastId = 0;
  const byKey = new Map<string, EntryState>();
  const historicalEntries: Array<ImportEntry> = [];
  /** Entries of out-of-use senses (`TransformResult.outOfUseEntries`). */
  const outOfUseEntries: Array<ImportEntry> = [];
  /** Entries of only `varieties.later` senses, written after the dump. */
  const laterEntries: Array<ImportEntry> = [];
  /** Reflexives spelled from a verb's table (`sākties`), written after the dump where the word has none. */
  const suffixReflexives: Array<ImportEntry> = [];
  /** Words spelled from another by `derivedWords` (`runāšana`), written after the reflexives where the word has none. */
  const spelledWords: Array<ImportEntry> = [];
  const verbalNouns: Array<{ form: string; entryId: number }> = [];
  const participleForms: Array<{ form: string; entryId: number }> = [];
  /** entry id -> gloss -> its derived sense */
  const derivedByEntry = new Map<number, Map<string, DerivedSense>>();
  /** entry id -> forms its table tags comparative or superlative */
  const degreeFormsByEntry = new Map<number, Map<string, Degree | undefined>>();

  /** word + pos + etymology -> the grammar of its last line that had any */
  const lastFeatures = new Map<string, string>();

  /**
   * Lines with the same word, part of speech and etymology are one entry,
   * unless their grammar differs: `See` m "lake" and `See` f "sea" are two
   * words. A line without grammar continues the last one that had it, since
   * wiktextract splits some entries over several lines.
   */
  const grammarOf = (entry: ImportEntry): string | undefined => {
    if (entry.settledFeatures === true) return entry.features;
    const word = `${entry.lemma}\u0000${entry.sourcePos}\u0000${entry.etymology}`;
    if (entry.features !== undefined) lastFeatures.set(word, entry.features);
    return entry.features ?? lastFeatures.get(word);
  };

  /**
   * An entry written later, with the grammar it would get now: a later line
   * of its word may have another. An archaic one's grammar isn't passed on.
   */
  const settled = (entry: ImportEntry): ImportEntry => {
    const word = `${entry.lemma}\u0000${entry.sourcePos}\u0000${entry.etymology}`;
    const features =
      entry.archaicOnly === true
        ? (entry.features ?? lastFeatures.get(word))
        : grammarOf(entry);
    return {
      ...entry,
      ...(features === undefined ? {} : { features }),
      settledFeatures: true,
    };
  };

  /** verb + pos + etymology + grammar -> the forms its lines list, and its entries */
  const verbForms = new Map<string, { forms: Set<string>; ids: Set<number> }>();

  /**
   * A verb and its reflexive entries (`zakręcać`, `zakręcać się`) share the
   * forms any of their lines lists: wiktextract may give the table on the
   * reflexive line only. Grammar keeps them apart, as for other entries.
   */
  const shareForms = (
    entry: ImportEntry,
    id: number,
    features: string | undefined,
  ) => {
    const key = `${entry.reflexiveOf ?? entry.lemma}\u0000${entry.sourcePos}\u0000${entry.etymology}\u0000${features ?? ""}`;
    let group = verbForms.get(key);
    if (group === undefined) {
      group = { forms: new Set(), ids: new Set() };
      verbForms.set(key, group);
    }
    if (!group.ids.has(id)) {
      for (const form of group.forms) {
        insertForm.run(form, id, FormSource.Inflection);
      }
      group.ids.add(id);
    }
    for (const form of entry.forms) {
      if (group.forms.has(form)) continue;
      group.forms.add(form);
      for (const other of group.ids) {
        insertForm.run(form, other, FormSource.Inflection);
      }
    }
  };

  /** `lookupKey`s of the verbs whose page has a present tense. */
  const conjugating = new Set<string>();
  /** Lines with the same key are one entry. */
  const entryKey = (entry: ImportEntry) =>
    `${entry.lemma}\u0000${entry.sourcePos}\u0000${entry.etymology}\u0000${grammarOf(entry) ?? ""}`;
  const writeEntry = (entry: ImportEntry) => {
    if (entry.conjugates === true) conjugating.add(lookupKey(entry.lemma));
    const features = grammarOf(entry);
    const key = entryKey(entry);
    let state = byKey.get(key);
    if (state === undefined) {
      state = {
        id: ++lastId,
        glosses: new Set(),
        prons: new Set(),
        pages: new Set([entry.page]),
      };
      counts.entries++;
      byKey.set(key, state);
      insertEntry.run(
        state.id,
        entry.lemma,
        entry.pos,
        entry.sourcePos,
        entry.etymology,
        caseClass(entry.lemma),
        features ?? null,
        JSON.stringify([entry.page]),
      );
      if (entry.formsOnly !== true) {
        insertForm.run(lookupKey(entry.lemma), state.id, FormSource.Lemma);
      }
      if (entry.bareLemma !== undefined) {
        insertForm.run(lookupKey(entry.bareLemma), state.id, FormSource.Lemma);
      }
    } else {
      counts.mergedLines++;
      if (!state.pages.has(entry.page)) {
        state.pages.add(entry.page);
        addPages(state.id, [entry.page]);
      }
    }
    for (const form of entry.scriptForms ?? []) {
      insertForm.run(form, state.id, FormSource.Lemma);
    }
    for (const { glosses, see } of entry.senses) {
      const k = glosses.join("\u0000");
      if (state.glosses.has(k)) continue;
      insertSense.run(
        state.id,
        state.glosses.size,
        JSON.stringify(glosses),
        see.length > 0 ? JSON.stringify(see) : null,
      );
      state.glosses.add(k);
      counts.senses++;
    }
    for (const pron of entry.pronunciations) {
      const k = `${pron.kind}\u0000${pron.value}`;
      if (state.prons.has(k)) continue;
      insertPron.run(state.id, state.prons.size, pron.kind, pron.value);
      state.prons.add(k);
      counts.pronunciations++;
    }
    addReadings(state.id, entry.formReadings ?? []);
    if (entry.reflexiveOf !== undefined) {
      reflexiveVerbs.set(state.id, lookupKey(entry.reflexiveOf));
    }
    if (reflexive && entry.pos === "VERB") {
      shareForms(entry, state.id, features);
    } else {
      for (const form of entry.forms) {
        insertForm.run(form, state.id, FormSource.Inflection);
      }
    }
    // The reflexive's own forms with its pronoun (`me lève`), not its verb's.
    for (const form of entry.reflexiveForms ?? []) {
      insertForm.run(form, state.id, FormSource.Inflection);
      if (entry.reflexiveOf !== undefined) {
        insertReflexiveOwn.run(
          form,
          lookupKey(entry.reflexiveOf),
          entry.etymology,
        );
      }
    }
    for (const form of entry.verbalNouns) {
      verbalNouns.push({ form, entryId: state.id });
    }
    for (const form of entry.participleForms ?? []) {
      participleForms.push({ form, entryId: state.id });
    }
    if ((entry.degreeForms?.length ?? 0) > 0) {
      const degrees =
        degreeFormsByEntry.get(state.id) ??
        new Map<string, Degree | undefined>();
      for (const { form, degree } of entry.degreeForms!) {
        // Lines of one word that disagree on the degree name neither.
        degrees.set(
          form,
          degrees.has(form) && degrees.get(form) !== degree
            ? undefined
            : degree,
        );
      }
      degreeFormsByEntry.set(state.id, degrees);
    }
    if (entry.derived.length > 0) {
      const senses = derivedByEntry.get(state.id) ?? new Map();
      for (const sense of entry.derived) senses.set(sense.gloss, sense);
      derivedByEntry.set(state.id, senses);
    }
  };

  /** Grammar-file entries are not merged with Wiktionary lines. */
  sqlite.transaction(() => {
    for (const entry of grammar) {
      const id = ++lastId;
      insertEntry.run(
        id,
        entry.lemma,
        entry.pos,
        GRAMMAR_SOURCE_POS,
        0,
        caseClass(entry.lemma),
        null,
        null,
      );
      insertForm.run(lookupKey(entry.lemma), id, FormSource.Lemma);
      const reading = formatReadings(entry.readings ?? []);
      addReadings(
        id,
        reading === ""
          ? []
          : [entry.lemma, ...(entry.forms ?? [])].map((form) => ({
              form: lookupKey(form),
              reading,
            })),
      );
      // In a language written in two scripts, a line's other spelling is the
      // word in the other script (`還/还`), a lemma as Wiktionary's are.
      for (const form of entry.forms ?? []) {
        insertForm.run(
          lookupKey(form),
          id,
          otherScript ? FormSource.Lemma : FormSource.Inflection,
        );
      }
      entry.senses.forEach((sense, idx) => {
        const see = entry.see?.[idx] ?? [];
        insertSense.run(
          id,
          idx,
          JSON.stringify([sense]),
          see.length > 0 ? JSON.stringify(see) : null,
        );
        counts.senses++;
      });
      counts.entries++;
      counts.grammarEntries++;
    }
  })();

  /** Numerals-file entries, each with its reading, are not merged either. */
  sqlite.transaction(() => {
    for (const entry of numerals) {
      const id = ++lastId;
      insertEntry.run(
        id,
        entry.lemma,
        "NUM",
        NUMERAL_SOURCE_POS,
        0,
        caseClass(entry.lemma),
        null,
        null,
      );
      insertForm.run(lookupKey(entry.lemma), id, FormSource.Lemma);
      insertPron.run(id, 0, "reading", entry.reading);
      counts.pronunciations++;
      entry.senses.forEach((sense, idx) => {
        insertSense.run(id, idx, JSON.stringify([sense]), null);
        counts.senses++;
      });
      counts.entries++;
    }
  })();

  /**
   * Construction cards' entries (`@dict/core/constructions`), found by their
   * whole headword (`у тебя есть`), which the server builds from the match.
   */
  const insertExampleSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses, see, examples) VALUES (?, ?, ?, NULL, ?)",
  );
  sqlite.transaction(() => {
    for (const entry of constructions) {
      const id = ++lastId;
      insertEntry.run(
        id,
        entry.lemma,
        "X",
        CONSTRUCTION_SOURCE_POS,
        0,
        caseClass(entry.lemma),
        null,
        null,
      );
      insertForm.run(lookupKey(entry.lemma), id, FormSource.Lemma);
      entry.senses.forEach((sense, idx) => {
        insertExampleSense.run(
          id,
          idx,
          JSON.stringify(sense.glosses),
          sense.examples !== undefined ? JSON.stringify(sense.examples) : null,
        );
        counts.senses++;
      });
      counts.entries++;
    }
  })();

  /** Soft redirects, resolved once every entry is written (`addRedirects`). */
  const redirects: Array<Redirect> = [];

  const writeLinks = (links: ReadonlyArray<FormOfLink>) => {
    for (const link of links) {
      counts.formOfLinks += insertPending.run(
        link.form,
        link.lemma,
        link.sourcePos,
        link.pointer ? 1 : 0,
        link.marked ? 1 : 0,
      ).changes;
    }
  };

  const writeBatch = sqlite.transaction(
    (
      items: ReadonlyArray<{
        readonly entry: ImportEntry | undefined;
        readonly historicalEntry?: ImportEntry;
        readonly laterEntry?: ImportEntry;
        readonly outOfUseEntries?: ReadonlyArray<ImportEntry>;
        readonly reflexiveEntries?: ReadonlyArray<ImportEntry>;
        readonly suffixReflexive?: ImportEntry;
        readonly derivedWords?: ReadonlyArray<ImportEntry>;
        readonly formOf: ReadonlyArray<FormOfLink>;
        readonly redirect?: Redirect;
        readonly formOfSounds?: TransformResult["formOfSounds"];
      }>,
    ) => {
      for (const item of items) {
        if (item.redirect !== undefined) redirects.push(item.redirect);
        const sounds = item.formOfSounds;
        if (sounds !== undefined && grammarKeys.has(sounds.form)) {
          for (const pron of sounds.pronunciations) {
            insertSound.run(sounds.form, sounds.pos, pron.kind, pron.value);
          }
        }
        if (item.entry !== undefined) writeEntry(item.entry);
        for (const entry of item.reflexiveEntries ?? []) writeEntry(entry);
        if (item.historicalEntry !== undefined) {
          historicalEntries.push(item.historicalEntry);
        }
        for (const entry of item.outOfUseEntries ?? []) {
          outOfUseEntries.push(settled(entry));
        }
        if (item.laterEntry !== undefined) laterEntries.push(item.laterEntry);
        if (item.suffixReflexive !== undefined) {
          suffixReflexives.push(item.suffixReflexive);
        }
        for (const entry of item.derivedWords ?? []) spelledWords.push(entry);
        writeLinks(item.formOf);
      }
    },
  );

  // These checks count no out-of-use entry: it answers only what nothing else
  // does, so it keeps no word from being spelled, linked or redirected.
  const hasEntry = (key: string): boolean =>
    sqlite
      .query<{ n: number }, [string, number]>(
        `SELECT count(*) AS n FROM forms WHERE form = ? AND source = ?
           AND entry_id NOT IN (SELECT id FROM out_of_use)`,
      )
      .get(key, FormSource.Lemma)!.n > 0;

  /** Write the historical entries of words that ended up with no other entry. */
  const restoreHistoricalEntries = sqlite.transaction(() => {
    const missing = historicalEntries.filter(
      (entry) => !hasEntry(lookupKey(entry.lemma)),
    );
    for (const entry of missing) writeEntry(entry);
    counts.historicalEntries = missing.length;
  });

  // Entries of out-of-use senses: they answer what nothing else does.
  // `archaic`: none of the senses is obsolete.
  sqlite.run(
    "CREATE TEMP TABLE out_of_use (id INTEGER PRIMARY KEY, archaic INTEGER NOT NULL)",
  );

  // The lemma rows links and derived words follow: an out-of-use entry's
  // only where no other entry is the word.
  sqlite.run(`CREATE TEMP VIEW lemma_rows AS
    SELECT form, entry_id FROM forms AS own
    WHERE source = ${FormSource.Lemma} AND (
      entry_id NOT IN (SELECT id FROM out_of_use) OR NOT EXISTS (
        SELECT 1 FROM forms other
        WHERE other.form = own.form AND other.source = ${FormSource.Lemma}
          AND other.entry_id NOT IN (SELECT id FROM out_of_use)
      )
    )`);

  /**
   * Write the out-of-use entries that are no part of another entry, whose
   * living senses replace their old ones. Not a reflexive whose bare verb has
   * an entry, nor an archaic phrase or reflexive, which sentences would newly
   * match, nor a word the importer spells itself. A line not written still gives its word's entry its table: one
   * word's lines may hold its forms on the old one (`administrować`).
   */
  const writeOutOfUseEntries = sqlite.transaction(() => {
    const written: Array<ImportEntry> = [];
    const tables: Array<ImportEntry> = [];
    // Words the importer spells itself (`sākties`, `zupiņa`), written later.
    const spelled = new Set(
      [
        ...suffixReflexives,
        ...spelledWords.filter((entry) => entry.formsOnly !== true),
      ].map((entry) => lookupKey(entry.lemma)),
    );
    // Sorted before any is written, so lines of one old word stay together.
    for (const entry of outOfUseEntries) {
      const verb = entry.reflexiveOf;
      if (byKey.has(entryKey(entry))) tables.push(entry);
      else if (verb !== undefined && hasEntry(lookupKey(verb))) {
        // The verb's own line: none of the reflexive's forms with its pronoun.
        const { reflexiveForms: _forms, reflexiveOf: _of, ...plain } = entry;
        const bare = { ...plain, lemma: verb };
        if (byKey.has(entryKey(bare))) tables.push(bare);
      } else if (
        !spelled.has(lookupKey(entry.lemma)) &&
        !(entry.archaicOnly === true && entry.lemma.includes(" "))
      ) {
        written.push(entry);
      }
    }
    const last = lastId;
    for (const entry of written) writeEntry(entry);
    const insert = sqlite.prepare(
      `INSERT INTO out_of_use VALUES (?1, ?2)
       ON CONFLICT (id) DO UPDATE SET archaic = min(archaic, ?2)`,
    );
    for (const entry of written) {
      insert.run(
        byKey.get(entryKey(entry))!.id,
        entry.archaicOnly === true ? 1 : 0,
      );
    }
    counts.outOfUseEntries = lastId - last;
    for (const entry of tables) {
      writeEntry({ ...entry, senses: [], derived: [] });
    }
  });

  /**
   * Once every form is in: out-of-use entries keep only those nothing else
   * has. Polish `na` shows only the preposition, not the obsolete
   * interjection, and `zwei` not the obsolete `zween`.
   *
   * An obsolete entry of a spaced language that keeps a form of its own marks
   * the shared ones `Spelled`, so phrase matching reads them as before
   * (`души не чаю` is `чаять`'s, though `чаю` is also tea's). Else they are
   * deleted: an analyzer's lookups read every row, and an archaic entry, new
   * to the file, mustn't match sentences (`sposób … się` as `sposobić się`).
   */
  const yieldToOtherEntries = sqlite.transaction(() => {
    sqlite.run(`CREATE TEMP TABLE shared AS
      SELECT own.form AS form, own.entry_id AS entry_id, out_of_use.archaic AS archaic
      FROM out_of_use CROSS JOIN forms own ON own.entry_id = out_of_use.id
      WHERE EXISTS (
        SELECT 1 FROM forms other
        WHERE other.form = own.form
          AND other.entry_id NOT IN (SELECT id FROM out_of_use)
      )`);
    sqlite.run("CREATE INDEX temp.shared_rows ON shared (entry_id, form)");
    if (!analyzed) {
      sqlite.run(
        `UPDATE forms SET source = ${FormSource.Spelled}
         WHERE (form, entry_id) IN (
           SELECT form, entry_id FROM shared
           WHERE archaic = 0 AND EXISTS (
             SELECT 1 FROM forms f
             WHERE f.entry_id = shared.entry_id AND NOT EXISTS (
               SELECT 1 FROM shared s
               WHERE s.form = f.form AND s.entry_id = f.entry_id
             )
           )
         )`,
      );
    }
    sqlite.run(
      `DELETE FROM forms WHERE source <> ${FormSource.Spelled}
         AND (form, entry_id) IN (SELECT form, entry_id FROM shared)`,
    );
    sqlite.run("DROP TABLE shared");
  });

  const hasForm = (form: string): boolean =>
    sqlite
      .query<{ n: number }, [string]>(
        `SELECT count(*) AS n FROM forms WHERE form = ?
           AND entry_id NOT IN (SELECT id FROM out_of_use)`,
      )
      .get(form)!.n > 0;

  /**
   * Reflexives spelled from a verb's table (`sākties`, "reflexive of sākt"),
   * for verbs the dump has no reflexive entry for (it has `smieties`), with
   * the forms no other word has (`beigas` "the end" stays the noun's). Before
   * the derived meanings are copied, which fill in the verb's meaning.
   */
  /**
   * Spelled entries one per `keyOf`, with the forms of all: a verb split over
   * several dump lines gives one candidate per line, each with its own table
   * rows. Candidates of another base (`from`) are left out.
   */
  const mergedByKey = (
    entries: ReadonlyArray<ImportEntry>,
    keyOf: (entry: ImportEntry) => string,
  ): ReadonlyArray<readonly [string, ImportEntry]> => {
    const byLemma = new Map<string, ImportEntry>();
    for (const entry of entries) {
      const key = keyOf(entry);
      const first = byLemma.get(key);
      if (first === undefined) {
        byLemma.set(key, entry);
        continue;
      }
      const from = first.spelledFrom;
      if (from?.base !== entry.spelledFrom?.base) continue;
      byLemma.set(key, {
        ...first,
        forms: [...new Set([...first.forms, ...entry.forms])],
        sharedForms: [
          ...new Set([
            ...(first.sharedForms ?? []),
            ...(entry.sharedForms ?? []),
          ]),
        ],
        ...(from === undefined
          ? {}
          : {
              spelledFrom: {
                ...from,
                plain: [...from.plain, ...entry.spelledFrom!.plain],
              },
            }),
      });
    }
    return [...byLemma];
  };

  /** Reflexives' forms that other words may have too (`keepsShared`). */
  const sharedForms: Array<{ lemma: string; form: string }> = [];
  const writeSuffixReflexives = sqlite.transaction(() => {
    for (const [key, entry] of mergedByKey(suffixReflexives, (e) =>
      lookupKey(e.lemma),
    )) {
      if (hasEntry(key)) continue;
      // Shared forms wait for the spelled words: one the reflexive had by
      // then would keep its participle from the form.
      const shared = new Set(entry.sharedForms ?? []);
      writeEntry({
        ...entry,
        forms: entry.forms.filter(
          (form) => !shared.has(form) && !hasForm(form),
        ),
      });
      for (const form of shared) {
        sharedForms.push({ lemma: entry.lemma, form });
      }
      counts.suffixReflexives++;
    }
  });

  /** The entries a spelled word's base is: its lemma, with the rule's part of speech. */
  const baseIds = (base: string, pos: string): ReadonlyArray<number> =>
    sqlite
      .query<{ id: number }, [string, number, string]>(
        `SELECT e.id FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ? AND f.source = ? AND e.pos = ?`,
      )
      .all(lookupKey(base), FormSource.Lemma, pos)
      .map((row) => row.id);
  /** Whether an entry other than `ids` has the form. */
  const hasFormBesides = (form: string, ids: ReadonlyArray<number>): boolean =>
    sqlite
      .query<{ id: number }, [string]>(
        `SELECT entry_id AS id FROM forms WHERE form = ?
           AND entry_id NOT IN (SELECT id FROM out_of_use)`,
      )
      .all(form)
      .some((row) => !ids.includes(row.id));
  const ownEntries = sqlite.query<
    { id: number; pos: string; features: string | null; glosses: string },
    [string, number]
  >(
    `SELECT e.id, e.pos, e.features, group_concat(s.glosses, ' ') AS glosses
     FROM forms f JOIN entries e ON e.id = f.entry_id
     JOIN senses s ON s.entry_id = e.id
     WHERE f.form = ? AND f.source = ? GROUP BY e.id`,
  );
  const setFeatures = sqlite.prepare(
    "UPDATE entries SET features = ? WHERE id = ?",
  );
  const deleteSenses = sqlite.prepare("DELETE FROM senses WHERE entry_id = ?");
  const sensesOf = sqlite.query<
    { glosses: string; see: string | null },
    [number]
  >("SELECT glosses, see FROM senses WHERE entry_id = ? ORDER BY idx");
  /** Forms spelled words take from their bases, marked once every link has added its forms. */
  const taken: Array<{
    form: string;
    ids: ReadonlyArray<number>;
    plain: ReadonlyArray<string>;
  }> = [];

  /**
   * The dump's own entry for a spelled word, if its glosses name the base
   * (`domādams` "… participle of domāt"): it gets the rule's label, the
   * rule's short sense in place of those glosses (a meaning of its own stays:
   * `esošs` "current"), and the rule's forms, and takes them from the base.
   */
  const relabel = (entry: ImportEntry, key: string) => {
    const from = entry.spelledFrom!;
    if (from.features === undefined) return;
    const names = new RegExp(
      `(participle|verbal noun|noun)\\b.* of ${from.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`,
      "u",
    );
    for (const own of ownEntries.all(key, FormSource.Lemma)) {
      // Beside its gender, unless it has these already.
      const has = parseFeatures(own.features);
      const add = parseFeatures(from.features);
      if (Object.keys(add).every((name) => name in has)) continue;
      if (!names.test(own.glosses)) continue;
      // A verb that conjugates is a word of its own (`ceļot` "to travel",
      // also `celt`'s -ot form): it isn't labelled as one of them.
      if (own.pos === "VERB" && conjugating.has(key)) continue;
      setFeatures.run(formatFeatures({ ...add, ...has })!, own.id);
      const short = entry.senses.map(({ glosses, see }) => ({
        glosses: JSON.stringify(glosses),
        see: see.length > 0 ? JSON.stringify(see) : null,
      }));
      const rows = sensesOf.all(own.id);
      const first = rows.findIndex((row) => names.test(row.glosses));
      const kept = rows.flatMap((row, i) => {
        if (i === first) return short;
        return names.test(row.glosses) ? [] : [row];
      });
      deleteSenses.run(own.id);
      kept.forEach((row, idx) => {
        insertSense.run(own.id, idx, row.glosses, row.see);
      });
      counts.senses += kept.length - rows.length;
      const senses = derivedByEntry.get(own.id) ?? new Map();
      for (const row of rows) {
        if (names.test(row.glosses)) {
          senses.delete((JSON.parse(row.glosses) as Array<string>)[0]!);
        }
      }
      for (const sense of entry.derived) senses.set(sense.gloss, sense);
      derivedByEntry.set(own.id, senses);
      const bases = baseIds(from.base, from.pos);
      const forms = entry.forms.filter(
        (form) => !hasFormBesides(form, [...bases, own.id]),
      );
      for (const form of forms) {
        insertForm.run(form, own.id, FormSource.Inflection);
      }
      for (const form of [key, ...forms]) {
        taken.push({ form, ids: bases, plain: from.plain });
      }
    }
  };

  /**
   * Words spelled from another (`derivedWords`: `runāšana` "verbal noun of
   * runāt"), after the reflexives, which may be their bases (`sākšanās` of
   * `sākties`). Each is written with the forms no word but its base has, and
   * takes them from the base, whose entry would otherwise show beside it.
   */
  const writeDerivedWords = sqlite.transaction(() => {
    for (const [key, entry] of mergedByKey(spelledWords, (e) =>
      e.formsOnly === true ? e.forms[0]! : lookupKey(e.lemma),
    )) {
      const from = entry.spelledFrom!;
      if (entry.formsOnly !== true && hasEntry(key)) {
        relabel(entry, key);
        continue;
      }
      const bases = baseIds(from.base, from.pos);
      const forms = entry.forms.filter((form) => !hasFormBesides(form, bases));
      if (entry.formsOnly === true && forms.length === 0) continue;
      writeEntry({ ...entry, forms });
      for (const form of [key, ...forms]) {
        taken.push({ form, ids: bases, plain: from.plain });
      }
      counts.derivedWords++;
    }
  });

  /**
   * The forms reflexives get whatever else has them (`gribētos` "would like",
   * also a case of `gribēts`), once the spelled words have theirs.
   */
  /**
   * A reflexive's own forms with its pronoun (`reflexive_own`: `levántate`)
   * are not its verb's, whichever line or pass gave them to it: the verb of
   * its page and etymology, not another verb spelled alike. Forms the two
   * readings share (`levantándote`, `levantarte`) are not listed there, so
   * they stay on both.
   */
  const takeReflexiveOwnForms = () => {
    sqlite.run(
      `DELETE FROM forms WHERE source <> ${FormSource.Lemma}
         AND (form, entry_id) IN (
           SELECT r.form, e.id FROM reflexive_own r
           JOIN forms l ON l.form = r.verb AND l.source = ${FormSource.Lemma}
           JOIN entries e ON e.id = l.entry_id AND e.pos = 'VERB'
             AND e.etymology = r.etymology
           WHERE e.id NOT IN (SELECT value FROM json_each(?1))
         )`,
      [JSON.stringify([...reflexiveVerbs.keys()])],
    );
    sqlite.run("DROP TABLE reflexive_own");
  };

  const addSharedForms = sqlite.transaction(() => {
    for (const { lemma, form } of sharedForms) {
      for (const id of baseIds(lemma, "VERB")) {
        insertForm.run(form, id, FormSource.Inflection);
      }
    }
  });

  /**
   * Out-of-use entries give up again what the spellings added last (`ёлка` ->
   * `елка`, an abbreviation without its period) made another entry's, or
   * their own of another's.
   */
  const takeSharedSpellings = () =>
    sqlite.run(
      `DELETE FROM forms WHERE (form, entry_id) IN (
         SELECT own.form, own.entry_id
         FROM out_of_use CROSS JOIN forms own ON own.entry_id = out_of_use.id
         WHERE own.source <> ${FormSource.Spelled}
           AND EXISTS (
             SELECT 1 FROM forms other
             WHERE other.form = own.form
               AND other.entry_id NOT IN (SELECT id FROM out_of_use)
           )
       )`,
    );

  const markSpelled = sqlite.prepare(
    `UPDATE forms SET source = ${FormSource.Spelled}
     WHERE form = ? AND entry_id = ? AND source != ${FormSource.Lemma}`,
  );
  /**
   * Mark the forms spelled words took from their bases, after every pass that
   * adds forms (a dump page for `jāiet`, "debitive of iet", links it to its
   * verb): lookups skip them, phrase matching keeps them. A plain form of the
   * base (`izveidotu` "would create") stays.
   */
  const markTakenForms = sqlite.transaction(() => {
    for (const { form, ids, plain } of taken) {
      if (plain.includes(form)) continue;
      for (const id of ids) markSpelled.run(form, id);
    }
  });

  /**
   * A supplement's entries (`supplements`: JMdict) for words Wiktionary has
   * no form of under any of their spellings, after every Wiktionary form is
   * in (redirects included); not one that is a Wiktionary word and a particle
   * (`ここに`, `何を`). Before the grammar file replaces words, which then
   * replaces theirs too.
   */
  const writeSupplement = sqlite.transaction(
    (supplement: ReadonlyArray<SupplementEntry>) => {
      sqlite.run(
        "CREATE TEMP TABLE before_supplement (form TEXT PRIMARY KEY) WITHOUT ROWID",
      );
      sqlite.run(
        "INSERT OR IGNORE INTO before_supplement SELECT form FROM forms",
      );
      const had = sqlite.query<{ n: number }, [string]>(
        "SELECT count(*) AS n FROM before_supplement WHERE form = ?",
      );
      const before = counts.entries;
      for (const item of supplement) {
        const known = (form: string) => had.get(form)!.n > 0;
        if (item.spellings.some(known) || item.stems.some(known)) continue;
        for (const entry of item.entries) writeEntry(entry);
      }
      counts.supplementEntries = counts.entries - before;
      sqlite.run("DROP TABLE before_supplement");
    },
  );

  /** What the passes in `passes/` work with. */
  const ctx: WriterContext = {
    redirects,
    sqlite,
    counts,
    insertSense,
    insertForm,
    addPages,
    optionalLetters,
    hasEntry,
    verbalNouns,
    participleForms,
    participlesSharedWithOwn,
    verbChainsThroughEntries,
    otherScript,
    naming,
    derivedByEntry,
    degreeFormsByEntry,
  };

  /**
   * Everything that needs the whole dump, in order. Call once, after the last
   * `writeBatch`. `formOfFallback: false` skips only the link fallback.
   */
  const finish = (
    formOfFallback: boolean,
    supplement: ReadonlyArray<SupplementEntry> = [],
  ): FormOfResult => {
    // The passes find and move forms by entry; the shipped file has no use for
    // that index, so it is dropped again before the file is compacted.
    sqlite.run("CREATE INDEX forms_entry_tmp ON forms(entry_id)");
    // After every other line's entry, so they rank last among the word's.
    sqlite.transaction(() => laterEntries.forEach(writeEntry))();
    // Words that depend on others, which may come later in the dump.
    restoreHistoricalEntries();
    writeOutOfUseEntries();
    writeSuffixReflexives();
    writeDerivedWords();
    addSharedForms();
    sqlite.run(`DELETE FROM form_of_pending
      WHERE (form, lemma) IN (SELECT form, verb FROM reflexive_own)`);
    // The word in the other script is a lemma before any link resolves, so a
    // marked variant (`个` on `搿`) sees that it reaches a word (`個`).
    if (otherScript) addRedirects(ctx);
    followLinkChains(ctx);
    copyDerivedMeanings(ctx);
    settleDegreeEntries(ctx);
    copySameAsSenses(ctx);
    const unresolved = countUnresolvedLinks(ctx);
    const added = formOfFallback ? resolveFormOf(ctx) : 0;
    // After the form-of links, which add a table's forms to its base too.
    addDegreeForms(ctx);
    addParticipleForms(ctx);
    takeReflexiveOwnForms();
    // After every form spelled so, which decide what has an entry of its own.
    if (!otherScript) addRedirects(ctx);
    // Once every spelling reaches its word, and before a supplement checks
    // which words have an entry.
    splitSpellingNotes(ctx, {
      nextId: () => ++lastId,
      insertEntry,
      insertPron,
    });
    if (supplement.length > 0) writeSupplement(supplement);
    yieldToOtherEntries();
    markTakenForms();
    // Then the steps that need every form in place (and `replaceGrammarWords`
    // the links, to tell which rows only the fallback added).
    sqlite.transaction(() => {
      // Before Wiktionary's entries the lines replace are dropped.
      copyGrammarPronunciations(ctx);
      replaceGrammarWords(ctx);
      replaceNumerals(ctx);
      dropUnreachedEntries(ctx);
      addUnspacedAbbreviations(ctx);
      addAbbreviations(ctx);
      writeFormGrammar();
      addLetterVariants(ctx);
      takeSharedSpellings();
      dropUnreachedEntries(ctx);
    })();
    // Once no form or entry is dropped any more.
    resolveSee(ctx);
    sqlite.run("DROP TABLE form_of_pending");
    sqlite.run("DROP TABLE form_of_sounds");
    sqlite.run("DROP VIEW lemma_rows");
    sqlite.run("DROP TABLE out_of_use");
    sqlite.run("DROP INDEX forms_entry_tmp");
    return { added, unresolved };
  };

  return { counts, writeBatch, finish, reflexiveVerbs };
};

export type Writer = ReturnType<typeof makeWriter>;
