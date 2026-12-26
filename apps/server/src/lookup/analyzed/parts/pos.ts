import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { Morpheme } from "../analyzer/morpheme.ts";
import type { FormRow } from "../../common/forms.ts";
import type { Click } from "../click.ts";
import { hasPos, startOf } from "../words.ts";

/** What kind of word an entry or a morpheme is, by its part of speech: what a part may show. */

/** `entries.source_pos` of entries that name a letter or a syllable, not a word. */
export const LETTERS = new Set(["character", "letter-name", "syllable"]);

/** UD's open classes, and the function words a content word is not (`し` the verb, not the particle). */
export const CONTENT_UPOS = new Set(["NOUN", "PROPN", "VERB", "ADJ", "ADV"]);

export const FUNCTION_UPOS = new Set([
  "PART",
  "PRON",
  "ADP",
  "CCONJ",
  "SCONJ",
  "DET",
  "INTJ",
]);

/** Particles and interjections: words that neither inflect nor name. */
const PARTICLE_UPOS = new Set(["PART", "ADP", "CCONJ", "SCONJ", "INTJ"]);

/**
 * Whether a grammar line of part of speech `pos` may stand for a morpheme
 * the analyzer reads as `upos`: not a line of another kind for a particle
 * or an interjection (`ん` the negative for the `ん` of `行くんだ`).
 */
export const fitsParticle = (upos: ReadonlySet<string>, pos: string): boolean =>
  upos.size === 0 ||
  ![...upos].every((tag) => PARTICLE_UPOS.has(tag)) ||
  pos === "X" ||
  PARTICLE_UPOS.has(pos);

/**
 * Whether a grammar line of part of speech `pos`, found by how the morpheme
 * is written, may stand for a verb: only a line for a verb or an auxiliary
 * (`し` of `べんきょうした` is する, not the particle of `安いし`; `さ` of
 * `される` not the "-ness" of `高さ`).
 */
export const fitsVerb = (upos: ReadonlySet<string>, pos: string): boolean =>
  !(upos.size === 1 && upos.has("VERB")) ||
  !(pos === "X" || PARTICLE_UPOS.has(pos));

/**
 * Parts of speech a verb's form becomes a word of its own as (`하지만`
 * "but", `다른` "other", `어떻게` "how"): no noun spelled alike (`하지`
 * "summer solstice"), nor a letter or a suffix (`가` "first syllable").
 */
export const LEXICALIZED = new Set([
  "ADV",
  "CCONJ",
  "SCONJ",
  "DET",
  "NUM",
  "PRON",
  "INTJ",
]);

/** Whether the clicked word is a clause of its own: `좋아` of `좋아, 가자.` */
const isClause = (c: Click): boolean => {
  const start = startOf(c.found);
  const end = c.found.at(-1)!.end;
  return (
    !/[\p{L}\p{N}]\s*$/u.test(c.context.slice(0, start)) &&
    !/^\s*[\p{L}\p{N}]/u.test(c.context.slice(end))
  );
};

/**
 * Whether a verb's or adjective's form in the sentence may be the word of
 * `row` it has become (`LEXICALIZED`). A determiner is made of an adjective
 * (`다른` "other"): one spelled like a verb's form is another word (`온`
 * "all" for `오다` + `-ㄴ`), unless the grammar file lists it (`지난` "last"). An interjection is a
 * clause of its own: `좋아` "okay" of `좋아, 가자.`, not of `날씨가 좋아.` With
 * an ending that closes the sentence (`finalEndings`) it is no other word:
 * `와` of `집에 와.` is `오다` "come", not `와` "stampedingly".
 */
export const becameWord = (c: Click, row: FormRow): boolean =>
  LEXICALIZED.has(row.pos) &&
  (row.pos !== "DET" ||
    c.found.some((m) => c.uposOf(m).has("ADJ")) ||
    c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS) &&
  (row.pos === "INTJ"
    ? isClause(c)
    : !hasPos(c.found.at(-1)!.pos.split("+").at(-1)!, c.settings.finalEndings));

/**
 * A set phrase written as one word, a verb's form with its ending
 * (`안녕하세요` "hello", of `안녕하다` + `-세요`): a word of its own, as a
 * `LEXICALIZED` one is.
 */
export const SET_PHRASE_SOURCE_POS = new Set(["phrase"]);

/**
 * Where an entry of `pos` ranks among a word's entries by the analyzer's
 * reading (`ranksByPos`): by its place among the UD tags the language maps
 * the reading to (a counter's `X` before `NOUN`: `년` "year" before `년`
 * "bitch"), after them when it is none; 0 for all without `ranksByPos`. Tags
 * of one `ranksAlike` group share the first one's place: a noun that may be
 * an adverb (`時々`) keeps the order the dictionary gives its entries.
 */
export const posRank = (
  c: Click,
  upos: ReadonlySet<string>,
  pos: string,
): number => {
  if (!c.settings.ranksByPos) return 0;
  const alike = c.settings.ranksAlike.find((group) => group.includes(pos));
  const at = [...upos].findIndex(
    (tag) => tag === pos || (upos.has(pos) && alike?.includes(tag) === true),
  );
  return at < 0 ? upos.size : at;
};

/** Parts of speech that take endings, so a word with endings keeps only these entries. */
export const INFLECTING = new Set(["VERB", "ADJ", "AUX"]);

/**
 * With spaces, the rows of a word the analyzer reads as no verb or adjective
 * without those it is only a form of (`봄` "spring" is no form of `보다`
 * "see", nor `돈` "money" of `돌다`), when an entry of its own part of speech
 * is among them.
 */
export const notForms = <Row extends FormRow>(
  c: Click,
  upos: ReadonlySet<string>,
  rows: ReadonlyArray<Row>,
): ReadonlyArray<Row> =>
  c.settings.spacedWords &&
  upos.size > 0 &&
  ![...upos].some((tag) => INFLECTING.has(tag)) &&
  rows.some((row) => row.source === FormSource.Lemma && upos.has(row.pos))
    ? rows.filter(
        (row) =>
          row.source === FormSource.Lemma ||
          !(INFLECTING.has(row.pos) || upos.has("NOUN")) ||
          upos.has(row.pos),
      )
    : rows;

/**
 * A part's grammar-file lines, by the analyzer's reading of it
 * (`ranksByPos`): of two spelled alike, the ones of its part of speech
 * (`-은` the particle after a noun, `-은` the ending of `좋은`); all of them
 * when none is.
 */
export const linesOfPos = (
  c: Click,
  upos: ReadonlySet<string>,
  ids: ReadonlyArray<number>,
): ReadonlyArray<number> => {
  if (!c.settings.ranksByPos) return ids;
  const own = ids.filter((id) => upos.has(c.infoOf(id).pos));
  return own.length > 0 ? own : ids;
};

/**
 * Whether a number stands right before the morpheme, a space allowed: digits
 * (`4일`), or a word for one (`numberWords`: `두 개`).
 */
const afterNumber = (c: Click, m: Morpheme): boolean => {
  const before = c.words.flat().findLast((other) => other.end <= m.start);
  return (
    before !== undefined &&
    /^ ?$/u.test(c.context.slice(before.end, m.start)) &&
    (hasPos(before.pos, c.settings.numbers) ||
      c.settings.numberWords.includes(before.surface))
  );
};

/** A grammar-file line that is no word of its own (`개` "counts things"). */
export const isCountingLine = (c: Click, id: number): boolean => {
  const { pos, sourcePos } = c.infoOf(id);
  return sourcePos === GRAMMAR_SOURCE_POS && pos === "X";
};

/**
 * What an entry of the morpheme ranks by before its part of speech: after a
 * number, the entries that count come first (`counters`, or a grammar-file
 * line that is no word of its own: `개` of `두 개` counts things, before
 * `개` "dog").
 */
export const counterRank = (
  c: Click,
  m: Morpheme,
): ((id: number) => number) => {
  if (c.settings.numberWords.length === 0 || !afterNumber(c, m)) {
    return () => 0;
  }
  return (id) =>
    isCountingLine(c, id)
      ? 0
      : c.settings.counters.includes(c.infoOf(id).sourcePos)
        ? 1
        : 2;
};
