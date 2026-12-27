import { attachedSplits, type Split, splitAllows } from "@dict/core/attached";
import type { Attached } from "@dict/core/language";
import { CaseClass } from "@dict/core/schema";
import type { TokenInfo } from "../../common/forms.ts";
import type { Impersonal } from "../contextRules.ts";
import type { Word } from "../sentence.ts";
import type { Phrase } from "./phraseIndex.ts";

export type Matcher = {
  readonly words: ReadonlyArray<Word>;
  readonly info: (key: string, wordClass?: CaseClass) => TokenInfo;
  readonly reflexive: string | undefined;
  readonly reflexives: ReadonlySet<string> | undefined;
  /** Reflexives that need their subject in the clause (`context.reflexiveSubjects`). */
  readonly reflexiveSubjects: ReadonlyMap<string, ReadonlySet<string>>;
  /** Of those, the ones an imperative opening the clause takes alone. */
  readonly imperativeReflexives: ReadonlySet<string>;
  /** The negation before a verb and its object pronouns (`context.preverbalNegation`). */
  readonly preverbalNegation: ReadonlySet<string>;
  /** How such an imperative is told from a question (`context.imperativeStem`). */
  readonly imperativeStem:
    | {
        readonly pronouns: ReadonlySet<string>;
        readonly infinitiveEndings: ReadonlyArray<string>;
        readonly notEndings: ReadonlyArray<string>;
      }
    | undefined;
  /** Verbs whose pronoun may belong to the infinitive after them, with the word before it (`context.cliticClimbing`). */
  readonly cliticClimbing: ReadonlyMap<string, ReadonlySet<string>>;
  /** Verbs whose pronoun, unless the impersonal one, is the infinitive's doer (`context.causatives`). */
  readonly causatives: ReadonlySet<string>;
  /** `se` + verb + `que` is impersonal (`context.impersonal`). */
  readonly impersonal: Impersonal | undefined;
  /** A capitalised word inside a clause is a noun (`context.capitalNouns`). */
  readonly capitalNouns: boolean;
  /** Words allowed between a verb and the rest of its phrase (`context.maxGap`). */
  readonly maxGap: number;
  /** This language's verb negation (`context.negation`). */
  readonly negation: string | undefined;
  /**
   * Trying the phrase with a negated verb (`matchPhrase`): its other words
   * may stand in any of their forms, not only the phrase's own (`не даю слова`).
   */
  readonly negated: boolean;
  /**
   * The verb of a phrase that comes before the rest leaves the rest at the
   * end of the clause, as in German (`tritt morgen in Kraft`). Without this,
   * the `ist an` row of `an sein` matches `Er ist an der Uni`.
   */
  readonly bracket: boolean;
  /** Hyphen-joined parts are one word (`context.hyphenWords`). */
  readonly hyphenWords: boolean;
  /** Conjunctions that end a clause (`context.clauseConjunctions`). */
  readonly conjunctions: ReadonlySet<string>;
  /** Particles of reflexive verbs (`context.reflexiveParticles`). */
  readonly reflexiveParticles: ReadonlySet<string>;
  /** Particles of phrasal verbs (`context.phrasalParticles`). */
  readonly phrasalParticles: ReadonlySet<string>;
  /** Placeholders only a possessive fills (`context.possessivePlaceholders`). */
  readonly possessivePlaceholders: ReadonlySet<string>;
  /** The word is a possessive (`my`, `Tom's`). */
  readonly isPossessive: (key: string) => boolean;
  /** Words no verb follows (`context.noVerbAfter`). */
  readonly noVerbAfter: ReadonlySet<string>;
  /** The word a contraction stands for as a phrase's last word (`context.contractions`). */
  readonly contracted: (key: string) => string | undefined;
  /** Elided words are written onto the next word (`elision`). */
  readonly elision: boolean;
  /** Interjections show inside a clause too (`context.interjectionsInside`). */
  readonly interjectionsInside: boolean;
  /** Short words are written onto the next or the last (`attached`). */
  readonly attached: Attached | undefined;
  /** Every context word and its lemmas: a phrase with a word outside it can't match. */
  readonly available: ReadonlySet<string>;
};

export type PhraseMatch = {
  readonly phrase: Phrase;
  /** All words in place, not a verb moved away from the rest. */
  readonly contiguous: boolean;
  /** Words written exactly as in the phrase. */
  readonly exact: number;
  /** The context word each phrase word stands for. */
  readonly placed: ReadonlyArray<Word>;
  /** Used impersonally (`impersonalUse`): shown after the word's own entries. */
  readonly after?: boolean;
  /** Opens with the pronoun that may make it impersonal (`se vende`): its plain verb gets `impersonal.label`. */
  readonly impersonal?: boolean;
};

/**
 * The word an elided word is written onto, with `elision`: `en` of `j'en`.
 * Undefined for a word with no elided word before it.
 */
export const elidedHost = (
  elision: boolean,
  key: string,
): string | undefined => {
  if (!elision) return undefined;
  const host = key.slice(key.indexOf("'") + 1);
  return host !== key && /\p{L}/u.test(host) ? host : undefined;
};

type Hosts = Readonly<Record<"before" | "after", ReadonlyArray<Split>>>;

/** `attachedHosts` of words met before: every phrase asks for the same ones. */
const hostsByLanguage = new WeakMap<Attached, Map<string, Hosts>>();

const MAX_HOSTS = 10_000;

/**
 * With `attached`, the words `key` is with short ones written onto it: before
 * it only (`وعلى` is `على`), which a phrase can start with, or after it only
 * (`أنه` is `أن`), which it can end with; only one with an entry the short
 * word goes with (`splitAllows`).
 */
export const attachedHosts = (
  attached: Attached,
  info: Matcher["info"],
  key: string,
  side: "before" | "after",
): ReadonlyArray<string> => {
  let known = hostsByLanguage.get(attached);
  if (known === undefined || known.size >= MAX_HOSTS) {
    known = new Map();
    hostsByLanguage.set(attached, known);
  }
  let hosts = known.get(key);
  if (hosts === undefined) {
    const splits = attachedSplits(attached, key);
    hosts = {
      before: splits.filter((split) => split.after === undefined),
      after: splits.filter((split) => split.before.length === 0),
    };
    known.set(key, hosts);
  }
  return [
    ...new Set(
      hosts[side].flatMap((split) => {
        const { words } = info(split.host);
        // A word only phrases have has no entry to ask.
        return words.length === 0 ||
          words.some(({ pos, lemma }) => splitAllows(split, pos, lemma))
          ? [split.host]
          : [];
      }),
    ),
  ];
};

/**
 * The word at `p` of `phrase` can be the context word `key` (`wordMatches`);
 * without `inflected`, only as written.
 */
const keyMatches = (
  m: Matcher,
  phrase: Phrase,
  p: number,
  key: string,
  inflected = true,
): boolean => {
  const word = phrase.tokens[p]!;
  if (key === word) return true;
  if (phrase.slots[p]) {
    return m.possessivePlaceholders.has(word)
      ? m.isPossessive(key)
      : /\p{L}/u.test(key);
  }
  if (
    p === phrase.tokens.length - 1 &&
    phrase.tokens.length > 1 &&
    m.contracted(key) === word
  ) {
    return true;
  }
  if (word === m.reflexive && m.reflexives?.has(key) === true) {
    return true;
  }
  if (!inflected) return false;
  if (phrase.noun) {
    const info = m.info(key);
    return info.nounLemmas.has(word) || info.adjectiveLemmas.has(word);
  }
  if (!phrase.verb || !m.info(key).lemmas.has(word)) return false;
  return m.negated || m.info(word).verbLemma;
};

/**
 * The word at `p` of `phrase` can stand for the context word: as
 * written, as a reflexive, or inflected if it is the verb of a verb phrase
 * (`miało miejsce` for `mieć miejsce`), or any word of a negated one
 * (`не имеет значения`), or a noun or adjective of a noun's
 * (`moyens de transports` for `moyen de transport`, though its forms list
 * only `moyens de transport`; see `nounInflected`). Other words only match the phrase's own forms, so `niczego`
 * doesn't make the interjection `to nic`. The last word may also be
 * merged with the word after it (`à partir du` for `à partir de`, `parce
 * qu'il` for `parce que`), and the first written onto an elided word before
 * it (`j'en ai marre` for `en avoir marre`, `il m'en veut` for `en vouloir`)
 * or a short word (`وعلى سبيل المثال`; the last word with one after it, `بعد أنه`),
 * unless the phrase joins its next word to it with a hyphen: `c'est ce que`
 * is not `est-ce que`.
 */
export const wordMatches = (
  m: Matcher,
  phrase: Phrase,
  p: number,
  { key }: Word,
  inflected = true,
): boolean => {
  if (keyMatches(m, phrase, p, key, inflected)) return true;
  const host =
    p === 0 && phrase.joined[1] !== true
      ? elidedHost(m.elision, key)
      : undefined;
  if (host !== undefined && keyMatches(m, phrase, p, host, inflected)) {
    return true;
  }
  const { attached } = m;
  if (attached === undefined) return false;
  const hosts = (side: keyof Hosts) =>
    attachedHosts(attached, m.info, key, side).some((word) =>
      keyMatches(m, phrase, p, word, inflected),
    );
  return (
    (p === 0 && hosts("before")) ||
    (p === phrase.tokens.length - 1 && hosts("after"))
  );
};

/** Fewest words of a phrase a comma may split before its last word. */
const MIN_SPLIT_PHRASE_WORDS = 3;

/**
 * A comma before the last word of a phrase that ends in a conjunction, which
 * the dictionary writes without it: `после того, как` for `после того как`,
 * `до тех пор, пока`. Only in phrases of three words or more: a comma inside
 * a two-word one usually makes two words of it (`так, как` is "the way that",
 * not `так как` "because"; `так, что` isn't `так что`). Not for
 * interjections, which stand as a clause of their own, nor for a verb phrase
 * whose verb stands apart, which must keep the rest in one clause.
 */
const splitConjunction = (
  m: Matcher,
  phrase: Phrase,
  p: number,
  word: Word,
): boolean =>
  word.afterComma &&
  !phrase.interjection &&
  p === phrase.tokens.length - 1 &&
  phrase.tokens.length >= MIN_SPLIT_PHRASE_WORDS &&
  m.info(phrase.tokens[p]!).conjunction;

/**
 * The phrase words `positions` sit at the context word `first` and the ones after
 * it, in that order, in one clause, with a clause break only where the phrase has
 * one (`z. B.`). Where hyphens join words, the run starts and ends at whole
 * words, so `то есть` doesn't match `кто-то есть`; inside it, a hyphen may
 * stand for a space (`треш-стримеров` for `треш стример`).
 */
export const runMatches = (
  m: Matcher,
  phrase: Phrase,
  positions: ReadonlyArray<number>,
  first: Word,
): boolean =>
  !(
    m.hyphenWords &&
    (first.joinedBefore ||
      m.words[first.index + positions.length]?.joinedBefore === true)
  ) &&
  positions.every((p, offset) => {
    const word = m.words[first.index + offset];
    return (
      word !== undefined &&
      wordMatches(m, phrase, p, word) &&
      (offset === 0 ||
        !word.opensClause ||
        phrase.breaks[p] === true ||
        splitConjunction(m, phrase, p, word))
    );
  });

export const exactCount = (
  phrase: Phrase,
  placed: ReadonlyArray<Word>,
): number => placed.filter(({ key }, p) => key === phrase.tokens[p]).length;

/**
 * The context word is a content word, or an elided word written onto one
 * (`l'encontre` in `va ainsi à l'encontre de`, `l'air` in `a toujours l'air`).
 * Not when only its elided word stands for the phrase's `word`, as a
 * contraction: in `sta succedendo all'economia`, `all'` is the `a` of
 * `stare a`, and `economia` no word of it.
 */
export const isContent = (
  m: Matcher,
  { key, caseClass }: Word,
  word: string,
): boolean => {
  if (m.info(key, caseClass).content) return true;
  if (key !== word && m.contracted(key) === word) return false;
  const host = elidedHost(m.elision, key);
  return host !== undefined && m.info(host).content;
};

/** What a word is that only rarely is a verb's form (`schon`). */
const GRAMMAR_POS: ReadonlySet<string> = new Set([
  "ADP",
  "ADV",
  "CCONJ",
  "DET",
  "NUM",
  "PART",
  "PRON",
  "SCONJ",
]);

/**
 * The word is a grammar word that is only rarely a form of a verb
 * (`ein`, `schon` and `mehr` of `einen`, `schonen` and `mehren`), and doesn't
 * end its clause as that verb (`sie müssen sich einigen`).
 */
export const isGrammarWord = (m: Matcher, word: Word): boolean => {
  const { key } = word;
  const usual = m.info(key, CaseClass.Lower).words[0]?.pos;
  return (
    usual !== undefined &&
    GRAMMAR_POS.has(usual) &&
    !(m.info(key).verbLemma && word.endsPart(m.conjunctions))
  );
};

/** The context word is no verb: right after a word of `noVerbAfter` (`lights` in `turn the lights off`). */
export const isNounPlace = (m: Matcher, { before }: Word): boolean =>
  before !== undefined && m.noVerbAfter.has(before.key);

/** The phrase word at `p` is its reflexive (`sich`), which any of `reflexives` stands for. */
export const isReflexiveSlot = (
  m: Matcher,
  phrase: Phrase,
  p: number,
): boolean => phrase.tokens[p] === m.reflexive && m.reflexives !== undefined;

/** The phrase is a verb and a particle (`take off`), with `phrasalParticles`. */
export const isPhrasal = (m: Matcher, phrase: Phrase): boolean =>
  phrase.verb &&
  phrase.tokens.length === 2 &&
  m.phrasalParticles.has(phrase.tokens[1]!);

/** The phrase is a verb and its reflexive particle (`bawić się`, `context.reflexiveParticles`). */
export const isParticleVerb = (m: Matcher, phrase: Phrase): boolean =>
  phrase.verb &&
  phrase.tokens.length === 2 &&
  m.reflexiveParticles.has(phrase.tokens[1]!);

/**
 * With `reflexiveParticles`, the particle is no part of the context's `verb`: the word there is another one first (`mnie się`, "me", is no
 * `miąć się`), or it is one of `cliticClimbing` with an infinitive after it in
 * its clause, whose particle it is (`nie chciałam się bawić`, `przestań się
 * śmiać`).
 */
export const isOthersParticle = (m: Matcher, verb: Word): boolean => {
  const info = m.info(verb.key);
  if (!info.verbFirst && !info.content) return true;
  if (![...info.lemmas].some((lemma) => m.cliticClimbing.has(lemma))) {
    return false;
  }
  for (let word = verb.after; word !== undefined; word = word.after) {
    if (m.info(word.key).infinitive) return true;
  }
  return false;
};
