/**
 * A part-of-speech tagger: which part of speech each word of a sentence is
 * (`bois` is a noun in `le bois`, a verb in `je bois`). An averaged
 * perceptron, read left to right: a word's score for a tag is the sum of the
 * weights of its features (the word, its endings, its neighbours, the two
 * tags before it, and the parts of speech the dictionary gives it).
 *
 * The weights are in `languages/<code>/partOfSpeech.model`, which
 * `bun run train:tagger` learns from Universal Dependencies treebanks. The
 * features here are the ones they were learned with: a change needs new
 * weights.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "./language.ts";

/** Features are hashed into this many rows of weights. */
export const ROWS = 1 << 17;

/** Stored weights are this many times the ones learned. */
export const WEIGHT_SCALE = 4;

/** At most this many features a word. */
export const MAX_FEATURES = 32;

/** The parts of speech the dictionary gives a lowercased word, sorted and joined (`NOUN/VERB`); empty when it has none. */
export type DictionaryTags = (word: string) => string;

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) & (ROWS - 1);
};

const shape = (word: string): string => {
  if (/^\p{Lu}/u.test(word)) {
    return word.length > 1 && /^\p{Lu}+$/u.test(word) ? "A" : "C";
  }
  return /\d/.test(word) ? "9" : /\p{L}/u.test(word) ? "a" : ".";
};

/** A sentence as the features read it. */
export type Words = {
  readonly words: ReadonlyArray<string>;
  readonly lower: ReadonlyArray<string>;
  /** `DictionaryTags` of each word. */
  readonly known: ReadonlyArray<string>;
};

export const wordsOf = (
  words: ReadonlyArray<string>,
  dictionary: DictionaryTags,
): Words => {
  const lower = words.map((word) => word.toLowerCase());
  return { words, lower, known: lower.map(dictionary) };
};

/** Writes the rows of the features of word `i` to `out`, and returns how many. `before` is the tag of the word before, `before2` of the one before that. */
export const features = (
  { words, lower, known }: Words,
  i: number,
  before: string,
  before2: string,
  out: Int32Array,
): number => {
  const word = lower[i]!;
  const previous = lower[i - 1] ?? "<s>";
  const previous2 = lower[i - 2] ?? "<s>";
  const next = lower[i + 1] ?? "</s>";
  const next2 = lower[i + 2] ?? "</s>";
  const tags = known[i]!;
  const nextTags = known[i + 1] ?? "";
  let count = 0;
  const add = (feature: string) => {
    out[count++] = hash(feature);
  };
  add("bias");
  add(`word ${word}`);
  add(`end3 ${word.slice(-3)}`);
  add(`end2 ${word.slice(-2)}`);
  add(`start ${word.slice(0, 2)}`);
  add(`shape ${shape(words[i]!)} ${i === 0}`);
  add(`known ${tags}`);
  add(`previous ${previous}`);
  add(`next ${next}`);
  add(`previous word ${previous} ${word}`);
  add(`word next ${word} ${next}`);
  add(`previous2 ${previous2} ${previous}`);
  add(`next2 ${next} ${next2}`);
  add(`tag ${before}`);
  add(`tags ${before2} ${before}`);
  add(`tag word ${before} ${word}`);
  add(`tag known ${before} ${tags}`);
  add(`tags known ${before2} ${before} ${tags}`);
  add(`known next ${tags} ${nextTags}`);
  add(`tag known next ${before} ${tags} ${nextTags}`);
  add(`next known ${nextTags}`);
  add(`known next end ${tags} ${next.slice(-3)}`);
  add(`previous end known ${previous.slice(-3)} ${tags}`);
  add(`previous known ${previous} ${tags}`);
  add(`next word known ${next} ${tags}`);
  return count;
};

export type Model = {
  /** Universal Dependencies' tags; a verb's infinitive, participle and gerund are their own (`VERB:Inf`, `AUX:Part`, `VERB:Ger`). */
  readonly tags: ReadonlyArray<string>;
  /** `ROWS` rows of one weight a tag. */
  readonly weights: Int8Array | Float32Array;
};

/** A word's tag, and how each of the model's tags scored (in `Model.tags`' order). */
export type Tagged = {
  readonly tag: string;
  readonly scores: Float32Array;
};

export const scoreInto = (
  { tags, weights }: Model,
  rows: Int32Array,
  count: number,
  scores: Float32Array,
): number => {
  const width = tags.length;
  scores.fill(0);
  for (let f = 0; f < count; f++) {
    const row = rows[f]! * width;
    for (let t = 0; t < width; t++) scores[t]! += weights[row + t]!;
  }
  let best = 0;
  for (let t = 1; t < width; t++) if (scores[t]! > scores[best]!) best = t;
  return best;
};

export const tagWords = (
  model: Model,
  sentence: Words,
): ReadonlyArray<Tagged> => {
  const rows = new Int32Array(MAX_FEATURES);
  let before = "<s>";
  let before2 = "<s>";
  return sentence.words.map((_, i) => {
    const scores = new Float32Array(model.tags.length);
    const count = features(sentence, i, before, before2, rows);
    const tag = model.tags[scoreInto(model, rows, count, scores)]!;
    before2 = before;
    before = tag;
    return { tag, scores };
  });
};

/** The file: the tags as a line of JSON, then the weights, a signed byte each. */
export const writeModel = (model: Model): Uint8Array => {
  const head = new TextEncoder().encode(`${JSON.stringify(model.tags)}\n`);
  const file = new Uint8Array(head.length + model.weights.length);
  file.set(head);
  file.set(new Uint8Array(Int8Array.from(model.weights).buffer), head.length);
  return file;
};

export const modelFile = (code: string, dir = LANGUAGES_DIR): string =>
  join(dir, code, "partOfSpeech.model");

export const readModel = (path: string): Model => {
  if (!existsSync(path)) {
    throw new Error(`no ${path}: run \`bun run train:tagger\``);
  }
  const file = readFileSync(path);
  const end = file.indexOf(10);
  const tags: ReadonlyArray<string> = JSON.parse(
    file.subarray(0, end).toString("utf8"),
  );
  const weights = new Int8Array(file.subarray(end + 1));
  if (weights.length !== ROWS * tags.length) {
    throw new Error(
      `${path}: ${weights.length} weights for ${tags.length} tags`,
    );
  }
  return { tags, weights };
};

/** A word that starts with an elided one: `l'homme`, `qu'il`, `dell'anno`. */
const ELIDED = /^(\p{L}+['’])(?=\p{L})/u;

/** A piece of a sentence the tagger reads as one word, and where it starts. */
export type Piece = { readonly text: string; readonly start: number };

/**
 * The pieces of a sentence, as treebanks cut one: punctuation is a word, and
 * so is an elided word the dictionary has (`l'`, `qu'`; `aujourd'hui` stays
 * whole). A hyphen between words is none, nor the t of `va-t-il`.
 */
export const piecesOf = (
  segments: Iterable<{ readonly segment: string; readonly index: number }>,
  isElided: (word: string) => boolean,
): ReadonlyArray<Piece> => {
  const all = [...segments];
  const hyphen = (i: number) => /^[-‐‑]$/u.test(all[i]?.segment ?? "");
  return all.flatMap(({ segment, index }, i) => {
    if (segment.trim() === "" || hyphen(i)) return [];
    if (/^t$/iu.test(segment) && hyphen(i - 1) && hyphen(i + 1)) return [];
    const elided = ELIDED.exec(segment)?.[1]?.replace("’", "'");
    if (elided === undefined || !isElided(elided.toLowerCase())) {
      return [{ text: segment, start: index }];
    }
    return [
      { text: elided, start: index },
      { text: segment.slice(elided.length), start: index + elided.length },
    ];
  });
};
