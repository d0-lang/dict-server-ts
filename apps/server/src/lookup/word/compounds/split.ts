import type { Language } from "@dict/core/language";
import type { UdPos } from "@dict/core/schema";

/**
 * Compound splitting for languages that write compounds as one word, used only
 * when a word has no entry of its own. Wiktionary can't list every German
 * compound (`Gemüsefonds`, `Vorgängerregierung`), but it has their parts, and
 * the parts in reading order usually explain the word.
 */

/** How a language joins words into compounds. */
export type CompoundRules = {
  /**
   * Linking elements that may join a modifier to the next part, tried in
   * order. `""` is a plain join (`Gemüse|fond`).
   */
  readonly linkers: ReadonlyArray<string>;
  /** Of `linkers`, those that join a modifier to any noun (German `s`, `es`). */
  readonly nounLinkers: ReadonlyArray<string>;
  /** Endings a noun drops as a plain modifier (`Schul|gebäude`), for compounds of words. */
  readonly droppedEndings?: ReadonlyArray<string>;
  /** How a verb's stem joins a compound (`Wohn|zimmer`), for compounds of words. */
  readonly verbStems?: {
    readonly endings: ReadonlyArray<string>;
    readonly linkers: ReadonlyArray<string>;
  };
  /** See `particleInfix` in `language.toml`: German `zu` (`an|zu|fangen`). */
  readonly particleInfix?: string;
  /**
   * Endings a modifier drops before its linker, for languages whose
   * modifiers are stems rather than words: Russian `нефть` → `нефт|е|газовый`,
   * `новый` → `нов|о|греческий`. Without them, a modifier is a word form, as
   * in German.
   */
  readonly stemEndings?: ReadonlyArray<string>;
  /** Letters a stem may be written without (`ё` as `е`), as `[letter, plain]`. */
  readonly optionalLetters?: ReadonlyArray<readonly [string, string]>;
  /**
   * With `stemEndings`: endings of adjective forms (a reflexive `ся` after
   * them is added in code). A verb form is a head only with one of them, as
   * a participle (`лес|о|обрабатывающий`), since a
   * finite verb that doesn't split into known words is mostly a prefixed or
   * slang verb (`шпиговали` isn't `шпиг` + `валить`).
   */
  readonly adjectiveEndings?: ReadonlyArray<string>;
  /** See `suffixes` in `language.toml`: Russian `-оватый` (`нудн|оватый`). */
  readonly suffixes?: ReadonlyArray<{
    readonly lemma: string;
    readonly stem: string;
    readonly adjective: boolean;
    readonly endings: ReadonlyArray<string>;
  }>;
};

const rulesByLanguage = new WeakMap<Language, CompoundRules | undefined>();

/**
 * The compound rules of a language record (its `[compounds]` section, with
 * its `optionalLetters`); undefined when the language doesn't split. The
 * object is kept per record, since the stem index is cached by it.
 */
export const compoundRules = (
  language: Language,
): CompoundRules | undefined => {
  if (rulesByLanguage.has(language)) return rulesByLanguage.get(language);
  const compounds = language.compounds;
  const rules =
    compounds === undefined
      ? undefined
      : { ...compounds, optionalLetters: language.optionalLetters };
  rulesByLanguage.set(language, rules);
  return rules;
};

/** Shorter parts match too much by chance (`ei`, `en`). */
export const MIN_PART = 3;
/** Parts per word, so a split can't wander into nonsense. */
const MAX_PARTS = 3;

/** Parts of speech a compound part can be; `der` or `ein` inside a word are chance matches. */
export const CONTENT_POS: ReadonlySet<UdPos> = new Set([
  "NOUN",
  "PROPN",
  "ADJ",
  "VERB",
  "ADV",
  "NUM",
]);

/**
 * One piece of a split word: a known `part`, or the linking element before
 * the next part (`s` in `Gemüse|s|fonds`), which has no meaning of its own.
 */
export type CompoundPiece = { readonly text: string; readonly part: boolean };

/**
 * How well `stem` works as a part followed by `linker` ("" for a head or a
 * plain join): 0 not at all, 1 as some content-word form, 2 as a verb's stem
 * (`Kleb|e|streifen`) or a noun's form joined plainly (`Zähne|putzen`), 3 as the lemma of a content word other than a verb, 4
 * when `stem + linker` is itself a form of that noun (`spitzen` of `Spitze`,
 * `tages` of `Tag`, `kinder` of `Kind`), 5 for a plain join onto a noun,
 * adverb or number lemma (`Mais`, not `Mai` + `s`). So `Spitzen|gastronomie`
 * is `Spitze` + `n`, not the verb `spitzen`, while `Wander|routen` stays the
 * verb stem rather than `Wand` + `er`.
 */
export type PartScore = (stem: string, linker: string) => number;

/** The best a modifier can score; the first linker reaching it wins. */
const BEST_SCORE = 5;

/**
 * How a modifier's score ranks a split: a word's lemma or linked form (3 and
 * up) before a verb's stem, and that before some other form of a word.
 */
const modifierRank = (score: number): number =>
  score >= 3 ? 2 : score === 2 ? 1 : 0;

/** How the splitter weighs a word's possible splits. */
export type SplitOptions = {
  /** Parts per word, at most. */
  readonly maxParts?: number;
  /** How well a piece works as the head; `partScore` by default. */
  readonly headScore?: PartScore;
  /**
   * How common a part is as a word (its word count; 0 when unknown). Of the
   * splits that are otherwise as good, the one whose parts are commonest (by
   * their geometric mean) wins: `Master|arbeit`, not `Mast|erarbeit`. Without
   * it, the longest head wins.
   */
  readonly frequency?: (part: string) => number;
  /**
   * How many other compounds join the modifier with the linker ("" for a
   * plain join). Between the same modifier with and without a linker, the
   * one more compounds use wins (`Weihnacht|s|tag`, `Zahn|seide`). Asked
   * only then, since it may cost more than the scores.
   */
  readonly attested?: PartScore;
};

type Candidate = {
  readonly pieces: ReadonlyArray<CompoundPiece>;
  /** Parts, not counting linkers. */
  readonly parts: number;
  /** The head's score, then the modifier's rank (`modifierRank`; 0 for a split one). */
  readonly scores: readonly [number, number];
  /** Sum over the parts of `log(1 + frequency)`. */
  readonly weight: number;
  /** How many compounds join the modifier with its linker (`SplitOptions.attested`). */
  readonly attested?: () => number;
};

/**
 * Whether `a` is a better split than `b`: fewer parts; then a better head
 * (`Abschnitt|s|ende`, the noun, not `Abschnitt|sende`); then a modifier that
 * is a word rather than some form of one (`Trauer|spiel`, not
 * `Trau|erspiel`); then, between the same modifier with and without a
 * linker, the way it is joined elsewhere; then commoner parts. On a tie the
 * earlier, with the longer head, stays.
 */
const better = (a: Candidate, b: Candidate | undefined): boolean => {
  if (b === undefined) return true;
  if (a.parts !== b.parts) return a.parts < b.parts;
  for (const i of [0, 1] as const) {
    if (a.scores[i] !== b.scores[i]) return a.scores[i] > b.scores[i];
  }
  // The same modifier, with or without a linker before the head's first
  // letters (`Zahn|seide`, `Zahn|s|eide`): the linker it takes elsewhere.
  if (a.pieces[0]!.text === b.pieces[0]!.text) {
    const known = a.attested?.() ?? 0;
    const other = b.attested?.() ?? 0;
    if (known !== other) return known > other;
  }
  return a.weight / a.parts > b.weight / b.parts;
};

/**
 * Split a normalized word into known parts: the head is a word as it stands
 * (it carries the inflection, scored by `headScore`), each modifier a word or
 * stem once its linking element is removed. At each cut, of the linkers that
 * leave a known modifier, the first whose modifier scores best wins. A split
 * whose modifier is itself split only counts when no cut leaves a whole
 * modifier; among the rest, see `SplitOptions.frequency`. The pieces joined
 * give `key` back. Undefined when there is no such split.
 */
export const splitCompound = (
  key: string,
  partScore: PartScore,
  linkers: ReadonlyArray<string>,
  options: SplitOptions = {},
): ReadonlyArray<CompoundPiece> | undefined =>
  bestSplit(key, partScore, linkers, options)?.pieces;

const bestSplit = (
  key: string,
  partScore: PartScore,
  linkers: ReadonlyArray<string>,
  options: SplitOptions,
): Candidate | undefined => {
  const {
    maxParts = MAX_PARTS,
    headScore = partScore,
    frequency = () => 0,
    attested = () => 0,
  } = options;
  if (maxParts < 2) return undefined;
  const weigh = (part: string) => Math.log1p(frequency(part));
  const chars = [...key];
  // Each cut that leaves a known head, with what is left of the word before it.
  const cuts: Array<{ head: string; score: number; left: string }> = [];
  for (let cut = MIN_PART; cut <= chars.length - MIN_PART; cut++) {
    const head = chars.slice(cut).join("");
    const score = headScore(head, "");
    if (score === 0) continue;
    cuts.push({ head, score, left: chars.slice(0, cut).join("") });
  }
  const tail = (linker: string, head: string): Array<CompoundPiece> => [
    ...(linker === "" ? [] : [{ text: linker, part: false }]),
    { text: head, part: true },
  ];
  // A whole word before the head. The modifier's linkers are weighed among
  // themselves first (by `attested`), then the best of each against the
  // others', so the order the cuts come in can't decide.
  const byModifier = new Map<string, Candidate>();
  for (const { head, score: headTier, left } of cuts) {
    let found: { stem: string; linker: string; score: number } | undefined;
    for (const linker of linkers) {
      if (!left.endsWith(linker)) continue;
      const stem = left.slice(0, left.length - linker.length);
      if ([...stem].length < MIN_PART) continue;
      const score = partScore(stem, linker);
      if (score > 0 && (found === undefined || score > found.score)) {
        found = { stem, linker, score };
      }
      if (found !== undefined && found.score >= BEST_SCORE) break;
    }
    if (found === undefined) continue;
    const candidate: Candidate = {
      pieces: [{ text: found.stem, part: true }, ...tail(found.linker, head)],
      parts: 2,
      scores: [headTier, modifierRank(found.score)],
      attested: () => attested(found.stem, found.linker),
      weight: weigh(found.stem) + weigh(head),
    };
    if (better(candidate, byModifier.get(found.stem))) {
      byModifier.set(found.stem, candidate);
    }
  }
  let best: Candidate | undefined;
  for (const candidate of byModifier.values()) {
    if (better(candidate, best)) best = candidate;
  }
  if (best !== undefined || maxParts < 3) return best;
  // A modifier that is itself split, only when no whole one fits: the first
  // linker that leaves a splittable modifier, at each cut.
  for (const { head, score: headTier, left } of cuts) {
    for (const linker of linkers) {
      if (!left.endsWith(linker)) continue;
      const stem = left.slice(0, left.length - linker.length);
      if ([...stem].length < MIN_PART) continue;
      const inner = bestSplit(stem, partScore, linkers, {
        ...options,
        maxParts: maxParts - 1,
        headScore: partScore,
      });
      if (inner === undefined) continue;
      const candidate: Candidate = {
        pieces: [...inner.pieces, ...tail(linker, head)],
        parts: inner.parts + 1,
        scores: [headTier, 0],
        weight: inner.weight + weigh(head),
      };
      if (better(candidate, best)) best = candidate;
      break;
    }
  }
  return best;
};
