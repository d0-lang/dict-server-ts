import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import {
  type Around,
  type Beside,
  parseWordPattern,
  type WordPattern,
} from "@dict/core/wordRules";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { tokenInfos } from "../common/forms.ts";
import { putFirst } from "../common/putFirst.ts";
import { contextRules } from "./contextRules.ts";
import { clickedIs, keysOf, type Sentence, type Word } from "./sentence.ts";

/**
 * Words spelled alike that the words around them tell apart
 * (`context.wordRule`): `zu gehen` is "to", `zu spät` "too". A rule says
 * where the word stands in patterns (`@dict/core/wordRules` has the notation)
 * and which entry or sense comes first there.
 */

type Rule = Language["context"]["wordRule"][number];

type Prepared = Rule & {
  /** `when`, by the word each pattern is for. */
  readonly patterns: ReadonlyArray<
    WordPattern & { readonly keys: ReadonlySet<string>; readonly text: string }
  >;
};

const preparedByLanguage = new WeakMap<Language, ReadonlyArray<Prepared>>();

const rulesOf = (language: Language): ReadonlyArray<Prepared> => {
  let rules = preparedByLanguage.get(language);
  if (rules === undefined) {
    const { sets, wordRule } = language.context;
    rules = wordRule.map((rule) => ({
      ...rule,
      patterns: rule.when.map((text) => {
        const pattern = parseWordPattern(text, sets);
        return { ...pattern, keys: keysOf(pattern.words), text };
      }),
    }));
    preparedByLanguage.set(language, rules);
  }
  return rules;
};

/** A word whose first entries hold one of these may be no verb. */
const NOMINAL: ReadonlySet<LookupEntry["pos"]> = new Set([
  "NOUN",
  "PROPN",
  "ADJ",
]);

/** How many of a word's first entries say what it may be: the ones after are rare. */
const FIRST_ENTRIES = 3;

/** `word` is of `tag`, as a pattern names it (`VERB:Inf`). */
const isTagged = (s: Sentence, word: Word, tag: string): boolean => {
  const { capitalNouns, reflexiveParticles } = s.language.context;
  // `das Laufen`: a capital is a noun's, where nouns have one.
  if (capitalNouns && (!word.lowercase || tag === "NOUN")) {
    return tag === "NOUN" && !word.lowercase;
  }
  if (tag === "VERB:Inf") {
    return tokenInfos(s.db, reflexiveParticles)(word.key).infinitive;
  }
  const [pos, form] = tag.split(":");
  const { entries } = word.alone;
  const [first] = entries;
  const opens = first?.pos === "AUX" ? "VERB" : first?.pos;
  if (first === undefined || opens !== pos) return false;
  if (form === undefined) return true;
  if (form === "Only") {
    return !entries.slice(0, FIRST_ENTRIES).some(({ pos }) => NOMINAL.has(pos));
  }
  return form === "Base"
    ? lookupKey(first.lemma) === word.key
    : word.key.startsWith(lookupKey(form.slice(0, -1)));
};

const isAround = (s: Sentence, word: Word, one: Around): boolean =>
  one.words.has(word.key) ||
  one.starts.some((letters) => word.key.startsWith(letters)) ||
  one.tags.some((tag) => isTagged(s, word, tag));

const fits = (
  s: Sentence,
  word: Word,
  { some, not }: { readonly some?: Around; readonly not?: Around },
): boolean =>
  (some === undefined || isAround(s, word, some)) &&
  (not === undefined || !isAround(s, word, not));

/**
 * Where what stands beside the word ends: the index of the last word that
 * `parts` from `k` on take, going from `last` one word at a time in `step`;
 * undefined when they don't fit. `open` says that a comma may come next, but
 * no other sentence, which a line break starts too.
 */
const reach = (
  s: Sentence,
  parts: ReadonlyArray<Beside>,
  step: 1 | -1,
  last: number,
  k = 0,
  open = false,
): number | undefined => {
  const part = parts[k];
  if (part === undefined) return last;
  const next = s.words[last + step];
  const later = step > 0 ? next : s.words[last];
  const clauseEnds = later === undefined || later.opensClause;
  const isPast = (commas: boolean) =>
    commas ? later === undefined || later.opensSentence : clauseEnds;
  const word = isPast(open) ? undefined : next;
  switch (part.kind) {
    case "sentence":
      return s.words[last]!.opensSentence ? last : undefined;
    case "clause":
      return clauseEnds ? reach(s, parts, step, last, k + 1, true) : undefined;
    case "not":
      return word !== undefined && isAround(s, word, part.not)
        ? undefined
        : reach(s, parts, step, last, k + 1, open);
    case "word":
      return word !== undefined && fits(s, word, part)
        ? reach(s, parts, step, last + step, k + 1)
        : undefined;
    case "words": {
      const here = open || part.pastCommas;
      const without = reach(s, parts, step, last, k + 1, here);
      if (without !== undefined) return without;
      const over = next === undefined || isPast(here) || !fits(s, next, part);
      return over
        ? undefined
        : reach(s, parts, step, last + step, k, part.pastCommas);
    }
  }
};

/** The words around `word`, itself too, that one of the rule's patterns for `keys` fits, and which. */
const fitting = (
  s: Sentence,
  { patterns }: Prepared,
  word: Word,
  keys: ReadonlyArray<string>,
): { from: number; to: number; text: string } | undefined => {
  for (const pattern of patterns) {
    if (
      !keys.some((key) => pattern.keys.has(key)) ||
      (pattern.question !== undefined && pattern.question !== word.inQuestion)
    ) {
      continue;
    }
    const from = reach(s, pattern.before, -1, word.index);
    if (from === undefined) continue;
    const to = reach(s, pattern.after, 1, word.index);
    if (to !== undefined) return { from, to, text: pattern.text };
  }
  return undefined;
};

/** A verb of the clause has the form the word asks for (`clauseVerb`). */
const agreesInClause = (
  s: Sentence,
  {
    endings,
    verbs,
    notVerbs,
    objectVerbs,
    notWith,
  }: NonNullable<Rule["clauseVerb"]>,
  word: Word,
): boolean => {
  const { clause } = word;
  const other = clause.some((one) => one.isOneOf(notWith));
  const hasEnding = ({ key, rows }: Word): boolean =>
    rows.some(
      ({ pos, lemma }) =>
        (pos === "VERB" || pos === "AUX") &&
        Object.entries(endings).some(
          ([ending, forms]) =>
            lookupKey(lemma).endsWith(ending) &&
            forms.some(
              (form) =>
                lookupKey(lemma).slice(0, -ending.length) + form === key,
            ),
        ),
    );
  /** It is the verb right before the word, whose object that is. */
  const takesIt = (verb: Word): boolean =>
    verb === word.before &&
    verb.isOneOf(objectVerbs) &&
    !word.inQuestion &&
    !onlyAdverbials(s, verb.wordsBefore.toReversed());
  const agrees = (verb: Word): boolean =>
    verb.isOneOf(verbs) ||
    (!other &&
      !takesIt(verb) &&
      !verb.isOneOf(notVerbs) &&
      !nounByCapital(s, verb) &&
      hasEnding(verb));
  return clause.some((one) => one !== word && agrees(one));
};

/** `word` is no verb, by its capital, where nouns have one. */
const nounByCapital = (s: Sentence, word: Word): boolean =>
  s.language.context.capitalNouns && !word.lowercase && !word.opensSentence;

/** What `word` opens on, looked up alone. */
const opensOn = (word: Word): LookupEntry["pos"] =>
  word.alone.entries[0]?.pos ?? "X";

/** What may stand before the verb with its subject still to come (`dann kommen sie`). */
const BEFORE_VERB: ReadonlySet<LookupEntry["pos"]> = new Set([
  "ADV",
  "SCONJ",
  "CCONJ",
  "PART",
  "INTJ",
]);

/**
 * The words before a verb hold no subject: adverbs, or a preposition up to
 * its noun (`Am nächsten Montag schreibt …`). None at all is an order (`Geht
 * ihr aus dem Weg!`).
 */
const onlyAdverbials = (s: Sentence, words: ReadonlyArray<Word>): boolean => {
  let inPhrase = false;
  for (const word of words) {
    const pos = opensOn(word);
    if (inPhrase) inPhrase = !nounByCapital(s, word);
    else if (pos === "ADP") inPhrase = true;
    else if (!BEFORE_VERB.has(pos)) return false;
  }
  return words.length > 0 && !inPhrase;
};

/**
 * The finite verb whose subject the pronoun is by where it stands: after a
 * pronoun that opens the clause (`sie kommen`), before one with no subject
 * yet (`dann kommen sie`), or at the end of a clause the pronoun stands
 * second in (`dass sie morgen kommen`).
 */
const verbOfSubject = (
  s: Sentence,
  pronoun: Word,
  objects: ReadonlyArray<string>,
): Word | undefined => {
  const isVerb = (word: Word) =>
    !nounByCapital(s, word) && ["VERB", "AUX"].includes(opensOn(word));
  const { before, after } = pronoun;
  // `und` opens a clause too (`Tom kam und sie gingen`).
  const { conjunctions } = contextRules(s.language);
  const opens = (word: Word) =>
    word.before === undefined || conjunctions.has(word.before.key);
  if (before === undefined || opens(pronoun)) {
    return after !== undefined && isVerb(after) ? after : undefined;
  }
  if (isVerb(before)) {
    for (let word = before; !opens(word);) {
      word = word.before!;
      if (!word.isOneOf(objects) && !BEFORE_VERB.has(opensOn(word))) {
        return undefined;
      }
    }
    return before;
  }
  if (!opens(before)) return undefined;
  const last = pronoun.clause.at(-1)!;
  return last !== pronoun && isVerb(last) ? last : undefined;
};

/** The verb of the clause whose subject `rule` asks the word to be (`subjectOf`), if it is. */
const subjectOf = (
  s: Sentence,
  { objects, endings, verbs, notVerbs }: NonNullable<Rule["subjectOf"]>,
  word: Word,
): Word | undefined => {
  const verb = verbOfSubject(s, word, objects);
  return verb !== undefined &&
    !verb.isOneOf(notVerbs) &&
    (verb.isOneOf(verbs) || endings.some((ending) => verb.key.endsWith(ending)))
    ? verb
    : undefined;
};

/** `rule` holds for `word`, which its patterns know by one of `keys`. */
const holds = (
  s: Sentence,
  rule: Prepared,
  word: Word,
  keys: ReadonlyArray<string>,
): boolean =>
  fitting(s, rule, word, keys) !== undefined &&
  (rule.subjectOf === undefined ||
    subjectOf(s, rule.subjectOf, word) !== undefined) &&
  (rule.clauseVerb === undefined || agreesInClause(s, rule.clauseVerb, word));

/** Why it does, in words. */
const why = (
  s: Sentence,
  rule: Prepared,
  word: Word,
  keys: ReadonlyArray<string>,
): string => {
  const { from, to, text } = fitting(s, rule, word, keys)!;
  const reasons = [
    `"${s.context.slice(s.tokens[from]!.start, s.tokens[to]!.end)}" fits \`${text}\``,
  ];
  if (rule.subjectOf !== undefined) {
    const verb = subjectOf(s, rule.subjectOf, word)!;
    reasons.push(`it is the subject of "${verb.text}"`);
  }
  if (rule.clauseVerb !== undefined) {
    reasons.push("a verb of the clause has its ending");
  }
  return reasons.join(" and ");
};

/**
 * The headword a rule reads `word` as (`مَنْ` "who"), if one holds:
 * then it isn't the other word spelled so, which `noVerbAfter` may list.
 */
export const readByRule = (s: Sentence, word: Word): string | undefined =>
  rulesOf(s.language).find((rule) => holds(s, rule, word, [word.key]))?.opens;

/** A rule of the language is for `word`, wherever it stands. */
export const hasRule = (s: Sentence, word: Word): boolean =>
  rulesOf(s.language).some(({ patterns }) =>
    patterns.some(({ keys }) => keys.has(word.key)),
  );

const CAPITAL = /^\p{Lu}/u;

const senseAt = (entry: LookupEntry, starts: string): number =>
  entry.senses.findIndex(({ glosses }) => glosses[0]?.startsWith(starts));

/**
 * The word's own entries with the one the words around it ask for first
 * (`context.wordRule`): `من يعمل` opens on `مَنْ` "who", `من البيت` on `مِنْ`
 * "from". The rule's word is the clicked one, or what is left of it without
 * the short words written onto it (`ومن`: `و` and `من`). The next word is
 * looked up alone, so a sentence is read once and in no circle. Every
 * occurrence of the word must agree, when the click is ambiguous.
 *
 * Then the first rule that asks for a sense (`sie kommen`: "they"), which
 * leads its entry. With `pos` it only speaks of a word that opens on that
 * part of speech (`die sind nett`: "they", of the pronoun).
 */
export const orderByWordRules = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const rules = rulesOf(s.language);
  return applied(
    s,
    applied(
      s,
      own,
      rules.filter(({ sense }) => sense === undefined),
    ),
    rules.filter(({ sense }) => sense !== undefined),
  );
};

/** `own` with what the first of `rules` that holds asks for first. */
const applied = (
  s: Sentence,
  own: LookupResult,
  rules: ReadonlyArray<Prepared>,
): LookupResult => {
  if (rules.length === 0 || s.clicked.length === 0) return own;
  const { segments } = own;
  let { entries } = own;
  const main = segments?.find((part) => part.entries?.includes(0));
  const keys = [lookupKey(s.word), lookupKey(main?.text ?? s.word)];
  const rule = rules.find((one) =>
    clickedIs(s, (word) => holds(s, one, word, keys)),
  );
  if (rule === undefined) return own;
  // `wo ist Ihr Chef?`, `können Sie`: the capital has said it already.
  if (
    rule.opens !== undefined &&
    CAPITAL.test(entries[0]?.lemma ?? "") &&
    !CAPITAL.test(rule.opens) &&
    !NOMINAL.has(entries[0]!.pos) &&
    clickedIs(s, ({ capitalInside }) => capitalInside)
  ) {
    return own;
  }
  const chosen = entries.findIndex(
    (entry) =>
      (rule.opens === undefined
        ? keys.includes(lookupKey(entry.lemma))
        : entry.lemma === rule.opens) &&
      (rule.pos === undefined || entry.pos === rule.pos) &&
      (rule.sense === undefined || senseAt(entry, rule.sense) >= 0),
  );
  // Only within its own segment, so that every segment keeps its positions.
  const part = main?.entries ?? entries.map((_, i) => i);
  if (chosen < 0 || !part.includes(chosen)) return own;
  let changes = chosen !== Math.min(...part);
  if (rule.sense !== undefined) {
    if (rule.pos !== undefined && chosen !== Math.min(...part)) return own;
    const { formGrammar: _, ...rest } = entries[chosen]!;
    // A subject is no dative: `ihr kommt`.
    const entry =
      rule.subjectOf === undefined && !rule.noCase
        ? entries[chosen]!
        : { ...rest };
    const at = senseAt(entry, rule.sense);
    changes ||= at > 0 || entry.formGrammar !== entries[chosen]!.formGrammar;
    entries = entries.with(chosen, {
      ...entry,
      senses: [entry.senses[at]!, ...entry.senses.toSpliced(at, 1)],
    });
  }
  if (changes) s.because?.(why(s, rule, s.words[s.clicked[0]!]!, keys));
  return putFirst({ ...own, entries }, [chosen], part);
};
