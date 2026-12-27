import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass } from "@dict/core/schema";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { formRows, tokenInfos } from "../common/forms.ts";
import { capitalisedInside } from "../common/tokenize.ts";
import { ownEntries } from "../word/ownEntries.ts";
import { contextRules } from "./contextRules.ts";
import type { Sentence } from "./sentence.ts";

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

const includes = (words: ReadonlyArray<string>, key: string): boolean =>
  words.some((word) => lookupKey(word) === key);

/** What ends a sentence, Arabic too. */
const SENTENCE_END = /[.!?؟\n]/u;

/** The word at `i` is the first of its sentence. */
export const opensSentence = (s: Sentence, i: number): boolean => {
  const before = s.tokens[i - 1];
  return (
    before === undefined ||
    SENTENCE_END.test(s.context.slice(before.end, s.tokens[i]!.start))
  );
};

/** The sentence of the word at `i` ends in a question mark. */
const inQuestion = (s: Sentence, i: number): boolean => {
  const end = SENTENCE_END.exec(s.context.slice(s.tokens[i]!.end))?.[0];
  return end === "?" || end === "؟";
};

/** The word at `i` opens a clause, in a sentence that ends in a question mark. */
const opensQuestion = (s: Sentence, i: number): boolean =>
  (i === 0 || s.tokens[i]!.breakBefore) && inQuestion(s, i);

/**
 * The words of `words` (`про те`) are the ones right before the word at `i`;
 * after a comma (`, und`) they open the clause.
 */
const endsAt = (s: Sentence, words: string, i: number): boolean => {
  const opens = words.startsWith(", ");
  const keys = (opens ? words.slice(2) : words).split(" ").map(lookupKey);
  const from = i - keys.length;
  return (
    from >= 0 &&
    keys.every((key, k) => s.tokens[from + k]!.key === key) &&
    (!opens || from === 0 || s.tokens[from]!.breakBefore)
  );
};

/** The word at `i` stands where the rule asks (`stands`). */
const standsAt = (
  s: Sentence,
  stands: NonNullable<Rule["stands"]>,
  i: number,
): boolean => {
  const token = s.tokens[i]!;
  const next = s.tokens[i + 1];
  if (stands.opensStatement && opensSentence(s, i) && !inQuestion(s, i)) {
    return true;
  }
  const opens = i === 0 || token.breakBefore;
  const ends = next === undefined || next.breakBefore;
  if (stands.opensSentence && opensSentence(s, i)) return true;
  if (stands.opensClause && opens) return true;
  if (stands.insideClause && !opens) return true;
  if (stands.endsClause && ends) return true;
  if (stands.alone && opens && ends) return true;
  if (
    i > 0 &&
    !token.breakBefore &&
    stands.after.some((words) => endsAt(s, words, i))
  ) {
    return true;
  }
  if (
    token.breakBefore &&
    !opensSentence(s, i) &&
    stands.afterComma.some((words) => endsAt(s, words, i))
  ) {
    return true;
  }
  if (stands.earlierInClause.length > 0) {
    for (let j = i; j > 0 && !s.tokens[j]!.breakBefore; j--) {
      if (includes(stands.earlierInClause, s.tokens[j - 1]!.key)) return true;
    }
  }
  if (stands.earlier.length === 0) return false;
  for (let j = i; !opensSentence(s, j); j--) {
    if (includes(stands.earlier, s.tokens[j - 1]!.key)) return true;
  }
  return false;
};

/** Another word of the clause of the word at `i` opens on a verb. */
const otherVerb = (s: Sentence, i: number): boolean => {
  const info = tokenInfos(s.db);
  let from = i;
  while (from > 0 && !s.tokens[from]!.breakBefore) from--;
  let to = i + 1;
  while (to < s.tokens.length && !s.tokens[to]!.breakBefore) to++;
  return s.tokens
    .slice(from, to)
    .some(({ key }, k) => from + k !== i && info(key).verbFirst);
};

/** A verb of the clause of the word at `i` has the form it asks for (`clauseVerb`). */
const agreesInClause = (
  s: Sentence,
  {
    endings,
    verbs,
    notVerbs,
    objectVerbs,
    notWith,
  }: NonNullable<Rule["clauseVerb"]>,
  i: number,
): boolean => {
  let from = i;
  while (from > 0 && !s.tokens[from]!.breakBefore) from--;
  let to = i + 1;
  while (to < s.tokens.length && !s.tokens[to]!.breakBefore) to++;
  const clause = Array.from({ length: to - from }, (_, k) => from + k);
  const other = clause.some((j) => includes(notWith, s.tokens[j]!.key));
  const agrees = (j: number): boolean => {
    const { key } = s.tokens[j]!;
    if (includes(verbs, key)) return true;
    return (
      !other &&
      (j !== i - 1 ||
        !includes(objectVerbs, key) ||
        inQuestion(s, i) ||
        onlyAdverbials(s, from, j)) &&
      !includes(notVerbs, key) &&
      !nounByCapital(s, j) &&
      formRows(s.db, key).some(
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
      )
    );
  };
  return clause.some((j) => j !== i && agrees(j));
};

/** The word at `j` is no verb, by its capital, where nouns have one. */
const nounByCapital = (s: Sentence, j: number): boolean =>
  s.language.context.capitalNouns &&
  s.tokens[j]!.caseClass !== CaseClass.Lower &&
  !opensSentence(s, j);

/** What the word at `i` opens on, looked up alone. */
const posAt = (s: Sentence, i: number): LookupEntry["pos"] | undefined => {
  const { start, end } = s.tokens[i]!;
  return ownEntries(s.db, s.language, s.context.slice(start, end)).entries[0]
    ?.pos;
};

/** What may stand before the verb with its subject still to come (`dann kommen sie`). */
const BEFORE_VERB: ReadonlySet<LookupEntry["pos"]> = new Set([
  "ADV",
  "SCONJ",
  "CCONJ",
  "PART",
  "INTJ",
]);

/**
 * The words from `from` up to the verb at `verb` hold no subject: adverbs, or a
 * preposition up to its noun (`Am nächsten Montag schreibt …`). None at all is
 * an order (`Geht ihr aus dem Weg!`).
 */
const onlyAdverbials = (s: Sentence, from: number, verb: number): boolean => {
  let inPhrase = false;
  for (let j = from; j < verb; j++) {
    const pos = posAt(s, j) ?? "X";
    if (inPhrase) inPhrase = !nounByCapital(s, j);
    else if (pos === "ADP") inPhrase = true;
    else if (!BEFORE_VERB.has(pos)) return false;
  }
  return verb > from && !inPhrase;
};

/**
 * The finite verb whose subject the pronoun at `i` is by where it stands:
 * after a pronoun that opens the clause (`sie kommen`), before one with no
 * subject yet (`dann kommen sie`), or at the end of a clause the pronoun
 * stands second in (`dass sie morgen kommen`).
 */
const verbOfSubject = (
  s: Sentence,
  i: number,
  objects: ReadonlyArray<string>,
): number | undefined => {
  const { tokens } = s;
  // `und` opens a clause too (`Tom kam und sie gingen`).
  const { conjunctions } = contextRules(s.language);
  let from = i;
  while (
    from > 0 &&
    !tokens[from]!.breakBefore &&
    !conjunctions.has(tokens[from - 1]!.key)
  ) {
    from--;
  }
  if (from < i && conjunctions.has(tokens[from]!.key)) from++;
  const verb = (j: number) => {
    if (nounByCapital(s, j)) return false;
    const pos = posAt(s, j);
    return pos === "VERB" || pos === "AUX";
  };
  const inClause = (j: number) =>
    tokens[j] !== undefined && !tokens[j]!.breakBefore;
  if (from === i) return inClause(i + 1) && verb(i + 1) ? i + 1 : undefined;
  if (verb(i - 1)) {
    for (let j = from; j < i - 1; j++) {
      if (
        !includes(objects, tokens[j]!.key) &&
        !BEFORE_VERB.has(posAt(s, j) ?? "X")
      ) {
        return undefined;
      }
    }
    return i - 1;
  }
  if (from !== i - 1) return undefined;
  let last = i;
  while (inClause(last + 1)) last++;
  return last > i && verb(last) ? last : undefined;
};

const holdsAt = (s: Sentence, rule: Rule, i: number): boolean => {
  if (rule.subjectOf !== undefined) {
    const verb = verbOfSubject(s, i, rule.subjectOf.objects);
    if (verb === undefined) return false;
    const { key } = s.tokens[verb]!;
    const { endings, verbs, notVerbs } = rule.subjectOf;
    return (
      !includes(notVerbs, key) &&
      (includes(verbs, key) || endings.some((ending) => key.endsWith(ending)))
    );
  }
  if (
    i > 0 &&
    !s.tokens[i]!.breakBefore &&
    includes(rule.notAfter, s.tokens[i - 1]!.key)
  ) {
    return false;
  }
  if (rule.stands !== undefined) {
    if (!standsAt(s, rule.stands, i)) return false;
    if (
      rule.clauseVerb !== undefined &&
      !agreesInClause(s, rule.clauseVerb, i)
    ) {
      return false;
    }
    if (rule.next === undefined && rule.nextWords.length === 0) return true;
  }
  let at = i + 1;
  const next = () => {
    const token = s.tokens[at];
    return token === undefined || token.breakBefore ? undefined : token;
  };
  const first = next();
  if (first !== undefined && includes(rule.notBefore, first.key)) return false;
  if (rule.opensQuestion && opensQuestion(s, i)) return true;
  if (first !== undefined && includes(rule.nextWords, first.key)) return true;
  if (rule.next === undefined) return false;
  if (rule.next === "noVerb") return !otherVerb(s, i);
  while (next() !== undefined && includes(rule.skipping, next()!.key)) at++;
  const token = next();
  if (token === undefined) return false;
  if (
    rule.begins.length > 0 &&
    !rule.begins.some((letters) => token.key.startsWith(lookupKey(letters)))
  ) {
    return false;
  }
  if (rule.next === "noInfinitive") {
    const info = tokenInfos(s.db, s.language.context.reflexiveParticles);
    for (
      let word: typeof token | undefined = token;
      word;
      at++, word = next()
    ) {
      if (info(word.key).infinitive) return false;
    }
    return true;
  }
  const { entries } = ownEntries(
    s.db,
    s.language,
    s.context.slice(token.start, token.end),
  );
  // `das Laufen`: a capital is a noun's, where nouns have one.
  const noun =
    s.language.context.capitalNouns && token.caseClass !== CaseClass.Lower;
  const verb =
    !noun && (entries[0]?.pos === "VERB" || entries[0]?.pos === "AUX");
  switch (rule.next) {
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
        lookupKey(entries[0].lemma) === token.key
      );
    case "infinitive":
      return !noun && tokenInfos(s.db)(token.key).infinitive;
    case "nominal":
      return entries[0] !== undefined && NOUN_PHRASE.has(entries[0].pos);
  }
};

/**
 * The headword a rule reads the word at `i` as (`مَنْ` "who"), if one holds:
 * then it isn't the other word spelled so, which `noVerbAfter` may list.
 */
export const readByNextWord = (s: Sentence, i: number): string | undefined =>
  s.language.context.nextWord.find(
    (rule) => includes(rule.words, s.tokens[i]!.key) && holdsAt(s, rule, i),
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
      keys.some((key) => includes(one.words, key)) &&
      s.clicked.every((i) => holdsAt(s, one, i)),
  );
  if (rule === undefined) return own;
  // `wo ist Ihr Chef?`, `können Sie`: the capital has said it already.
  if (
    rule.opens !== undefined &&
    CAPITAL.test(entries[0]?.lemma ?? "") &&
    !CAPITAL.test(rule.opens) &&
    !NOMINAL.has(entries[0]!.pos) &&
    capitalisedInside(s.context, s.tokens, s.clicked)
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
  if (rule.sense !== undefined) {
    if (rule.pos !== undefined && chosen !== Math.min(...part)) return own;
    const { formGrammar: _, ...rest } = entries[chosen]!;
    // A subject is no dative: `ihr kommt`.
    const entry =
      rule.subjectOf === undefined && !rule.noCase
        ? entries[chosen]!
        : { ...rest };
    const at = senseAt(entry, rule.sense);
    entries = entries.with(chosen, {
      ...entry,
      senses: [entry.senses[at]!, ...entry.senses.toSpliced(at, 1)],
    });
  } else if (chosen === 0) return own;
  const positions = [...part].sort((a, b) => a - b);
  const order = [chosen, ...positions.filter((i) => i !== chosen)];
  const moved = [...entries];
  positions.forEach((position, k) => {
    moved[position] = entries[order[k]!]!;
  });
  return { ...own, entries: moved };
};
