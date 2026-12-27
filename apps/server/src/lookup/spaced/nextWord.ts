import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { tokenInfos } from "../common/forms.ts";
import { putFirst } from "../common/putFirst.ts";
import { contextRules } from "./contextRules.ts";
import { clickedIs, keysOf, type Sentence, type Word } from "./sentence.ts";

type Rule = Language["context"]["nextWord"][number];

/** A word whose first entries hold one of these may be no verb. */
const NOMINAL: ReadonlySet<LookupEntry["pos"]> = new Set([
  "NOUN",
  "PROPN",
  "ADJ",
]);

/** What may open a noun with its words (`його нова машина`). */
const NOUN_PHRASE: ReadonlySet<LookupEntry["pos"]> = new Set([
  ...NOMINAL,
  "NUM",
  "DET",
]);

/** What stands before a noun or for one (`der Mann, der mich kennt`). */
const FUNCTION: ReadonlySet<LookupEntry["pos"]> = new Set([
  "PRON",
  "DET",
  "ADP",
  "CCONJ",
  "SCONJ",
]);

/** How many of a word's first entries say what it may be: the ones after are rare. */
const FIRST_ENTRIES = 3;

/** `word` opens a clause, in a sentence that ends in a question mark. */
const opensQuestion = (word: Word): boolean =>
  word.opensClause && word.inQuestion;

/**
 * The words of `words` (`про те`) are the ones right before `word`; after a
 * comma (`, und`) they open the clause.
 */
const endsBefore = (s: Sentence, words: string, word: Word): boolean => {
  const opens = words.startsWith(", ");
  const keys = (opens ? words.slice(2) : words).split(" ").map(lookupKey);
  const from = word.index - keys.length;
  return (
    from >= 0 &&
    keys.every((key, k) => s.words[from + k]!.key === key) &&
    (!opens || s.words[from]!.opensClause)
  );
};

/** Why `word` stands where the rule asks (`stands`), if it does. */
const standsWhere = (
  s: Sentence,
  stands: NonNullable<Rule["stands"]>,
  word: Word,
): string | undefined => {
  const { opensClause, endsClause, opensSentence } = word;
  if (stands.opensStatement && opensSentence && !word.inQuestion) {
    return "it opens a statement";
  }
  if (stands.opensSentence && opensSentence) return "it opens the sentence";
  if (stands.opensClause && opensClause) return "it opens the clause";
  if (stands.insideClause && !opensClause) return "it stands inside the clause";
  if (stands.endsClause && endsClause) return "it ends the clause";
  if (stands.alone && opensClause && endsClause) return "it stands alone";
  const follows = (some: ReadonlyArray<string>) =>
    some.find((words) => endsBefore(s, words, word));
  const after = opensClause ? undefined : follows(stands.after);
  if (after !== undefined) return `it stands after "${after}"`;
  const comma =
    opensClause && !opensSentence ? follows(stands.afterComma) : undefined;
  if (comma !== undefined) return `it stands after "${comma}" and a comma`;
  const earlier =
    stands.earlierInClause.length === 0
      ? undefined
      : word.wordsBefore.find((one) => one.isOneOf(stands.earlierInClause));
  if (earlier !== undefined) {
    return `"${earlier.text}" stands earlier in the clause`;
  }
  if (stands.earlier.length === 0) return undefined;
  for (let one = word; !one.opensSentence;) {
    one = s.words[one.index - 1]!;
    if (one.isOneOf(stands.earlier)) {
      return `"${one.text}" stands earlier in the sentence`;
    }
  }
  return undefined;
};

/** Another word of its clause opens on a verb. */
const otherVerb = (s: Sentence, word: Word): boolean => {
  const info = tokenInfos(s.db);
  return word.clause.some((one) => one !== word && info(one.key).verbFirst);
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

/** What `rule` says of the word after `word` (`next`) holds. */
const nextHolds = (s: Sentence, rule: Rule, word: Word): boolean => {
  if (rule.next === "noVerb") return !otherVerb(s, word);
  let next = word.after;
  while (next?.isOneOf(rule.skipping)) next = next.after;
  if (next === undefined) return false;
  const { key } = next;
  if (
    rule.begins.length > 0 &&
    !rule.begins.some((letters) => key.startsWith(lookupKey(letters)))
  ) {
    return false;
  }
  if (rule.next === "noInfinitive") {
    const info = tokenInfos(s.db, s.language.context.reflexiveParticles);
    for (let one: Word | undefined = next; one; one = one.after) {
      if (info(one.key).infinitive) return false;
    }
    return true;
  }
  const { entries } = next.alone;
  // `das Laufen`: a capital is a noun's, where nouns have one.
  const noun = s.language.context.capitalNouns && !next.lowercase;
  const verb =
    !noun && (entries[0]?.pos === "VERB" || entries[0]?.pos === "AUX");
  switch (rule.next) {
    case undefined:
      return false;
    case "verb":
      return verb;
    case "onlyVerb":
      return (
        verb &&
        !entries.slice(0, FIRST_ENTRIES).some((entry) => NOMINAL.has(entry.pos))
      );
    case "notVerb":
      return !verb;
    case "noun":
      return noun;
    case "function":
      return !noun && FUNCTION.has(entries[0]?.pos ?? "X");
    case "adjective":
      return (
        !noun &&
        (entries[0]?.pos === "ADJ" || entries[0]?.pos === "ADV") &&
        lookupKey(entries[0].lemma) === key
      );
    case "infinitive":
      return !noun && tokenInfos(s.db)(key).infinitive;
    case "nominal":
      return entries[0] !== undefined && NOUN_PHRASE.has(entries[0].pos);
  }
};

/** Why `rule` holds for `word`, if it does. */
const holds = (s: Sentence, rule: Rule, word: Word): string | undefined => {
  if (rule.subjectOf !== undefined) {
    const { objects, endings, verbs, notVerbs } = rule.subjectOf;
    const verb = verbOfSubject(s, word, objects);
    return verb !== undefined &&
      !verb.isOneOf(notVerbs) &&
      (verb.isOneOf(verbs) ||
        endings.some((ending) => verb.key.endsWith(ending)))
      ? `it is the subject of "${verb.text}"`
      : undefined;
  }
  const { before, after } = word;
  if (before?.isOneOf(rule.notAfter)) return undefined;
  let stands: string | undefined;
  if (rule.stands !== undefined) {
    stands = standsWhere(s, rule.stands, word);
    if (stands === undefined) return undefined;
    if (
      rule.clauseVerb !== undefined &&
      !agreesInClause(s, rule.clauseVerb, word)
    ) {
      return undefined;
    }
    if (rule.next === undefined && rule.nextWords.length === 0) {
      return rule.clauseVerb === undefined
        ? stands
        : `${stands}, whose verb has its ending`;
    }
  }
  if (after?.isOneOf(rule.notBefore)) return undefined;
  if (rule.opensQuestion && opensQuestion(word)) return "it opens a question";
  const next = after === undefined ? "nothing" : `"${after.text}"`;
  const why = after?.isOneOf(rule.nextWords)
    ? `${next} comes next`
    : rule.next !== undefined && nextHolds(s, rule, word)
      ? `${next} comes next (${rule.next})`
      : undefined;
  return why && stands !== undefined ? `${stands} and ${why}` : why;
};

/**
 * The headword a rule reads `word` as (`مَنْ` "who"), if one holds:
 * then it isn't the other word spelled so, which `noVerbAfter` may list.
 */
export const readByNextWord = (s: Sentence, word: Word): string | undefined =>
  s.language.context.nextWord.find(
    (rule) => word.isOneOf(rule.words) && holds(s, rule, word) !== undefined,
  )?.opens;

const CAPITAL = /^\p{Lu}/u;

const senseAt = (entry: LookupEntry, starts: string): number =>
  entry.senses.findIndex(({ glosses }) => glosses[0]?.startsWith(starts));

/**
 * The word's own entries with the one the next word, or where it stands, asks
 * for first (`context.nextWord`): `من يعمل` opens on `مَنْ` "who", `من البيت` on `مِنْ`
 * "from". The rule's word is the clicked one, or what is left of it without
 * the short words written onto it (`ومن`: `و` and `من`). The next word is
 * looked up alone, so a sentence is read once and in no circle. Every
 * occurrence of the word must agree, when the click is ambiguous.
 *
 * Then the first rule that asks for a sense (`sie kommen`: "they"), which
 * leads its entry. With `pos` it only speaks of a word that opens on that
 * part of speech (`die sind nett`: "they", of the pronoun).
 */
export const orderByNextWord = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const { nextWord } = s.language.context;
  return applied(
    s,
    applied(
      s,
      own,
      nextWord.filter(({ sense }) => sense === undefined),
    ),
    nextWord.filter(({ sense }) => sense !== undefined),
  );
};

/** `own` with what the first of `rules` that holds asks for first. */
const applied = (
  s: Sentence,
  own: LookupResult,
  rules: ReadonlyArray<Rule>,
): LookupResult => {
  if (rules.length === 0 || s.clicked.length === 0) return own;
  const { segments } = own;
  let { entries } = own;
  const main = segments?.find((part) => part.entries?.includes(0));
  const keys = [lookupKey(s.word), lookupKey(main?.text ?? s.word)];
  const rule = rules.find(
    (one) =>
      keys.some((key) => keysOf(one.words).has(key)) &&
      clickedIs(s, (word) => holds(s, one, word) !== undefined),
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
  if (changes) s.because?.(holds(s, rule, s.words[s.clicked[0]!]!)!);
  return putFirst({ ...own, entries }, [chosen], part);
};
