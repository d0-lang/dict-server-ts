import {
  MERGE_SPLIT_FROM,
  parseReadings,
  readingLabels,
} from "@dict/core/formGrammar";
import { romanizeHangul } from "@dict/core/hangul";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { hiragana } from "@dict/core/kana";
import {
  FEATURE_LABELS,
  FEATURES,
  parseFeatures,
  type FeatureName,
  type Features,
} from "@dict/core/features";
import { headwordArticles, withArticle } from "@dict/core/headword";
import type { Language } from "@dict/core/language";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import {
  type Audio,
  firstRecording,
  type LookupEntry,
  type LookupResult,
} from "./common/entries.ts";
import { pageUrl } from "./common/sources.ts";
import {
  entryForms,
  foldFormLines,
  type SaidForm,
  shownForms,
} from "./forms.ts";
import { inScriptOrder, withOtherSpellings } from "./scripts.ts";

/**
 * The headword a reader sees: the lemma as a learner's dictionary prints it
 * (with its article, for a language that has `headword.articles`) and its
 * grammar as `labels`. Entries with the same headword are one entry in the
 * protocol, so they are merged here, however the source split them.
 */

/** What an entry shows as its headword. */
export type Headword = {
  readonly lemma: string;
  readonly labels: ReadonlyArray<string>;
};

const valuesIn = (features: Features, name: FeatureName) =>
  (FEATURES[name] as ReadonlyArray<string>).filter(
    (value) => features[name]?.includes(value) === true,
  );

/**
 * The feature values the word already tells (`headword.implied`): those of
 * each rule whose features the entry has, and one of whose endings its lemma
 * has.
 */
const impliedValues = (
  language: Language,
  lemma: string,
  features: Features,
): ReadonlySet<string> => {
  const hidden = new Set<string>();
  for (const rule of language.headword.implied) {
    const fits =
      Object.entries(rule.features).every(
        ([name, value]) =>
          features[name as FeatureName]?.includes(value) === true,
      ) &&
      (rule.endings.length === 0 ||
        rule.endings.some((ending) => lemma.endsWith(ending)));
    if (fits) for (const value of rule.hides) hidden.add(value);
  }
  return hidden;
};

/**
 * The headword of an entry. Its `principalParts` follow the lemma in
 * brackets (`likt (liek, lika)`), where it has them.
 */
export const headwordOf = (
  language: Language,
  lemma: string,
  pos: string,
  featureText: string | null | undefined,
  principalParts: ReadonlyArray<string> = [],
): Headword => {
  const features = parseFeatures(featureText);
  const { labels, labelSpellings } = language.headword;
  const named = withArticle(language.headword, lemma, pos, features);
  // An article shows the gender, and for plural-only nouns their number; an
  // elided one doesn't (`l'homme`).
  const shown = labels.filter(
    (name) =>
      named?.showsGender !== true || (name !== "Gender" && name !== "Number"),
  );
  const implied = impliedValues(language, lemma, features);
  const word = named?.text ?? lemma;
  return {
    lemma:
      principalParts.length === 0
        ? word
        : `${word} (${principalParts.join(", ")})`,
    labels: shown.flatMap((name) => {
      const values = valuesIn(features, name).filter(
        (value) => !implied.has(value),
      );
      return values.length > 0
        ? [
            values
              .map(
                (value) =>
                  labelSpellings[value] ?? FEATURE_LABELS[value] ?? value,
              )
              .join("/"),
          ]
        : [];
    }),
  };
};

const unique = (values: ReadonlyArray<string>) => [...new Set(values)];

/**
 * The words a line of the grammar file points at, if it only says what a form
 * is (`senses.form_gloss`): `wcześnie` of `wcześniej` "earlier". Lookups of
 * `line` show the word's entry in its place (`foldFormLines`) where they find
 * it: `jego` isn't among the forms of `go`, and stays.
 */
const formLineWords = (
  db: DictionaryDb,
  id: number,
  line: string,
): ReadonlyArray<string> | undefined => {
  const found = new Set(
    db.$client
      .query<{ lemma: string }, [string, number]>(
        `SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ?1 AND e.id <> ?2`,
      )
      .all(lookupKey(line), id)
      .map(({ lemma }) => lookupKey(lemma)),
  );
  const senses = db.$client
    .query<{ see: string | null; gloss: string | null }, [number]>(
      "SELECT see, form_gloss AS gloss FROM senses WHERE entry_id = ?1",
    )
    .all(id);
  const words = senses.flatMap(({ see }) =>
    see === null ? [] : (JSON.parse(see) as ReadonlyArray<string>),
  );
  return words.length > 0 &&
    senses.every(({ gloss }) => gloss !== null) &&
    words.every((word) => found.has(lookupKey(word)))
    ? words
    : undefined;
};

/**
 * The headwords a `see` word stands for: those of its entries, the ones
 * spelled exactly so first (the verb `fahren`, not the noun `Fahren`), then
 * those of `pos`; an auxiliary's word is its verb (`est` → `être`, not
 * `l'être` "being"). A word with two headwords (`der See`, `die See`) gives
 * both, unless only one has `from`, the word of the same part of speech that
 * points at it, in its own table: Polish `stoi` is a form of `stać (stoję,
 * stoisz)`, not of `stać (stanę, staniesz)`; the noun `stanie` "standing",
 * spelled like a form of the second, is of both. A form with a line of its own
 * stands for the word it is a form of (`formLineWords`), unless `asLine`.
 */
const seeHeadwords = (
  db: DictionaryDb,
  language: Language,
  word: string,
  pos: string,
  from: string,
  asLine = false,
): ReadonlyArray<string> => {
  const key = lookupKey(word);
  const rows = db.$client
    .query<
      {
        id: number;
        lemma: string;
        pos: string;
        features: string | null;
        parts: string | null;
      },
      [string, number]
    >(
      `SELECT e.id, e.lemma, e.pos, e.features, e.principal_parts AS parts
       FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND f.source = ?2 ORDER BY e.id`,
    )
    .all(key, FormSource.Lemma)
    .filter((row) => lookupKey(row.lemma) === key);
  const exact = rows.filter((row) => row.lemma === word);
  const spelled = exact.length > 0 ? exact : rows;
  const own = spelled.filter((row) => row.pos === pos);
  const samePos =
    own.length === 0 && pos === "AUX"
      ? spelled.filter((row) => row.pos === "VERB")
      : own;
  const headsOf = (some: typeof rows) =>
    unique(
      some.map(
        (row) =>
          headwordOf(
            language,
            row.lemma,
            row.pos,
            row.features,
            row.parts === null ? [] : JSON.parse(row.parts),
          ).lemma,
      ),
    );
  const named = samePos.length > 0 ? samePos : spelled;
  if (!asLine) {
    const words = named.map(({ id }) => formLineWords(db, id, word));
    if (words.length > 0 && words.every((some) => some !== undefined)) {
      return unique(
        words
          .flat()
          .flatMap((one) => seeHeadwords(db, language, one, pos, word, true)),
      );
    }
  }
  const heads = headsOf(named);
  if (heads.length === 0) return [word];
  if (heads.length === 1 || samePos.length === 0) return heads;
  const having = new Set(
    db.$client
      .query<{ id: number }, [string, number]>(
        "SELECT entry_id AS id FROM forms WHERE form = ?1 AND source = ?2",
      )
      .all(lookupKey(from), FormSource.Inflection)
      .map(({ id }) => id),
  );
  const owners = headsOf(named.filter(({ id }) => having.has(id)));
  return owners.length > 0 ? owners : heads;
};

/**
 * Labels per grammar, per language. A dictionary has few distinct grammars
 * (`labels.ts` reads them all for get-labels), so this stays small.
 */
const labelsOfGrammar = new WeakMap<
  Language,
  Map<string, ReadonlyArray<string>>
>();

/**
 * The labels of what a form is in its entry's grammar (`gen sg`, `acc sg`);
 * `split`: one of the forms the entry has.
 */
export const formLabels = (
  language: Language,
  grammar: string | undefined,
  split = false,
): ReadonlyArray<string> => {
  const settings = language.formGrammar;
  if (settings === undefined || grammar === undefined) return [];
  let known = labelsOfGrammar.get(language);
  if (known === undefined) {
    known = new Map();
    labelsOfGrammar.set(language, known);
  }
  const key = `${split ? "split " : ""}${grammar}`;
  let labels = known.get(key);
  if (labels === undefined) {
    labels = readingLabels(
      parseReadings(grammar, new Set(Object.values(settings.numbers))),
      Object.values(settings.cases),
      Object.values(settings.numbers),
      split ? MERGE_SPLIT_FROM : undefined,
    );
    known.set(key, labels);
  }
  return labels;
};

/** Orders what forms are as their labels are ordered: by number, then by case (`gen sg` before `nom pl`). */
const byGrammar = (
  { formGrammar }: Language,
  a: string | undefined,
  b: string | undefined,
): number => {
  if (formGrammar === undefined || a === undefined || b === undefined) return 0;
  const numbers = Object.values(formGrammar.numbers);
  const cases = Object.values(formGrammar.cases);
  const rank = (grammar: string) =>
    Math.min(
      ...parseReadings(grammar, new Set(numbers)).map(
        (r) =>
          (r.number === undefined ? 0 : numbers.indexOf(r.number)) *
            cases.length +
          (r.case === undefined ? 0 : cases.indexOf(r.case)),
      ),
    );
  return rank(a) - rank(b);
};

/** What the reader clicked: the word and its sentence, if sent. */
export type ClickedText = {
  readonly word: string;
  readonly context?: string;
};

/**
 * `result` as the protocol sends it: each entry with its headword and labels,
 * the form that was looked up (`forms.ts`), `see` words written as their
 * targets' headwords, and entries that share a headword (and segment) merged
 * in the order they first appear.
 */
export const presentResult = (
  db: DictionaryDb,
  language: Language,
  result: LookupResult,
  clicked?: ClickedText,
): LookupResult => {
  const segmentOf = new Map<number, number>();
  result.segments?.forEach((segment, s) =>
    segment.entries?.forEach((i) => segmentOf.set(i, s)),
  );
  const merged: Array<{
    lemma: string;
    pos: LookupEntry["pos"];
    /** The headword's grammar labels (`m anim`). */
    grammar: ReadonlyArray<string>;
    /** What the form is in each merged entry's grammar (`forms.grammar`). */
    formGrammar: Array<string>;
    /** Each merged entry's forms (`saidForms`). */
    forms: Array<SaidForm>;
    /** Labels the lookup added (`て form`). */
    labels: ReadonlyArray<string>;
    match: ReadonlyArray<string> | undefined;
    ipa: Array<string>;
    audio: Array<Audio>;
    reading: string | undefined;
    senses: Array<LookupEntry["senses"][number]>;
    sources: Array<string>;
  }> = [];
  /** The merged entries with each headword, readings aside, in order. */
  const withKey = new Map<string, Array<number>>();
  const newIndex = new Map<number, number>();
  const spelled = result.entries.map((entry, i) => {
    const segment = segmentOf.get(i);
    return language.headword.otherSpellings
      ? withOtherSpellings(db, entry.lemma, [
          ...(entry.match ?? []),
          ...(segment !== undefined ? [result.segments![segment]!.text] : []),
          ...(clicked !== undefined ? [clicked.word] : []),
          ...(clicked?.context !== undefined ? [clicked.context] : []),
        ])
      : { lemma: entry.lemma, otherScript: undefined, used: entry.lemma };
  });
  const heads = result.entries.map((entry, i) =>
    headwordOf(
      language,
      spelled[i]!.lemma,
      entry.pos,
      entry.features,
      entry.principalParts,
    ),
  );
  const folded = foldFormLines(result, (i) =>
    JSON.stringify([heads[i], result.entries[i]!.pos]),
  );
  const order = language.headword.otherSpellings
    ? inScriptOrder(
        db,
        [clicked?.context ?? clicked?.word ?? ""].join(""),
        result.entries.map((entry, i) => ({
          group: JSON.stringify([segmentOf.get(i), entry.match]),
          otherScript: spelled[i]!.otherScript,
          used: spelled[i]!.used,
          lemma: entry.lemma,
        })),
      ).filter((i) => !folded.shownBy.has(i))
    : folded.order;
  for (const i of order) {
    const entry = result.entries[i]!;
    const segment = segmentOf.get(i);
    const head = heads[i]!;
    // A context entry stays apart from an own entry with the same headword,
    // and what a character means from the word it spells (`的` "target" in
    // compounds, and `的` "-ic", both てき). What the form is in each entry's
    // grammar doesn't keep them apart: two etymologies of `друг` show as one
    // entry, labelled with what the form is in either.
    const key = JSON.stringify([
      head.lemma,
      entry.pos,
      head.labels,
      entry.labels ?? [],
      segment,
      entry.match,
      entry.characterMeaning === true,
    ]);
    // A different reading is a different headword (`人前` as ひとまえ "the
    // public" and as にんまえ "portion of food"). An entry without one joins
    // the first with that headword, whatever its reading: it names none of
    // its own, and the first is the likeliest. An entry with one joins the
    // one with the same reading, else the first that has none yet.
    // Katakana and hiragana spell the same reading (`三` as サン and さん).
    const reading = entry.pron?.reading;
    const same = withKey.get(key) ?? [];
    let at =
      reading === undefined
        ? same[0]
        : (same.find(
            (m) =>
              merged[m]!.reading !== undefined &&
              hiragana(merged[m]!.reading!) === hiragana(reading),
          ) ?? same.find((m) => merged[m]!.reading === undefined));
    if (at === undefined) {
      at = merged.length;
      withKey.set(key, [...same, at]);
      merged.push({
        lemma: head.lemma,
        pos: entry.pos,
        grammar: head.labels,
        formGrammar: [],
        forms: [],
        labels: entry.labels ?? [],
        match: entry.match,
        ipa: [],
        audio: [],
        reading: undefined,
        senses: [],
        sources: [],
      });
    }
    newIndex.set(i, at);
    const target = merged[at]!;
    target.ipa = unique([...target.ipa, ...(entry.pron?.ipa ?? [])]);
    for (const audio of entry.pron?.audio ?? []) {
      if (!target.audio.some((other) => other.url === audio.url)) {
        target.audio.push(audio);
      }
    }
    target.sources = unique([
      ...target.sources,
      ...(entry.sources ?? []),
      ...(entry.pages ?? []).map((page) => pageUrl(page, language.name)),
    ]);
    target.reading ??= entry.pron?.reading;
    if (entry.formGrammar !== undefined) {
      target.formGrammar.push(entry.formGrammar);
    }
    target.forms.push(...folded.formsOf(i));
    target.senses.push(
      ...entry.senses.map(({ formGloss: _, ...sense }) =>
        sense.see === undefined
          ? sense
          : {
              ...sense,
              see: unique(
                sense.see.flatMap((word) =>
                  seeHeadwords(db, language, word, entry.pos, entry.lemma),
                ),
              ),
            },
      ),
    );
  }

  const entries: Array<LookupEntry> = merged.map((entry) => {
    // The headword's grammar, labels the lookup added (`construction`), then
    // last what the form is, one label per reading (`m anim nom pl gen sg`).
    // Two forms of it each have their own (`gen sg` and `nom/acc pl`).
    const split = new Set(entry.forms.map(({ text }) => text)).size > 1;
    const forms = entryForms(
      entry.forms.toSorted((a, b) => byGrammar(language, a.grammar, b.grammar)),
      (grammar) => formLabels(language, grammar, split),
    );
    const ofForms = forms.flatMap((form) => form.labels ?? []);
    const labels = unique([
      ...entry.grammar,
      ...entry.labels,
      ...(ofForms.length > 0
        ? ofForms
        : formLabels(language, entry.formGrammar.join(", ") || undefined)),
    ]);
    const shown = shownForms(entry.lemma, forms);
    const reading =
      entry.reading ??
      (language.headword.romanized ? romanized(entry.lemma) : undefined);
    const pron = {
      ...(entry.ipa.length > 0 ? { ipa: entry.ipa } : {}),
      ...(entry.audio.length > 0 ? { audio: firstRecording(entry.audio) } : {}),
      ...(reading !== undefined ? { reading } : {}),
    };
    return {
      lemma: entry.lemma,
      pos: entry.pos,
      ...(labels.length > 0 ? { labels } : {}),
      ...(shown.length > 0 ? { forms: shown } : {}),
      ...(Object.keys(pron).length > 0 ? { pron } : {}),
      senses: entry.senses,
      ...(entry.sources.length > 0 ? { sources: entry.sources } : {}),
      ...(entry.match !== undefined ? { match: entry.match } : {}),
    };
  });
  const segments = result.segments?.map((segment) => {
    const remapped = [
      ...new Set(
        (segment.entries ?? []).map((i) =>
          newIndex.get(folded.shownBy.get(i) ?? i)!,
        ),
      ),
    ];
    // Ranked by the text's script, the segment's entries are in that order.
    const indexes = language.headword.otherSpellings
      ? remapped.sort((a, b) => a - b)
      : remapped;
    return {
      text: segment.text,
      ...(indexes.length > 0 ? { entries: indexes } : {}),
      ...(segment.word !== undefined ? { word: segment.word } : {}),
    };
  });
  return { entries, ...(segments !== undefined ? { segments } : {}) };
};

/**
 * A lookup of a headword as `see` writes it, with its article (`der See`) or
 * its principal parts (`likt (liek, lika)`): the word to look up, and the
 * whole string its entries must show.
 */
export const headwordLookup = (
  language: Language,
  word: string,
): { readonly word: string; readonly headword: string } | undefined =>
  articleLookup(language, word) ?? principalPartsLookup(language, word);

/** A word followed by its principal parts in brackets, for a language that has them. */
const WITH_PARTS = /^([^()]+) \([^()]+\)$/u;

const principalPartsLookup = (
  language: Language,
  word: string,
): { readonly word: string; readonly headword: string } | undefined => {
  if (language.import.principalParts.length === 0) return undefined;
  const clean = cleanWord(word);
  const found = WITH_PARTS.exec(clean);
  return found === null ? undefined : { word: found[1]!, headword: clean };
};

/**
 * A lookup of a headword with its article (`der See`, as `see` writes it):
 * the word after the article, and the whole string its entries must show.
 */
const articleLookup = (
  language: Language,
  word: string,
): { readonly word: string; readonly headword: string } | undefined => {
  const articles = headwordArticles(language.headword);
  if (articles.length === 0) return undefined;
  const clean = cleanWord(word);
  const space = clean.indexOf(" ");
  if (space < 0) return undefined;
  const lead = clean.slice(0, space);
  const rest = clean.slice(space + 1).trim();
  const known = lead.split("/").every((article) => articles.includes(article));
  return known && rest !== "" ? { word: rest, headword: clean } : undefined;
};

/** A Hangul headword's reading in Latin letters (`headword.romanized`); none for one with no Hangul. */
const romanized = (lemma: string): string | undefined => {
  const reading = romanizeHangul(lemma);
  return reading === lemma ? undefined : reading;
};
