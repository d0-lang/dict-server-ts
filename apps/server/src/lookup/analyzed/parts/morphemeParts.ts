import { hasKanji, hiragana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { type FormRow, grammarIds } from "../../common/forms.ts";
import type { Morpheme } from "../analyzer/morpheme.ts";
import type { Click } from "../click.ts";
import { dictionaryWords, hasPos, type Word } from "../words.ts";
import {
  LETTERS,
  CONTENT_UPOS,
  FUNCTION_UPOS,
  INFLECTING,
  counterRank,
  fitsParticle,
  fitsVerb,
  linesOfPos,
  notForms,
  posRank,
} from "./pos.ts";
import { type Part, formRead } from "./part.ts";
import { endingGroup, NONE, knownRuns } from "./runs.ts";
import { withFormEndings } from "./formEndings.ts";
import { builtOnto } from "./unspaced.ts";

/** `entries.source_pos` of entries for a suffix (`的` "-ic", `人` じん "person from"). */
const SUFFIX_SOURCE_POS = new Set(["suffix"]);

/**
 * A suffix after the head is shown by its entries as a suffix (`的` of
 * `基礎的` is "-ic", not the noun まと "target", nor the kanji's meaning in
 * compounds, "target; bright"; `人` of `日本人` is じん "person from", not
 * ひと "person"), those read as the analyzer reads it first. Other
 * morphemes, and suffixes without such entries, keep `rows`.
 */
const asSuffix = (
  c: Click,
  morpheme: Morpheme,
  afterHead: boolean,
  rows: ReadonlyArray<FormRow>,
): ReadonlyArray<FormRow> => {
  if (!afterHead || !hasPos(morpheme.pos, c.settings.suffixes)) return rows;
  const reading =
    morpheme.reading === undefined ? undefined : hiragana(morpheme.reading);
  const readAs = (row: FormRow) => {
    const readings = c.infoOf(row.id).readings;
    return (
      reading === undefined ||
      readings.length === 0 ||
      readings.includes(reading)
    );
  };
  const suffixes = rows.filter((row) => SUFFIX_SOURCE_POS.has(row.sourcePos));
  // UniDic reads a suffix by its lemma, which may not be how it is read
  // after this word (`人` ニン, against じん in `日本人`): then all of them.
  const read = suffixes.filter(readAs);
  return read.length > 0 ? read : suffixes.length > 0 ? suffixes : rows;
};

/**
 * A word made with a suffix (`機械|屋` "mechanic") is not the word before
 * the suffix (`機械` "machine"), nor a compound its first part (`발색|단`,
 * `compoundPos`). Without an entry of its own, it has no entries as a
 * whole: each part shows its own.
 */
export const derivedWord = (c: Click, w: Word): boolean =>
  c.rows(c.textOf(w)).length === 0 &&
  (w.some((m) => hasPos(m.pos, c.settings.suffixes)) ||
    w.filter((m) => hasPos(m.pos, c.settings.compoundPos)).length >= 2);

/**
 * A letter's entries as a part of one of the dictionary's own words: its
 * own first, then its grammar-file lines. In a compound the letter is the
 * word's morpheme, not the grammar word (`过` of `过程` "process", not the
 * particle "have done"; `家` of `回家` "home", not the classifier).
 */
const letterIds = (
  own: ReadonlyArray<number>,
  grammar: ReadonlyArray<number>,
): ReadonlyArray<number> => [
  ...own.filter((id) => !grammar.includes(id)),
  ...grammar,
];

/**
 * Each morpheme a part: an ending by its grammar-file line, else by its base
 * forms (`し` -> `する`); the head also by its spelling (`勉強` the noun).
 * Endings the grammar file lists together are one part (`言え|なかった`,
 * `食べ|てい|ます`: `endingGroup`). A form ending closes the part before it
 * (`formEndings`: `食べて|います`). Entries already `shown` for the whole
 * word are left out.
 */
export const morphemeParts = (
  c: Click,
  w: Word,
  shown: ReadonlySet<number>,
): ReadonlyArray<Part> => {
  const head = w.findIndex((m) => !hasPos(m.pos, c.settings.prefixes));
  /** Each part, with the morphemes it spells (`from` up to `to`). */
  const parts: Array<Part & { readonly from: number; readonly to: number }> =
    [];
  const add = (
    from: number,
    to: number,
    ids: ReadonlyArray<number>,
    main = false,
  ) => {
    const text = w
      .slice(from, to)
      .map((m) => m.surface)
      .join("");
    const kept = [...new Set(ids)].filter((id) => !shown.has(id));
    const form = formRead(c, w[to - 1], text, kept);
    parts.push({
      text,
      ids: kept,
      ...(main ? { main } : {}),
      ...(form !== undefined ? { form } : {}),
      from,
      to,
    });
  };
  const runs = derivedWord(c, w) ? knownRuns(c, w, Math.max(head, 0)) : NONE;
  for (let i = 0; i < w.length;) {
    const group = head >= 0 && i > head ? endingGroup(c, w, i) : undefined;
    if (group !== undefined) {
      add(i, group.end, group.ids);
      i = group.end;
      continue;
    }
    // A word made with suffixes splits into the pieces the dictionary has
    // (`電化|製品`, not `電化|製|品`).
    const known = runs.get(i);
    if (known !== undefined) {
      add(i, known.end, known.ids, i === head);
      i = known.end;
      continue;
    }
    const morpheme = w[i]!;
    // By its spelling first, when the grammar file has a line for it (`な`
    // after a な-adjective, whose base is `だ`), else by its base forms.
    // Not a morpheme the dictionary spells otherwise: the ending `어` is
    // `-어`, not the interjection `어`.
    // A morpheme the analyzer reads as a particle or an interjection takes
    // no line spelled so of another part of speech: `ん` the negative (an
    // auxiliary) is not the `ん` of `行くんだ` or the filler `ん`, and `ねえ`
    // the casual `ない` not the particle `ねえ`. Other parts of speech differ
    // between the analyzer and the file too often to check (`ない` after
    // `わけも` is an adjective to UniDic, an auxiliary here).
    const upos = c.uposOf(morpheme);
    const lineFits = (id: number) => fitsParticle(upos, c.infoOf(id).pos);
    const bySpelling =
      morpheme.respelled === true
        ? []
        : grammarIds(
            c.db,
            lookupKey(morpheme.surface),
            (id) => lineFits(id) && fitsVerb(upos, c.infoOf(id).pos),
          );
    const byWord =
      bySpelling.length > 0
        ? bySpelling
        : morpheme.bases.flatMap((base) => grammarIds(c.db, base, lineFits));
    // A word that adds to the one before it, after the head, by its line
    // with a hyphen when it has none of its own (`かけ` of `書き|かけ|た`:
    // `-かける`), which nothing else finds. Its own entries follow: it may
    // mean just what it says (`泳ぎ|あがっ|た`, "swam up").
    const joined =
      byWord.length > 0 || head < 0 || i <= head
        ? []
        : morpheme.bases.flatMap((base) =>
            grammarIds(c.db, `-${lookupKey(base)}`, lineFits),
          );
    const lines = linesOfPos(c, upos, joined.length > 0 ? joined : byWord);
    // A suffix by its line as an ending (`X`), when it has one: `さ` of `高さ`
    // is "-ness", not the particle.
    const suffixLines = hasPos(morpheme.pos, c.settings.suffixes)
      ? lines.filter((id) => c.infoOf(id).pos === "X")
      : [];
    const grammar = suffixLines.length > 0 ? suffixLines : lines;
    const isHead = i === head;
    // One morpheme fused of a stem and its endings (`한`: `하다` + `-ㄴ`).
    const stemFused =
      morpheme.pos.includes("+") &&
      morpheme.bases.length > 1 &&
      !morpheme.bases[0]!.startsWith("-");
    // A verb or adjective with an ending after it is its stem, no word
    // spelled so: `つけ` of `つけ|た` is not `つけ` "bill".
    const inflecting = [...upos].some((tag) => INFLECTING.has(tag));
    const stem = inflecting && i < w.length - 1;
    // Not a stem the dictionary spells otherwise (`보` of `보다` is no
    // word: `보` "step").
    const forms =
      isHead && morpheme.respelled !== true && !stem
        ? [morpheme.surface, ...morpheme.bases]
        : morpheme.bases;
    const bases = new Set(
      [...(stem ? [] : [morpheme.surface]), ...morpheme.bases].map(lookupKey),
    );
    // Entries of the part's own lemma; else what its base forms find, for a
    // lemma the dictionary writes otherwise (`欲しい` under `ほしい`).
    const ofBases = forms.flatMap((form) =>
      c
        .rows(form)
        .filter(
          (row) => bases.has(lookupKey(row.lemma)) || c.ownLemma(row, form),
        ),
    );
    // A part written in kanji is the word written so (`採っ` is `採る`), not
    // the analyzer's lemma for every spelling read alike (`取る`); one
    // written in kana may be any of them.
    const written = morpheme.bases[0];
    const ofWritten =
      morpheme.bases.length > 1 && written !== undefined && hasKanji(written)
        ? ofBases.filter((row) => lookupKey(row.lemma) === lookupKey(written))
        : [];
    const byLemma = ofWritten.length > 0 ? ofWritten : ofBases;
    // Only when they find one lemma: `とく` (casual `ておく`) would bring
    // `解く`, `説く` and `得`.
    const byBase = morpheme.bases.flatMap((base) => c.rows(base));
    const found =
      byLemma.length > 0
        ? byLemma
        : new Set(byBase.map((row) => lookupKey(row.lemma))).size === 1
          ? byBase
          : [];
    // A content word to the analyzer is no function word: `し` the verb is
    // not the particle or the pronoun. Other readings stay (`送り` the noun
    // for the verb's stem).
    const content = [...upos].some((tag) => CONTENT_UPOS.has(tag));
    const fitting = found.filter(
      (row) => !content || upos.has(row.pos) || !FUNCTION_UPOS.has(row.pos),
    );
    // A verb or adjective at the head is no suffix: `付ける` "be accustomed
    // to" (`行きつける`) is not the verb of `つけ|た`, unless the dictionary
    // has nothing else. A noun may be (the counter `月` がつ of `10|月`), and
    // an ending fused into the head is its own (`-었-` of `그랬`).
    const unsuffixed = fitting.filter(
      (row) =>
        !SUFFIX_SOURCE_POS.has(row.sourcePos) || row.lemma.startsWith("-"),
    );
    const own = asSuffix(
      c,
      morpheme,
      i > head && head >= 0,
      isHead && inflecting && unsuffixed.length > 0 ? unsuffixed : fitting,
    );
    // A prefix is shown by its entries as a prefix first (`御` "used to
    // respectfully refer to…" for `お`), then as another word, and as a
    // syllable or character last.
    const rank = (row: FormRow) =>
      row.sourcePos === "prefix" ? 0 : LETTERS.has(row.sourcePos) ? 2 : 1;
    // Entries of the analyzer's part of speech first (`ranksByPos`: the
    // particle `-는`, before the ending).
    const fits = (row: FormRow) => posRank(c, upos, row.pos);
    const counts = counterRank(c, morpheme);
    // Without spaces, of those the ones read as the analyzer reads the part
    // (`何` of `何階` なん, not the prefix ど).
    const reading =
      c.settings.spacedWords || morpheme.reading === undefined
        ? undefined
        : hiragana(morpheme.reading);
    const misread = (row: FormRow) => {
      const { readings } = c.infoOf(row.id);
      return reading === undefined ||
        readings.length === 0 ||
        readings.includes(reading)
        ? 0
        : 1;
    };
    const ranked = [...notForms(c, upos, own)].sort(
      (a, b) =>
        (head >= 0 && i < head ? rank(a) - rank(b) : 0) ||
        counts(a.id) - counts(b.id) ||
        fits(a) - fits(b) ||
        misread(a) - misread(b),
    );
    // The stem carries the word's meaning, so its entries rank first, even
    // with a prefix written before it (`お|送り`, `お|名前`): the client
    // opens on the segment of the first entry in one.
    // An ending fused of several (`신`: `-시-` + `-ㄴ`; `였`: `-이다` +
    // `-었-`; `라는`, the copula with no letters + `-라는`), not with a
    // stem (`한데`: `하다` + `-ㄴ데`), is each of them: by its grammar-file line, else its own
    // entries, else those of the one word it is a form of (`-시-` of
    // `-으시-`), so neither hides the other.
    const fusedParts =
      morpheme.pos.includes("+") &&
      morpheme.bases.every((base) => base.startsWith("-"))
        ? morpheme.bases.map((base) => {
            const lines = grammarIds(c.db, base);
            if (lines.length > 0) return { ids: lines, line: true };
            const rows = c.rows(base);
            const own = rows.filter(
              (row) => lookupKey(row.lemma) === lookupKey(base),
            );
            const kept =
              own.length > 0
                ? own
                : new Set(rows.map((row) => lookupKey(row.lemma))).size === 1
                  ? rows
                  : [];
            return { ids: kept.map((row) => row.id), line: false };
          })
        : [];
    // Grammar-file lines first: they say what the ending adds (`라는`:
    // `-이라는` "called", before the copula's "to be").
    // Before them, a line for the copula and its ending in one (`-이라는`,
    // for `-이다` + `-라는`), which says it all.
    const copula = morpheme.bases[0]?.slice(0, -1) ?? "";
    const whole =
      fusedParts.length > 0 && copula.length > 1
        ? morpheme.bases
            .slice(1)
            .flatMap((base) => grammarIds(c.db, copula + base.slice(1)))
        : [];
    const fusedLines = fusedParts.filter((b) => b.line).flatMap((b) => b.ids);
    const fusedIds = [
      ...new Set([
        ...whole,
        ...fusedLines,
        ...fusedParts.filter((b) => !b.line).flatMap((b) => b.ids),
      ]),
    ];
    // An auxiliary written onto the verb's ending: the construction they
    // make first (`-어 주다` "do it for someone" of `알려|줘`).
    const built =
      head >= 0 && i > head
        ? builtOnto(c, w[i - 1]!, [
            { text: morpheme.surface, bases: morpheme.bases },
          ])
        : [];
    // An ending fused onto its stem, by its line where it has one, not the
    // dictionary's entry of the same ending (`-었-` of `했`).
    const lineLemmas = new Set(
      stemFused && c.settings.spacedWords
        ? morpheme.bases.filter(
            (base) => grammarIds(c.db, base, lineFits).length > 0,
          )
        : [],
    );
    const rankedIds = ranked.map((row) => row.id);
    const withLines =
      stemFused && grammar.length > 0
        ? [
            ...new Set([
              ...ranked
                .filter((row) => !lineLemmas.has(row.lemma))
                .map((row) => row.id),
              ...grammar,
              ...rankedIds,
            ]),
          ]
        : rankedIds;
    add(
      i,
      i + 1,
      built.length > 0
        ? [...built, ...withLines]
        : fusedIds.length > 0
          ? fusedIds
          : dictionaryWords(c.settings)
            ? letterIds(
                ranked.map((row) => row.id),
                grammar,
              )
            : // An ending after the head by its line; a prefix keeps its
              // entries as a prefix first (`저|출산` is 저 "low", not 저 "I").
              // A stem fused with its ending keeps its word too (`한` of
              // `경험|한`: `하다`, then `-ㄴ`), and a joined verb its own.
              head >= 0 && i > head && grammar.length > 0
              ? stemFused
                ? withLines
                : joined.length > 0
                  ? [...new Set([...grammar, ...rankedIds])]
                  : grammar
              : c.settings.spacedWords
                ? withLines
                : rankedIds,
      isHead,
    );
    i++;
  }
  return withFormEndings(c, w, head, withSuffixVerb(c, w, head, parts), shown);
};

/**
 * With spaces, a noun and the verb that makes a verb of it are one part when
 * the dictionary has that verb (`생각해` of `생각해|요`: `생각하다`): the
 * verb by itself (`하다` "do", in thirty senses) says nothing of the word.
 */
const withSuffixVerb = <P extends Part & { from: number; to: number }>(
  c: Click,
  w: Word,
  head: number,
  parts: ReadonlyArray<P>,
): ReadonlyArray<P> => {
  const suffix = w[head + 1];
  const at = parts.findIndex((part) => part.from <= head && head < part.to);
  const [noun, verb] = [parts[at], parts[at + 1]];
  if (
    !c.settings.spacedWords ||
    suffix === undefined ||
    noun === undefined ||
    verb === undefined ||
    verb.from !== head + 1 ||
    !hasPos(suffix.pos, c.settings.stemSuffixes) ||
    !suffix.bases.some((base) =>
      c
        .rows(w[head]!.surface + base)
        .some(
          (row) => row.source === FormSource.Lemma && INFLECTING.has(row.pos),
        ),
    )
  ) {
    return parts;
  }
  const alone = new Set(
    suffix.bases
      .filter((base) => !base.startsWith("-"))
      .flatMap((base) => c.rows(base).map((row) => row.id)),
  );
  return parts.toSpliced(at, 2, {
    ...noun,
    text: noun.text + verb.text,
    ids: [
      ...new Set([...noun.ids, ...verb.ids.filter((id) => !alone.has(id))]),
    ],
    to: verb.to,
  });
};
