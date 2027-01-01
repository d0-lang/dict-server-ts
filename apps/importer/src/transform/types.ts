import type { FormReading, MarkedReading } from "./formGrammar.ts";
import type { PronKind, SenseExample, UdPos } from "@dict/core/schema";
import type { Degree, SkippedSenseReason } from "./rules.ts";
import type { WiktextractEntry } from "../source/wiktextract.ts";
import type { CompoundModifier } from "./compounds.ts";

/** One sense of an entry: a parent gloss first, then what was nested under it. */
export type ImportSense = {
  readonly glosses: ReadonlyArray<string>;
  /** Sentences that show it in use, at most three (`Pair.examples`). */
  readonly examples?: ReadonlyArray<SenseExample>;
  /** Words a "synonym of" gloss points at; the writer keeps those with an entry. */
  readonly see: ReadonlyArray<string>;
  /** Source parts of speech the sense is besides its entry's (`senses.also_pos`). */
  readonly alsoPos?: ReadonlyArray<string>;
};

/** A dictionary entry ready to be written. */
export type ImportEntry = {
  readonly lemma: string;
  /** The Wiktionary page the entry comes from (wiktextract's `word`), credited in lookups. */
  readonly page: string;
  readonly pos: UdPos;
  readonly sourcePos: string;
  readonly etymology: number;
  readonly senses: ReadonlyArray<ImportSense>;
  readonly pronunciations: ReadonlyArray<{
    readonly kind: PronKind;
    readonly value: string;
  }>;
  /** Normalized (`lookupKey`) inflected forms, lemma excluded, deduplicated. */
  readonly forms: ReadonlyArray<string>;
  /** What forms are in the grammar (`бра́ту` `dat sg`, `formGrammar`), lemma included. */
  readonly formReadings?: ReadonlyArray<FormReading>;
  /** How forms are said (`import.markedForms`), lemma included. */
  readonly marked?: ReadonlyArray<MarkedReading>;
  /** Senses whose gloss only names another word; the writer adds its meaning. */
  readonly derived: ReadonlyArray<DerivedSense>;
  /** Normalized verbal nouns from the table, used only if they have no entry. */
  readonly verbalNouns: ReadonlyArray<string>;
  /**
   * Declined forms of the table's participles, with
   * `participleDeclension.onlyNew`: used only where no other entry has the
   * form, so `bestehende` stays `bestehend`'s.
   */
  readonly participleForms?: ReadonlyArray<string>;
  /**
   * Normalized forms the table only ever tags comparative or superlative
   * (`besser`; not `neuer`, also a plain form of `neu`), with that degree when
   * the table gives only one (`größere` comparative, `größte` superlative).
   */
  readonly degreeForms?: ReadonlyArray<DegreeForm>;
  /** The headword's grammar as a UD feature string (`Gender=Masc`), for nouns and verbs. */
  readonly features?: string;
  /** A noun or a name for a person (`import.people`). Apart from `features`, by which lines of one word are told apart. */
  readonly person?: true;
  /** The forms learned with the lemma (`import.principalParts`): `liek`, `lika` of `likt`. Empty where they follow from it. */
  readonly principalParts?: ReadonlyArray<string>;
  /**
   * For a word `derivedWords` spelled (`izmantojot`), its base as shown
   * (`izmantot`), its part of speech, and the features the rule gives: the
   * base gives up the word's forms, and a dump entry for the word that names
   * the base gets the features.
   */
  readonly spelledFrom?: {
    readonly base: string;
    readonly pos: string;
    readonly features?: string;
    /** The base's forms it keeps showing (`plainForms`). */
    readonly plain: ReadonlyArray<string>;
    /** Its declined forms that lookups find from its lemma, which the base gives up (`SpelledWord.declined`). */
    readonly declined?: ReadonlyArray<string>;
    /** It isn't written where its spelling is a form of such a word (`derivedWords.unlessFormOf`). */
    readonly unlessFormOf?: { readonly pos: string; readonly feature: string };
  };
  /** Found by `forms` only, not by its lemma (`derivedWords.showsBase`: `palikt` with `deb`, by `jāpaliek`). */
  readonly formsOnly?: true;
  /** A verb whose page has a present tense of its own: no participle page has one. */
  readonly conjugates?: true;
  /** Of a spelled reflexive: forms it gets even when another entry has them. */
  readonly sharedForms?: ReadonlyArray<string>;
  /** `features` are final: no earlier line's grammar is taken over. */
  readonly settledFeatures?: true;
  /** Of an out-of-use entry: none of its senses is obsolete (`outOfUseEntries`). */
  readonly archaicOnly?: true;
  /** For a reflexive entry (`bawić się`), the verb it belongs to (`bawić`). */
  readonly reflexiveOf?: string;
  /**
   * Of a reflexive, forms with its pronoun (`me lève`, `levántate`,
   * `reflexiveForms`): its own, not shared with its verb as `forms` are.
   */
  readonly reflexiveForms?: ReadonlyArray<string>;
  /**
   * The word before `lemmaSuffixes` added to it (`勉強` of `勉強する`): found
   * as the lemma is, so a kana spelling's redirect reaches the verb too.
   */
  readonly bareLemma?: string;
  /**
   * The lemma in the language's other script (`otherScriptTags`: `学习` of
   * `學習`), normalized: found and ranked as the lemma is.
   */
  readonly scriptForms?: ReadonlyArray<string>;
};

/** A form a table tags comparative or superlative, and which of the two, if only one. */
export type DegreeForm = {
  readonly form: string;
  readonly degree?: Degree;
};

/** A sense like "diminutive of kotek", which needs the meaning of its base. */
export type DerivedSense = {
  readonly gloss: string;
  /** `lookupKey`s of the base words, in source order. */
  readonly bases: ReadonlyArray<string>;
  /**
   * The base's meanings as they are, instead of one sense with the gloss and
   * the short ones. See `derivedWords.meanings`.
   */
  readonly style?: "same";
};

/**
 * "X is a form of Y" taken from a `form-of` / `alt-of` sense, or from the table
 * of a word with no entry (`tańsi` in the table of `tańszy` -> `tani`). At the
 * end of the import it becomes a `forms` row `X -> Y` when Y exists, following
 * chains, as a fallback for forms missing from Y's inflection table.
 */
export type FormOfLink = {
  /** `lookupKey` of the word carrying the form-of sense. */
  readonly form: string;
  /** `lookupKey` of the lemma it points at. */
  readonly lemma: string;
  /**
   * The lemma as the sense writes it, when it names one (`a` of "contraction
   * of a + il"): of the entries `lemma` reaches, a link the part of speech
   * doesn't settle takes those spelled so (`resolveFormOf`).
   */
  readonly written?: string;
  readonly sourcePos: string;
  /**
   * From a gloss like "old dative of prosty" rather than a `form-of` tag. Weaker
   * evidence, so it only resolves to the same part of speech, and only when the
   * form doesn't already reach that lemma.
   */
  readonly pointer?: true;
  /**
   * From a spelling with a usage label (obsolete, dialectal, ...). It only
   * resolves when the form reaches no entry in any other way.
   */
  readonly marked?: true;
  /**
   * A form the lemma's own headword line labels out of use (`arme`, the
   * archaic plural of `arma`): marked, and it stays so though another page
   * links the two plainly (`armi` lists `arme` as its other spelling).
   */
  readonly outOfUse?: true;
  /** From an `alt-of` sense ("alternative form of bić się"): another word for the lemma, not a form copied from a page (`dropMistakenLinks`). */
  readonly altOf?: true;
  /**
   * The sense's own meaning, when its gloss gives one after the word it
   * points at ("short for Klausurarbeit: a formal written exam"): the word
   * keeps it as a sense if that word has no entry (`import.shortForMeanings`,
   * `keepShortForGlosses`).
   */
  readonly gloss?: string;
  /** What the form is in the word's grammar (`=command`), as its gloss (`import.formGlosses`) or its senses' tags (`formGrammar.tagged`) say: `voglio` is `=1st person` of `volere`, whose table writes only `vòglio`. */
  readonly reading?: string;
};

export type TransformResult = {
  /** Undefined when no sense survived (pure form-of entries, archaic-only words). */
  readonly entry: ImportEntry | undefined;
  /**
   * The entry to use if the word ends up with no other entry, for words whose
   * only senses belong to a historical stage (`książę`).
   */
  readonly historicalEntry?: ImportEntry;
  /**
   * Entries of the line's out-of-use senses alone (`судья`, tagged archaic),
   * the reflexive ones apart: written only where they are part of no other
   * entry, for the forms nothing else has (`isKeptWhenAlone`).
   */
  readonly outOfUseEntries?: ReadonlyArray<ImportEntry>;
  /**
   * An entry of only `varieties.later` senses (`著` "famous", Taiwanese
   * Mandarin), written after the whole dump so it ranks after the word's
   * other entries.
   */
  readonly laterEntry?: ImportEntry;
  /** The word's reflexive senses as entries of their own (`bawić się`), for `rules.reflexive`. */
  readonly reflexiveEntries?: ReadonlyArray<ImportEntry>;
  /**
   * The verb's reflexive spelled with a suffix (`sākties` from `sākt`), for
   * `rules.reflexiveSuffix`: written only if the dump gives the word no entry,
   * with the forms no other entry has.
   */
  readonly suffixReflexive?: ImportEntry;
  /**
   * Words spelled from this one by `rules.derivedWords` (`runāšana`, "verbal
   * noun of runāt"), and from its suffix reflexive: written only if the dump
   * gives the word no entry, with the forms no other entry has.
   */
  readonly derivedWords?: ReadonlyArray<ImportEntry>;
  /** For `rules.wordCompounds`: the line's compound modifier, from its etymology (`compoundModifier`). */
  readonly modifier?: CompoundModifier;
  readonly formOf: ReadonlyArray<FormOfLink>;
  /** For `import.markedForms`: how the forms of a line that is only links are said. */
  readonly linkMarks?: {
    readonly sourcePos: string;
    readonly marked: ReadonlyArray<MarkedReading>;
  };
  /** Distinct parent glosses of this line, to spot new templates across words. */
  readonly parentGlosses: ReadonlyArray<string>;
  readonly skippedSenses: Readonly<Record<SkippedSenseReason, number>>;
  readonly droppedForms: number;
  /** A soft redirect: the word (`form`, a lookup key) is a spelling of these lemmas (`つまり` -> `詰まり`). */
  readonly redirect?: {
    readonly form: string;
    readonly targets: ReadonlyArray<string>;
  };
  /**
   * The sounds of a line that is only form-of links (`va`, "inflection of
   * aller"), which has no entry to keep them: the word's entry has them for
   * the form (`writeFormPronunciations`), and a grammar-file line for the
   * form takes them (`copyGrammarPronunciations`).
   */
  readonly formOfSounds?: {
    readonly form: string;
    /** The word as the line shows it (`самого́`). */
    readonly lemma: string;
    /** The words it is a form of, as `lookupKey` writes them. */
    readonly targets: ReadonlyArray<string>;
    readonly pos: UdPos;
    readonly pronunciations: ImportEntry["pronunciations"];
  };
};

/** A wiktextract line's word: as written, as looked up, and as its entries show it. */
export type Line = {
  readonly raw: WiktextractEntry;
  /** The word, cleaned (`cleanWord`). */
  readonly lemma: string;
  readonly lemmaKey: string;
  /** What the language writes onto the lemma (`addedToLemma`: `する`), or "". */
  readonly added: string;
  /** The lemma as its entries show it: with stress marks or what is added. */
  readonly shownLemma: string;
  readonly pos: UdPos;
};
