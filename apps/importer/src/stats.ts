import type { SenseTally } from "./source/jmdictSenses.ts";
import type { TransformResult } from "./transform/types.ts";

export type ImportStats = {
  readonly pair: string;
  readonly input: string;
  readonly out: string;
  readonly linesScanned: number;
  readonly languageLines: number;
  readonly invalidLines: number;
  readonly entries: number;
  readonly mergedLines: number;
  readonly linesWithoutEntry: number;
  readonly senses: number;
  readonly skippedSenses: {
    archaic: number;
    obsolete: number;
    historicalStage: number;
    otherVariety: number;
    noGloss: number;
    placeholder: number;
  };
  readonly pronunciations: number;
  readonly droppedForms: number;
  readonly forms: {
    lemma: number;
    inflection: number;
    formOf: number;
    abbreviation: number;
    letterVariant: number;
  };
  readonly formOfLinks: number;
  /** Links dropped as copied from another word's page (`fatiguée` of `parlé`). */
  readonly mistakenLinks: number;
  readonly formOfUnresolved: number;
  readonly historicalEntries: number;
  /** "short for X: meaning" glosses kept as senses, X having no entry. */
  readonly shortForSenses: number;
  /** Out-of-use senses kept for compounds' parts (`old_senses`). */
  readonly oldSenses: number;
  /** Entries of out-of-use senses alone, for words nothing else answers. */
  readonly outOfUseEntries: number;
  readonly derivedCopied: number;
  readonly derivedBare: number;
  /** Comparative-only entries folded into the same word's other entry. */
  readonly degreeMerged: number;
  /** Comparative-only entries spelled like a plain form of their base, left to the base. */
  readonly degreeDropped: number;
  /** Irregular declined comparatives and superlatives that also reach their degree entry (`größte` -> `größten`). */
  readonly degreeForms: number;
  /** Declined participles indexed where no other entry had the form (`ausgelegte`). */
  readonly participleForms: number;
  readonly seeLinks: number;
  /** Entries from `languages/<lang>/grammar.tsv`. */
  readonly grammarEntries: number;
  /** `+` grammar lines with no entry to add to, which replace like plain ones: a wrong part of speech, or a word Wiktionary lacks. */
  readonly grammarUnmatched: number;
  /** Wiktionary grammar-word `forms` rows those entries replaced. */
  readonly grammarReplaced: number;
  /** Lines of `languages/<lang>/firstSenses.tsv` whose sense the dump doesn't have. */
  readonly firstSensesUnmatched: number;
  /** Words a rule opens on an entry they don't have (`usualWords`, `context.wordRule`), so the rule does nothing. */
  readonly readingsUnmatched: ReadonlyArray<string>;
  /** Reflexive verbs spelled from a verb's table (`reflexiveSuffix`: `sākties`). */
  readonly suffixReflexives: number;
  /** Words spelled from another by a rule (`derivedWords`: `runāšana`, `zupiņa`). */
  readonly derivedWords: number;
  /** Abbreviations also reachable without their period (`bzw` -> `bzw.`). */
  readonly abbreviations: number;
  /** Forms also indexed with an optional letter written plainly (`все` -> `всё`). */
  readonly letterVariants: number;
  /** Spaced abbreviations also indexed without the spaces (`z. B.` -> `z.B.`). */
  readonly unspacedAbbreviations: number;
  readonly redirectForms: number;
  /** Entries a supplement (JMdict) added for words Wiktionary lacks. */
  readonly supplementEntries: number;
  /** With `supplementFirst`: Wiktionary entries given JMdict's senses, and JMdict entries added. */
  readonly supplementFirst?: {
    readonly replaced: number;
    readonly added: number;
  };
  /** With `supplementSenses`: Wiktionary entries given KRDict's senses, and KRDict entries added under their headwords. */
  readonly supplementSenses?: {
    readonly replaced: number;
    readonly added: number;
  };
  /** Entries given a frequency from JMdict's priority tags, without word counts. */
  readonly priorityFrequencies: number;
  /** Common kanji words' kana spellings ranked as the word itself (JMdict `uk`). */
  readonly kanaSpellings: number;
  /** What became of JMdict's sense decisions (`senses.tsv`), when the language has them. */
  readonly senseDecisions?: SenseTally;
  /** Entries for a spelling a kana word's sense notes name (採る of とる). */
  readonly spellingEntries: number;
  /** Most repeated parent glosses across words, to spot new templates by eye. */
  readonly topParentGlosses: ReadonlyArray<{
    readonly gloss: string;
    readonly words: number;
  }>;
  readonly fileBytes: number;
  readonly seconds: number;
};

/** Running totals for what the stream read and the transform discarded. */
export const makeTally = () => ({
  linesScanned: 0,
  languageLines: 0,
  invalidLines: 0,
  linesWithoutEntry: 0,
  droppedForms: 0,
  skippedSenses: {
    archaic: 0,
    obsolete: 0,
    historicalStage: 0,
    otherVariety: 0,
    noGloss: 0,
    placeholder: 0,
  },
  parentGlosses: new Map<string, number>(),
});
export type Tally = ReturnType<typeof makeTally>;

export const topParentGlosses = (tally: Tally, limit = 15) =>
  [...tally.parentGlosses]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([gloss, words]) => ({ gloss, words }));

export const tallyResult = (tally: Tally, result: TransformResult) => {
  if (result.entry === undefined && result.reflexiveEntries === undefined) {
    tally.linesWithoutEntry++;
  }
  tally.skippedSenses.archaic += result.skippedSenses.archaic;
  tally.skippedSenses.obsolete += result.skippedSenses.obsolete;
  tally.skippedSenses.historicalStage +=
    result.skippedSenses["historical-stage"];
  tally.skippedSenses.otherVariety += result.skippedSenses["other-variety"];
  tally.skippedSenses.noGloss += result.skippedSenses["no-gloss"];
  tally.skippedSenses.placeholder += result.skippedSenses.placeholder;
  tally.droppedForms += result.droppedForms;
  for (const gloss of result.parentGlosses) {
    tally.parentGlosses.set(gloss, (tally.parentGlosses.get(gloss) ?? 0) + 1);
  }
};
