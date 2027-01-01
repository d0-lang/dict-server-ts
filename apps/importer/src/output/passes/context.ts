import type { Database, Statement } from "bun:sqlite";
import type { LanguageRules } from "../../transform/languages.ts";
import type { Degree } from "../../transform/rules.ts";
import type { DerivedSense, ImportEntry } from "../../transform/types.ts";
import type { WriterCounts } from "../store.ts";

/** How many steps to follow from a word to the word that has an entry or meaning. */
export const MAX_CHAIN_STEPS = 3;

/** A soft redirect: `form` (a lookup key) spells the words `targets`. */
export type Redirect = {
  readonly form: string;
  readonly targets: ReadonlyArray<string>;
};

/** What a sense needs to write another word as `see` shows it. */
export type Naming = Pick<
  LanguageRules,
  | "articles"
  | "articlesBefore"
  | "otherArticles"
  | "elision"
  | "reflexiveParticles"
>;

/**
 * What the passes `finish` runs share with the writer: the open file, its
 * prepared statements, the counts, and what `writeEntry` collected for after
 * the last batch.
 */
export type WriterContext = {
  readonly sqlite: Database;
  readonly redirects: ReadonlyArray<Redirect>;
  readonly counts: WriterCounts;
  readonly insertSense: Statement;
  readonly insertForm: Statement;
  /** Add Wiktionary pages to those an entry credits (`entries.pages`), after its own. */
  readonly addPages: (id: number, pages: Iterable<string>) => void;
  /** Gives how the forms of one entry are said to another that takes them (`formMarks.ts`). */
  readonly moveMarks: (from: number, to: number) => void;
  readonly optionalLetters: ReadonlyArray<readonly [string, string]>;
  /** The labels of a `joined` set (`formGrammar.tagged`): who does a verb. */
  readonly joinedLabels: ReadonlySet<string>;
  /** Whether `key` is the lemma of an entry that isn't out of use. */
  readonly hasEntry: (key: string) => boolean;
  /** Each reflexive entry's verb, a lookup key (`creerse` -> `creer`). */
  readonly reflexiveVerbs: ReadonlyMap<number, string>;
  readonly verbalNouns: ReadonlyArray<{ form: string; entryId: number }>;
  /** Declined participles, indexed only where no other entry has the form. */
  readonly participleForms: ReadonlyArray<{ form: string; entryId: number }>;
  /** A participle's own adjective or noun doesn't block its declined forms (`participleDeclension.sharedWithParticiple`). */
  readonly participlesSharedWithOwn: boolean;
  /** A verb form's chain goes on through a word with no verb entry (`verbChainsThroughEntries`). */
  readonly verbChainsThroughEntries: boolean;
  /** Soft redirects spell the word in the other script: lemmas, wherever they point (`otherScriptTags`). */
  readonly otherScript: boolean;
  readonly naming: Naming;
  /** The glosses are definitions, quoted whole in derived senses (`Pair.definitions`). */
  readonly definitions: boolean;
  /** entry id -> gloss -> its derived sense */
  readonly derivedByEntry: ReadonlyMap<
    number,
    ReadonlyMap<string, DerivedSense>
  >;
  /** entry id -> forms its table tags comparative or superlative -> the degree, if only one */
  readonly degreeFormsByEntry: ReadonlyMap<
    number,
    ReadonlyMap<string, Degree | undefined>
  >;
};

/**
 * Entries the dump gives that are written after it, once every line's own
 * entries are in (`writeBatch` collects them, `finish` writes them).
 */
export type Later = {
  /** Entries of a historical stage's senses alone, for words with no other entry. */
  readonly historicalEntries: Array<ImportEntry>;
  /** Entries of out-of-use senses (`TransformResult.outOfUseEntries`). */
  readonly outOfUseEntries: Array<ImportEntry>;
  /** Entries of only `varieties.later` senses, so they rank last among the word's. */
  readonly laterEntries: Array<ImportEntry>;
  /** Reflexives spelled from a verb's table (`sākties`), written where the word has none. */
  readonly suffixReflexives: Array<ImportEntry>;
  /** Words spelled from another by `derivedWords` (`runāšana`), written after the reflexives where the word has none. */
  readonly spelledWords: Array<ImportEntry>;
};
