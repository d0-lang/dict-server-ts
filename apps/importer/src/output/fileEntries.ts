import {
  CONSTRUCTION_SOURCE_POS,
  type ConstructionEntry,
} from "@dict/core/constructions";
import { formatFeatures } from "@dict/core/features";
import { formatReadings } from "@dict/core/formGrammar";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import {
  FormSource,
  GRAMMAR_SOURCE_POS,
  NUMERAL_SOURCE_POS,
} from "@dict/core/schema";
import type { GrammarEntry, LikeWord } from "../grammar.ts";
import type { FirstSense } from "../firstSenses.ts";
import type { NumeralEntry } from "../numerals.ts";
import type { EntryStore } from "./store.ts";

/** A language's own files the writer reads besides the dump (`languages/<lang>/`). */
export type LanguageFiles = {
  /** `grammar.tsv`: grammar words, each an entry of its own. */
  readonly grammar: ReadonlyArray<GrammarEntry>;
  /** `numerals.tsv` (`replaceNumerals`). */
  readonly numerals: ReadonlyArray<NumeralEntry>;
  /** `firstSenses.tsv` (`putFirstSenses`). */
  readonly firstSenses?: ReadonlyArray<FirstSense>;
  /** The construction cards, an entry per card and person. */
  readonly constructions: ReadonlyArray<ConstructionEntry>;
};

/**
 * The entries of the language's own files, written before the dump so they
 * come first in import order, and never merged with Wiktionary's lines.
 * `otherScript`: the language is written in two scripts, so a grammar line's
 * other spelling is a lemma. Gives the entries of the `+` lines, for
 * `addGrammarSenses`, and of the words like another, for `inflectLike`.
 */
export const writeFileEntries = (
  store: EntryStore,
  files: LanguageFiles,
  otherScript: boolean,
): {
  readonly adding: ReadonlyArray<number>;
  readonly likeWords: ReadonlyArray<readonly [number, LikeWord]>;
} => {
  const {
    sqlite,
    counts,
    insertEntry,
    insertSense,
    insertSourceSense,
    insertPron,
    insertForm,
  } = store;
  const { grammar, numerals, constructions } = files;
  const adding: Array<number> = [];
  const likeWords: Array<readonly [number, LikeWord]> = [];
  /** Grammar-file entries are not merged with Wiktionary lines. */
  sqlite.transaction(() => {
    for (const entry of grammar) {
      const id = store.nextId();
      insertEntry.run(
        id,
        entry.lemma,
        entry.pos,
        GRAMMAR_SOURCE_POS,
        0,
        caseClass(entry.lemma),
        entry.like?.aspect === undefined
          ? null
          : formatFeatures({ Aspect: [entry.like.aspect] })!,
        null,
      );
      if (entry.adds === true) adding.push(id);
      if (entry.like !== undefined) likeWords.push([id, entry.like]);
      insertForm.run(lookupKey(entry.lemma), id, FormSource.Lemma);
      const reading = formatReadings(entry.readings ?? []);
      store.addReadings(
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
        const examples = entry.examples?.[idx] ?? [];
        insertSourceSense.run(
          id,
          idx,
          JSON.stringify([sense]),
          see.length > 0 ? JSON.stringify(see) : null,
          null,
          examples.length > 0 ? JSON.stringify(examples) : null,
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
      const id = store.nextId();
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
   * whole headword (`у тебя есть`), which the server builds from the match,
   * or by the entry's `key` (`is: be-ing`).
   */
  const insertExampleSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses, see, examples) VALUES (?, ?, ?, NULL, ?)",
  );
  sqlite.transaction(() => {
    for (const entry of constructions) {
      const id = store.nextId();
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
      insertForm.run(lookupKey(entry.key ?? entry.lemma), id, FormSource.Lemma);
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
  return { adding, likeWords };
};
