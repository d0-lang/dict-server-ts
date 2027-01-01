import type { FeatureName } from "@dict/core/features";
import {
  type Language,
  type Pair,
  pairSettings,
  type Supplement,
} from "@dict/core/language";

/**
 * Per-language import rules, read from `languages/<lang>/language.toml`
 * (`importRules`); rules shared by every language are in `rules.ts`.
 *
 * `rules.ts` and `pos.ts` were written against Polish data, so check them on a
 * real extract when adding a language too.
 */
export type LanguageRules = {
  /** wiktextract `lang_code` of the source language. */
  readonly code: string;
  /** Language name, as in the `#Polish` anchors of wiktextract links. */
  readonly name: string;
  /** Target (gloss) language of the pair being imported (`lv` for `lv_lv`). */
  readonly target: string;
  /** Where the pair's entries come from (`Pair.source`). */
  readonly source: Pair["source"];
  /** Whether the grammar, numerals and cards files are read (`Pair.grammarFiles`). */
  readonly grammarFiles: boolean;
  /** Senses keep their examples (`Pair.examples`). */
  readonly examples: boolean;
  /** Grammar lines' examples are the senses' own (`Pair.grammarExamples`). */
  readonly grammarExamples: boolean;
  /** The glosses are definitions (`Pair.definitions`). */
  readonly definitions: boolean;
  /** The gloss of a reflexive spelled with `reflexiveSuffix`, in the target language ("reflexive of"). */
  readonly reflexiveGloss: string;
  /**
   * Historical stages of the language. A sense, form or pronunciation is dropped
   * when its tags contain every tag of a stage. Each stage is a list because
   * wiktextract splits "Middle Polish" into the tags "Middle" and "Polish".
   */
  readonly historicalStages: ReadonlyArray<ReadonlyArray<string>>;
  /**
   * `note` values on `sounds` that still mean the standard pronunciation
   * (other notes are regional variants, kept only when nothing else exists).
   */
  readonly standardPronNotes: ReadonlyArray<string>;
  /** `import.homePronTags`: the accent taken where every pronunciation names a region. */
  readonly homePronTags?: ReadonlyArray<string>;
  /** `import.ipaAlsoReplacing`: what spells a second pronunciation to keep from the first. */
  readonly ipaAlsoReplacing?: Language["import"]["ipaAlsoReplacing"];
  /** `import.ipaAccents`: the first phonemic pronunciation of each accent, by its tags. */
  readonly ipaAccents?: ReadonlyArray<ReadonlyArray<string>>;
  /** Recordings of the word alone, taken before the others (Lingua Libre's): see `import.wordRecordings`. */
  readonly wordRecordings?: Language["import"]["wordRecordings"];
  /**
   * Letters that running text may write as another letter (`ё` as `е`), as
   * `[letter, plain]` pairs. Every form with `letter` is also indexed with
   * `plain`, ranked after the forms really spelled that way.
   */
  readonly optionalLetters?: ReadonlyArray<readonly [string, string]>;
  /** `headword.articles`: the derived pass writes them where a sense names a noun. */
  readonly articles?: Language["headword"]["articles"];
  /** `headword.articlesBefore`: the ones that depend on the word's start. */
  readonly articlesBefore?: Language["headword"]["articlesBefore"];
  /** `headword.otherArticles`: a lemma that starts with one gets no other. */
  readonly otherArticles?: Language["headword"]["otherArticles"];
  /** `headword.elision`: how those articles elide (`l'eau`). */
  readonly elision?: Language["headword"]["elision"];
  /** `context.reflexiveParticles`: a sense may name a reflexive verb without its particle. */
  readonly reflexiveParticles?: ReadonlyArray<string>;
  /** The language has `context.analyzer`, whose lookups read every forms row. */
  readonly analyzed?: boolean;
  /** `formGrammar`: case and number on a noun's table forms. */
  readonly formGrammar?: Language["formGrammar"];
  /**
   * Form tags that mark a misparsed table in this language's data, so the row
   * is dropped. Per language: Polish adjective tables carry
   * `error-unrecognized-form` on real forms.
   */
  readonly untrustedFormTags?: ReadonlyArray<string>;
  /**
   * Show the lemma with its stress marks: the headword's `canonical` form,
   * when it spells the same word (`соба́ка` for `собака`). Lookups still
   * match unstressed text, since `lookupKey` drops the marks.
   */
  readonly stressedLemmas?: boolean;
  /** Forms keep the stress marks the dump writes on them (`forms.marks`). */
  readonly markedForms?: boolean;
  /** The file says what an entry's forms are and how they sound, for the protocol's `forms`. */
  readonly formLines?: boolean;
  readonly shortForMeanings?: boolean;
  /** With `headwordInflections`, an adjective's or determiner's headword genders are forms too (`bancaria` of `bancario`). */
  readonly headwordGenders?: boolean;
  /** Forms are also indexed without the stress marks before their last letter (`bisógna` -> `bisogna`). */
  readonly unmarkedStressForms?: boolean;
  /** Declined forms of adjectival participles, which tables list in the nominative only. */
  readonly participleDeclension?: {
    readonly tags: ReadonlyArray<string>;
    readonly ending: string;
    readonly endings: ReadonlyArray<string>;
    readonly onlyNew: boolean;
    readonly sharedWithParticiple: boolean;
  };
  /** Declined forms of the noun made from a verb, which tables list in the nominative only (`wytrzymania`). */
  readonly verbalNounDeclension?: Language["import"]["verbalNounDeclension"];
  /** Words spelled from another by a rule (`runāšana` from `runāt`): see `derivedWords`. */
  readonly derivedWords?: ReadonlyArray<DerivedWordRule>;
  /** Words whose declined forms lookups find from the dictionary form (`runātajā` -> `runāts`): see `Language`'s `declinedEndings`. */
  readonly declinedEndings?: Language["declinedEndings"];
  /** Forms of a word without a table, spelled from its lemma (`arhitektūras`): see `declinedForms`. */
  readonly declensions?: ReadonlyArray<{
    readonly pos: string;
    readonly gender?: string;
    readonly ending: string;
    readonly endings: ReadonlyArray<string>;
  }>;
  /** Forms learned with the lemma, by the word's grammar (`likt (liek, lika)`): see `principalPartsOf`. */
  readonly principalParts?: Language["import"]["principalParts"];
  /** Form-gloss openings that keep an entry of their own (`passive`, `active participle`): see `isOwnEntryGloss`. */
  readonly ownEntryForms?: ReadonlyArray<string>;
  /** Words that may make up a gloss opening that only names another word's form (`Yang-vowel form of -어서`): see `languagePointerTarget`. */
  readonly pointerWords?: ReadonlyArray<string>;
  /** Glosses that only name the word a form is made of (`compound of the infinitive usare with lo`): see `formGloss`. */
  readonly formGlosses?: Language["import"]["formGlosses"];
  /** Form tags that mark the headword's reading (Korean `romanization`), where it has no ruby. */
  readonly readingTags?: ReadonlyArray<string>;
  /** Reflexive verbs spelled with a suffix from the verb's table (`sākt` -> `sākties`, `sākās`): see `suffixReflexive`. */
  readonly reflexiveSuffix?: {
    readonly infinitive: {
      readonly ending: string;
      readonly reflexive: string;
    };
    readonly rules: ReadonlyArray<{
      readonly tags: ReadonlyArray<string>;
      readonly ending: string;
      readonly reflexive: string;
      readonly keepsShared?: boolean;
    }>;
  };
  /** Reflexive senses become an entry with the particle before or after the lemma (`bawić się`), or written onto it (`levantarse`). */
  readonly reflexive?: "before" | "after" | "suffix";
  /** The particle of a sense labelled only `reflexive` (French `se`). */
  readonly reflexiveParticle?: string;
  /** `reflexive, intransitive` says the reflexive alone (`quedarse`). */
  readonly reflexiveIntransitive?: boolean;
  /** Forms of a reflexive spelled from its verb's table (`me lève`): see `reflexiveTableForms`. */
  readonly reflexiveForms?: Language["import"]["reflexiveForms"];
  /** Without a table, the headword line's cases and numbers are forms (`structures` for `structure`). */
  readonly headwordInflections?: boolean;
  /** A verb form's chain goes on through a word with no verb entry (`partie` -> `parti` -> `partir`). */
  readonly verbChainsThroughEntries?: boolean;
  /** Links a page has by mistake from another word's are dropped (`fatiguée` of `parlé`). */
  readonly dropMistakenLinks?: boolean;
  /** Data read besides Wiktionary (`jmdict`, `frequencywords`). */
  readonly supplements?: ReadonlyArray<Supplement>;
  /** How many times as common a word must be to rank before a word spelled as the form (`moreCommonThanSpelled`). */
  readonly moreCommonThanSpelled?: number;
  /** "verbal noun of X" after the word's meanings (`import.meaningsFirst`). */
  readonly meaningsFirst?: boolean;
  /** Nouns for one item keep apart from the noun for many (`import.singleItems`). */
  readonly singleItems?: Language["import"]["singleItems"];
  /** Lookups order a form's words by how common they are (`mostCommonFirst`). */
  readonly mostCommonFirst?: boolean;
  /** Words written onto others (`attached`): the word counts are split by it. */
  readonly attached?: Language["attached"];
  /** The supplement as the main source: its senses replace Wiktionary's for a word both have (`supplementFirst`). */
  readonly supplementFirst?: boolean;
  /** The supplement's senses on Wiktionary's entries of the same headword and part of speech (`supplementSenses`). */
  readonly supplementSenses?: boolean;
  /** wiktextract parts of speech whose lines are not imported (Japanese `syllable`). */
  readonly skippedPos?: ReadonlyArray<string>;
  /** wiktextract parts of speech whose inflection tables are not indexed (Japanese `suffix`), unless the word is in `grammarWords`. */
  readonly formlessPos?: ReadonlyArray<string>;
  /** Inflection templates of a historical stage (Japanese `ja-conj-bungo`): a `formlessPos` line with only these stays formless, grammar file or not. */
  readonly historicalTables?: ReadonlyArray<string>;
  /** `lookupKey`s of the grammar file's words, set by the importer. */
  readonly grammarWords?: ReadonlySet<string>;
  /** This language's tags that give a headword feature, for any part of speech (`godan`, `-na`). */
  readonly featureTags?: Readonly<
    Record<string, readonly [FeatureName, string]>
  >;
  /** Tell plural-only nouns Wiktionary doesn't tag (Italian `soldi`). */
  readonly untaggedPlurals?: boolean;
  /** Wiktionary categories that give a noun a headword feature (French aspirated h). */
  readonly featureCategories?: Readonly<
    Record<string, readonly [FeatureName, string]>
  >;
  /** What tells a noun or a name for a person (`Referent=Person`). */
  readonly people?: {
    readonly tag?: string;
    readonly categories: ReadonlyArray<string>;
  };
  /** Senses say which preposition goes with them (`prepositionNotes.ts`). */
  readonly prepositionNotes?: Language["import"]["prepositionNotes"];
  /** Head template name -> what the lemma gets added (`ja-verb-suru` -> `する`). */
  readonly lemmaSuffixes?: Readonly<Record<string, string>>;
  /** Form tags naming the word in the other script (Chinese `Simplified-Chinese`): such forms are lemmas too. */
  readonly otherScriptTags?: ReadonlyArray<string>;
  /** Every headword-line alternative is a marked spelling, not a form (Chinese variant characters). */
  readonly markedAlternatives?: boolean;
  /** Varieties its readers don't use: see `isOtherVariety`. */
  readonly varieties?: {
    readonly others: ReadonlyArray<string>;
    readonly keep: ReadonlyArray<string>;
    readonly later?: ReadonlyArray<string>;
    readonly laterNotWith?: ReadonlyArray<string>;
  };
  /** Whole tag sets of the sounds that give the reading (Chinese `Mandarin` + `Pinyin`). */
  readonly readingSounds?: ReadonlyArray<ReadonlyArray<string>>;
  /** Tags the standard pronunciation has, all of them (Chinese `Mandarin`, `Standard-Chinese`). */
  readonly standardPronTags?: ReadonlyArray<string>;
  /** Sense tags shown in brackets before the gloss (`(literary) to go`). */
  readonly glossLabels?: ReadonlyArray<string>;
  /** The language compounds words (`compounds` without `stemEndings`): its compounds' modifiers are written (`modifiers`). */
  readonly wordCompounds?: boolean;
};

/** One `import.derivedWords` rule, as `packages/core/src/language.ts` describes it. */
export type DerivedWordRule = {
  readonly kind: string;
  readonly of: string;
  readonly gender?: string;
  readonly row?: ReadonlyArray<string>;
  readonly ending: string;
  readonly unlessEnding: ReadonlyArray<string>;
  readonly unlessFormOf?: { readonly pos: string; readonly feature: string };
  readonly unlessTags: ReadonlyArray<string>;
  readonly lastRow: boolean;
  readonly prefix: string;
  readonly stemRow?: {
    readonly tags: ReadonlyArray<string>;
    readonly ending: string;
  };
  readonly shifts: ReadonlyArray<readonly [string, string]>;
  readonly lemma?: string;
  readonly lemmaShifts: ReadonlyArray<readonly [string, string]>;
  readonly endings: ReadonlyArray<string>;
  readonly keepDeclined: ReadonlyArray<string>;
  readonly pos: string;
  readonly features: Readonly<Record<string, string>>;
  readonly gloss: string;
  readonly meanings: "brief" | "link" | "same";
  readonly showsBase: boolean;
};

/**
 * The import rules of a language record (`languages/<lang>/language.toml`),
 * flat, as the transform reads them.
 */
export const importRules = (language: Language): LanguageRules => {
  const pair = pairSettings(language);
  const gloss = (english: string) => pair.glosses[english] ?? english;
  return {
    code: language.code,
    name: language.name,
    target: language.target,
    source: pair.source,
    grammarFiles: pair.grammarFiles,
    examples: pair.examples,
    grammarExamples: pair.grammarExamples,
    definitions: pair.definitions,
    moreCommonThanSpelled: pair.moreCommonThanSpelled,
    mostCommonFirst: pair.mostCommonFirst,
    attached: language.attached,
    reflexiveGloss: gloss("reflexive of"),
    ...language.import,
    derivedWords: language.import.derivedWords.map((rule) => ({
      ...rule,
      gloss: gloss(rule.gloss),
    })),

    optionalLetters: language.optionalLetters,
    declinedEndings: language.declinedEndings,
    articles: language.headword.articles,
    articlesBefore: language.headword.articlesBefore,
    otherArticles: language.headword.otherArticles,
    elision: language.headword.elision,
    reflexiveParticles: language.context.reflexiveParticles,
    analyzed: language.context.analyzer !== undefined,
    formGrammar: language.formGrammar,
    wordCompounds:
      language.compounds !== undefined &&
      language.compounds.stemEndings === undefined,
  };
};

export const languagePair = (rules: LanguageRules): string =>
  `${rules.code}_${rules.target}`;

/**
 * Whether the tags mark a variety the language's readers don't use
 * (`varieties`): one of `others`, and none of `keep` or `later` (Cantonese,
 * but not "literary or Hakka"); `later` with one of `laterNotWith` doesn't
 * count (著 "famous", Jin and Taiwanese Mandarin).
 */
export const isOtherVariety = (
  rules: LanguageRules,
  tags: ReadonlyArray<string> = [],
): boolean =>
  rules.varieties !== undefined &&
  tags.some((t) => rules.varieties!.others.includes(t)) &&
  !tags.some((t) => rules.varieties!.keep.includes(t)) &&
  !(
    isLaterVariety(rules, tags) &&
    !tags.some((t) => (rules.varieties!.laterNotWith ?? []).includes(t))
  );

/**
 * Whether the tags mark a variety kept after the word's other senses
 * (`varieties.later`: Taiwanese Mandarin).
 */
export const isLaterVariety = (
  rules: LanguageRules,
  tags: ReadonlyArray<string> = [],
): boolean => tags.some((t) => (rules.varieties?.later ?? []).includes(t));

/** Whether the tags mark a historical stage of the language. */
export const isHistorical = (
  rules: LanguageRules,
  tags: ReadonlyArray<string> = [],
): boolean =>
  rules.historicalStages.some((stage) => stage.every((t) => tags.includes(t)));
