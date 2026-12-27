import { CaseClass } from "@dict/core/schema";
import { partOf } from "../reflexives.ts";
import type { Word } from "../sentence.ts";
import {
  exactCount,
  isContent,
  isGrammarWord,
  isNounPlace,
  isOthersParticle,
  isParticleVerb,
  isPhrasal,
  isReflexiveSlot,
  type Matcher,
  type PhraseMatch,
  runMatches,
  wordMatches,
} from "./matcher.ts";
import type { Phrase } from "./phraseIndex.ts";

/** The context word is part of a hyphen-joined word. */
const inHyphenWord = (m: Matcher, { joinedBefore, next }: Word): boolean =>
  m.hyphenWords && (joinedBefore || next?.joinedBefore === true);

/**
 * The particle stands apart from its verb, as in `took
 * his coat off`: no noun of its own follows it, whose preposition it would be
 * (`took his coat in the rain`).
 */
const isPlacedParticle = (m: Matcher, { key, after }: Word): boolean =>
  m.phrasalParticles.has(key) &&
  (after === undefined ||
    (!m.noVerbAfter.has(after.key) &&
      !m.info(after.key, after.caseClass).content));

/**
 * A reflexive pronoun alone is `verb`'s (German order): right
 * after it, or with one word between (`freue mich`, `freue ich mich`), or
 * before it where the verb ends the clause, with only verbs after it
 * (`dass ich mich freue`, `ich habe mich gefreut`, `sich vollzogen hatte`).
 * Not a capitalised word inside the clause, which is a noun (`ein Wandel`),
 * nor a grammar word (`isGrammarWord`).
 */
const reflexiveNear = (m: Matcher, verb: Word, pronoun: Word): boolean => {
  if (
    m.capitalNouns &&
    !verb.opensClause &&
    verb.caseClass === CaseClass.Capitalised
  ) {
    return false;
  }
  if (isGrammarWord(m, verb)) return false;
  if (verb.index < pronoun.index) return pronoun.index - verb.index - 1 <= 1;
  for (let word = verb; !word.endsPart(m.conjunctions);) {
    word = word.after!;
    if (!m.info(word.key).verb) return false;
  }
  return true;
};

/** Most words between a reflexive particle and its verb after it. */
const MAX_PARTICLE_GAP = 4;

/** The word right before the particle is a verb it belongs to, not one of `cliticClimbing`. */
const followsOwnVerb = (m: Matcher, { before }: Word): boolean => {
  if (before === undefined) return false;
  const info = m.info(before.key);
  return (
    info.verbFirst &&
    ![...info.lemmas].some((lemma) => m.cliticClimbing.has(lemma))
  );
};

/**
 * Whether `particle` is `verb`'s, with words
 * between them: no other verb is, nor one right before the particle, which
 * would have it (`martwi się tym, co robi`). A verb of
 * `cliticClimbing` between them passes it on (`jak się będę zachowywał`).
 * More than `maxGap` words only where the particle comes first (`chciałbym
 * się z nim jutro spotkać`).
 */
const reachesVerb = (m: Matcher, particle: Word, verb: Word): boolean => {
  const isBefore = particle.index < verb.index;
  const [from, to] = isBefore ? [particle, verb] : [verb, particle];
  const between = m.words.slice(from.index + 1, to.index);
  if (between.length === 0) return true;
  const verbs = between
    .map(({ key }) => m.info(key))
    .filter((info) => info.verbFirst);
  if (!isBefore) return verbs.length === 0 && between.length <= m.maxGap;
  return (
    between.length <= MAX_PARTICLE_GAP &&
    !followsOwnVerb(m, particle) &&
    verbs.every(({ lemmas }) =>
      [...lemmas].some((lemma) => m.cliticClimbing.has(lemma)),
    )
  );
};

/** A phrase's words without its verb, where they stand in the context. */
type Rest = {
  /** Which of the phrase's words they are. */
  readonly positions: ReadonlyArray<number>;
  readonly words: ReadonlyArray<Word>;
  /** They are a reflexive pronoun alone. */
  readonly onlyReflexive: boolean;
  /** They are a phrasal verb's particle, after its object. */
  readonly isParticle: boolean;
};

/**
 * The rest of `phrase` in a row from `first` on, in one clause. It needs a
 * content word, or a reflexive verb's particle (`się` of `bawić się`), which
 * stands apart from its verb, as does a reflexive pronoun (`sich` of `sich
 * freuen`: `freue mich`), and a phrasal verb's particle after its object.
 */
const restAt = (
  m: Matcher,
  phrase: Phrase,
  verb: number,
  positions: ReadonlyArray<number>,
  first: Word,
): Rest | undefined => {
  const last = m.words[first.index + positions.length - 1];
  if (last === undefined || !last.sharesClause(first)) return undefined;
  if (!runMatches(m, phrase, positions, first)) return undefined;
  const words = m.words.slice(first.index, last.index + 1);
  const onlyReflexive = positions.every((p) => isReflexiveSlot(m, phrase, p));
  const isParticle =
    verb === 0 && isPhrasal(m, phrase) && isPlacedParticle(m, first);
  const standsApart =
    onlyReflexive ||
    isParticle ||
    words.every(({ key }) => m.reflexiveParticles.has(key)) ||
    words.some(
      (word, k) =>
        !phrase.slots[positions[k]!] &&
        isContent(m, word, phrase.tokens[positions[k]!]!),
    );
  return standsApart
    ? { positions, words, onlyReflexive, isParticle }
    : undefined;
};

/** The words of the clause that can be the phrase's verb, its word at `verb`, with `rest`. */
const verbsOf = (
  m: Matcher,
  phrase: Phrase,
  verb: number,
  { words, onlyReflexive, isParticle }: Rest,
): ReadonlyArray<Word> => {
  const first = words[0]!;
  // A reflexive pronoun alone in a part of the clause that is a clause
  // of its own, a conjunction and a subject (`ich freue mich und er
  // freut sich`), is the verb's of that part. Elsewhere a conjunction
  // may join only words (`sich auf die Familie und Freunde
  // konzentrieren`), or a verb sharing the subject (`und habe mich ...
  // gestürzt`, whose `habe` is no `sich haben`).
  const part =
    m.bracket && onlyReflexive ? partOf(first, m.conjunctions) : undefined;
  const ownPart =
    part !== undefined &&
    m.conjunctions.has(part[0]!.key) &&
    part.indexOf(first) > 1 &&
    !m.info(part[1]!.key).verb;
  return first.clause.filter(
    (word) =>
      !words.includes(word) &&
      !inHyphenWord(m, word) &&
      !(isParticle && (word.index > first.index || isNounPlace(m, word))) &&
      wordMatches(m, phrase, verb, word) &&
      !(ownPart && !part.includes(word)),
  );
};

/**
 * Words between the verb and the rest. The negation belongs to the verb
 * (`слова никому не давал`), so it doesn't count.
 */
const gapTo = (m: Matcher, { words }: Rest, verb: Word): number => {
  const first = words[0]!.index;
  const last = words.at(-1)!.index;
  if (verb.index < first) return first - verb.index - 1;
  const gap = verb.index - last - 1;
  return gap > 0 && verb.before?.key === m.negation ? gap - 1 : gap;
};

/** The phrase's verb may stand at `place`, with `rest` where it is. */
const mayStandAt = (
  m: Matcher,
  phrase: Phrase,
  verb: number,
  rest: Rest,
  place: Word,
): boolean => {
  const first = rest.words[0]!;
  const last = rest.words.at(-1)!;
  // A reflexive pronoun alone stands near its verb (`reflexiveNear`).
  if (m.bracket && rest.onlyReflexive && !reflexiveNear(m, place, first)) {
    return false;
  }
  const isTurned =
    verb === 0 ? place.index > first.index : place.index < last.index;
  // `To miejsce ma duszę` is "this place has": no `mieć miejsce`.
  if (phrase.ordered && isTurned) return false;
  const particleVerb = isParticleVerb(m, phrase);
  if (m.bracket) {
    // A verb after the rest stands next to it (`ums Leben kam`), which
    // the contiguous match covers. One far after it is another verb's.
    if (
      !rest.onlyReflexive &&
      (place.index > first.index || !last.endsPart(m.conjunctions))
    ) {
      return false;
    }
  } else {
    // A rest of verbs alone keeps the phrase's order, the verb on its own
    // side: `va faire` is `aller` with an infinitive (the near future),
    // not `faire aller` "to fool" read backwards. A verb here is a verb's
    // lemma read first as a verb: not `dość` "enough", which Wiktionary
    // also has as a verb. German puts the verb first anyway, and the
    // bracket above keeps it in place.
    if (
      isTurned &&
      rest.positions.every((p) => {
        const info = m.info(phrase.tokens[p]!);
        return info.verbLemma && info.verbFirst;
      })
    ) {
      return false;
    }
    // Elsewhere only a few words come between (`miało to miejsce`,
    // `context.maxGap`), so `jest to się w dupie` isn't `być w dupie`.
    if (
      particleVerb
        ? !reachesVerb(m, first, place)
        : gapTo(m, rest, place) > m.maxGap
    ) {
      return false;
    }
  }
  return !(particleVerb && isOthersParticle(m, place));
};

/**
 * How a verb `phrase` covers the context word `clicked` with its verb away
 * from the rest, which stands in a row in the same clause (`tritt morgen in
 * Kraft` for `in Kraft treten`), if it does; in German only before the rest,
 * which then ends the clause, elsewhere at most a word away. The rest has to
 * hold a content word, or `an sein` would match any `an` near `ist`.
 */
export const placeApart = (
  m: Matcher,
  phrase: Phrase,
  clicked: Word,
): PhraseMatch | undefined => {
  const n = phrase.tokens.length;
  // In German an untyped phrase keeps its own order (`sprechen Sie Englisch`).
  if (n < 2 || !phrase.verb || (m.bracket && !phrase.verbEntry)) {
    return undefined;
  }
  const { clause } = clicked;
  const all = phrase.tokens.map((_, p) => p);
  for (const verb of [n - 1, 0]) {
    if (!m.info(phrase.tokens[verb]!).verbLemma) continue;
    const positions = all.filter((p) => p !== verb);
    for (const first of clause) {
      const rest = restAt(m, phrase, verb, positions, first);
      if (rest === undefined) continue;
      const verbs = verbsOf(m, phrase, verb, rest);
      const covers =
        verbs.includes(clicked) ||
        rest.words.some(
          (word, k) => word === clicked && !phrase.slots[positions[k]!],
        );
      if (!covers || verbs.length === 0) continue;
      // The clicked verb, or else in German the first (it comes before the
      // rest) and elsewhere the nearest (`дал ему и дал тебе слово`).
      const place = verbs.includes(clicked)
        ? clicked
        : m.bracket
          ? verbs[0]!
          : verbs.reduce((best, word) =>
              gapTo(m, rest, word) < gapTo(m, rest, best) ? word : best,
            );
      if (!mayStandAt(m, phrase, verb, rest, place)) continue;
      const placed = all.map((p) =>
        p === verb ? place : rest.words[positions.indexOf(p)]!,
      );
      return {
        phrase,
        contiguous: false,
        exact: exactCount(phrase, placed),
        placed,
      };
    }
  }
  return undefined;
};
