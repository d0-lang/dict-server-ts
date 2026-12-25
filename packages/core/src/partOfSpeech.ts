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

/** A feature's hash so far, with `text` from `from` on. */
const feed = (h: number, text: string, from = 0): number => {
  for (let i = from; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
};

const SPACE = 32;

/** The hash with `text` after a space. */
const word = (h: number, text: string, from = 0): number =>
  feed(Math.imul(h ^ SPACE, 16777619), text, from);

/** The row of a finished hash. */
const rowOf = (h: number): number => {
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) & (ROWS - 1);
};

/**
 * Each feature is hashed as the text `<name> <word> <word> …`, a character at
 * a time: writing the texts took longer than all the scoring.
 */
const name = (text: string): number => feed(2166136261 | 0, text);

const BIAS = name("bias");
const WORD = name("word");
const END3 = name("end3");
const END2 = name("end2");
const START = name("start");
const SHAPE = name("shape");
const KNOWN = name("known");
const PREVIOUS = name("previous");
const NEXT = name("next");
const PREVIOUS_WORD = name("previous word");
const WORD_NEXT = name("word next");
const PREVIOUS2 = name("previous2");
const NEXT2 = name("next2");
const TAG = name("tag");
const TAGS = name("tags");
const TAG_WORD = name("tag word");
const TAG_KNOWN = name("tag known");
const TAGS_KNOWN = name("tags known");
const KNOWN_NEXT = name("known next");
const TAG_KNOWN_NEXT = name("tag known next");
const NEXT_KNOWN = name("next known");
const KNOWN_NEXT_END = name("known next end");
const PREVIOUS_END_KNOWN = name("previous end known");
const PREVIOUS_KNOWN = name("previous known");
const NEXT_WORD_KNOWN = name("next word known");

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
  const own = lower[i]!;
  const previous = lower[i - 1] ?? "<s>";
  const previous2 = lower[i - 2] ?? "<s>";
  const next = lower[i + 1] ?? "</s>";
  const next2 = lower[i + 2] ?? "</s>";
  const tags = known[i]!;
  const nextTags = known[i + 1] ?? "";
  let count = 0;
  const add = (h: number) => {
    out[count++] = rowOf(h);
  };
  const last3 = (text: string) => Math.max(0, text.length - 3);
  add(BIAS);
  add(word(WORD, own));
  add(word(END3, own, last3(own)));
  add(word(END2, own, Math.max(0, own.length - 2)));
  add(word(START, own.slice(0, 2)));
  add(word(word(SHAPE, shape(words[i]!)), i === 0 ? "true" : "false"));
  add(word(KNOWN, tags));
  add(word(PREVIOUS, previous));
  add(word(NEXT, next));
  add(word(word(PREVIOUS_WORD, previous), own));
  add(word(word(WORD_NEXT, own), next));
  add(word(word(PREVIOUS2, previous2), previous));
  add(word(word(NEXT2, next), next2));
  add(word(TAG, before));
  add(word(word(TAGS, before2), before));
  add(word(word(TAG_WORD, before), own));
  add(word(word(TAG_KNOWN, before), tags));
  add(word(word(word(TAGS_KNOWN, before2), before), tags));
  add(word(word(KNOWN_NEXT, tags), nextTags));
  add(word(word(word(TAG_KNOWN_NEXT, before), tags), nextTags));
  add(word(NEXT_KNOWN, nextTags));
  add(word(word(KNOWN_NEXT_END, tags), next, last3(next)));
  add(word(word(PREVIOUS_END_KNOWN, previous.slice(-3)), tags));
  add(word(word(PREVIOUS_KNOWN, previous), tags));
  add(word(word(NEXT_WORD_KNOWN, next), tags));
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
