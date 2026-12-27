import type { TokenInfo } from "../../common/forms.ts";
import { partOf, reflexiveAgrees } from "../reflexives.ts";
import type { Word } from "../sentence.ts";
import {
  elidedHost,
  isReflexiveSlot,
  type Matcher,
  type PhraseMatch,
  wordMatches,
} from "./matcher.ts";
import type { Phrase } from "./phraseIndex.ts";

/**
 * What a phrase whose words all stand in the sentence (`inARow.ts`,
 * `apart.ts`) must still pass to be meant there.
 */

/**
 * A noun phrase standing in a form its forms lack has a noun among the words
 * that do (`transports` of `moyens de transports`): an adjective alone is no
 * such form (`la maggior` is not `la maggiore` "A major"), and the
 * `inflected` reading of a noun phrase's word takes only nouns and
 * adjectives (`C'est vivant` is not `être vivant`).
 */
export const nounInflected = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<Word>,
): boolean => {
  const changed = placed.flatMap((word, p) =>
    wordMatches(m, phrase, p, word, false) ? [] : [p],
  );
  return (
    changed.length === 0 ||
    changed.some((p) => {
      const { key } = placed[p]!;
      const host = p === 0 ? elidedHost(m.elision, key) : undefined;
      return [key, ...(host === undefined ? [] : [host])].some((form) =>
        m.info(form).nounLemmas.has(phrase.tokens[p]!),
      );
    })
  );
};

/** A name of an article and a word (`The Valley`) stands only where the word is capitalised. */
export const namePlaced = (
  phrase: Phrase,
  placed: ReadonlyArray<Word>,
): boolean => !phrase.articleName || !placed.at(-1)!.lowercase;

/** An accent mark on a letter, decomposed. */
const ACCENTS = /[\u0300\u0301]/gu;

const withoutAccents = (word: string): string =>
  word.normalize("NFD").replace(ACCENTS, "").normalize("NFC");

/**
 * The context writes one of the phrase's words without its accent, which
 * makes it another word, a grammar word: `no se acerca` is no `no sé`. A
 * capitalised word may only lack it for its capital (`A cause de`).
 */
export const accentMissing = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<Word>,
): boolean =>
  placed.some(({ key, lowercase }, p) => {
    const word = phrase.tokens[p]!;
    return (
      key !== word &&
      lowercase &&
      key === withoutAccents(word) &&
      !m.info(key).content
    );
  });

/**
 * The phrase word at `p` is a reflexive pronoun that needs its subject
 * (`reflexiveAgrees`): the reflexive slot, or where phrases spell the
 * person's pronoun (French `me lève`, `te laisse`), one of
 * `reflexiveSubjects` opening a verb phrase, which is also a plain object
 * (`il me montre`, `je te laisse`). Only `sich` stands apart from its verb.
 */
const needsSubject = (m: Matcher, phrase: Phrase, p: number): boolean =>
  m.reflexive !== undefined
    ? isReflexiveSlot(m, phrase, p)
    : p === 0 && phrase.verb && m.reflexiveSubjects.has(phrase.tokens[p]!);

/**
 * Each pronoun standing for the phrase's reflexive agrees with its subject
 * (`reflexiveAgrees`).
 */
export const reflexivesAgree = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<Word>,
): boolean =>
  placed.every(
    (word, p) =>
      !needsSubject(m, phrase, p) || reflexiveAgrees(m.info, m, word),
  );

/** Words between a verb and an infinitive after it (`voy a dar`, `no para de reír`). */
const BEFORE_INFINITIVE: ReadonlySet<string> = new Set(["", "a", "de"]);

/**
 * With `cliticClimbing`, a verb phrase whose words stand in a row is followed
 * by an infinitive that takes it apart:
 *
 * - One whose last word, its verb, stands inflected (`no parar` as `no
 *   para`) is that verb with an infinitive, directly or after `a` or `de`
 *   (`no para intentar` is "not in order to try").
 * - A reflexive's form (`te puedes`, `me levanto`) ending in a verb that lets
 *   its pronoun climb, followed by its infinitive, directly or after the word
 *   the verb takes (`ir a`): the pronoun may be the infinitive's (`te puedes
 *   encontrar` is "you can find", not `poderse`; `me voy a dar una ducha`).
 *   So may a causative's, unless it is the impersonal pronoun (`ti fa
 *   addormentare`, not `farsi`; `si fece sentire` is `farsi`). Another verb
 *   keeps it (`me levanto a comer`).
 */
export const climbsToInfinitive = (
  m: Matcher,
  phrase: Phrase,
  match: PhraseMatch,
): boolean => {
  if (m.cliticClimbing.size === 0 || !match.contiguous || !phrase.verb) {
    return false;
  }
  const last = match.placed.at(-1)!;
  /**
   * Whether `links` lead from the word at `from` to an infinitive: directly
   * (`""`) or after one of them (`ir a`), each word passing `isVerb`.
   */
  const verbAfter = (
    { after }: Word,
    links: ReadonlySet<string>,
    isVerb: (info: TokenInfo) => boolean,
  ) => {
    if (after === undefined) return false;
    const then = after.after;
    return (
      (links.has("") && isVerb(m.info(after.key))) ||
      (links.has(after.key) && then !== undefined && isVerb(m.info(then.key)))
    );
  };
  if (phrase.tokens.at(-1) !== last.key) {
    // Any verb's lemma counts here, even a form with an entry of its own
    // (`no se puede` is not `no sé`).
    return (
      m.info(last.key).verb &&
      verbAfter(last, BEFORE_INFINITIVE, (info) => info.verbLemma)
    );
  }
  const lemmas = [...m.info(last.key).lemmas];
  const links = new Set(
    lemmas.flatMap((lemma) => [...(m.cliticClimbing.get(lemma) ?? [])]),
  );
  if (
    lemmas.some((lemma) => m.causatives.has(lemma)) &&
    !isImpersonalPronoun(m, match.placed[0]!)
  ) {
    links.add("");
  }
  // An adverb may stand before the infinitive (`ti fa sempre ridere`); a
  // form with an entry of its own is none (`ti fai male devi pagare`).
  const skip = last.after;
  const from = skip !== undefined && m.info(skip.key).adverbFirst ? skip : last;
  return links.size > 0 && verbAfter(from, links, (info) => info.infinitive);
};

/** The context word is `impersonal.pronoun`, or it written onto the verb (`s'achète`). */
export const isImpersonalPronoun = (
  { impersonal: rule }: Matcher,
  { key }: Word,
): boolean => {
  if (rule === undefined) return false;
  return (
    key === rule.pronoun ||
    (rule.elided !== undefined &&
      key.startsWith(rule.elided) &&
      key.length > rule.elided.length)
  );
};

/** `words` are a preposition and its one noun (`nel messaggio`), so no subject. */
const isPlacePhrase = (m: Matcher, words: ReadonlyArray<Word>): boolean =>
  words[0] !== undefined &&
  m.info(words[0].key).preposition &&
  words.filter(({ key }) => m.info(key).content).length === 1;

/**
 * With `impersonal`, a verb phrase opening with its pronoun, in a row and
 * followed by a marker, with no subject or content word right before it:
 * `se dice que` "it is said that", `si ritiene che`, not `decirse`,
 * `ritenersi`. A content word there may be the subject (`Juan se acuerda
 * que`), unless it is a preposition's that opens the part (`nel messaggio si
 * dice che`), and so may a listed pronoun anywhere before it in its part of
 * the clause (`ella se acuerda que`, `ella ya se acuerda que`).
 */
export const impersonalUse = (
  m: Matcher,
  phrase: Phrase,
  match: PhraseMatch,
): boolean => {
  const rule = m.impersonal;
  if (
    rule === undefined ||
    !phrase.verb ||
    !match.contiguous ||
    phrase.tokens[0] !== rule.pronoun
  ) {
    return false;
  }
  const first = match.placed[0]!;
  const last = match.placed.at(-1)!;
  if (first.key !== rule.pronoun) return false;
  if (last.after === undefined || !rule.markers.has(last.after.key)) {
    return false;
  }
  if (first.before === undefined) return true;
  const part = partOf(first, m.conjunctions);
  const before = part.slice(0, part.indexOf(first));
  if (m.info(first.before.key).content && !isPlacePhrase(m, before)) {
    return false;
  }
  return !before.some(({ key }) => rule.subjects.has(key));
};

/**
 * The verb of the context is negated: right after the negation (`не
 * имеет`), or after it and one helper verb (`не будет иметь`, `не могу дать`),
 * which also puts the object in the genitive.
 */
export const isNegated = (m: Matcher, { before }: Word): boolean =>
  before !== undefined &&
  (before.key === m.negation ||
    (m.info(before.key).verb && before.before?.key === m.negation));
