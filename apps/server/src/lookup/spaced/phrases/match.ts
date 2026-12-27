import { contextRules } from "../contextRules.ts";
import { tokenInfos } from "../../common/forms.ts";
import { type ContextHit, uniqueHits } from "../../common/tokenize.ts";
import type { Sentence, Word } from "../sentence.ts";
import { placeApart } from "./apart.ts";
import {
  accentMissing,
  climbsToInfinitive,
  impersonalUse,
  isImpersonalPronoun,
  isNegated,
  namePlaced,
  nounInflected,
  reflexivesAgree,
} from "./checks.ts";
import { placeInARow } from "./inARow.ts";
import {
  attachedHosts,
  elidedHost,
  type Matcher,
  type PhraseMatch,
} from "./matcher.ts";
import { type Phrase, phraseIndex } from "./phraseIndex.ts";

/** The sentence has every word of the phrase, in some form. */
const mayStand = (m: Matcher, phrase: Phrase): boolean =>
  phrase.tokens.every(
    (word, p) =>
      m.available.has(word) ||
      phrase.slots[p] ||
      (word === m.reflexive && m.reflexives !== undefined),
  );

/**
 * How `phrase` covers the context word `clicked`, if it does, with its
 * reflexive pronouns agreeing (`reflexivesAgree`) and no infinitive after it
 * that its pronoun may belong to (`climbsToInfinitive`). Used impersonally
 * (`impersonalUse`), it is marked `after`.
 */
const placePhrase = (
  m: Matcher,
  phrase: Phrase,
  clicked: Word,
): PhraseMatch | undefined => {
  if (!mayStand(m, phrase)) return undefined;
  const match =
    placeInARow(m, phrase, clicked) ?? placeApart(m, phrase, clicked);
  if (
    match === undefined ||
    accentMissing(m, phrase, match.placed) ||
    (phrase.noun && !nounInflected(m, phrase, match.placed)) ||
    !namePlaced(phrase, match.placed) ||
    !reflexivesAgree(m, phrase, match.placed) ||
    climbsToInfinitive(m, phrase, match)
  ) {
    return undefined;
  }
  // A verb phrase opening with the pronoun, or with it elided (`s'est
  // levé`), not another person's (`me suis levé`).
  const rule = m.impersonal;
  const first = phrase.tokens[0]!;
  const opens =
    rule !== undefined &&
    phrase.verb &&
    (first === rule.pronoun ||
      (rule.elided !== undefined && first.startsWith(rule.elided))) &&
    isImpersonalPronoun(m, match.placed[0]!);
  return {
    ...match,
    ...(impersonalUse(m, phrase, match) ? { after: true } : {}),
    ...(opens ? { impersonal: true } : {}),
  };
};

/**
 * How `phrase` covers the context word `clicked` (`placePhrase`). Failing
 * that, with a negated verb, whose object may then stand in the genitive
 * (`не имеет значения` for `иметь значение`): the phrase's other words may be
 * in any form, as long as the verb the match uses is the negated one.
 */
const matchPhrase = (
  m: Matcher,
  phrase: Phrase,
  clicked: Word,
): PhraseMatch | undefined => {
  const plain = placePhrase(m, phrase, clicked);
  if (plain !== undefined || m.negation === undefined || !phrase.verb) {
    return plain;
  }
  const match = placePhrase({ ...m, negated: true }, phrase, clicked);
  if (match === undefined) return undefined;
  const verbs = phrase.tokens.flatMap((word, p) =>
    m.info(word).verbLemma ? [p] : [],
  );
  return verbs.some((p) => isNegated(m, match.placed[p]!)) ? match : undefined;
};

/** Phrases kept per lookup, longest first. */
const MAX_PHRASES = 3;

/**
 * Entry ids of the phrases the clicked word is part of, best first: more
 * words, then all in place, then more words written as in the phrase.
 */
export const phraseEntryIds = (s: Sentence): ReadonlyArray<ContextHit> => {
  const { db, language } = s;
  if (s.clicked.length === 0) return [];
  const clickedWords = s.clicked.map((i) => s.words[i]!);
  const index = phraseIndex(db, language);
  const info = tokenInfos(db, language.context.reflexiveParticles);
  const available = new Set<string>();
  const rules = contextRules(language);
  // What a context word can be in a phrase: itself and its lemmas, the word
  // merged into it (`de` of `du`, which needn't be its lemma), and the word
  // written onto an elided one (`en` of `j'en`) with its lemmas, and the
  // reflexive phrases are written with for a reflexive pronoun (`sich` for
  // `mich`).
  const wordsIn = (key: string): ReadonlyArray<string> => {
    const contracted = rules.contracted(key);
    const host = elidedHost(rules.elision, key);
    return [
      key,
      ...info(key).lemmas,
      ...(rules.reflexive !== undefined && rules.reflexives?.has(key) === true
        ? [rules.reflexive]
        : []),
      ...(contracted === undefined ? [] : [contracted]),
      ...(host === undefined ? [] : [host, ...info(host).lemmas]),
      ...(rules.attached === undefined
        ? []
        : [
            ...attachedHosts(rules.attached, info, key, "before"),
            ...attachedHosts(rules.attached, info, key, "after"),
          ].flatMap((word) => [word, ...info(word).lemmas])),
    ];
  };
  // No phrase has the clicked word: nothing to match, and no need to look
  // up the sentence's other words.
  if (
    !clickedWords.some(({ key }) =>
      wordsIn(key).some((word) => index.has(word)),
    )
  ) {
    return [];
  }
  for (const { key } of s.words) {
    for (const word of wordsIn(key)) available.add(word);
  }
  // The phrases that can match here: those whose rarest word the sentence has.
  const present = index.present(available);
  const m: Matcher = {
    words: s.words,
    info,
    ...rules,
    interjectionsInside: language.context.interjectionsInside,
    negated: false,
    available,
  };
  const matches = new Map<number, PhraseMatch>();
  for (const clicked of clickedWords) {
    // Those with the clicked word, in the order its words list them: by the
    // first of its words they have, then in index order.
    const own = wordsIn(clicked.key);
    for (const phrase of index.having(present, own)) {
      const match = matchPhrase(m, phrase, clicked);
      const old = matches.get(phrase.order);
      if (match !== undefined && (old === undefined || rank(match, old) < 0)) {
        matches.set(phrase.order, match);
      }
    }
  }
  // Two forms of one entry (`paesi in via di sviluppo` and, by its noun's
  // form, `paese in via di sviluppo`) take one place.
  const kept: Array<PhraseMatch> = [];
  const taken = new Set<number>();
  for (const match of [...matches.values()].sort(rank)) {
    if (kept.length === MAX_PHRASES) break;
    if (match.phrase.entryIds.every((id) => taken.has(id))) continue;
    kept.push(match);
    for (const id of match.phrase.entryIds) taken.add(id);
  }
  return uniqueHits(
    kept.flatMap((match) =>
      match.phrase.entryIds.map((id) => ({
        id,
        tokens: match.placed.map((word) => word.index),
        ...(match.after === true ? { after: true } : {}),
        ...(match.impersonal === true ? { impersonal: true } : {}),
      })),
    ),
  );
};

const rank = (a: PhraseMatch, b: PhraseMatch): number =>
  Number(a.after === true) - Number(b.after === true) ||
  b.phrase.tokens.length - a.phrase.tokens.length ||
  Number(b.contiguous) - Number(a.contiguous) ||
  b.exact - a.exact;
