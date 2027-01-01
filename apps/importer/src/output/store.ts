import type { Database } from "bun:sqlite";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import type { Degree } from "../transform/rules.ts";
import { makeFormMarks } from "./formMarks.ts";
import type { DerivedSense, ImportEntry } from "../transform/types.ts";

/** `senses.also_pos` of a sense: its other parts of speech, or null for none. */
export const alsoPosColumn = (
  alsoPos: ReadonlyArray<string> | undefined,
): string | null =>
  alsoPos === undefined || alsoPos.length === 0
    ? null
    : JSON.stringify(alsoPos);

export type WriterCounts = {
  entries: number;
  /** wiktextract lines merged into an earlier entry with the same word + etymology + pos */
  mergedLines: number;
  senses: number;
  pronunciations: number;
  /** distinct form-of / alt-of links staged for the fallback */
  formOfLinks: number;
  /** links dropped as copied from another word's page (`dropMistakenLinks`) */
  mistakenLinks: number;
  /** entries kept although all their senses belong to a historical stage */
  historicalEntries: number;
  shortForSenses: number;
  oldSenses: number;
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
  /** `+` grammar lines with no entry to add to, which replace like plain ones: a wrong part of speech, or a word Wiktionary lacks. */
  grammarUnmatched: number;
  /** Wiktionary grammar-word rows replaced by those entries */
  grammarReplaced: number;
  /** `firstSenses.tsv` lines whose sense no entry has. */
  firstSensesUnmatched: number;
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
  /** With `supplementFirst`: Wiktionary entries given the supplement's senses, and supplement entries added. */
  supplementFirst?: { replaced: number; added: number };
  /** With `supplementSenses`: Wiktionary entries given the supplement's senses (in place of theirs, or before them), and supplement entries added under their headwords. */
  supplementSenses?: { replaced: number; added: number };
  /** Entries for a spelling a kana word's sense notes name (`採る: to take, to adopt` on とる). */
  spellingEntries: number;
};

type EntryState = {
  /** The IPA it has, and whether its own page gave it, not its verb's. */
  ipa?: { readonly ownPage: boolean; readonly values: ReadonlyArray<string> };
  readonly id: number;
  /** Each sense's glosses, with its index and its other parts of speech. */
  readonly glosses: Map<
    string,
    { readonly idx: number; alsoPos: ReadonlyArray<string> }
  >;
  readonly prons: Set<string>;
  readonly pages: Set<string>;
};

/**
 * The dictionary file being written, and the entries in it: prepared
 * statements on the raw bun:sqlite client (the hot path), the counts, and
 * how lines of the dump become entries (`writeEntry`). Lines with the same
 * word, part of speech, etymology and grammar are one entry; forms are
 * deduplicated by the `forms` primary key (`INSERT OR IGNORE`), not in
 * memory. What `writeEntry` collects for after the dump (verbal nouns,
 * participles, derived senses, degree forms) is kept here for the passes.
 *
 * `reflexive`: the language has reflexive entries (`bawić się`), which share
 * their verb's forms (`shareForms`).
 */
export const makeEntryStore = (sqlite: Database, reflexive: boolean) => {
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

  const insertEntry = sqlite.prepare(
    "INSERT INTO entries (id, lemma, pos, source_pos, etymology, case_class, features, pages) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  // The first line of an entry that has them gives its principal parts.
  const setPrincipalParts = sqlite.prepare(
    "UPDATE entries SET principal_parts = ? WHERE id = ? AND principal_parts IS NULL",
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
  const insertSourceSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses, see, also_pos, examples) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const updateAlsoPos = sqlite.prepare(
    "UPDATE senses SET also_pos = ? WHERE entry_id = ? AND idx = ?",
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
    const updateArchaic = sqlite.prepare(
      "UPDATE archaic_forms SET grammar = ?3 WHERE form = ?1 AND entry_id = ?2",
    );
    for (const [id, byForm] of formGrammar) {
      for (const [form, readings] of byForm) {
        update.run(form, id, readings.join(", "));
        updateArchaic.run(form, id, readings.join(", "));
      }
    }
  };

  const marks = makeFormMarks(sqlite);

  const counts: WriterCounts = {
    entries: 0,
    mergedLines: 0,
    senses: 0,
    pronunciations: 0,
    formOfLinks: 0,
    mistakenLinks: 0,
    historicalEntries: 0,
    shortForSenses: 0,
    oldSenses: 0,
    outOfUseEntries: 0,
    derivedCopied: 0,
    derivedBare: 0,
    degreeMerged: 0,
    degreeDropped: 0,
    degreeForms: 0,
    participleForms: 0,
    seeLinks: 0,
    grammarEntries: 0,
    grammarUnmatched: 0,
    grammarReplaced: 0,
    firstSensesUnmatched: 0,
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
  const verbalNouns: Array<{ form: string; entryId: number }> = [];
  const participleForms: Array<{ form: string; entryId: number }> = [];
  /** entry id -> gloss -> its derived sense */
  const derivedByEntry = new Map<number, Map<string, DerivedSense>>();
  /** entry id -> forms its table tags comparative or superlative */
  const degreeFormsByEntry = new Map<number, Map<string, Degree | undefined>>();

  /** Entries for a person, by any of their lines. */
  const people = new Set<number>();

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
  const dropIpa = sqlite.prepare(
    "DELETE FROM pronunciations WHERE entry_id = ? AND kind = 'ipa' AND value = ?",
  );
  /**
   * Whether the entry takes the IPA of `entry`, one more of its lines. One
   * line's is enough: the first's, whose reading is shown too (Chinese `招`,
   * `zhāo` before `qiáo`), but a reflexive's own page knows better than its
   * verb (Italian `rompersi`), whose IPA then goes.
   */
  const oneLinesIpa = (state: EntryState, entry: ImportEntry): boolean => {
    const ipa = entry.pronunciations.flatMap(({ kind, value }) =>
      kind === "ipa" ? [value] : [],
    );
    if (ipa.length === 0) return false;
    const ownPage = entry.reflexiveOf === undefined;
    if (state.ipa === undefined) {
      state.ipa = { ownPage, values: ipa };
      return true;
    }
    if (state.ipa.ownPage || !ownPage) return false;
    for (const value of state.ipa.values) {
      if (ipa.includes(value)) continue;
      counts.pronunciations -= dropIpa.run(state.id, value).changes;
    }
    state.ipa = { ownPage, values: ipa };
    return true;
  };
  const writeEntry = (entry: ImportEntry) => {
    if (entry.conjugates === true) conjugating.add(lookupKey(entry.lemma));
    const features = grammarOf(entry);
    const key = entryKey(entry);
    let state = byKey.get(key);
    if (state === undefined) {
      state = {
        id: ++lastId,
        glosses: new Map(),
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
    if (entry.person === true) people.add(state.id);
    if (entry.principalParts !== undefined) {
      setPrincipalParts.run(JSON.stringify(entry.principalParts), state.id);
    }
    for (const form of entry.scriptForms ?? []) {
      insertForm.run(form, state.id, FormSource.Lemma);
    }
    for (const { glosses, see, alsoPos = [], examples = [] } of entry.senses) {
      const k = glosses.join("\u0000");
      // A sense written already keeps the other parts of speech this line
      // gives it too, whichever line came first.
      const written = state.glosses.get(k);
      if (written !== undefined) {
        const merged = [...new Set([...written.alsoPos, ...alsoPos])];
        if (merged.length > written.alsoPos.length) {
          written.alsoPos = merged;
          updateAlsoPos.run(alsoPosColumn(merged), state.id, written.idx);
        }
        continue;
      }
      insertSourceSense.run(
        state.id,
        state.glosses.size,
        JSON.stringify(glosses),
        see.length > 0 ? JSON.stringify(see) : null,
        alsoPosColumn(alsoPos),
        examples.length > 0 ? JSON.stringify(examples) : null,
      );
      state.glosses.set(k, { idx: state.glosses.size, alsoPos });
      counts.senses++;
    }
    const keepsIpa = oneLinesIpa(state, entry);
    for (const pron of entry.pronunciations) {
      const k = `${pron.kind}\u0000${pron.value}`;
      if (state.prons.has(k) || (pron.kind === "ipa" && !keepsIpa)) continue;
      insertPron.run(state.id, state.prons.size, pron.kind, pron.value);
      state.prons.add(k);
      counts.pronunciations++;
    }
    addReadings(state.id, entry.formReadings ?? []);
    marks.addToEntry(state.id, entry.marked ?? []);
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

  // These checks count no out-of-use entry: it answers only what nothing else
  // does, so it keeps no word from being spelled, linked or redirected.
  const hasEntry = (key: string): boolean =>
    sqlite
      .query<{ n: number }, [string, number]>(
        `SELECT count(*) AS n FROM forms WHERE form = ? AND source = ?
           AND entry_id NOT IN (SELECT id FROM out_of_use)`,
      )
      .get(key, FormSource.Lemma)!.n > 0;

  const hasForm = (form: string): boolean =>
    sqlite
      .query<{ n: number }, [string]>(
        `SELECT count(*) AS n FROM forms WHERE form = ?
           AND entry_id NOT IN (SELECT id FROM out_of_use)`,
      )
      .get(form)!.n > 0;

  return {
    sqlite,
    counts,
    insertEntry,
    insertSense,
    insertSourceSense,
    insertPron,
    insertForm,
    /** The id the next new entry gets. */
    nextId: () => ++lastId,
    /** The id the last new entry got. */
    lastId: () => lastId,
    addPages,
    addReadings,
    writeFormGrammar,
    marks,
    writeEntry,
    settled,
    /** The id of the entry `entry` is part of, if it was written. */
    idOf: (entry: ImportEntry): number | undefined =>
      byKey.get(entryKey(entry))?.id,
    hasEntry,
    hasForm,
    /** `lookupKey`s of the verbs whose page has a present tense. */
    conjugating: conjugating as ReadonlySet<string>,
    reflexiveVerbs,
    verbalNouns,
    participleForms,
    derivedByEntry,
    degreeFormsByEntry,
    people: people as ReadonlySet<number>,
  };
};

export type EntryStore = ReturnType<typeof makeEntryStore>;
