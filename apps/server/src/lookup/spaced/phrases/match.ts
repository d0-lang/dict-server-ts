import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { attachedSplits, type Split, splitAllows } from "@dict/core/attached";
import type { Attached, Language } from "@dict/core/language";
import { CaseClass } from "@dict/core/schema";
import {
  contextRules,
  type Impersonal,
  NO_CONJUNCTIONS,
} from "../contextRules.ts";
import { type TokenInfo, tokenInfos } from "../../common/forms.ts";
import { partOf, reflexiveAgrees } from "../reflexives.ts";
import {
  endsClause,
  positionsOf,
  type Token,
  tokenize,
  type ContextHit,
  uniqueHits,
} from "../../common/tokenize.ts";
import { type Phrase, phraseIndex } from "./phraseIndex.ts";

type Matcher = {
  readonly tokens: ReadonlyArray<Token>;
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

/**
 * The word an elided word is written onto, with `elision`: `en` of `j'en`.
 * Undefined for a word with no elided word before it.
 */
const elidedHost = (elision: boolean, key: string): string | undefined => {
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
const attachedHosts = (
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
 * The word at `p` of `phrase` can stand for the context word at `at`: as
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
const wordMatches = (
  m: Matcher,
  phrase: Phrase,
  p: number,
  at: number,
  inflected = true,
): boolean => {
  const token = m.tokens[at];
  if (token === undefined) return false;
  if (keyMatches(m, phrase, p, token.key, inflected)) return true;
  const host =
    p === 0 && phrase.joined[1] !== true
      ? elidedHost(m.elision, token.key)
      : undefined;
  if (host !== undefined && keyMatches(m, phrase, p, host, inflected)) {
    return true;
  }
  const { attached } = m;
  if (attached === undefined) return false;
  const hosts = (side: keyof Hosts) =>
    attachedHosts(attached, m.info, token.key, side).some((word) =>
      keyMatches(m, phrase, p, word, inflected),
    );
  return (
    (p === 0 && hosts("before")) ||
    (p === phrase.tokens.length - 1 && hosts("after"))
  );
};

/**
 * A noun phrase standing in a form its forms lack has a noun among the words
 * that do (`transports` of `moyens de transports`): an adjective alone is no
 * such form (`la maggior` is not `la maggiore` "A major"), and the
 * `inflected` reading of a noun phrase's word takes only nouns and
 * adjectives (`C'est vivant` is not `être vivant`).
 */
const nounInflected = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<number>,
): boolean => {
  const changed = placed.flatMap((at, p) =>
    wordMatches(m, phrase, p, at, false) ? [] : [p],
  );
  return (
    changed.length === 0 ||
    changed.some((p) => {
      const key = m.tokens[placed[p]!]!.key;
      const host = p === 0 ? elidedHost(m.elision, key) : undefined;
      return [key, ...(host === undefined ? [] : [host])].some((form) =>
        m.info(form).nounLemmas.has(phrase.tokens[p]!),
      );
    })
  );
};

/**
 * The verb at context word `i` is negated: right after the negation (`не
 * имеет`), or after it and one helper verb (`не будет иметь`, `не могу дать`),
 * which also puts the object in the genitive.
 */
const negatedAt = (m: Matcher, i: number): boolean => {
  const before = (j: number) =>
    j > 0 && !m.tokens[j]!.breakBefore ? m.tokens[j - 1] : undefined;
  const prev = before(i);
  if (prev === undefined) return false;
  if (prev.key === m.negation) return true;
  return m.info(prev.key).verb && before(i - 1)?.key === m.negation;
};

/**
 * The phrase words `positions` sit at context words `start`, `start + 1`, ...
 * in that order, in one clause, with a clause break only where the phrase has
 * one (`z. B.`). Where hyphens join words, the run starts and ends at whole
 * words, so `то есть` doesn't match `кто-то есть`; inside it, a hyphen may
 * stand for a space (`треш-стримеров` for `треш стример`).
 */
const runMatches = (
  m: Matcher,
  phrase: Phrase,
  positions: ReadonlyArray<number>,
  start: number,
): boolean =>
  !(m.hyphenWords && m.tokens[start]?.joinedBefore === true) &&
  !(
    m.hyphenWords && m.tokens[start + positions.length]?.joinedBefore === true
  ) &&
  positions.every((p, offset) => {
    const at = start + offset;
    const token = m.tokens[at];
    if (token === undefined || !wordMatches(m, phrase, p, at)) {
      return false;
    }
    return (
      offset === 0 ||
      !token.breakBefore ||
      phrase.breaks[p] === true ||
      splitConjunction(m, phrase, p, token)
    );
  });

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
  token: Token,
): boolean =>
  token.commaBefore &&
  !phrase.interjection &&
  p === phrase.tokens.length - 1 &&
  phrase.tokens.length >= MIN_SPLIT_PHRASE_WORDS &&
  m.info(phrase.tokens[p]!).conjunction;

/**
 * The context word is a content word, or an elided word written onto one
 * (`l'encontre` in `va ainsi à l'encontre de`, `l'air` in `a toujours l'air`).
 * Not when only its elided word stands for the phrase's `word`, as a
 * contraction: in `sta succedendo all'economia`, `all'` is the `a` of
 * `stare a`, and `economia` no word of it.
 */
const isContent = (m: Matcher, token: Token, word: string): boolean => {
  if (m.info(token.key, token.caseClass).content) return true;
  if (token.key !== word && m.contracted(token.key) === word) return false;
  const host = elidedHost(m.elision, token.key);
  return host !== undefined && m.info(host).content;
};

/** The context word at `i` is part of a hyphen-joined word. */
const inHyphenWord = (m: Matcher, i: number): boolean =>
  m.hyphenWords &&
  (m.tokens[i]!.joinedBefore || m.tokens[i + 1]?.joinedBefore === true);

type PhraseMatch = {
  readonly phrase: Phrase;
  /** All words in place, not a verb moved away from the rest. */
  readonly contiguous: boolean;
  /** Words written exactly as in the phrase. */
  readonly exact: number;
  /** The context word each phrase word stands for. */
  readonly placed: ReadonlyArray<number>;
  /** Used impersonally (`impersonalUse`): shown after the word's own entries. */
  readonly after?: boolean;
  /** Opens with the pronoun that may make it impersonal (`se vende`): its plain verb gets `impersonal.label`. */
  readonly impersonal?: boolean;
};

const exactCount = (
  m: Matcher,
  phrase: Phrase,
  at: ReadonlyArray<number>,
): number =>
  at.filter((position, p) => m.tokens[position]!.key === phrase.tokens[p])
    .length;

/** The phrase word at `p` is its reflexive (`sich`), which any of `reflexives` stands for. */
const isReflexiveSlot = (m: Matcher, phrase: Phrase, p: number): boolean =>
  phrase.tokens[p] === m.reflexive && m.reflexives !== undefined;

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
const reflexivesAgree = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<number>,
): boolean =>
  placed.every(
    (at, p) =>
      !needsSubject(m, phrase, p) || reflexiveAgrees(m.tokens, m.info, m, at),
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
const climbsToInfinitive = (
  m: Matcher,
  phrase: Phrase,
  match: PhraseMatch,
): boolean => {
  if (m.cliticClimbing.size === 0 || !match.contiguous || !phrase.verb) {
    return false;
  }
  const last = match.placed.at(-1)!;
  const next = (i: number) => {
    const token = m.tokens[i];
    return token === undefined || token.breakBefore ? undefined : token;
  };
  /**
   * Whether `links` lead from the word at `from` to an infinitive: directly
   * (`""`) or after one of them (`ir a`), each word passing `isVerb`.
   */
  const verbAfter = (
    from: number,
    links: ReadonlySet<string>,
    isVerb: (info: TokenInfo) => boolean,
  ) => {
    const after = next(from + 1);
    if (after === undefined) return false;
    const then = next(from + 2);
    return (
      (links.has("") && isVerb(m.info(after.key))) ||
      (links.has(after.key) && then !== undefined && isVerb(m.info(then.key)))
    );
  };
  if (phrase.tokens.at(-1) !== m.tokens[last]!.key) {
    // Any verb's lemma counts here, even a form with an entry of its own
    // (`no se puede` is not `no sé`).
    return (
      m.info(m.tokens[last]!.key).verb &&
      verbAfter(last, BEFORE_INFINITIVE, (info) => info.verbLemma)
    );
  }
  const lemmas = [...m.info(m.tokens[last]!.key).lemmas];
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
  const skip = next(last + 1);
  const from =
    skip !== undefined && m.info(skip.key).adverbFirst ? last + 1 : last;
  return links.size > 0 && verbAfter(from, links, (info) => info.infinitive);
};

/** The phrase is a verb and its reflexive particle (`bawić się`, `context.reflexiveParticles`). */
const isParticleVerb = (m: Matcher, phrase: Phrase): boolean =>
  phrase.verb &&
  phrase.tokens.length === 2 &&
  m.reflexiveParticles.has(phrase.tokens[1]!);

/**
 * With `reflexiveParticles`, the particle is no part of the verb at context
 * word `verb`: the word there is another one first (`mnie się`, "me", is no
 * `miąć się`), or it is one of `cliticClimbing` with an infinitive after it in
 * its clause, whose particle it is (`nie chciałam się bawić`, `przestań się
 * śmiać`).
 */
const isOthersParticle = (m: Matcher, verb: number): boolean => {
  const { key } = m.tokens[verb]!;
  const info = m.info(key);
  if (!info.verbFirst && !info.content) return true;
  if (![...info.lemmas].some((lemma) => m.cliticClimbing.has(lemma))) {
    return false;
  }
  for (let i = verb; !endsClause(m.tokens, i, NO_CONJUNCTIONS);) {
    if (m.info(m.tokens[++i]!.key).infinitive) return true;
  }
  return false;
};

/** Most words between a reflexive particle and its verb after it. */
const MAX_PARTICLE_GAP = 4;

/** The word right before the particle is a verb it belongs to, not one of `cliticClimbing`. */
const followsOwnVerb = (m: Matcher, particle: number): boolean => {
  const before = m.tokens[particle - 1];
  if (before === undefined || m.tokens[particle]!.breakBefore) return false;
  const info = m.info(before.key);
  return (
    info.verbFirst &&
    ![...info.lemmas].some((lemma) => m.cliticClimbing.has(lemma))
  );
};

/**
 * Whether the particle at `particle` is the verb's at `verb`, with words
 * between them: no other verb is, nor one right before the particle, which
 * would have it (`martwi się tym, co robi`). A verb of
 * `cliticClimbing` between them passes it on (`jak się będę zachowywał`).
 * More than `maxGap` words only where the particle comes first (`chciałbym
 * się z nim jutro spotkać`).
 */
const reachesVerb = (m: Matcher, particle: number, verb: number): boolean => {
  const [from, to] = particle < verb ? [particle, verb] : [verb, particle];
  const between = m.tokens.slice(from + 1, to);
  if (between.length === 0) return true;
  const verbs = between
    .map(({ key }) => m.info(key))
    .filter((info) => info.verbFirst);
  if (particle > verb) return verbs.length === 0 && between.length <= m.maxGap;
  return (
    between.length <= MAX_PARTICLE_GAP &&
    !followsOwnVerb(m, particle) &&
    verbs.every(({ lemmas }) =>
      [...lemmas].some((lemma) => m.cliticClimbing.has(lemma)),
    )
  );
};

/** The context word at `i` is `impersonal.pronoun`, or it written onto the verb (`s'achète`). */
const isImpersonalPronoun = (m: Matcher, i: number): boolean => {
  const rule = m.impersonal;
  const key = m.tokens[i]?.key;
  if (rule === undefined || key === undefined) return false;
  return (
    key === rule.pronoun ||
    (rule.elided !== undefined &&
      key.startsWith(rule.elided) &&
      key.length > rule.elided.length)
  );
};

/** The words from `start` to `end` are a preposition and its one noun (`nel messaggio`), so no subject. */
const isPlacePhrase = (m: Matcher, start: number, end: number): boolean =>
  m.info(m.tokens[start]!.key).preposition &&
  m.tokens.slice(start, end).filter(({ key }) => m.info(key).content).length ===
    1;

/**
 * With `impersonal`, a verb phrase opening with its pronoun, in a row and
 * followed by a marker, with no subject or content word right before it:
 * `se dice que` "it is said that", `si ritiene che`, not `decirse`,
 * `ritenersi`. A content word there may be the subject (`Juan se acuerda
 * que`), unless it is a preposition's that opens the part (`nel messaggio si
 * dice che`), and so may a listed pronoun anywhere before it in its part of
 * the clause (`ella se acuerda que`, `ella ya se acuerda que`).
 */
const impersonalUse = (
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
  if (m.tokens[first]!.key !== rule.pronoun) return false;
  const after = m.tokens[last + 1];
  if (
    after === undefined ||
    after.breakBefore ||
    !rule.markers.has(after.key)
  ) {
    return false;
  }
  if (m.tokens[first]!.breakBefore || first === 0) return true;
  const [start] = partOf(m.tokens, m.conjunctions, first);
  if (
    m.info(m.tokens[first - 1]!.key).content &&
    !isPlacePhrase(m, start, first)
  ) {
    return false;
  }
  for (let i = start; i < first; i++) {
    if (rule.subjects.has(m.tokens[i]!.key)) return false;
  }
  return true;
};

/** An accent mark on a letter, decomposed. */
const ACCENTS = /[\u0300\u0301]/gu;

const withoutAccents = (word: string): string =>
  word.normalize("NFD").replace(ACCENTS, "").normalize("NFC");

/**
 * The context writes one of the phrase's words without its accent, which
 * makes it another word, a grammar word: `no se acerca` is no `no sé`. A
 * capitalised word may only lack it for its capital (`A cause de`).
 */
const accentMissing = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<number>,
): boolean =>
  placed.some((at, p) => {
    const word = phrase.tokens[p]!;
    const { key, caseClass } = m.tokens[at]!;
    return (
      key !== word &&
      caseClass === CaseClass.Lower &&
      key === withoutAccents(word) &&
      !m.info(key).content
    );
  });

/**
 * How `phrase` covers the context word `clicked`, if it does, with its
 * reflexive pronouns agreeing (`reflexivesAgree`) and no infinitive after it
 * that its pronoun may belong to (`climbsToInfinitive`). Used impersonally
 * (`impersonalUse`), it is marked `after`.
 */
const placePhrase = (
  m: Matcher,
  phrase: Phrase,
  clicked: number,
): PhraseMatch | undefined => {
  const match = placeWords(m, phrase, clicked);
  if (
    match === undefined ||
    accentMissing(m, phrase, match.placed) ||
    (phrase.noun && !nounInflected(m, phrase, match.placed)) ||
    !namePlaced(m, phrase, match.placed) ||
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
 * The word at `i` is a grammar word that is only rarely a form of a verb
 * (`ein`, `schon` and `mehr` of `einen`, `schonen` and `mehren`), and doesn't
 * end its clause as that verb (`sie müssen sich einigen`).
 */
const isGrammarWord = (m: Matcher, i: number): boolean => {
  const { key } = m.tokens[i]!;
  const usual = m.info(key, CaseClass.Lower).words[0]?.pos;
  return (
    usual !== undefined &&
    GRAMMAR_POS.has(usual) &&
    !(m.info(key).verbLemma && endsClause(m.tokens, i, m.conjunctions))
  );
};

/**
 * A reflexive pronoun alone is the verb's at `verb` (German order): right
 * after it, or with one word between (`freue mich`, `freue ich mich`), or
 * before it where the verb ends the clause, with only verbs after it
 * (`dass ich mich freue`, `ich habe mich gefreut`, `sich vollzogen hatte`).
 * Not a capitalised word inside the clause, which is a noun (`ein Wandel`),
 * nor a grammar word (`isGrammarWord`).
 */
const reflexiveNear = (m: Matcher, verb: number, pronoun: number): boolean => {
  const token = m.tokens[verb]!;
  if (
    m.capitalNouns &&
    verb > 0 &&
    !token.breakBefore &&
    token.caseClass === CaseClass.Capitalised
  ) {
    return false;
  }
  if (isGrammarWord(m, verb)) return false;
  if (verb < pronoun) return pronoun - verb - 1 <= 1;
  for (let i = verb + 1; i < m.tokens.length; i++) {
    if (m.tokens[i]!.clause !== token.clause) return true;
    if (endsClause(m.tokens, i - 1, m.conjunctions)) return true;
    if (!m.info(m.tokens[i]!.key).verb) return false;
  }
  return true;
};

/** The phrase is a verb and a particle (`take off`), with `phrasalParticles`. */
const isPhrasal = (m: Matcher, phrase: Phrase): boolean =>
  phrase.verb &&
  phrase.tokens.length === 2 &&
  m.phrasalParticles.has(phrase.tokens[1]!);

/** A name of an article and a word (`The Valley`) stands only where the word is capitalised. */
const namePlaced = (
  m: Matcher,
  phrase: Phrase,
  placed: ReadonlyArray<number>,
): boolean =>
  !phrase.articleName ||
  m.tokens[placed.at(-1)!]!.caseClass !== CaseClass.Lower;

/** The context word at `i` is no verb: right after a word of `noVerbAfter` (`lights` in `turn the lights off`). */
const isNounPlace = (m: Matcher, i: number): boolean =>
  i > 0 && !m.tokens[i]!.breakBefore && m.noVerbAfter.has(m.tokens[i - 1]!.key);

/**
 * The particle at context word `i` stands apart from its verb, as in `took
 * his coat off`: no noun of its own follows it, whose preposition it would be
 * (`took his coat in the rain`).
 */
const isPlacedParticle = (m: Matcher, i: number): boolean => {
  if (!m.phrasalParticles.has(m.tokens[i]!.key)) return false;
  const next = m.tokens[i + 1];
  return (
    next === undefined ||
    next.breakBefore ||
    (!m.noVerbAfter.has(next.key) && !m.info(next.key, next.caseClass).content)
  );
};

/**
 * How `phrase` covers the context word `clicked`, if it does. All its words in
 * a row, or for a verb phrase, the rest in a row and the verb elsewhere in the
 * same clause (`tritt morgen in Kraft` for `in Kraft treten`); in German only
 * before the rest, which then ends the clause, elsewhere at most a word away. The rest has to hold a content
 * word, or `an sein` would match any `an` near `ist`.
 */
const placeWords = (
  m: Matcher,
  phrase: Phrase,
  clicked: number,
): PhraseMatch | undefined => {
  const n = phrase.tokens.length;
  if (
    !phrase.tokens.every(
      (word, p) =>
        m.available.has(word) ||
        phrase.slots[p] ||
        (word === m.reflexive && m.reflexives !== undefined),
    )
  ) {
    return undefined;
  }
  const all = phrase.tokens.map((_, p) => p);
  for (let p = 0; p < n; p++) {
    // The clicked word is no placeholder's: `tēva` of `iet tēva pēdās` is `tēvs`.
    if (phrase.slots[p]) continue;
    const start = clicked - p;
    if (start < 0 || !runMatches(m, phrase, all, start)) continue;
    const at = all.map((offset) => start + offset);
    // The noun of `turn the lights off` is no verb of `light off`.
    if (isPhrasal(m, phrase) && isNounPlace(m, start)) continue;
    if (isParticleVerb(m, phrase) && isOthersParticle(m, start)) continue;
    // `Może być.` is "OK, that will do"; `nie może być gorzki` is literal.
    if (
      phrase.interjection &&
      !m.interjectionsInside &&
      ((start > 0 && !m.tokens[start]!.breakBefore) ||
        !endsClause(m.tokens, start + n - 1, NO_CONJUNCTIONS))
    ) {
      continue;
    }
    // `Ya está.` is "that's it"; `ya está en casa` is literal.
    if (phrase.clause && !endsClause(m.tokens, start + n - 1, m.conjunctions)) {
      continue;
    }
    const last = phrase.tokens[n - 1]!;
    // `Er kauft sich ein Eis`: no `sich einen`.
    if (
      m.bracket &&
      phrase.verbEntry &&
      all.slice(0, -1).every((p) => isReflexiveSlot(m, phrase, p)) &&
      isGrammarWord(m, start + n - 1)
    ) {
      continue;
    }
    if (
      m.bracket &&
      phrase.verbEntry &&
      !m.info(last).verbLemma &&
      !endsClause(m.tokens, start + n - 1, m.conjunctions)
    ) {
      continue;
    }
    return {
      phrase,
      contiguous: true,
      exact: exactCount(m, phrase, at),
      placed: at,
    };
  }
  // In German an untyped phrase keeps its own order (`sprechen Sie Englisch`).
  if (!phrase.verb || (m.bracket && !phrase.verbEntry)) return undefined;
  const clause = m.tokens[clicked]!.clause;
  const inClause = m.tokens.flatMap((token, i) =>
    token.clause === clause ? [i] : [],
  );
  for (const verb of n > 1 ? [n - 1, 0] : []) {
    if (!m.info(phrase.tokens[verb]!).verbLemma) continue;
    const rest = all.filter((p) => p !== verb);
    for (const start of inClause) {
      const at = rest.map((_, offset) => start + offset);
      if (at.some((i) => m.tokens[i]?.clause !== clause)) continue;
      if (!runMatches(m, phrase, rest, start)) continue;
      // The rest needs a content word, or a reflexive verb's particle
      // (`się` of `bawić się`), which stands apart from its verb, as does a
      // reflexive pronoun (`sich` of `sich freuen`: `freue mich`), and a
      // phrasal verb's particle after its object.
      const onlyReflexive = rest.every((p) => isReflexiveSlot(m, phrase, p));
      const particle =
        verb === 0 && isPhrasal(m, phrase) && isPlacedParticle(m, at[0]!);
      if (
        !at.some(
          (i, k) =>
            !phrase.slots[rest[k]!] &&
            isContent(m, m.tokens[i]!, phrase.tokens[rest[k]!]!),
        ) &&
        !at.every((i) => m.reflexiveParticles.has(m.tokens[i]!.key)) &&
        !particle &&
        !onlyReflexive
      ) {
        continue;
      }
      // A reflexive pronoun alone in a part of the clause that is a clause
      // of its own, a conjunction and a subject (`ich freue mich und er
      // freut sich`), is the verb's of that part. Elsewhere a conjunction
      // may join only words (`sich auf die Familie und Freunde
      // konzentrieren`), or a verb sharing the subject (`und habe mich ...
      // gestürzt`, whose `habe` is no `sich haben`).
      const [partStart, partEnd] = partOf(m.tokens, m.conjunctions, at[0]!);
      const ownPart =
        m.bracket &&
        onlyReflexive &&
        m.conjunctions.has(m.tokens[partStart]!.key) &&
        partStart + 1 < at[0]! &&
        !m.info(m.tokens[partStart + 1]!.key).verb;
      const verbAt = inClause.filter(
        (i) =>
          !at.includes(i) &&
          !inHyphenWord(m, i) &&
          !(particle && (i > at[0]! || isNounPlace(m, i))) &&
          wordMatches(m, phrase, verb, i) &&
          !(ownPart && (i < partStart || i > partEnd)),
      );
      const covers =
        at.some((i, k) => i === clicked && !phrase.slots[rest[k]!]) ||
        verbAt.includes(clicked);
      if (!covers || verbAt.length === 0) continue;
      // Words between the verb at `i` and the rest. The negation belongs to
      // the verb (`слова никому не давал`), so it doesn't count.
      const gapAt = (i: number): number => {
        const negationBetween =
          i > at.at(-1)! + 1 && m.tokens[i - 1]!.key === m.negation;
        return (
          (i < at[0]! ? at[0]! - i - 1 : i - at.at(-1)! - 1) -
          (negationBetween ? 1 : 0)
        );
      };
      // The clicked verb, or else in German the first (it comes before the
      // rest) and elsewhere the nearest (`дал ему и дал тебе слово`).
      const verbPlace = verbAt.includes(clicked)
        ? clicked
        : m.bracket
          ? verbAt[0]!
          : verbAt.reduce((best, i) => (gapAt(i) < gapAt(best) ? i : best));
      // A reflexive pronoun alone stands near its verb (`reflexiveNear`).
      if (m.bracket && onlyReflexive && !reflexiveNear(m, verbPlace, at[0]!)) {
        continue;
      }
      // `To miejsce ma duszę` is "this place has": no `mieć miejsce`.
      if (
        phrase.ordered &&
        (verb === 0 ? verbPlace > at[0]! : verbPlace < at.at(-1)!)
      ) {
        continue;
      }
      // A rest of verbs alone keeps the phrase's order, the verb on its own
      // side: `va faire` is `aller` with an infinitive (the near future),
      // not `faire aller` "to fool" read backwards. A verb here is a verb's
      // lemma read first as a verb: not `dość` "enough", which Wiktionary
      // also has as a verb. German puts the verb first anyway, and the
      // bracket below keeps it in place.
      if (
        !m.bracket &&
        rest.every((p) => {
          const info = m.info(phrase.tokens[p]!);
          return info.verbLemma && info.verbFirst;
        }) &&
        (verb === 0 ? verbPlace > at[0]! : verbPlace < at.at(-1)!)
      ) {
        continue;
      }
      // A verb after the rest stands next to it (`ums Leben kam`), which
      // the contiguous match covers. One far after it is another verb's.
      if (
        m.bracket &&
        !onlyReflexive &&
        (verbPlace > at[0]! ||
          !endsClause(m.tokens, at.at(-1)!, m.conjunctions))
      ) {
        continue;
      }
      // Elsewhere only a few words come between (`miało to miejsce`,
      // `context.maxGap`), so `jest to się w dupie` isn't `być w dupie`.
      const gap = gapAt(verbPlace);
      const particleVerb = isParticleVerb(m, phrase);
      if (
        !m.bracket &&
        (particleVerb ? !reachesVerb(m, at[0]!, verbPlace) : gap > m.maxGap)
      ) {
        continue;
      }
      if (particleVerb && isOthersParticle(m, verbPlace)) continue;
      const placed = all.map((p) =>
        p === verb ? verbPlace : at[rest.indexOf(p)]!,
      );
      return {
        phrase,
        contiguous: false,
        exact: exactCount(m, phrase, placed),
        placed,
      };
    }
  }
  return undefined;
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
  clicked: number,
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
  return verbs.some((p) => negatedAt(m, match.placed[p]!)) ? match : undefined;
};

/** Phrases kept per lookup, longest first. */
const MAX_PHRASES = 3;

/**
 * Entry ids of the phrases `word` is part of in `context`, best first: more
 * words, then all in place, then more words written as in the phrase.
 */
export const phraseEntryIds = (
  db: DictionaryDb,
  word: string,
  context: string,
  language: Language,
  at?: number,
): ReadonlyArray<ContextHit> => {
  const locale = language.code;
  const tokens = tokenize(context, locale);
  const positions = positionsOf(tokens, word, locale, { context, at });
  if (positions.length === 0) return [];
  const index = phraseIndex(db, language);
  const info = tokenInfos(db, language.context.reflexiveParticles);
  const available = new Set<string>();
  const rules = contextRules(language);
  // What a context word can be in a phrase: itself and its lemmas, the word
  // merged into it (`de` of `du`, which needn't be its lemma), and the word
  // written onto an elided one (`en` of `j'en`) with its lemmas, and the
  // reflexive phrases are written with for a reflexive pronoun (`sich` for
  // `mich`).
  const words = (key: string): ReadonlyArray<string> => {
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
    !positions.some((clicked) =>
      words(tokens[clicked]!.key).some((word) => index.has(word)),
    )
  ) {
    return [];
  }
  for (const token of tokens) {
    for (const word of words(token.key)) available.add(word);
  }
  // The phrases that can match here: those whose rarest word the sentence has.
  const present = index.present(available);
  const m: Matcher = {
    tokens,
    info,
    ...rules,
    interjectionsInside: language.context.interjectionsInside,
    negated: false,
    available,
  };
  const matches = new Map<number, PhraseMatch>();
  for (const clicked of positions) {
    // Those with the clicked word, in the order its words list them: by the
    // first of its words they have, then in index order.
    const own = words(tokens[clicked]!.key);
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
        tokens: match.placed,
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
