import { hasKanji, hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { loadEntries } from "../common/entries.ts";
import type { FormRow } from "../common/forms.ts";
import { type Answer, type Click, clickOn, PLAIN } from "./click.ts";
import { morphemeParts } from "./parts/morphemeParts.ts";
import { becameWord, counterRank, INFLECTING, posRank } from "./parts/pos.ts";
import { plainEntries } from "./plain.ts";
import { wholeIds } from "./parts/whole.ts";
import { dictionaryWords, endOf, startOf } from "./words.ts";

/**
 * The clicked piece is the word: the plain lookup answers, unless its top
 * entry is only redirected there, as an obscure word written alike (`みる`
 * to `海松` "seaweed"). Then the analyzer's lemma comes first (`見る`), with
 * nothing underlined.
 */
export const singleWord = (c: Click): Answer => {
  const { word, found, text } = c;
  if (found.length !== 1 || text !== word) return undefined;
  // A morpheme the dictionary spells otherwise (`갈` is `가다` + `-ㄹ`, not
  // `갈` "reed"): its base forms' entries first, then the word's own as
  // written, those of the analyzer's part of speech first.
  // With spaces, a headword spelled as written that names nothing comes
  // first: `다른` "other", `그런` "such", not `다르다`, `그렇다`.
  if (found[0]!.respelled === true) {
    // An ending fused of several is each of them, grammar lines first, as
    // in a longer click (`라는` alone, after a quote: `-이라는` "called",
    // then the copula).
    const m = found[0]!;
    const fusedEnding =
      c.settings.spacedWords &&
      m.pos.includes("+") &&
      m.bases.every((base) => base.startsWith("-"));
    const ids = fusedEnding
      ? (morphemeParts(c, found, new Set())[0]?.ids ?? [])
      : wholeIds(c, found, text);
    const written = c.rows(word).map((row) => row.id);
    const verbal = ["VERB", "ADJ"].some((tag) => c.uposOf(found[0]!).has(tag));
    // Of a pronoun and its particle in one (`내`: `나` + `-의`), a
    // grammar-file line for the two ("my").
    const itself = (row: FormRow) =>
      verbal
        ? becameWord(c, row)
        : row.pos === "PRON" &&
          c.uposOf(m).has("PRON") &&
          c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS;
    const own = c.settings.spacedWords
      ? c
          .rows(word)
          .filter(
            (row) =>
              row.source === FormSource.Lemma &&
              itself(row) &&
              lookupKey(row.lemma) === lookupKey(word),
          )
          .map((row) => row.id)
      : [];
    const first = [...own, ...ids];
    if (first.length === 0 || first[0] === written[0]) return PLAIN;
    const upos = c.uposOf(found[0]!);
    const fits = (id: number) => upos.has(c.infoOf(id).pos);
    const rest = written.filter((id) => !first.includes(id));
    return {
      entries: loadEntries(c.db, [
        ...new Set([...first, ...rest.filter(fits), ...rest]),
      ]),
    };
  }
  // A word written in kana whose lemma the analyzer writes in kanji, as a
  // part of speech none of its own entries has (`もの` the noun is `物`,
  // and `もの` has only particle entries): that lemma's entries of that
  // part of speech first. Not `ちょっと`, an adverb with an adverb entry,
  // before `一寸`, a unit of length. An entry the dictionary doesn't count
  // among the common words gives way to a lemma it does: `いく` is `行く`,
  // before `生く` "to come back to life". And a stem in kanji spelled as
  // another word is its verb or adjective (`重` of `重すぎる`: `重い`).
  // The lemma written with the word's own kanji, where there is one (`帰ろ`
  // is `帰る`, which UniDic files under `返る`).
  const kanji = word.match(/\p{Script=Han}/gu) ?? [];
  const { bases } = found[0]!;
  const lemma =
    kanji.length === 0
      ? bases.at(-1)
      : (bases.findLast((base) => kanji.every((k) => base.includes(k))) ??
        bases.at(-1));
  const upos = c.uposOf(found[0]!);
  if (nounBeforeNoun(c, upos)) return PLAIN;
  const ownLemma =
    lemma !== undefined &&
    upos.size > 0 &&
    hasKanji(lemma) &&
    (isKana(word) || [...upos].some((tag) => INFLECTING.has(tag)))
      ? c
          .rows(lemma)
          .filter(
            (row) =>
              lookupKey(row.lemma) === lookupKey(lemma) && upos.has(row.pos),
          )
      : [];
  // Or the dictionary has the verb in kana (`与え` of `あたえる`).
  const stem = !isKana(word) && !found[0]!.bases.includes(word);
  const ofLemma =
    ownLemma.length === 0 &&
    stem &&
    [...upos].some((tag) => INFLECTING.has(tag)) &&
    !c.rows(word).some((row) => upos.has(row.pos))
      ? c.rows(lemma ?? word).filter((row) => upos.has(row.pos))
      : ownLemma;
  const fitting = c.rows(word).filter(
    (row) =>
      upos.has(row.pos) &&
      (!stem ||
        found[0]!.bases.map(lookupKey).includes(lookupKey(row.lemma)) ||
        // An entry with its lemma in kana (`うまい` for `上手く`).
        (isKana(row.lemma) &&
          hiragana(row.lemma) === hiragana(found[0]!.reading ?? ""))),
  );
  const own =
    fitting.length === 0 ||
    (isKana(word) &&
      !fitting.some(
        ({ id, sourcePos }) =>
          sourcePos === GRAMMAR_SOURCE_POS || c.infoOf(id).counted,
      ) &&
      ofLemma.some(({ id }) => c.infoOf(id).counted))
      ? ofLemma
      : [];
  // Written in kana, the word is its reading: the lemma's entries read so
  // come first (`ところ` is `所` ところ "place", before `所` しょ), of the
  // analyzer's part of speech first (`まだ` the adverb).
  if (own.length > 0) {
    const ids = c.byReading(
      [...new Set(own.map((row) => row.id))],
      own.some((row) => c.infoOf(row.id).readings.includes(hiragana(word)))
        ? [word]
        : [found[0]!.reading],
    );
    const rest = c
      .rows(word)
      .map((row) => row.id)
      .filter((id) => !ids.includes(id));
    return { entries: loadEntries(c.db, [...ids, ...new Set(rest)]) };
  }
  // Nothing for the word as written (`暗く`): its base form's entries
  // (`暗い`). A top entry only redirected there: the lemma's entries first
  // (`所` for `とこ`, before `常` and `床`).
  if (
    c.rows(word).length > 0 &&
    c.rows(word)[0]!.source !== FormSource.Redirect
  ) {
    return byPos(c, upos);
  }
  // A word spelled as no entry at all (`ち～っと`, stretched): the first of
  // its base forms with entries of its own, the plainest spelling (`ちっと`
  // "a bit", not `一寸`, first a unit of length).
  const lemmas =
    c.rows(word).length === 0
      ? found[0]!.bases
      : lemma === undefined
        ? []
        : [lemma];
  const byLemma =
    lemmas
      .map((base) =>
        c
          .rows(base)
          .filter((row) => c.ownLemma(row, base))
          .map((row) => row.id),
      )
      .find((ids) => ids.length > 0) ?? [];
  const ranked =
    byLemma.length > 0
      ? c.byReading(byLemma, [isKana(word) ? word : found[0]!.reading], (id) =>
          upos.has(c.infoOf(id).pos) ? 1 : 0,
        )
      : wholeIds(c, found, text);
  if (ranked.length === 0 || ranked[0] === c.rows(word)[0]?.id) {
    return PLAIN;
  }
  const rest = c
    .rows(word)
    .map((row) => row.id)
    .filter((id) => !ranked.includes(id));
  return { entries: loadEntries(c.db, [...ranked, ...new Set(rest)]) };
};

/**
 * A piece of a word of one morpheme (`も` of `もと`, `かい` of `に向かい`),
 * without spaces: what a click on the whole word opens, underlining it. So
 * where a browser cuts inside the word makes no difference.
 */
export const pieceOfMorpheme = (c: Click): Answer => {
  const { found, settings, text, word } = c;
  if (
    settings.spacedWords ||
    dictionaryWords(settings) ||
    c.wider ||
    found.length !== 1 ||
    text === word
  ) {
    return undefined;
  }
  const whole = clickOn(c, c.index);
  const answer = singleWord(whole);
  const { entries } =
    answer === undefined || answer === PLAIN ? plainEntries(whole) : answer;
  const match = c.matchOf(startOf(found), endOf(found));
  return entries.length === 0
    ? undefined
    : { entries: entries.map((entry) => ({ ...entry, ...match })) };
};

/**
 * The plain lookup's entries, those of the analyzer's parts of speech first
 * (`ranksByPos`: `우리` the pronoun before `우리` "cage"), when the first
 * is none of them and some are. Without `ranksByPos`, only a noun spelled
 * as the verb stem the analyzer reads goes after the verb: `受け`
 * "receiving" after `受ける` in `衝撃を受け、`.
 */
const byPos = (c: Click, upos: ReadonlySet<string>): Answer => {
  if (!c.settings.ranksByPos) return stemNounLast(c, upos);
  if (upos.size === 0) return PLAIN;
  const ids = [...new Set(c.rows(c.word).map((row) => row.id))];
  const counts = counterRank(c, c.found[0]!);
  const read = new Set(readAsAnalyzed(c, ids));
  const other = otherVerbRank(c, upos);
  const ranked = ids
    .map((id, i) => ({
      id,
      i,
      counts: counts(id),
      misread: read.has(id) ? 0 : 1,
      rank: posRank(c, upos, c.infoOf(id).pos),
      other: other(id),
    }))
    .sort(
      (a, b) =>
        a.counts - b.counts ||
        a.misread - b.misread ||
        a.rank - b.rank ||
        a.other - b.other ||
        a.i - b.i,
    )
    .map(({ id }) => id);
  if (ranked[0] === ids[0]) return PLAIN;
  return { entries: loadEntries(c.db, ranked) };
};

/**
 * Without spaces, whether the verb's stem the analyzer reads is the noun the
 * dictionary has under that spelling, joined to the noun after it
 * (`持ち帰り寿司` "takeaway sushi"). Not after を, which the verb takes.
 */
const nounBeforeNoun = (c: Click, upos: ReadonlySet<string>): boolean => {
  if (c.settings.spacedWords || !upos.has("VERB") || !hasKanji(c.word)) {
    return false;
  }
  const next = c.words[c.index + 1]?.[0];
  const before = c.words[c.index - 1]?.at(-1);
  const [first] = c.rows(c.word);
  return (
    first?.pos === "NOUN" &&
    first.source === FormSource.Lemma &&
    lookupKey(first.lemma) === lookupKey(c.word) &&
    next?.start === endOf(c.found) &&
    c.uposOf(next).has("NOUN") &&
    !(before?.end === startOf(c.found) && c.uposOf(before).has("ADP"))
  );
};

/**
 * The entries read as the analyzer reads the word (`彼` かれ, not か; `事`
 * こと, not じ), with those that give no reading; all when it gives none, or
 * none is read so. A verb the analyzer takes for a form of another (`読める`
 * of `読む`) is read with that one's stem: not `弾ける` はじける of `弾く`.
 */
const readAsAnalyzed = (
  c: Click,
  ids: ReadonlyArray<number>,
): ReadonlyArray<number> => {
  const reading = c.found[0]!.reading;
  if (reading === undefined || !hasKanji(c.word)) return ids;
  const wanted = hiragana(reading);
  const rows = c.rows(c.word);
  // A kana lemma is its own reading (`こと`, which `事` reaches).
  const lemmas = new Map(rows.map((row) => [row.id, row.lemma]));
  const readings = (id: number) => {
    const lemma = lemmas.get(id) ?? "";
    return isKana(lemma) ? [hiragana(lemma)] : c.infoOf(id).readings;
  };
  const stem = wanted.slice(0, -1);
  const derived = (id: number) =>
    stem !== "" &&
    c.found[0]!.bases.at(-1) !== c.word &&
    rows.some(
      (row) => row.id === id && lookupKey(row.lemma) === lookupKey(c.word),
    ) &&
    c.infoOf(id).pos === "VERB" &&
    readings(id).some((read) => read.startsWith(stem));
  if (!ids.some((id) => readings(id).includes(wanted))) return ids;
  return ids.filter(
    (id) =>
      readings(id).length === 0 ||
      readings(id).includes(wanted) ||
      // A grammar-file line is for the word as written, however it is read
      // (`米` "rice", which UniDic reads べい before を).
      c.infoOf(id).sourcePos === GRAMMAR_SOURCE_POS ||
      derived(id),
  );
};

/**
 * Of the verbs and adjectives a word may be a form of, the one the analyzer
 * reads comes first, then the others read like it, in the dictionary's order
 * (`いき` is `行く`, not `いきする` "to breathe"). A headword in kana that the
 * dictionary doesn't count among the common words goes after those when one
 * of them is counted (`いく` is `行く`, before `生く` "to be alive").
 */
const otherVerbRank = (
  c: Click,
  upos: ReadonlySet<string>,
): ((id: number) => number) => {
  if (c.settings.spacedWords || ![...upos].some((tag) => INFLECTING.has(tag))) {
    return () => 0;
  }
  const { bases, reading } = c.found[0]!;
  const written = isKana(c.word);
  const lemma = bases.at(-1);
  const keys = new Set(
    [
      c.word,
      ...(written ? [...bases, hiragana(reading ?? "")] : bases.slice(0, 1)),
    ].map(lookupKey),
  );
  const rows = c
    .rows(c.word)
    .filter(
      (row) =>
        upos.has(row.pos) &&
        (keys.has(lookupKey(row.lemma)) ||
          (written &&
            reading !== undefined &&
            c.infoOf(row.id).readings.includes(hiragana(reading)))),
    );
  const counted = new Set(
    rows.flatMap((row) =>
      c.infoOf(row.id).counted || row.sourcePos === GRAMMAR_SOURCE_POS
        ? [lookupKey(row.lemma)]
        : [],
    ),
  );
  const ranks = new Map(
    rows.map((row) => {
      const known = counted.size === 0 || counted.has(lookupKey(row.lemma));
      return [
        row.id,
        isKana(row.lemma) && !known
          ? 2
          : written && known && row.lemma === lemma
            ? 0
            : 1,
      ];
    }),
  );
  return (id) => ranks.get(id) ?? 2;
};

const stemNounLast = (c: Click, upos: ReadonlySet<string>): Answer => {
  if (!upos.has("VERB") || !hasKanji(c.word)) return PLAIN;
  const rows = c.rows(c.word);
  const key = lookupKey(c.word);
  const first = rows[0];
  if (
    first === undefined ||
    first.pos !== "NOUN" ||
    lookupKey(first.lemma) !== key
  ) {
    return PLAIN;
  }
  // The verb the stem is a form of, not an entry that only names the stem.
  const verbs = rows.filter(
    (row) => row.pos === "VERB" && lookupKey(row.lemma) !== key,
  );
  if (verbs.length === 0) return PLAIN;
  // Those read as the analyzer reads the stem first (空き as すき: 空く すく,
  // not あく).
  const read = c.byReading(
    verbs.map((row) => row.id),
    [c.found[0]?.reading],
  );
  const ids = [...new Set([...read, ...rows.map((row) => row.id)])];
  return { entries: loadEntries(c.db, ids) };
};
