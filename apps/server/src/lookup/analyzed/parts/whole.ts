import { hasKanji, hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { FormRow } from "../../common/forms.ts";
import type { Click } from "../click.ts";
import {
  dictionaryWords,
  hasPos,
  headOf,
  startOf,
  type Word,
} from "../words.ts";
import {
  becameWord,
  CONTENT_UPOS,
  counterRank,
  LEXICALIZED,
  notForms,
  posRank,
  INFLECTING,
  SET_PHRASE_SOURCE_POS,
} from "./pos.ts";
import { formEndingOf } from "./formEndings.ts";

const setPhrase = (c: Click, row: FormRow): boolean =>
  row.pos === "X" && SET_PHRASE_SOURCE_POS.has(c.infoOf(row.id).sourcePos);

/**
 * The rows with each entry a grammar-file line replaced given by that line.
 * The importer takes such an entry off the word itself (`저` "that, that
 * thing", for the line "I, me, lowering yourself politely") but leaves it on
 * the forms the line lacks (`저는`, `제게`), which the analyzer reads as the
 * same word. Only with spaces, and only of the head's base form: `理想` is
 * a spelling of the replaced noun `이상` "ideal", not of the line's "or more".
 */
export const withLines = (
  c: Click,
  w: Word,
  rows: ReadonlyArray<FormRow>,
): ReadonlyArray<FormRow> => {
  if (!c.settings.spacedWords) return rows;
  const bases = new Set(headOf(w, c.settings).bases.map(lookupKey));
  const given = new Map<number, FormRow>();
  for (const row of rows) {
    const lemma = lookupKey(row.lemma);
    const own = bases.has(lemma) ? c.rows(row.lemma) : [];
    const lines = own.some(({ id }) => id === row.id)
      ? []
      : own.filter(
          (line) =>
            line.sourcePos === GRAMMAR_SOURCE_POS &&
            line.pos === row.pos &&
            lookupKey(line.lemma) === lemma,
        );
    const kept =
      lines.length > 0
        ? lines.map((line) => ({ ...line, source: row.source }))
        : [row];
    for (const entry of kept) {
      if (!given.has(entry.id)) given.set(entry.id, entry);
    }
  }
  return [...given.values()];
};

const INFLECTED = ["VERB", "ADJ"];

/** Whether the entry of `row` is read `reading`, in hiragana; a kana lemma is its own reading (`なる`). */
const readAs = (c: Click, row: FormRow, reading: string): boolean =>
  c.infoOf(row.id).readings.includes(reading) ||
  (isKana(row.lemma) && hiragana(row.lemma) === reading);

/** The word's own entries: its form as written, else its head's base forms (`勉強` for `勉強しています`). */
export const wholeIds = (
  c: Click,
  w: Word,
  written: string,
): ReadonlyArray<number> => {
  const head = headOf(w, c.settings);
  const prefix = c.context.slice(startOf(w), head.start);
  // A suffix that makes a verb of the head: the head with it (`공부하다`
  // for `공부|했어요`), before the head alone (`공부` "study").
  const next = w[w.indexOf(head) + 1];
  // An auxiliary verb written onto the verb before it (`auxiliaries`): the
  // text up to it with its base form (`전해지다` for `전해|진다고`, the
  // passive), before the head alone (`전하다`).
  const auxiliary = w
    .slice(w.indexOf(head) + 1)
    .find((m) => hasPos(m.pos, c.settings.auxiliaries));
  const derived = [
    ...(next !== undefined && hasPos(next.pos, c.settings.stemSuffixes)
      ? next.bases.map((base) => prefix + head.surface + base)
      : []),
    ...(auxiliary === undefined
      ? []
      : auxiliary.bases.map(
          (base) => c.context.slice(startOf(w), auxiliary.start) + base,
        )),
  ];
  const bases = head.bases.flatMap((base) =>
    prefix === "" ? [base] : [prefix + base, base],
  );
  // A lone morpheme the dictionary spells otherwise is another word as
  // written (`에서` "Esau", for the particle `-에서`): its base forms first.
  // Unless the grammar file has a line for the pronoun and its ending in one
  // (`누군가` "somebody" of `누군가|가`: `누구` + `-이다` + `-ㄴ가`).
  const ownLine =
    c.settings.spacedWords &&
    c.uposOf(head).has("PRON") &&
    c
      .rows(written)
      .some(
        (row) =>
          row.pos === "PRON" &&
          row.sourcePos === GRAMMAR_SOURCE_POS &&
          lookupKey(row.lemma) === lookupKey(written),
      );
  const candidates =
    w.length === 1 && head.respelled === true && !ownLine
      ? [...bases, written]
      : [written, ...derived, ...bases];
  // The dictionary's own words don't inflect: `好|事` is no verb's form.
  const inflected =
    !dictionaryWords(c.settings) && w.length > 1 && w.at(-1) !== head;
  // The head as written also reaches verbs whose forms it is, when the
  // analyzer's lemma misses one (`従え` is `従える` too, which UniDic reads
  // as `従う`). Not an entry of the stem itself (`食べ` "stem of 食べる").
  const headPos = c.uposOf(head);
  // A verb or adjective with its endings, which may have become a word of
  // its own (`하지만`).
  const verbal =
    headPos.has("VERB") || headPos.has("ADJ") || derived.length > 0;
  const last = w.at(-1)!;
  // An adjective's form: the head and the form ending right after it
  // (`別|に`). Not a verb's (`して` is する's, not "and"; `至って` the
  // verb's, not "very"), nor a する-noun's (`学習|さ|せ|て`).
  const formWord =
    w.indexOf(last) === w.indexOf(head) + 1 &&
    formEndingOf(c, last) !== undefined &&
    !headPos.has("VERB");
  // Only of a stem that inflects (not the copula `이`, whose `이어` is `잇다`'s).
  const stem = headPos.size === 0 || headPos.has("VERB") || headPos.has("ADJ");
  const stemForms =
    w.length > 1 && stem && !head.bases.includes(head.surface)
      ? c
          .rows(prefix + head.surface)
          .filter(
            (row) =>
              row.source === FormSource.Inflection &&
              INFLECTING.has(row.pos) &&
              lookupKey(row.lemma) !== lookupKey(prefix + head.surface),
          )
      : [];
  for (const form of candidates) {
    const rows = withLines(c, w, c.rows(form));
    if (rows.length === 0) continue;
    const found =
      form === written
        ? rows
        : [
            ...rows,
            ...stemForms.filter((row) => !rows.some((r) => r.id === row.id)),
          ];
    // A headword spelled as the word is written is the word itself, even
    // when it no longer inflects (`하지만` "but", of `하다` + `-지만`;
    // `例えば` "for example"), unless it names something: a noun spelled
    // alike is another word (`하지` "summer solstice", for `하` + `-지`).
    // Without spaces, only of a word that ends in a form ending, even after
    // a noun used as a な-adjective: `別に` "not particularly" and `急に`
    // "suddenly" before `別`, `急`.
    const own = (row: FormRow) =>
      ((c.settings.spacedWords && verbal) || formWord) &&
      form === written &&
      row.source === FormSource.Lemma &&
      ((c.settings.spacedWords
        ? becameWord(c, row)
        : LEXICALIZED.has(row.pos)) ||
        (c.settings.spacedWords && setPhrase(c, row))) &&
      lookupKey(row.lemma) === lookupKey(written);
    // In a language with spaces, rows of the word as written that fit
    // neither the analyzer's reading of it nor the word itself are another
    // word spelled alike: `하지` "summer solstice" for `하` + `-지`, `잇다`'s
    // table for the copula `이에요`. Its base forms find it. Where some do
    // fit, the others go (`이다` "to carry on the head" for the copula
    // `이` + `-다`).
    const fitting = found.filter((row) => headPos.has(row.pos) || own(row));
    // Nor is a verb made with a suffix, clicked in its dictionary form
    // (`필요하다`), another word than itself.
    const spelledAlike =
      c.settings.spacedWords &&
      inflected &&
      form === written &&
      !derived.includes(written) &&
      headPos.size > 0;
    if (spelledAlike && fitting.length === 0) continue;
    // Without spaces, a verb's stem cut short (`あ` of `あんだ`, ある with
    // its る dropped) whose spelling only other words have (`あ` "ah"): its
    // base forms find it. Not a grammar line of an ending (`なきゃ`) or an
    // adverb made of the verb (`ぶっちゃけ`), which say what the word does.
    const cutStem =
      !c.settings.spacedWords &&
      w.length === 1 &&
      form === written &&
      (headPos.has("VERB") || headPos.has("ADJ")) &&
      head.bases.some(
        (base) =>
          base.length > head.surface.length &&
          lookupKey(base).startsWith(lookupKey(head.surface)),
      ) &&
      fitting.length === 0 &&
      !found.some(
        (row) =>
          row.pos === "ADV" ||
          (c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS &&
            INFLECTING.has(row.pos)),
      );
    if (cutStem) continue;
    // Without spaces, a content word written in kana whose entries are all
    // other parts of speech (`ほう` "oh" for the noun 方): its lemma in kanji.
    const otherWord =
      !c.settings.spacedWords &&
      w.length === 1 &&
      form === written &&
      isKana(written) &&
      [...headPos].some((tag) => CONTENT_UPOS.has(tag)) &&
      fitting.length === 0 &&
      !found.some((row) => row.sourcePos === GRAMMAR_SOURCE_POS) &&
      head.bases.some(
        (base) =>
          hasKanji(base) && c.rows(base).some((row) => headPos.has(row.pos)),
      );
    if (otherWord) continue;
    // Nor is a form only another verb has in the dictionary (`分かった` of
    // 分かつ "to divide", when the entry of 分かる lists no forms).
    const otherVerb =
      !c.settings.spacedWords &&
      form === written &&
      INFLECTED.some((tag) => headPos.has(tag)) &&
      found.every(
        (row) =>
          row.source === FormSource.Inflection &&
          // Not a verb made of several (`やってくる` of `やって|きた`).
          c.analyze(row.lemma).length === 1 &&
          !head.bases.some((base) => lookupKey(base) === lookupKey(row.lemma)),
      ) &&
      head.reading !== undefined &&
      // In kana every verb read so has the form: the analyzer's lemma tells
      // which (`かけます` is `掛ける`, not `賭ける`).
      (isKana(written) ||
        !found.some((row) => readAs(c, row, hiragana(head.reading!)))) &&
      head.bases.some((base) =>
        c
          .rows(prefix + base)
          .some(
            (row) =>
              headPos.has(row.pos) && readAs(c, row, hiragana(head.reading!)),
          ),
      );
    if (otherVerb) continue;
    const read = spelledAlike ? fitting : found;
    // An adjective's form (`普通に`) is of an adjective entry: not a verb's
    // that the spelling also reaches (`風` is `振りする`'s too, for `風に`
    // "this way"); with none, the word's entries stay.
    const inflecting = read.filter(
      (row) =>
        (formWord ? row.pos === "ADJ" : INFLECTING.has(row.pos)) || own(row),
    );
    const kept =
      inflected && inflecting.length > 0
        ? inflecting
        : w.length === 1
          ? notForms(c, headPos, read)
          : read;
    // The base forms' own entries first, the last named first: it is the
    // most specific (UniDic's lemma `要る` against the written `いる`, which
    // is also `居る`). Entries that only name the form follow (`行った`
    // "past of 行く").
    // A verb made with a suffix or auxiliary comes before them, being more
    // specific still (`전해지다` before `전하다`).
    const priority = (row: FormRow) => {
      if (derived.some((form) => lookupKey(form) === lookupKey(row.lemma))) {
        return -1;
      }
      const at = head.bases.map(lookupKey).lastIndexOf(lookupKey(row.lemma));
      return at < 0 ? head.bases.length : head.bases.length - 1 - at;
    };
    // An entry read otherwise than the analyzer reads the head goes after
    // the others (`嫌` read いや: `いや`, not `や`, whose kana spelling
    // redirects there). A kana lemma is its own reading (`なる`).
    const reading =
      head.reading === undefined ? undefined : hiragana(head.reading);
    // The word itself as written is read as the whole word, not its head
    // (`別に` べつに, against `別` べつ).
    // Nor is one the dictionary has whole, read as written in kana, where the
    // analyzer has a verb and its ending (`つまらない` "boring", not 詰まる).
    const wholeWord = (row: FormRow) =>
      !c.settings.spacedWords &&
      w.length > 1 &&
      form === written &&
      isKana(written) &&
      hasKanji(row.lemma) &&
      row.pos === "ADJ" &&
      readAs(c, row, hiragana(written)) &&
      c.analyze(row.lemma).length === w.length;
    const misread = (row: FormRow) => {
      if (wholeWord(row)) return -1;
      if (own(row)) return 0;
      // A kana headword spelled as the word is the word (`だろう` of `だ`).
      if (
        !c.settings.spacedWords &&
        form === written &&
        isKana(row.lemma) &&
        headPos.has(row.pos) &&
        lookupKey(row.lemma) === lookupKey(written)
      ) {
        return 0;
      }
      const readings = [
        ...c.infoOf(row.id).readings,
        ...(isKana(row.lemma) ? [hiragana(row.lemma)] : []),
      ];
      return reading !== undefined &&
        readings.length > 0 &&
        !readings.includes(reading)
        ? 1
        : 0;
    };
    // Entries of the analyzer's part of speech first (`ranksByPos`: the
    // particle `-는`, before the ending `-는`).
    const fits = (row: FormRow) => posRank(c, headPos, row.pos);
    const counts = counterRank(c, head);
    const ranked = [...kept].sort(
      (a, b) =>
        misread(a) - misread(b) ||
        counts(a.id) - counts(b.id) ||
        Number(own(b)) - Number(own(a)) ||
        fits(a) - fits(b) ||
        priority(a) - priority(b),
    );
    // A particle is none of the endings spelled as it is: `-은` after a noun
    // is not the `-은` of `좋은`. Only where the grammar file has its line.
    const line = (row: FormRow) =>
      headPos.has(row.pos) && c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS;
    const particle =
      c.settings.spacedWords && headPos.has("PART") && ranked.some(line);
    return [
      ...new Set(
        (particle
          ? ranked.filter((row) => !row.lemma.startsWith("-") || line(row))
          : ranked
        ).map((row) => row.id),
      ),
    ];
  }
  return [];
};
