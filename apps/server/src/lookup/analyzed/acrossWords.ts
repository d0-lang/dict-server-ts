import { hasKanji, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { Morpheme } from "./analyzer/morpheme.ts";
import { loadEntries } from "../common/entries.ts";
import type { FormRow } from "../common/forms.ts";
import { type Answer, type Click, PLAIN } from "./click.ts";
import { followsRule } from "./grammarAfter.ts";
import { literal, phraseOver } from "./phrases.ts";
import { derivedWord, morphemeParts } from "./parts/morphemeParts.ts";
import { type Part, splitResult } from "./parts/part.ts";
import { INFLECTING, SET_PHRASE_SOURCE_POS } from "./parts/pos.ts";
import { wholeIds, withLines } from "./parts/whole.ts";
import { builtOnto, writtenTogether } from "./parts/unspaced.ts";
import { wordParts } from "./parts/wordParts.ts";
import { endOf, startOf, type Word } from "./words.ts";

/**
 * A piece that is several words (`よ|ね`, `年|前`, `明治|天皇`), or is cut
 * across them (`たん` of `なかった|ん`, `すか` of `あります|か`).
 */

/**
 * UD's open classes: content words. A morpheme the language maps to none of
 * them (a particle, an auxiliary, a conjunction) is a function word.
 */
const CONTENT = new Set(["NOUN", "PROPN", "VERB", "ADJ", "ADV", "INTJ"]);

/** Content words that name or describe, unlike adverbs and interjections: never a clause's edge alone. */
const NAMING = new Set(["NOUN", "PROPN", "VERB", "ADJ"]);

/**
 * Each word the piece touches is a part with its own entries, the one that
 * holds most of the piece first. The parts spell the run of those words,
 * which is the `match` when it is more than the piece. What the dictionary
 * has for the piece itself is left out (`委員` for `いいん`), unless it has
 * nothing for the word that holds most of the piece: then the analyzer's cut
 * is no better, and the plain lookup answers (`でも` in `横ばえで|も`,
 * `ちゃんと` in `スマホちゃん|と`). A piece at a clause's edge puts its own
 * entries first (`clauseEdgeIds`). The segments say which word each is of.
 */
export const acrossWords = (c: Click): Answer => {
  if (!c.wider) return undefined;
  const { word, piece, found, touched } = c;
  const known = !derivedWord(c, found) && wholeIds(c, found, c.text).length > 0;
  if (!known && c.rows(word).length > 0) return PLAIN;
  // Words written without the space the dictionary puts between them
  // (`신경쓰다`), as one, then each.
  const own = [
    ...new Set([...writtenTogether(c, touched), ...clauseEdgeIds(c)]),
  ];
  const shown = new Set(own);
  // The phrase the clicked word is in, which a click on it alone opens.
  const phrase = phraseOver(c);
  const run = phrase === undefined ? touched : withPhrase(c, phrase);
  const byWord = run.map((w, at): ReadonlyArray<Part> => {
    if (phrase !== undefined && startOf(w) < phrase.end) {
      if (startOf(w) > phrase.start) return [];
      if (startOf(w) === phrase.start) {
        const ids = [...phrase.ids, ...wholeIds(c, found, c.text)];
        return [
          {
            text: c.context.slice(phrase.start, phrase.end),
            ids: [...new Set(ids)].filter((id) => !shown.has(id)),
            main: true,
          },
        ];
      }
    }
    if (!derivedWord(c, w)) {
      // Each word by its own parts (`接続|して|しまった`), a grammar
      // phrase that starts with it first (`わけです` for `わけ`).
      const [first, ...rest] = wordParts(c, w, shown, w === found);
      // So is a construction from the ending of the word before (`떠나야|돼`).
      const before = run[at - 1]?.at(-1);
      const built =
        before === undefined
          ? []
          : builtOnto(
              c,
              before,
              run.slice(at).map((next) => ({
                text: c.textOf(next),
                bases: next[0]!.bases,
              })),
            );
      const lines = [...built, ...grammarAfter(c, w)].filter(
        (id) => !shown.has(id),
      );
      return first === undefined
        ? []
        : [{ ...first, ids: [...new Set([...lines, ...first.ids])] }, ...rest];
    }
    // Of a word shown by its parts, the ones inside the piece come first
    // (`上` of `保全|上` for `上の`).
    return morphemeParts(c, w, shown).map((part, i) => ({
      ...part,
      main: w === found && w[i]!.start < piece.end && w[i]!.end > piece.start,
    }));
  });
  // The client opens the word that was clicked, by these numbers. Not for a
  // piece that is a word itself (`なる|ほど`), nor one with a mark in it, a
  // number the analyzer cuts there (`1|,|234円`), nor with spaces, where the
  // client cuts no word and the parts are a word and its endings.
  const numbered =
    own.length === 0 &&
    !c.settings.spacedWords &&
    run.every((w) => /[\p{L}\p{N}]/u.test(c.textOf(w)));
  const parts = byWord
    .filter((ofWord) => ofWord.length > 0)
    .flatMap((ofWord, wordNumber) =>
      numbered ? ofWord.map((part) => ({ ...part, wordNumber })) : ofWord,
    );
  if (own.length === 0 && parts.every((part) => part.ids.length === 0)) {
    return PLAIN;
  }
  return splitResult(
    c.db,
    loadEntries(c.db, own),
    parts,
    c.matchOf(startOf(run[0]!), endOf(run.at(-1)!)),
  );
};

/** The words the piece touches with those of `phrase` before and after them. */
const withPhrase = (
  c: Click,
  phrase: { readonly start: number; readonly end: number },
): ReadonlyArray<Word> => {
  const from = Math.min(startOf(c.touched[0]!), phrase.start);
  const to = Math.max(endOf(c.touched.at(-1)!), phrase.end);
  return c.words.filter((w) => startOf(w) >= from && endOf(w) <= to);
};

/**
 * A piece over several words that the dictionary knows as a word, cut by the
 * analyzer only because of what stands around it: the plain lookup answers
 * it. Either way it ends where a word ends, so no word is cut short (not
 * `何で` "why" in `何|でしょう`, which the segmenter cuts `何で|しょう`; not
 * `外出` in `外|出たい`).
 *
 * - A piece that starts a word and runs on past it is a phrase the segmenter
 *   knows (`そうですね`), if the dictionary has it as a phrase spelled so. Not
 *   a one-word entry (`いいん`, read as `委員` "committee member", in
 *   `いい|ん|だ`), nor a redirect (`よね` to `米` "rice", for `よ` + `ね`).
 * - A piece of content words alone that the dictionary has as a word: a
 *   compound after a number or a prefix (`年代` in `2000年|代`, `日本語` in
 *   `非日本|語`), a filler cut into syllables (`ま|あ`). No particle or
 *   auxiliary is in it, which stand next to any word (`とも` is `と|も`,
 *   `すると` is `する|と`). Its entry has the part of speech of its last
 *   morpheme, which makes the compound's (not `となり` "neighbour" for
 *   `と|なり`).
 */
export const knownPiece = (c: Click): Answer => {
  const { word, piece, found, touched } = c;
  if (!c.wider) return undefined;
  if (isLongAdjective(c)) return PLAIN;
  if (endOf(touched.at(-1)!) !== piece.end) return undefined;
  if (
    piece.start === startOf(found) &&
    c
      .rows(word)
      .some(
        (row) =>
          row.source !== FormSource.Redirect &&
          !nounAlone(c, row) &&
          !literal(c, row, piece.start) &&
          c.severalWords(row) &&
          followsRule(c, row, piece.start),
      )
  ) {
    return PLAIN;
  }
  if (isLongWord(c)) return PLAIN;
  const inside = touched
    .flat()
    .filter((m) => m.start < piece.end && m.end > piece.start);
  const functionWord = (m: Morpheme) => {
    const tags = [...c.uposOf(m)];
    return tags.length > 0 && !tags.some((tag) => CONTENT.has(tag));
  };
  return inside[0]!.start === piece.start &&
    !inside.some(functionWord) &&
    c
      .rows(word)
      .some(
        (row) =>
          row.source === FormSource.Lemma &&
          lookupKey(row.lemma) === lookupKey(word) &&
          c.uposOf(inside.at(-1)!).has(row.pos),
      )
    ? PLAIN
    : undefined;
};

/** Letters a kana word has before it is no chance run of other words. */
const LONG_WORD = 4;

/**
 * Without spaces, whether the piece is whole nouns that together spell a word
 * in kana the dictionary has in kanji (`ごますり` "apple-polishing", 胡麻磨り,
 * not sesame and a pickpocket). Not a short one (`いいん`, read as 委員).
 */
const isLongWord = (c: Click): boolean =>
  !c.settings.spacedWords &&
  c.word.length >= LONG_WORD &&
  isKana(c.word) &&
  c.piece.start === startOf(c.touched[0]!) &&
  c.touched.every((w) => w.every((m) => c.uposOf(m).has("NOUN"))) &&
  c.rows(c.word).some((row) => row.pos === "NOUN" && hasKanji(row.lemma));

/**
 * Without spaces, whether the piece, cut short by the analyzer, is one
 * adjective to it alone and to the dictionary (`かっこいい` of
 * `かっこ|いい歩き|方`): the browser and the dictionary are right then.
 */
const isLongAdjective = (c: Click): boolean => {
  if (
    c.settings.spacedWords ||
    c.word.length < LONG_WORD ||
    c.piece.start !== startOf(c.touched[0]!)
  ) {
    return false;
  }
  // Endings go on after it: a verb (`はかない` of `夢は|かない|ます`).
  const next = c.touched.at(-1)!.find((m) => m.start === c.piece.end);
  if (next !== undefined && c.uposOf(next).has("AUX")) return false;
  const last = c.uposOf(c.analyze(c.word).at(-1)!);
  return (
    last.has("ADJ") &&
    last.size === 1 &&
    c.rows(c.word).some((row) => row.pos === "ADJ" && row.lemma.endsWith("い"))
  );
};

/**
 * With spaces, whether `row` is a set phrase and the piece only a noun and its
 * particle, so another word spelled alike: `아이가` is `아이` "child", not the
 * tag question.
 */
const nounAlone = (c: Click, row: FormRow): boolean =>
  c.settings.spacedWords &&
  SET_PHRASE_SOURCE_POS.has(c.infoOf(row.id).sourcePos) &&
  !c.touched
    .flat()
    .some((m) => ["VERB", "ADJ", "INTJ"].some((tag) => c.uposOf(m).has(tag)));

/**
 * A piece of whole words that starts a clause or ends a sentence (`そう|して`
 * at the start, `、なん|て`, `ありますなる|ほど。`) is a word of its own as
 * often as not: its own entries, which come first as the whole word, with the
 * parts after. Inside a clause such a piece is mostly other words
 * (`博物館と|も`, `問題と|なり`, `わかんないよ|って`, `大きくなればなる|ほど`),
 * and only the parts answer.
 *
 * Its own entries are those of a word that stands at the edge of a clause:
 * an adverb, an interjection or a function word (`なんて`), as its lemma, as
 * a form-of entry (`そうして`, of `そして`), or as a spelling of the lemma
 * (`なるほど`, of `成程`). Not a noun (`すか` "nonsense" in `なんすか?`), an
 * inflected form (`かって` of `買う`) or a redirect (`いるか` to `海豚`
 * "dolphin"). With spaces, not a numeral either: `일이` is `일` "work" and
 * its particle, not "one or two".
 * Nor a form that only adds a particle to a word written in it: `저는`,
 * "topic-marked form of 저", is `저` and `-는`, which the parts show, and
 * `そうだ`, a form of `そう` "seem", is `そう` "so" and `だ`.
 */
const clauseEdgeIds = (c: Click): ReadonlyArray<number> => {
  const { word, context, piece, touched } = c;
  const whole =
    piece.start === startOf(touched[0]!) &&
    piece.end === endOf(touched.at(-1)!);
  // Nothing before it, or a mark that ends a clause or opens a bracket or quote.
  const before = context.slice(0, piece.start).trimEnd().at(-1);
  const clauseStart =
    before === undefined ||
    /[\p{Terminal_Punctuation}\p{Ps}\p{Pi}]/u.test(before);
  // Nothing after it, or a sentence's last mark.
  const after = context.slice(piece.end).trimStart()[0];
  const sentenceEnd =
    after === undefined || /\p{Sentence_Terminal}/u.test(after);
  // With spaces, the piece is a word wherever it stands (`별로`, cut
  // `별` + `-로`; `앞으로`).
  if (!whole || !(clauseStart || sentenceEnd || c.settings.spacedWords)) {
    return [];
  }
  const key = lookupKey(word);
  const inside = new Set(touched.map((w) => lookupKey(c.textOf(w))));
  return [
    ...new Set(
      touched
        .reduce((rows, w) => withLines(c, w, rows), c.rows(word))
        .filter(
          (row) =>
            !NAMING.has(row.pos) &&
            !nounAlone(c, row) &&
            !literal(c, row, piece.start) &&
            !(c.settings.spacedWords && row.pos === "NUM") &&
            followsRule(c, row, piece.start) &&
            ((row.source === FormSource.Lemma && c.ownLemma(row, key)) ||
              (!inside.has(lookupKey(row.lemma)) &&
                (row.source === FormSource.FormOf ||
                  (row.source === FormSource.Inflection &&
                    !INFLECTING.has(row.pos))))),
        )
        .map((row) => row.id),
    ),
  ];
};

/**
 * The grammar-file lines a word starts, over it and up to two words after
 * it, the last written or in its base form (`わけ|です`, `わけ|が|ない`):
 * for a word of a piece cut across words, which the phrase lookup leaves
 * out, since the phrase starts after the piece does.
 */
const grammarAfter = (c: Click, w: Word): ReadonlyArray<number> => {
  const at = c.words.indexOf(w);
  const ids: Array<number> = [];
  let written = c.textOf(w);
  for (const next of c.words.slice(at + 1, at + 3)) {
    if (startOf(next) !== endOf(c.words[c.words.indexOf(next) - 1]!)) break;
    const head = next.find((m) => m.bases.length > 0) ?? next[0]!;
    const forms = [
      written + c.textOf(next),
      ...head.bases.map(
        (base) => written + c.context.slice(startOf(next), head.start) + base,
      ),
    ];
    for (const form of forms) {
      for (const row of c.rows(form)) {
        if (
          c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS &&
          followsRule(c, row, startOf(w))
        ) {
          ids.push(row.id);
        }
      }
    }
    written += c.textOf(next);
  }
  return [...new Set(ids)];
};
