import { lookupKey } from "@dict/core/lookupKey";
import type { WiktextractForm } from "../source/wiktextract.ts";
import {
  isHistorical,
  isOtherVariety,
  type LanguageRules,
} from "./languages.ts";

/**
 * Keep-or-drop decisions for senses and forms. The tag lists here are shared by
 * every language; language-specific rules live in `languages.ts`.
 */

/**
 * Sense tags that drop the sense. The tag is also the reason counted in the
 * stats; when a sense has several, the first one listed here is counted.
 */
const SKIPPED_SENSE_TAGS = ["archaic", "no-gloss"] as const;

/**
 * `historical-stage` is our own label for a match on the language's
 * `historicalStages`, unrelated to wiktextract's `historical` tag.
 * `obsolete` drops meanings only, never a link to another word: an old
 * spelling still reaches its word.
 */
export type SkippedSenseReason =
  | (typeof SKIPPED_SENSE_TAGS)[number]
  | "obsolete"
  | "historical-stage"
  | "other-variety"
  | "placeholder";

/** Wiktionary's text for a sense nobody could define; not a meaning. */
const PLACEHOLDER_GLOSS = "The meaning of this term is uncertain";

export const isPlaceholderGloss = (gloss: string): boolean =>
  gloss.startsWith(PLACEHOLDER_GLOSS);

/**
 * A parent gloss that only names the group under it (Spanish `venir` "Senses
 * relating to literal movement."): its children are the senses.
 */
export const isHeadingGloss = (gloss: string): boolean =>
  /^(?:senses relat(?:ing|ed) to .+|(?:figurative|literal|other) senses|specific uses)\.?$/iu.test(
    gloss,
  );

/**
 * Whether a level's own `raw_glosses` text is labelled as out of use. `tags`
 * covers the whole path, so only this tells a dead parent from a dead child.
 */
export const hasDeadLabel = (
  language: LanguageRules,
  rawGloss: string | undefined,
): boolean => {
  const label = rawGloss?.match(/^\(([^)]*)\)/)?.[1];
  if (label === undefined) return false;
  const words = label.split(/[\s,]+/);
  return (
    words.includes("archaic") ||
    words.includes("obsolete") ||
    isHistorical(language, words)
  );
};

/** Rows of an inflection table that are template metadata, not words. */
const TEMPLATE_FORM_TAGS: ReadonlySet<string> = new Set([
  "table-tags",
  "inflection-template",
  "class",
  "canonical",
  "romanization",
]);

/**
 * `forms` rows without a `source` come from the headword line. Most are
 * related *words* (diminutives, aspect partners, feminine equivalents, the
 * derived adverb), which must not resolve to this lemma. A row is kept only
 * when it has a `sameWord` tag and no `relatedWord` tag.
 */
const HEADWORD_FORM_TAGS: {
  readonly sameWord: ReadonlySet<string>;
  readonly relatedWord: ReadonlySet<string>;
} = {
  sameWord: new Set(["alternative", "comparative", "superlative"]),
  relatedWord: new Set([
    "adjective",
    "adverb",
    "augmentative",
    "demonym",
    "derived",
    "diminutive",
    "feminine",
    "masculine",
    "neuter",
    "abbreviation",
    "imperfective",
    "perfective",
    "frequentative",
    "surname",
    "noun-from-verb",
  ]),
};

/**
 * Whether a skipped sense is kept for a word nothing else answers
 * (`outOfUseEntries`): an obsolete one, and an archaic one except where the
 * language has an analyzer, which would read an old phrase written without
 * spaces (`をして`) into every sentence.
 */
export const isKeptWhenAlone = (
  language: LanguageRules,
  reason: SkippedSenseReason,
): boolean =>
  reason === "obsolete" || (reason === "archaic" && language.analyzed !== true);

/** Why a sense with these tags is dropped, or undefined when it is kept. */
export const skipSense = (
  language: LanguageRules,
  tags: ReadonlyArray<string>,
): SkippedSenseReason | undefined =>
  SKIPPED_SENSE_TAGS.find((tag) => tags.includes(tag)) ??
  (isHistorical(language, tags)
    ? "historical-stage"
    : isOtherVariety(language, tags)
      ? "other-variety"
      : undefined);

/**
 * Gloss openings of `form-of` / `alt-of` senses that describe a word of its own
 * rather than a grammatical form of another word. Matched on the text because
 * tags can't tell these apart (`feminine` is also on inflections). All glosses
 * are English, so the list holds across languages. Comparatives and superlatives
 * count too: a reader of `лучше` or `besser` needs "comparative of good", not
 * the base word's entry alone. So do causatives: "causative of liegen: to
 * lay" is what `legen` means. Any other opening is a form:
 * a word missing from this list redirects to its target, it doesn't lose data.
 * An optional first word covers qualifiers ("endearing diminutive of").
 */
const OWN_ENTRY_OPENING =
  /^(?:\S+\s+)?(?:(?:female|male) equivalent|diminutive|augmentative|verbal noun|agent noun|frequentative|iterative|causative|singulative|abbreviation|initialism|acronym|clipping|ellipsis|(?:comparative|superlative)(?: degree)?) of\b/i;

export const isOwnEntryGloss = (
  gloss: string,
  ownEntryForms: ReadonlyArray<string> = [],
): boolean => {
  if (OWN_ENTRY_OPENING.test(gloss)) return true;
  // A language's own kinds (`ownEntryForms`): every word of an item opens the
  // gloss before its "of" ("adjectival past passive participle of" has `passive`).
  const opening = gloss.match(/^(.*?)\s+of\s/i)?.[1];
  if (opening === undefined) return false;
  const words = new Set(opening.toLowerCase().split(/\s+/));
  return ownEntryForms.some((item) =>
    item
      .toLowerCase()
      .split(/\s+/)
      .every((word) => words.has(word)),
  );
};

const DEGREE_OPENING =
  /^(?:\S+\s+)?(comparative|superlative)(?: degree)? of\s+([^\s(:;,]+)/i;

/** A comparative or a superlative. */
export type Degree = "comparative" | "superlative";

/** A comparative or superlative sense ("comparative degree of хоро́ший"). */
export const isDegreeGloss = (gloss: string): boolean =>
  DEGREE_OPENING.test(gloss);

/** The word a comparative or superlative gloss names (`хоро́ший`), if it is one. */
export const degreeBase = (gloss: string): string | undefined =>
  gloss.match(DEGREE_OPENING)?.[2];

/** Which degree a comparative or superlative gloss names. */
export const degreeOf = (gloss: string): Degree | undefined =>
  gloss.match(DEGREE_OPENING)?.[1]?.toLowerCase() as Degree | undefined;

/**
 * A sense that says how the word is made (`isOwnEntryGloss`: "verbal noun of
 * X"), not that another word means it: with `meaningsFirst`, it goes after
 * the word's meanings.
 */
export const isMadeFromGloss = (gloss: string): boolean =>
  /^(?:verbal noun|instance noun|(?:active|passive) participle|elative degree|agent noun) of\b/i.test(
    gloss,
  );

/**
 * What another word it is made from, before what it means (`elative degree of
 * فَضِيل`, then "better; best"): with `meaningsFirst` a sense says it after.
 */
export const isDerivationNote = (gloss: string): boolean =>
  /^(?:elative degree|female equivalent|singulative|(?:comparative|superlative)(?: degree)?|passive|(?:[a-z]+ ){0,4}participle|verbal noun|adverb|reflexive(?: form)?|synonym|(?:[a-z]+ ){0,2}diminutive|(?:most )?endearing form|augmentative) of\b/i.test(
    gloss,
  );

/** Senses that only refer to another word: not copied onto derived words. */
export const isPointerGloss = (gloss: string): boolean =>
  /^synonym of\b/i.test(gloss);

/**
 * "Form of address" style glosses, which wiktextract reads as a `form-of` link
 * with the rest of the sentence as its target. Real form glosses never open
 * with these words: they name the form ("alternative form of x").
 */
export const isMisreadFormOf = (gloss: string): boolean =>
  /^form of\b/i.test(gloss);

const GRAMMAR_CASES: ReadonlySet<string> = new Set([
  "nominative",
  "genitive",
  "dative",
  "accusative",
  "instrumental",
  "locative",
  "vocative",
]);

/** A verb form's person, which names it as surely as a case names a noun's. */
const GRAMMAR_PERSONS: ReadonlySet<string> = new Set([
  "first-person",
  "second-person",
  "third-person",
]);

const GRAMMAR_WORDS: ReadonlySet<string> = new Set([
  ...GRAMMAR_CASES,
  ...GRAMMAR_PERSONS,
  // Tense and mood, as French verb glosses combine them ("third-person plural
  // present/subjunctive of conter"; "presubject" is `aimé` in `aimé-je`).
  "present",
  "imperfect",
  "past",
  "historic",
  "conditional",
  "indicative",
  "subjunctive",
  "imperative",
  "presubject",
  "singular",
  "plural",
  "masculine",
  "feminine",
  "neuter",
  "personal",
  "animate",
  "ani",
  "virile",
  "nonvirile",
  "nondeprecative",
  "old",
]);

/** Pages a sense links to in this language, keeping the text shown for each. */
const languageLinks = (
  language: LanguageRules,
  links: ReadonlyArray<ReadonlyArray<string>>,
) => {
  const anchor = `#${language.name}`;
  return links.flatMap((link) => {
    const [text, target] = link;
    return text !== undefined && target?.endsWith(anchor)
      ? [{ text, word: target.slice(0, -anchor.length) }]
      : [];
  });
};

/**
 * A form-of target that is really English, as when wiktextract reads `sich`
 * "Reflexive pronoun of the third person singular or plural: herself, ..." as a
 * form of "the third person singular or plural". Such a target is several
 * words, the lemma is one, and the sense doesn't link it as a word of the
 * language. The sense is then a gloss, not a link to nothing.
 */
export const isMisreadTarget = (
  language: LanguageRules,
  lemma: string,
  targets: ReadonlyArray<string>,
  links: ReadonlyArray<ReadonlyArray<string>>,
): boolean => {
  if (targets.length === 0 || hasWhitespace(lemma)) return false;
  // "czesać się" links its text to the page `czesać`, so either counts.
  const linked = new Set(
    languageLinks(language, links).flatMap((l) => [l.word, l.text]),
  );
  return targets.every((t) => hasWhitespace(t.trim()) && !linked.has(t));
};

/** What a template writes after a target: `дух m inan (dux, “spirit”)`. */
const TARGET_NOTES = /(?: (?:m|f|n|pl|inan|anim|pers))*(?: \([^()]*\))?$/;

/**
 * The target of a gloss like "vocative/locative singular of sens" or
 * "third-person plural present/subjunctive of conter", which has no `form-of`
 * tag (wiktextract doesn't read combined forms). Every word before "of" must
 * be grammar, one of them a case or a person, and the rest must be a link, with
 * at most its gender and romanization after it, so "forms genitive singular of neuter nouns" is not one, nor German "gerund of
 * essen", a word of its own.
 */
export const grammarPointerTarget = (
  language: LanguageRules,
  gloss: string,
  links: ReadonlyArray<ReadonlyArray<string>>,
): string | undefined => {
  const match = gloss.match(/^(.+?) of (.+)$/);
  if (match === null) return undefined;
  const words = match[1]!.toLowerCase().split(/[\s/]+/);
  if (
    !words.some(
      (word) => GRAMMAR_CASES.has(word) || GRAMMAR_PERSONS.has(word),
    ) ||
    !words.every((word) => GRAMMAR_WORDS.has(word))
  ) {
    return undefined;
  }
  const target = match[2]!.replace(TARGET_NOTES, "");
  return languageLinks(language, links).find(
    (l) => l.text === match[2] || l.text === target,
  )?.word;
};

/**
 * The target of a gloss that only names another word's form in this
 * language's own terms, which wiktextract reads no `form-of` link in
 * (Korean "Yang-vowel form of -어서 (-eoseo)", "topic-marked form of 나
 * (na)"): every word before "of" is one of the language's `pointerWords`,
 * and the rest is a link, with at most its romanization after it, and the
 * ending the form has (": see -은 (-eun)"). Not
 * "allomorph of 저 (jeo, …) before -가", which says when.
 */
export const languagePointerTarget = (
  language: LanguageRules,
  gloss: string,
  links: ReadonlyArray<ReadonlyArray<string>>,
): string | undefined => {
  const words = new Set(
    (language.pointerWords ?? []).map((word) => word.toLowerCase()),
  );
  if (words.size === 0) return undefined;
  const match = gloss.match(
    /^(.+?) of (.+?)(?: \([^()]*\))?(?:: see -\S+ \([^()]*\))?\.?$/,
  );
  if (match === null) return undefined;
  const opening = match[1]!.toLowerCase().split(/[\s,]+/);
  if (!opening.every((word) => words.has(word))) return undefined;
  return languageLinks(language, links).find((l) => l.text === match[2])?.word;
};

/** Openings of a gloss that sends the reader to another word. */
const SEE_OPENING =
  /^(?:synonym of|alternative (?:form|spelling) of|same as)\s+/i;

/**
 * The words a gloss like "synonym of x" points at, to link as `see`: also
 * "alternative form of x" with more after it ("alternative form of 計る
 * referring to dimension"; without, the word is a form of x), and "same as
 * x". `links` covers the whole path and topic labels, so only links whose
 * text follows the opening count.
 */
export const seeTargets = (
  language: LanguageRules,
  gloss: string,
  links: ReadonlyArray<ReadonlyArray<string>>,
): ReadonlyArray<string> => {
  const opening = SEE_OPENING.exec(gloss);
  if (opening === null) return [];
  const rest = gloss.slice(opening[0].length);
  const linked = languageLinks(language, links).filter((l) =>
    rest.includes(l.text),
  );
  // Two links written next to each other may be one word (`iskrzyć` `się`
  // is `iskrzyć się`): offered first, it replaces them when it has an entry
  // (`resolveSee`).
  const pairs = linked.flatMap((l, i) => {
    const next = linked[i + 1];
    return next !== undefined && rest.includes(`${l.text} ${next.text}`)
      ? [`${l.word} ${next.word}`]
      : [];
  });
  return [...new Set([...pairs, ...linked.map((l) => l.word)])];
};

/**
 * Whether a derived gloss has nothing beyond its target: "diminutive of kotek",
 * or "diminutive of па́лка (pálka)" with a romanization. Anything else, like
 * "diminutive of dziewczyna; little girl", already explains the word.
 */
export const isBareDerivedGloss = (
  gloss: string,
  targets: ReadonlyArray<string>,
): boolean => {
  const rest = gloss.replace(/^.*?\bof\s+/is, "").toLowerCase();
  return targets.some((target) => {
    const word = target.trim().toLowerCase();
    if (!rest.startsWith(word)) return false;
    // The aspect Slavic templates write after a verb, then the romanization:
    // "passive of використовува́ти impf (vykorystovuváty)".
    const after = rest
      .slice(word.length)
      .replace(/^\s+(?:impf|pf)(?:\s+or\s+(?:impf|pf))?/, "")
      .replace(/^\s*\([^“)]*\)/, "")
      // The verb's pattern, after an Arabic verbal noun's: "(form III)".
      .replace(/^\s*\(form [IVX]+q?\)/i, "");
    return /^[\s.,;:]*$/.test(after);
  });
};

const hasWhitespace = (text: string): boolean => /\s/.test(text);

const VERBAL_NOUN_TAG = "noun-from-verb";

/**
 * Conjugation tables list the verbal noun, which is a word of its own. It only
 * resolves to the verb when the dump has no line for it.
 */
export const isVerbalNounForm = (form: WiktextractForm): boolean =>
  form.tags?.includes(VERBAL_NOUN_TAG) ?? false;

/**
 * German verb tables list the perfect auxiliary (`haben`, `sein`) as a row, so
 * without this `haben` resolves to every verb that takes it. French tables
 * write a compound tense's row as its auxiliary alone (`avoir`, `ayant`,
 * tagged `multiword-construction`) where the verb takes either auxiliary, so
 * `ayant` "having" resolved to `passer` and 250 other verbs. A reflexive
 * page's rows describe the construction instead (`present indicative of
 * s'être + past participle` on `se souvenir`).
 */
const isAuxiliaryRow = (form: WiktextractForm): boolean =>
  (form.tags?.includes("auxiliary") ?? false) ||
  ((form.tags?.includes("multiword-construction") ?? false) &&
    (!hasWhitespace(form.form) || form.form.includes(" + ")));

/** Tags that place a verb form in a tense, a mood other than the indicative, or a non-finite form. */
const VERB_FORM_TAGS: ReadonlySet<string> = new Set([
  "present",
  "non-past",
  "past",
  "future",
  "imperfect",
  "perfect",
  "pluperfect",
  "aorist",
  "preterite",
  "conditional",
  "imperative",
  "subjunctive",
  "optative",
  "jussive",
  "renarrative",
  "debitive",
  "infinitive",
  "participle",
  "gerund",
]);

/**
 * Latvian verb tables head each row with its pronoun (`es`, `tu`, `viņš`,
 * `mēs`), which wiktextract keeps as a form tagged with the person, number
 * and `indicative` but no tense. Without this, `mēs` "we" resolved to the 916
 * verbs with a table. A real indicative form always has its tense.
 */
const isPronounHeadingRow = (form: WiktextractForm): boolean => {
  const tags = form.tags ?? [];
  return (
    tags.includes("indicative") &&
    tags.some((t) => GRAMMAR_PERSONS.has(t)) &&
    !tags.some((t) => VERB_FORM_TAGS.has(t))
  );
};

/**
 * Usage labels of a spelling outside the standard language. A form-of link or
 * headword alternative carrying one is "marked": it only resolves when the
 * word reaches nothing else, so obsolete `für` ("alternative form of vor")
 * doesn't add `vor` to the everyday `für`, while a word that is only a
 * dialect spelling still finds its standard form.
 */
const MARKED_TAGS: ReadonlySet<string> = new Set([
  "obsolete",
  "archaic",
  "dated",
  "rare",
  "uncommon",
  "colloquial",
  "informal",
  "slang",
  "dialectal",
  "regional",
  "poetic",
  "literary",
  "humorous",
  "nonstandard",
  "proscribed",
  "misspelling",
  "pronunciation-spelling",
  "Internet",
  "Biblical",
  "historical",
  "extinct",
]);

export const isMarked = (tags: ReadonlyArray<string> = []): boolean =>
  tags.some((t) => MARKED_TAGS.has(t));

/** Labels that make a headword-line form one no longer in use. */
const OUT_OF_USE_FORM_TAGS: ReadonlySet<string> = new Set([
  "obsolete",
  "archaic",
]);

/**
 * A form of the word itself out of use: a noun's plural, not its feminine;
 * an adjective's feminine too where headwords give genders. Not a form
 * `keepForm` would drop anyway (a historical stage, another variety, a tag
 * the language doesn't trust).
 */
export const isOutOfUseInflection = (
  language: LanguageRules,
  tags: ReadonlyArray<string>,
  pos: string,
): boolean =>
  tags.some((t) => OUT_OF_USE_FORM_TAGS.has(t)) &&
  isHeadwordInflection(
    tags,
    language.headwordGenders === true && AGREEING_POS.has(pos),
  ) &&
  !isHistorical(language, tags) &&
  !isOtherVariety(language, tags) &&
  !tags.some((t) => language.untrustedFormTags?.includes(t));

/**
 * A headword-line spelling variant with a usage label, or any with
 * `markedAlternatives`, or a form out of use (`arme`, the archaic plural of
 * `arma`, which is also `arme` "blazon"): a marked link, not a form, so it
 * reaches the word only when nothing else is spelled so.
 */
export const isMarkedAlternative = (
  form: WiktextractForm,
  language: LanguageRules,
  pos: string,
): boolean =>
  form.source === undefined &&
  (((form.tags?.includes("alternative") ?? false) &&
    (language.markedAlternatives === true || isMarked(form.tags))) ||
    isOutOfUseInflection(language, form.tags ?? [], pos));

/**
 * A headword-line form naming the word in the other script (`otherScriptTags`:
 * `学习` on `學習`), not a variant (`alternative`).
 */
export const isOtherScriptForm = (
  language: LanguageRules,
  form: WiktextractForm,
): boolean => {
  const tags = form.tags ?? [];
  return (
    form.source === undefined &&
    tags.some((t) => language.otherScriptTags?.includes(t)) &&
    !tags.includes("alternative")
  );
};

/** A headword-line form that names a case or number of the word itself (`моне́ти` genitive). */
const isHeadwordInflection = (
  tags: ReadonlyArray<string>,
  agrees: boolean,
): boolean =>
  tags.some(
    (t) => GRAMMAR_CASES.has(t) || t === "plural" || (agrees && GENDERS.has(t)),
  ) &&
  !tags.some(
    (t) =>
      (HEADWORD_FORM_TAGS.relatedWord.has(t) && !(agrees && GENDERS.has(t))) ||
      t === "definite" ||
      t === "indefinite",
  );

/** Genders: a noun's other gender is another word, an adjective's a form. */
const GENDERS: ReadonlySet<string> = new Set([
  "masculine",
  "feminine",
  "neuter",
]);

/**
 * Whether a table's verbal noun is one to answer for: a row like any other the
 * verb keeps (not a historical stage's), but for being a noun.
 */
export const keepVerbalNoun = (
  language: LanguageRules,
  lemma: string,
  form: WiktextractForm,
  pos: string,
): boolean =>
  isVerbalNounForm(form) &&
  keepForm(
    language,
    lemma,
    { ...form, tags: form.tags!.filter((tag) => tag !== VERBAL_NOUN_TAG) },
    false,
    pos,
  );

/**
 * Parts of speech that agree with their noun in gender, so the genders their
 * headword line gives are their forms (Italian `bancario`, feminine
 * `bancaria`), while a noun's are other words (`attore`, feminine `attrice`).
 */
const AGREEING_POS: ReadonlySet<string> = new Set(["adj", "det"]);

/**
 * Whether a raw form is indexed as a form of its lemma. `noTable`: the entry's
 * inflection table lists no form (Ukrainian `монета`'s is all dashes), so the
 * cases and numbers its headword line gives (`моне́ти`, `моне́т`) are its forms,
 * articles apart (German `der` in `des CIA`).
 */
export const keepForm = (
  language: LanguageRules,
  lemma: string,
  form: WiktextractForm,
  noTable = false,
  pos = "",
): boolean => {
  const word = form.form.trim();
  if (word === "" || word === "-" || word === "—") return false;
  // "będę robił", "bym robił": multi-word forms of a single-word lemma are not
  // indexed, to keep the index small. Each word still resolves on its own, but a
  // tokenizer sending the whole span finds nothing.
  if (hasWhitespace(word) && !hasWhitespace(lemma)) return false;
  if (word.startsWith("-") || word.includes("(")) return false;
  const tags = form.tags ?? [];
  if (tags.some((t) => TEMPLATE_FORM_TAGS.has(t))) return false;
  if (tags.some((t) => language.untrustedFormTags?.includes(t))) return false;
  if (isVerbalNounForm(form)) return false;
  if (isAuxiliaryRow(form)) return false;
  if (isPronounHeadingRow(form)) return false;
  if (isHistorical(language, tags)) return false;
  if (isOtherVariety(language, tags)) return false;
  // The word in the other script is a lemma (`scriptForms`), not a form.
  if (isOtherScriptForm(language, form)) return false;
  if (
    form.source !== undefined &&
    language.formlessPos?.includes(pos) &&
    !language.grammarWords?.has(lookupKey(lemma))
  ) {
    return false;
  }
  if (form.source === undefined) {
    if (isMarkedAlternative(form, language, pos)) return false;
    const agrees = language.headwordGenders === true && AGREEING_POS.has(pos);
    if (noTable && isHeadwordInflection(tags, agrees)) return true;
    return (
      tags.some((t) => HEADWORD_FORM_TAGS.sameWord.has(t)) &&
      !tags.some((t) => HEADWORD_FORM_TAGS.relatedWord.has(t))
    );
  }
  return true;
};
