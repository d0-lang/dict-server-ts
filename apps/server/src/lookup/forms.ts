import { caseClass, lookupKey, withoutStress } from "@dict/core/lookupKey";
import { type FormMarks, parseMarks, withMarks } from "@dict/core/marks";
import { CaseClass, MAX_FORM_GLOSS } from "@dict/core/schema";
import {
  type EntryForm,
  firstRecording,
  type LookupEntry,
  type LookupResult,
  type MatchedForm,
} from "./common/entries.ts";

/**
 * The second line of an entry: the form of its headword that was looked up
 * (the protocol's `forms`), how it is said, what it is in the grammar, and
 * for a form the grammar file lists, what it is in English.
 */

/**
 * The ways of saying a form that fit what the sentence says it is
 * (`formGrammar`: `gen sg`), or all when none does. One the dictionary says
 * nothing of may be any.
 */
export const fittingWays = (
  ways: ReadonlyArray<FormMarks>,
  formGrammar: string | undefined,
): ReadonlyArray<FormMarks> => {
  const readings = new Set(formGrammar?.split(", "));
  const fits = (way: FormMarks) => way.readings.some((r) => readings.has(r));
  return ways.some(fits)
    ? ways.filter((way) => way.readings.length === 0 || fits(way))
    : ways;
};

/**
 * `word` with the capitals of its headword: `Ging` at a sentence's start
 * is `ging`, `mütter` `Mütter`. A phrase stays as it is: its words have
 * capitals of their own (`trat in Kraft`).
 */
const capitalisedAs = (word: string, lemma: string): string => {
  if (/\s/u.test(word)) return word;
  const lower = word.toLowerCase();
  switch (caseClass(lemma)) {
    case CaseClass.Lower:
      return lower;
    case CaseClass.Capitalised:
      return caseClass(word) === CaseClass.Capitalised
        ? word
        : lower.charAt(0).toUpperCase() + lower.slice(1);
    default:
      return word;
  }
};

/** A form of an entry, before its labels are written out. */
export type SaidForm = {
  readonly text: string;
  /** Whether that is the word as looked up, with no mark it leaves out. */
  readonly plain: boolean;
  /** What it is then (`forms.grammar`), undefined where that is not known. */
  readonly grammar: string | undefined;
  readonly pron: EntryForm["pron"];
  readonly gloss: string | undefined;
};

/** What a grammar-file line of the form gives the entry that takes its place (`foldFormLines`). */
type FormLine = Pick<LookupEntry, "lemma" | "pron"> & {
  readonly gloss: string;
};

/**
 * The forms `entry` was found by: one for each way of saying it that fits the
 * sentence, or only the one the text writes or `marked`, where the lookup knows
 * which it is. None for an entry found by its headword.
 */
const saidForms = (
  entry: LookupEntry,
  line: FormLine | undefined,
  marked: string | undefined,
): ReadonlyArray<SaidForm> => {
  const form: MatchedForm | undefined =
    entry.form ??
    (line === undefined ? undefined : { word: line.lemma, sounds: [] });
  if (form === undefined || lookupKey(form.word) === lookupKey(entry.lemma)) {
    return [];
  }
  const written = capitalisedAs(form.word, entry.lemma);
  // A stress the text writes is its own word's (`стои́т` of `стоя́ть`), not
  // that of every entry spelled so (`сто́ить`: `сто́ит`).
  const word = withoutStress(written);
  const ways: ReadonlyArray<{
    readonly marks: string | undefined;
    readonly readings: ReadonlyArray<string>;
  }> =
    form.marks === undefined
      ? [{ marks: undefined, readings: [] }]
      : fittingWays(parseMarks(form.marks), entry.formGrammar);
  const known = entry.formGrammar?.split(", ") ?? [];
  const listed = new Set(ways.flatMap(({ readings }) => readings));
  // A line writes the vowels a text leaves out (`لَيْسَتْ`).
  const lineWord =
    line !== undefined && lookupKey(line.lemma) === lookupKey(word)
      ? line.lemma
      : undefined;
  const texts = ways.map(
    ({ marks }) =>
      (marks === undefined ? lineWord : withMarks(word, marks)) ?? word,
  );
  // A line is about the form stressed as it writes it: `права́` "rights", not
  // `пра́ва`.
  const ofLine = texts.includes(lineWord ?? "")
    ? (text: string) => text === lineWord
    : () => true;
  const said = ways.map((way, i) => {
    const text = texts[i]!;
    const own = ofLine(text) ? line : undefined;
    // What no way has may be any of them.
    const grammar =
      way.readings.length === 0
        ? known
        : known.filter((r) => way.readings.includes(r) || !listed.has(r));
    const sound =
      form.sounds.find(({ marks }) => marks === (way.marks ?? "")) ??
      (ways.length === 1
        ? form.sounds.find(({ marks }) => marks === "")
        : undefined);
    const ipa = sound?.ipa ?? own?.pron?.ipa ?? [];
    const audio = firstRecording(sound?.audio ?? own?.pron?.audio ?? []);
    return {
      text,
      plain: text === word || text === written,
      grammar: grammar.length === 0 ? undefined : grammar.join(", "),
      pron:
        ipa.length + audio.length === 0
          ? undefined
          : {
              ...(ipa.length > 0 ? { ipa } : {}),
              ...(audio.length > 0 ? { audio } : {}),
            },
      gloss: own?.gloss,
    };
  });
  const meant = (written === word ? marked : written)?.toLowerCase();
  const only = said.filter(({ text }) => text.toLowerCase() === meant);
  return only.length > 0 ? only : said;
};

const sameWord = (lemma: string, see: string): boolean =>
  withoutStress(lemma) === withoutStress(see);

const sameKind = (a: LookupEntry, b: LookupEntry): boolean =>
  a.pos === b.pos || (a.pos === "AUX" && b.pos === "VERB");

/** A result whose entries know the forms they were found by. */
export type FoldedResult = {
  /** The entries to show, as indexes into the result's, in order. */
  readonly order: ReadonlyArray<number>;
  /** The entry that shows each line of the grammar file that isn't shown itself. */
  readonly shownBy: ReadonlyMap<number, number>;
  /** Each entry's forms. */
  readonly formsOf: (index: number) => ReadonlyArray<SaidForm>;
};

/**
 * A line of the grammar file that only says what a form is (`ging`: "went",
 * past of `gehen`) is no word of its own: where the result has an entry for
 * each word it names, those take its place, the form's line showing what it
 * said. A line whose word is not there stays an entry, and so does one whose
 * word is two headwords (`headOf`: `pochodzi` "comes from" beside `pochodzić`
 * "to come from" and `pochodzić` "to walk a bit"), as it doesn't say of which.
 */
export const foldFormLines = (
  result: LookupResult,
  headOf: (index: number) => string,
): FoldedResult => {
  const { entries } = result;
  const segmentOf = new Map<number, number>();
  result.segments?.forEach((segment, s) =>
    segment.entries?.forEach((i) => segmentOf.set(i, s)),
  );
  const shownBy = new Map<number, number>();
  const lines = new Map<number, FormLine>();
  const insteadOf = new Map<number, ReadonlyArray<number>>();
  entries.forEach((line, at) => {
    if (line.senses.some(({ formGloss }) => formGloss === undefined)) return;
    const words = line.senses.map((sense) => ({
      gloss: sense.formGloss!,
      found: entries.flatMap((entry, i) =>
        i !== at &&
        segmentOf.get(i) === segmentOf.get(at) &&
        JSON.stringify(entry.match) === JSON.stringify(line.match) &&
        entry.senses.every(({ formGloss }) => formGloss === undefined) &&
        sameKind(line, entry) &&
        sameWord(entry.lemma, sense.see![0]!)
          ? [i]
          : [],
      ),
    }));
    if (
      words.length === 0 ||
      words.some(({ found }) => new Set(found.map(headOf)).size !== 1)
    ) {
      return;
    }
    // `стоит` is "costs, is worth" and "should, it's worth it", both of `сто́ить`.
    const glosses = new Map<number, string>();
    for (const { gloss, found } of words) {
      for (const i of found) {
        const before = glosses.get(i);
        glosses.set(i, before === undefined ? gloss : `${before}; ${gloss}`);
      }
    }
    if (
      [...glosses.values()].some((gloss) => [...gloss].length > MAX_FORM_GLOSS)
    ) {
      return;
    }
    const { lemma, pron } = line;
    for (const [i, gloss] of glosses) {
      if (!lines.has(i)) lines.set(i, { lemma, pron, gloss });
    }
    const instead = [...new Set(words.flatMap(({ found }) => found))];
    shownBy.set(at, instead[0]!);
    insteadOf.set(at, instead);
  });
  return {
    order: [...new Set(entries.flatMap((_, i) => insteadOf.get(i) ?? [i]))],
    shownBy,
    formsOf: (i) => saidForms(entries[i]!, lines.get(i), result.marked),
  };
};

/**
 * `said` of the entries one headword merges, each form once; `labelsOf` writes
 * a grammar out (`gen sg`).
 */
export const entryForms = (
  said: ReadonlyArray<SaidForm>,
  labelsOf: (grammar: string) => ReadonlyArray<string>,
): ReadonlyArray<EntryForm & Pick<SaidForm, "plain">> => {
  const byText = new Map<
    string,
    {
      plain: boolean;
      grammars: Array<string>;
      pron: EntryForm["pron"];
      gloss?: string;
    }
  >();
  for (const { text, plain, grammar, pron, gloss } of said) {
    const form = byText.get(text) ?? { plain, grammars: [], pron: undefined };
    byText.set(text, form);
    if (grammar !== undefined) form.grammars.push(grammar);
    form.pron ??= pron;
    if (gloss !== undefined) form.gloss ??= gloss;
  }
  return [...byText].map(([text, { plain, grammars, pron, gloss }]) => {
    const labels = grammars.length === 0 ? [] : labelsOf(grammars.join(", "));
    return {
      text,
      plain,
      ...(labels.length > 0 ? { labels } : {}),
      ...(pron === undefined ? {} : { pron }),
      ...(gloss === undefined ? {} : { gloss }),
    };
  });
};

/**
 * The forms worth a line under `lemma`: not the headword itself (`еще` is
 * `ещё`), nor a word of which nothing is known but what the reader clicked.
 */
export const shownForms = (
  lemma: string,
  forms: ReadonlyArray<EntryForm & Pick<SaidForm, "plain">>,
): ReadonlyArray<EntryForm> =>
  forms.flatMap(({ plain, ...form }) =>
    form.text !== lemma && (!plain || Object.keys(form).length > 1)
      ? [form]
      : [],
  );
