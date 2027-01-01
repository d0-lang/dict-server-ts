import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

/**
 * One SQLite file per language pair (e.g. `data/pl_en.sqlite`), all with this
 * exact schema. The server opens one connection + Drizzle instance per file.
 *
 * Bump `SCHEMA_VERSION` whenever the DDL (`spec/dictionary/schema.sql`) or what
 * the rows mean changes; files are rebuilt by the importer, not migrated. It
 * is stored as `PRAGMA user_version`. The constants here are mirrored in
 * `spec/dictionary/format.json` (checked by `format.test.ts`).
 */
export const SCHEMA_VERSION = 19;

/** Universal Dependencies part-of-speech tags (https://universaldependencies.org/u/pos/). */
export const UD_POS = [
  "ADJ",
  "ADP",
  "ADV",
  "AUX",
  "CCONJ",
  "DET",
  "INTJ",
  "NOUN",
  "NUM",
  "PART",
  "PRON",
  "PROPN",
  "PUNCT",
  "SCONJ",
  "SYM",
  "VERB",
  "X",
] as const;
export type UdPos = (typeof UD_POS)[number];

export const PRON_KINDS = ["ipa", "audio", "reading"] as const;
export type PronKind = (typeof PRON_KINDS)[number];

/**
 * How a word is capitalised, for ranking: a lowercase word shows lowercase
 * lemmas first (`oder` "or" before the river `Oder`), and acronyms go last
 * unless the word is all caps. See `caseClass` in `lookupKey.ts`.
 */
export const CaseClass = {
  Lower: 0,
  Capitalised: 1,
  AllCaps: 2,
} as const;
export type CaseClass = (typeof CaseClass)[keyof typeof CaseClass];

/**
 * `meta` key, for a language written in two scripts (`import.otherScriptTags`):
 * a JSON object from a letter of the other script to the letters whose
 * other-script spelling it is more often than it is itself, in words (`"后":
 * ["後"]`: words write `後` as `后` more often than they keep `后`; not `"面"`,
 * which is mostly itself, beside `麵`), or that a grammar-file line spells
 * so (`裡/里`). Lookups in that script rank those letters' entries first.
 */
export const PREFERRED_LETTERS_KEY = "preferredLetters";

/**
 * `meta` key: the language's `import.moreCommonThanSpelled`, written with
 * word counts. Lookups rank a word this many times as common before a word
 * spelled as the form; without it, never.
 */
export const MORE_COMMON_THAN_SPELLED_KEY = "moreCommonThanSpelled";

/**
 * `meta` key: the pair's `mostCommonFirst`, written (`1`) with word counts.
 * Lookups order a form's words by how common each is alone (`commonness`),
 * not by which is spelled as the form or which the import wrote first.
 */
export const MOST_COMMON_FIRST_KEY = "mostCommonFirst";

/** Key/value info about the import (pair, source, date, counts). */
export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * One row per word + etymology + part of speech, in source order (the `id`
 * order is the order lookups should return). wiktextract sometimes splits one
 * such entry over several lines; the importer merges them.
 */
export const entries = sqliteTable("entries", {
  id: integer("id").primaryKey(),
  lemma: text("lemma").notNull(),
  /** Universal Dependencies tag, `X` when unmapped. */
  pos: text("pos").$type<UdPos>().notNull(),
  /** Raw wiktextract `pos` (noun, name, verb, ...); also used to match form-of targets. */
  sourcePos: text("source_pos").notNull(),
  /** wiktextract `etymology_number`, 0 when the word has a single etymology. */
  etymology: integer("etymology").notNull(),
  /** `CaseClass` of the lemma, which lookups rank by. */
  caseClass: integer("case_class").$type<CaseClass>().notNull(),
  /**
   * Grammar for the headword as a UD feature string (`Gender=Masc`, see
   * `features.ts`), or null. Entries that differ in it are different words.
   */
  features: text("features"),
  /**
   * JSON array of the titles of the Wiktionary pages the entry is built from:
   * its own, then those of the base words its meaning was copied from
   * (`koteczek`, `kotek`). Null for entries from a language's grammar file.
   */
  pages: text("pages", { mode: "json" }).$type<ReadonlyArray<string>>(),
  /**
   * How often the entry's word occurs in the language's word counts,
   * estimated from its forms: a form no other word has
   * counts whole, a form it shares by the share its own evidence gives it.
   * Lookups rank by it. Null without word counts and for entries of several words.
   */
  frequency: integer("frequency"),
  /**
   * How many forms `frequency` is spread over (the entry's `forms` rows,
   * but abbreviations without their period and `Spelled` rows), so a word of
   * many forms (a verb) can be weighed against one of few (a noun). Null
   * when `frequency` is, and when that is only a guess from the headword:
   * the word has no form of its own (the golf `par` is the preposition `par`
   * to the counts), so lookups never rank it up.
   */
  formCount: integer("form_count"),
  /**
   * JSON array of the forms a learner learns with the lemma, which the
   * headword shows after it (`likt (liek, lika)`: a Latvian 1st-conjugation
   * verb's present and past, `скрести́ (скребу́, скребёшь)`,
   * `import.principalParts`), or null.
   */
  principalParts: text("principal_parts", { mode: "json" }).$type<
    ReadonlyArray<string>
  >(),
});

/** A sentence that shows a sense in use, and its translation. */
export type SenseExample = {
  readonly text: string;
  readonly translation?: string;
};

/** The longest `gloss` a form may have in the protocol (`senses.form_gloss`), in characters. */
export const MAX_FORM_GLOSS = 60;

/**
 * Ordered senses; `glosses` is a JSON array of strings (never empty), `see` a
 * JSON array of words with an entry, or null, `examples` a JSON array of
 * `SenseExample`s, or null, and `alsoPos` a JSON array of the source parts of
 * speech the sense is besides its entry's (JMdict's 番 "number (in a series)",
 * `n, n-suf`, is a noun's sense and also `suffix`), or null. `takes` is a
 * JSON array of the prepositions that say the word is meant in that sense,
 * each with the case and the nouns after it where those decide (Polish
 * `wyjść` "to get married": `za+acc!:someone`, as `takes.ts` reads them), or
 * null. `formGloss` is, for a grammar-file line that only says what a form of
 * another word is (`ging`, `see` `gehen`), the form in English ("went"), or
 * null.
 */
export const senses = sqliteTable(
  "senses",
  {
    entryId: integer("entry_id").notNull(),
    idx: integer("idx").notNull(),
    glosses: text("glosses", { mode: "json" })
      .$type<ReadonlyArray<string>>()
      .notNull(),
    see: text("see", { mode: "json" }).$type<ReadonlyArray<string>>(),
    examples: text("examples", { mode: "json" }).$type<
      ReadonlyArray<SenseExample>
    >(),
    alsoPos: text("also_pos", { mode: "json" }).$type<ReadonlyArray<string>>(),
    takes: text("takes", { mode: "json" }).$type<ReadonlyArray<string>>(),
    formGloss: text("form_gloss"),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.idx] })],
);

/**
 * Ordered, deduplicated pronunciation data. `ipa` and `audio` rows become the
 * protocol's `pron.ipa[]` / `pron.audio[]`; at most one `reading` per entry.
 */
export const pronunciations = sqliteTable(
  "pronunciations",
  {
    entryId: integer("entry_id").notNull(),
    idx: integer("idx").notNull(),
    kind: text("kind").$type<PronKind>().notNull(),
    value: text("value").notNull(),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.idx] })],
);

/** `entries.source_pos` of entries from a language's grammar file. */
export const GRAMMAR_SOURCE_POS = "grammar";

/** `entries.source_pos` of entries from a language's numerals file. */
export const NUMERAL_SOURCE_POS = "numeral";

/** Where a `forms` row came from. The first writer wins (INSERT OR IGNORE). */
export const FormSource = {
  /** the entry's own headword */
  Lemma: 0,
  /** listed in the lemma's `forms` array (inflection table, head forms) */
  Inflection: 1,
  /** fallback: a separate "X is a form of Y" entry pointing at the lemma */
  FormOf: 2,
  /**
   * an abbreviation without its period (`bzw` -> `bzw.`), which tokenizers
   * drop; only for spellings that reach nothing else
   */
  Abbreviation: 3,
  /**
   * a form spelled another common way, ranked after the forms really spelled
   * so: an optional letter written plainly (`все` for `всё`, see
   * `optionalLetters`), or an abbreviation without its spaces (`z.B.`)
   */
  LetterVariant: 4,
  /**
   * a declined comparative or superlative that isn't its base plus an ending
   * (`größte`, `beste`, `jüngeren`), on the entry for that degree; it stays a
   * form of the base too, which comes first
   */
  Degree: 5,
  /**
   * a kana spelling whose page only points at its lemmas in kanji (Japanese
   * soft redirects: `つまり` -> `詰まり`), for a word with no entry of its own;
   * it is the word itself, so it ranks with the lemma
   */
  Redirect: 6,
  /**
   * a form of the entry that another entry shows instead, a word spelled from
   * it (`derivedWords`: `izmantojot` on `izmantot`) or, for an entry of only
   * out-of-use senses, any other with the form: lookups of the form skip this
   * row, phrase matching counts it, so `ņēmis vērā` finds `ņemt vērā`
   */
  Spelled: 7,
} as const;
export type FormSource = (typeof FormSource)[keyof typeof FormSource];

/**
 * Deinflection index: normalized surface form -> entry. The lemma itself is a
 * row too, so a lookup is a single primary-key prefix scan on `lookupKey(word)`.
 * The composite primary key makes duplicates impossible; writers use
 * `INSERT OR IGNORE` and let SQLite drop them.
 */
export const forms = sqliteTable(
  "forms",
  {
    form: text("form").notNull(),
    entryId: integer("entry_id").notNull(),
    source: integer("source").$type<FormSource>().notNull(),
    /**
     * What the form is in the entry's grammar (`gen sg, acc sg`), or null;
     * see `@dict/core/formGrammar`.
     */
    grammar: text("grammar"),
    /**
     * How the form is said (`import.markedForms`: `руки́`), or null when no
     * dictionary says; see `@dict/core/marks`.
     */
    marks: text("marks"),
  },
  (t) => [primaryKey({ columns: [t.form, t.entryId] })],
);

/**
 * How a form that is not the headword sounds, from its own page (`ging`:
 * `/ɡɪŋ/`), for the entry it is a form of. `marks` is the way of saying it
 * that is meant, as `forms.marks` writes it (`руки` is `4́` or `2́`), or ""
 * where a form is said in one way. `ipa` and `audio` are JSON arrays, or null.
 */
export const formPronunciations = sqliteTable(
  "form_pronunciations",
  {
    form: text("form").notNull(),
    entryId: integer("entry_id").notNull(),
    marks: text("marks").notNull(),
    ipa: text("ipa", { mode: "json" }).$type<ReadonlyArray<string>>(),
    audio: text("audio", { mode: "json" }).$type<ReadonlyArray<string>>(),
  },
  (t) => [primaryKey({ columns: [t.form, t.entryId, t.marks] })],
);

/**
 * Forms an archaic entry (`Style=Arch`) shares with a word in use, which
 * only a lookup of the form reads, after the words in use: `tuszę` is
 * `tusza` "carcass", then `tuszyć` "to hope". Phrases, separable verbs and
 * the other sentence features never see them. Only for spaced languages.
 */
export const archaicForms = sqliteTable(
  "archaic_forms",
  {
    form: text("form").notNull(),
    entryId: integer("entry_id").notNull(),
    /** As `forms.grammar`. */
    grammar: text("grammar"),
  },
  (t) => [primaryKey({ columns: [t.form, t.entryId] })],
);

/**
 * How the dictionary's compounds read a modifier, from their etymologies
 * (`Rechtsform` is `Recht` + `-s-` + `Form`, so `rechts` reads `Recht`): one
 * row per compound and reading. A compound splitter orders a modifier's
 * readings by how many compounds read it so, leaving out the word it splits.
 * Only for languages that compound words (`compounds` without `stemEndings`).
 */
export const modifiers = sqliteTable(
  "modifiers",
  {
    /** `lookupKey` of the modifier as the compound writes it, linker included. */
    form: text("form").notNull(),
    /** `lookupKey` of the compound. */
    word: text("word").notNull(),
    /** The entry of the word the etymology names. */
    entryId: integer("entry_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.form, t.word, t.entryId] })],
);

/**
 * Senses an entry no longer has as a word of its own (Wiktionary's archaic and
 * obsolete senses), which compounds still use (`Wehr` "defence" in
 * `Gegenwehr`). Lookups of the word leave them out; a compound's part shows
 * them after its other senses. Only for languages that compound words.
 */
export const oldSenses = sqliteTable(
  "old_senses",
  {
    entryId: integer("entry_id").notNull(),
    idx: integer("idx").notNull(),
    glosses: text("glosses", { mode: "json" })
      .$type<ReadonlyArray<string>>()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.idx] })],
);

/**
 * The DDL, kept by hand in `spec/dictionary/schema.sql` so that it is data any
 * implementation can read. `schema.test.ts` checks it matches the Drizzle
 * tables above. Read on demand: only the importer creates files.
 */
export const SCHEMA_SQL = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "spec",
  "dictionary",
  "schema.sql",
);
export const readDDL = (): string => readFileSync(SCHEMA_SQL, "utf8");

export const schema = {
  meta,
  entries,
  senses,
  pronunciations,
  forms,
  formPronunciations,
  archaicForms,
  modifiers,
  oldSenses,
};
