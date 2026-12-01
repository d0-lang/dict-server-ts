import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { hasKanji, hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import {
  loadEntries,
  type LookupEntry,
  type LookupResult,
  type Segment,
} from "../../common/entries.ts";
import { type FormRow, grammarIds } from "../../common/forms.ts";
import type { Morpheme } from "../../common/analyzer.ts";
import type { Click } from "./click.ts";
import {
  dictionaryWords,
  hasPos,
  headOf,
  startOf,
  type Word,
} from "./words.ts";

/** A word's entries as a whole, and its pieces as `segments`, each with its own entries. */

/** `entries.source_pos` of entries that name a letter or a syllable, not a word. */
const LETTERS = new Set(["character", "letter-name", "syllable"]);

/** UD's open classes, and the function words a content word is not (`し` the verb, not the particle). */
const CONTENT_UPOS = new Set(["NOUN", "PROPN", "VERB", "ADJ", "ADV"]);
const FUNCTION_UPOS = new Set([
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

/**
 * Where an entry of `pos` ranks among a word's entries by the analyzer's
 * reading (`ranksByPos`): by its place among the UD tags the language maps
 * the reading to (a counter's `X` before `NOUN`: `년` "year" before `년`
 * "bitch"), after them when it is none; 0 for all without `ranksByPos`.
 */
export const posRank = (
  c: Click,
  upos: ReadonlySet<string>,
  pos: string,
): number => {
  if (!c.settings.ranksByPos) return 0;
  const at = [...upos].indexOf(pos);
  return at < 0 ? upos.size : at;
};

/** Parts of speech that take endings, so a word with endings keeps only these entries. */
export const INFLECTING = new Set(["VERB", "ADJ", "AUX"]);

/**
 * A written piece of the answer with its entries' ids. `main`: its entries
 * rank first, because it holds the click or carries the word's meaning.
 */
export type Part = {
  readonly text: string;
  readonly ids: ReadonlyArray<number>;
  readonly main?: boolean;
  /** A label for these of `ids`: the piece a form ending closes (`並ぶ` in `並んで`, `て form`). */
  readonly form?: {
    readonly label: string;
    readonly ids: ReadonlyArray<number>;
  };
};

/**
 * A form the analyzer reads inside `last`, the last morpheme of `text`
 * (`formLabels`: `できゃ`, ていく [ば form]): its label on those of `ids`
 * that inflect, not a line spelled as written (`なきゃ`).
 */
export const formRead = (
  c: Click,
  last: Morpheme | undefined,
  text: string,
  ids: ReadonlyArray<number>,
): Part["form"] => {
  const label = last?.labels?.[0];
  if (label === undefined) return undefined;
  const spelled = grammarIds(c.db, lookupKey(text));
  const formed = ids.filter(
    (id) => INFLECTING.has(c.infoOf(id).pos) && !spelled.includes(id),
  );
  return formed.length > 0 ? { label, ids: formed } : undefined;
};

/** `entry` with `part`'s form label, when it is one of the ids the label is for. */
export const withForm = (
  part: Part,
  id: number,
  entry: LookupEntry,
): LookupEntry =>
  part.form?.ids.includes(id) === true
    ? { ...entry, labels: [...(entry.labels ?? []), part.form.label] }
    : entry;

/**
 * A result of entries for the whole run, then each part's: the main parts'
 * first, then the others' as written. `match` names the run the parts spell,
 * when it is more than the clicked word: on the whole run's entries, as the
 * protocol asks of the first entry. With none of those, on the entries of the
 * part shown first, all of them: entries with one headword are merged only
 * when their `match` is the same (`presentResult`). One part is the whole
 * run, and no segments (`食べて`, its form ending joined).
 */
export const splitResult = (
  db: DictionaryDb,
  whole: ReadonlyArray<LookupEntry>,
  parts: ReadonlyArray<Part>,
  match: Pick<LookupEntry, "match">,
): LookupResult => {
  const ranked = [
    ...parts.filter((part) => part.main === true),
    ...parts.filter((part) => part.main !== true),
  ];
  const from = new Map<Part, number>();
  let next = whole.length;
  for (const part of ranked) {
    from.set(part, next);
    next += part.ids.length;
  }
  const first =
    whole.length === 0 ? ranked.find((part) => part.ids.length > 0) : undefined;
  return {
    entries: [
      ...whole.map((entry) => ({ ...entry, ...match })),
      ...ranked.flatMap((part) =>
        loadEntries(db, part.ids).map((loaded, k) => {
          const entry = withForm(part, part.ids[k]!, loaded);
          return part === first ? { ...entry, ...match } : entry;
        }),
      ),
    ],
    ...(parts.length > 1
      ? {
          segments: parts.map((part): Segment =>
            part.ids.length > 0
              ? {
                  text: part.text,
                  entries: part.ids.map((_, k) => from.get(part)! + k),
                }
              : { text: part.text },
          ),
        }
      : {}),
  };
};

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
  const candidates =
    w.length === 1 && head.respelled === true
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
    const rows = c.rows(form);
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
      LEXICALIZED.has(row.pos) &&
      lookupKey(row.lemma) === lookupKey(written);
    // In a language with spaces, rows of the word as written that fit
    // neither the analyzer's reading of it nor the word itself are another
    // word spelled alike: `하지` "summer solstice" for `하` + `-지`, `잇다`'s
    // table for the copula `이에요`. Its base forms find it. Where some do
    // fit, the others go (`이다` "to carry on the head" for the copula
    // `이` + `-다`).
    const fitting = found.filter((row) => headPos.has(row.pos) || own(row));
    const spelledAlike =
      c.settings.spacedWords &&
      inflected &&
      form === written &&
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
    const read = spelledAlike ? fitting : found;
    // An adjective's form (`普通に`) is of an adjective entry: not a verb's
    // that the spelling also reaches (`風` is `振りする`'s too, for `風に`
    // "this way"); with none, the word's entries stay.
    const inflecting = read.filter(
      (row) =>
        (formWord ? row.pos === "ADJ" : INFLECTING.has(row.pos)) || own(row),
    );
    const kept = inflected && inflecting.length > 0 ? inflecting : read;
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
    const misread = (row: FormRow) => {
      if (own(row)) return 0;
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
    const ranked = [...kept].sort(
      (a, b) =>
        misread(a) - misread(b) ||
        Number(own(b)) - Number(own(a)) ||
        fits(a) - fits(b) ||
        priority(a) - priority(b),
    );
    return [...new Set(ranked.map((row) => row.id))];
  }
  return [];
};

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
 * Endings after the head that the grammar file lists together, as one part:
 * the longest run from `from` whose spelling has a line (`なかっ|た` is
 * `なかった`, "past of ない"), or whose last morpheme in its base form does
 * (`て|おい` is `ておく`, `て|い` is `ている`). Not by a base form that the
 * ending only adds to, since it then says more than its base: `たら` is `た`
 * and "if", so `なかっ|たら` is not `なかった`. Undefined when no run of two
 * or more has one.
 */
const endingGroup = (
  c: Click,
  w: Word,
  from: number,
):
  { readonly end: number; readonly ids: ReadonlyArray<number> } | undefined => {
  for (let end = w.length; end >= from + 2; end--) {
    const run = w.slice(from, end);
    const rest = run
      .slice(1, -1)
      .map((m) => m.surface)
      .join("");
    // The first ending also by its base form: `で|い` is `ている`.
    const befores = [
      ...new Set([run[0]!.surface, ...run[0]!.bases].map((f) => f + rest)),
    ];
    const last = run.at(-1)!;
    const bases = last.bases.filter(
      (base) => last.surface === base || !last.surface.startsWith(base),
    );
    for (const before of befores) {
      for (const form of [last.surface, ...bases].map((f) => before + f)) {
        const ids = grammarIds(c.db, lookupKey(form));
        if (ids.length > 0) return { end, ids };
      }
    }
  }
  return undefined;
};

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
        : grammarIds(c.db, lookupKey(morpheme.surface), lineFits);
    const grammar =
      bySpelling.length > 0
        ? bySpelling
        : morpheme.bases.flatMap((base) => grammarIds(c.db, base, lineFits));
    const isHead = i === head;
    // Not a stem the dictionary spells otherwise (`보` of `보다` is no
    // word: `보` "step").
    const forms =
      isHead && morpheme.respelled !== true
        ? [morpheme.surface, ...morpheme.bases]
        : morpheme.bases;
    const bases = new Set([morpheme.surface, ...morpheme.bases].map(lookupKey));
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
    const own = asSuffix(c, morpheme, i > head && head >= 0, fitting);
    // A prefix is shown by its entries as a prefix first (`御` "used to
    // respectfully refer to…" for `お`), then as another word, and as a
    // syllable or character last.
    const rank = (row: FormRow) =>
      row.sourcePos === "prefix" ? 0 : LETTERS.has(row.sourcePos) ? 2 : 1;
    // Entries of the analyzer's part of speech first (`ranksByPos`: the
    // particle `-는`, before the ending).
    const fits = (row: FormRow) => posRank(c, upos, row.pos);
    const ranked = [...own].sort(
      (a, b) =>
        (head >= 0 && i < head ? rank(a) - rank(b) : 0) || fits(a) - fits(b),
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
    const fusedIds = [
      ...fusedParts.filter((b) => b.line),
      ...fusedParts.filter((b) => !b.line),
    ].flatMap((b) => b.ids);
    add(
      i,
      i + 1,
      fusedIds.length > 0
        ? fusedIds
        : dictionaryWords(c.settings)
          ? letterIds(
              ranked.map((row) => row.id),
              grammar,
            )
          : // An ending after the head by its line; a prefix keeps its
            // entries as a prefix first (`저|출산` is 저 "low", not 저 "I").
            head >= 0 && i > head && grammar.length > 0
            ? grammar
            : ranked.map((row) => row.id),
      isHead,
    );
    i++;
  }
  return withFormEndings(c, w, head, parts, shown);
};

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

const NONE: ReadonlyMap<
  number,
  { readonly end: number; readonly ids: ReadonlyArray<number> }
> = new Map();

/**
 * Runs of two or more morphemes from `from` on that the dictionary has as
 * a word (`製|品` is `製品`, a spelling of `制品`), by where each starts.
 * Found from the word's end, the longest first, since a compound ends in
 * its head: `日本|国内`, not `日本国|内`; `帽子屋|さん`.
 */
const knownRuns = (
  c: Click,
  w: Word,
  from: number,
): ReadonlyMap<
  number,
  { readonly end: number; readonly ids: ReadonlyArray<number> }
> => {
  const runs = new Map<
    number,
    { readonly end: number; readonly ids: ReadonlyArray<number> }
  >();
  let end = w.length;
  while (end - from >= 2) {
    let found = false;
    for (let start = from; start <= end - 2; start++) {
      const text = w
        .slice(start, end)
        .map((m) => m.surface)
        .join("");
      const ids = c.rows(text).map((row) => row.id);
      if (ids.length > 0) {
        runs.set(start, { end, ids: [...new Set(ids)] });
        end = start;
        found = true;
        break;
      }
    }
    if (!found) end--;
  }
  return runs;
};

/** The form ending `m` is (`formEndings`: the て of `食べて`, the に of `確かに`). */
const formEndingOf = (c: Click, m: Morpheme) =>
  c.settings.formEndings.find(
    (ending) =>
      hasPos(m.pos, ending.pos) &&
      (ending.surface === undefined || ending.surface.includes(m.surface)),
  );

/**
 * The parts with each form ending moved onto the part before it, which it
 * closes (`並ん|で` is `並んで`): that part's entries get the ending's label,
 * and the ending's own line follows them. The parts after it, up to the next
 * form ending, are one part (`い|ます` is `います`), holding each one's
 * entries (`ている`, `ます`).
 */
const withFormEndings = (
  c: Click,
  w: Word,
  head: number,
  parts: ReadonlyArray<Part & { readonly from: number; readonly to: number }>,
  shown: ReadonlySet<number>,
): ReadonlyArray<Part> => {
  const endingOf = (m: Morpheme) => formEndingOf(c, m);
  const out: Array<Part> = [];
  /** Whether the last part takes in the parts after it: what follows a form ending. */
  let open = false;
  let opensNext = false;
  for (const part of parts) {
    const first = w[part.from]!;
    const ending = part.from > head ? endingOf(first) : undefined;
    const before = out.at(-1);
    if (ending !== undefined && before !== undefined) {
      // The ending's own line: an ending's line spelled as it is written
      // (`に` "makes an adverb", not its base form `だ` "is"), else its base
      // form's (`で` is `て`).
      const spelled = grammarIds(c.db, first.surface).filter(
        (id) => c.infoOf(id).pos === "X",
      );
      const own = (
        spelled.length > 0
          ? spelled
          : first.bases.flatMap((base) => grammarIds(c.db, base))
      ).filter((id) => !shown.has(id) && !before.ids.includes(id));
      out[out.length - 1] = {
        ...before,
        text: before.text + first.surface,
        ids: [...new Set([...before.ids, ...own])],
        // Only what inflects has the form (not `見` the noun in `見て`).
        form: {
          label: ending.label,
          ids: before.ids.filter((id) => INFLECTING.has(c.infoOf(id).pos)),
        },
      };
      open = false;
      opensNext = part.to - part.from === 1;
      if (!opensNext) {
        out.push({
          text: part.text.slice(first.surface.length),
          ids: part.ids,
          // A form read inside it stays (`で|くりゃ`: てくる [ば form]).
          ...(part.form !== undefined ? { form: part.form } : {}),
        });
        open = true;
      }
      continue;
    }
    if (open) {
      const last = out.at(-1)!;
      out[out.length - 1] = {
        ...last,
        text: last.text + part.text,
        ids: [...new Set([...last.ids, ...part.ids])],
      };
      continue;
    }
    out.push({
      text: part.text,
      ids: part.ids,
      ...(part.main === true ? { main: true } : {}),
      ...(part.form !== undefined ? { form: part.form } : {}),
    });
    if (opensNext) {
      open = true;
      opensNext = false;
    }
  }
  return out;
};

/**
 * A word of a run over several words as parts: an inflected word the
 * dictionary has no headword for as written by its morphemes, with the
 * word's own entries in its head's part (`接続` with `接続する`, in
 * `接続|して|しまった`; `早かっ|た` in `早かった|な`, only a form of `早い`),
 * as a click inside it shows it; any other word as one part (`だった`,
 * `いけない`, `2900年`). The head's part is `main` when `main` is set. `shown` entries
 * are left out.
 */
export const wordParts = (
  c: Click,
  w: Word,
  shown: ReadonlySet<number>,
  main: boolean,
): ReadonlyArray<Part> => {
  const whole = wholeIds(c, w, c.textOf(w)).filter((id) => !shown.has(id));
  // A verb or adjective in it (`し` of `接続|し|て`, the head a noun).
  const inflected = w.some((m) =>
    [...c.uposOf(m)].some((tag) => INFLECTING.has(tag)),
  );
  // In a language with spaces the endings carry the meaning a word of a
  // longer click needs (`처음|이니까`: `-니까` "because"; `돌리|면` "if"),
  // so a word with an ending after its head is split however the
  // dictionary lists it, as a word clicked alone is. Not one made with a
  // suffix or counter (`학|계`, `18|개월`).
  const headAt = w.indexOf(headOf(w, c.settings));
  const ending = w.some(
    (m, i) =>
      i > headAt &&
      !hasPos(m.pos, c.settings.suffixes) &&
      m.bases.some((base) => base.startsWith("-")),
  );
  // An ending fused of several is each of them, even alone, by its parts
  // rather than as written (`라는`: the copula with no letters + `-라는`
  // "called").
  if (
    c.settings.spacedWords &&
    w.length === 1 &&
    w[0]!.pos.includes("+") &&
    w[0]!.bases.every((base) => base.startsWith("-"))
  ) {
    const [part] = morphemeParts(c, w, shown);
    return [{ text: part!.text, ids: part!.ids, ...(main ? { main } : {}) }];
  }
  const split = c.settings.spacedWords
    ? ending
    : inflected &&
      !c.rows(c.textOf(w)).some((row) => row.source === FormSource.Lemma);
  if (w.length === 1 || !split) {
    return [{ text: c.textOf(w), ids: whole, ...(main ? { main } : {}) }];
  }
  const parts = morphemeParts(c, w, new Set([...shown, ...whole]));
  const head = parts.find((part) => part.main === true) ?? parts[0]!;
  return parts.map((withMain) => {
    const { main: _, ...part } = withMain;
    return withMain === head
      ? {
          ...part,
          ids: [...whole, ...part.ids],
          ...(part.form !== undefined
            ? {
                form: {
                  ...part.form,
                  ids: [
                    ...whole.filter((id) => INFLECTING.has(c.infoOf(id).pos)),
                    ...part.form.ids,
                  ],
                },
              }
            : {}),
          ...(main ? { main } : {}),
        }
      : part;
  });
};
