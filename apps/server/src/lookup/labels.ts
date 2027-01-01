import {
  CONSTRUCTION_LABEL,
  CONSTRUCTION_SOURCE_POS,
} from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import {
  MERGE_SPLIT_FROM,
  narrowReadings,
  parseReadings,
  readingLabels,
  type Reading,
} from "@dict/core/formGrammar";
import {
  explainFormLabel,
  explainLabel,
  joinedLabels,
  readLabels,
  type LabelExplanation,
} from "@dict/core/labels";
import type { Language } from "@dict/core/language";
import { parseMarks } from "@dict/core/marks";
import { headwordOf } from "./headword.ts";

/**
 * The explanations `/v1/get-labels` sends for a pair: one for each label
 * string its lookups can show, and no others. Which those are depends on the
 * dictionary (the grammar its entries have, `m/f` included) and the language
 * (German shows gender as the article, so `de_en` has no `m`), so they are
 * read from the file, as `headwordOf` would show them. Lemmas aren't read:
 * as `-`, which ends in none of `headword.implied`'s endings, an entry shows
 * the labels its ending would hide too (`2nd decl` of `brālis`), which are
 * explained then though no headword shows them. A label with no
 * explanation is left out; the client shows it as it always did.
 */
export const pairLabels = (
  db: DictionaryDb,
  language: Language,
): Readonly<Record<string, LabelExplanation>> => {
  const explanations = readLabels(language);
  const articles = [
    ...new Set(Object.values(language.headword.articles ?? {})),
  ];
  // Whether the lemma already starts with an article (`die Alten`), which
  // then shows the gender as a label, as a noun does whose article elides
  // (`l'homme`) or is another gender's (`el agua`).
  const mayHideGender =
    language.headword.elision !== undefined ||
    language.headword.articlesBefore.length > 0;
  const startsWithArticle =
    articles.length === 0
      ? "0"
      : articles
          .map(
            (_, i) =>
              `substr(lemma, 1, length(?${i + 1}) + 1) = ?${i + 1} || ' '`,
          )
          .join(" OR ");
  const rows = db.$client
    .query<{ pos: string; features: string; article: number }, Array<string>>(
      `SELECT DISTINCT pos, features, (${startsWithArticle}) AS article
       FROM entries WHERE features IS NOT NULL`,
    )
    .all(...articles);
  const shown = new Set(
    rows.flatMap(
      (row) =>
        headwordOf(
          language,
          mayHideGender || row.article === 1 ? `${articles[0]} -` : "-",
          row.pos,
          row.features,
        ).labels,
    ),
  );
  // Labels the lookup adds to a form (`て form`, `ば form`, `can`).
  for (const ending of language.context.analyzer?.formEndings ?? []) {
    shown.add(ending.label);
  }
  for (const rule of language.context.analyzer?.formLabels ?? []) {
    shown.add(rule.label);
  }
  for (const rule of language.context.analyzer?.derivedLabels ?? []) {
    shown.add(rule.label);
  }
  // To a plain verb whose reflexive's form opens with `se` (`se vende`).
  if (language.context.impersonal !== undefined) {
    shown.add(language.context.impersonal.label);
  }
  // And to a construction card's entry, in a dictionary that has cards.
  if (
    db.$client
      .query<{ one: number }, []>(
        `SELECT 1 AS one FROM entries WHERE source_pos = '${CONSTRUCTION_SOURCE_POS}' LIMIT 1`,
      )
      .get() !== null
  ) {
    shown.add(CONSTRUCTION_LABEL);
  }
  const forms = formLabelsOf(db, language);
  const joined = joinedLabels(language);
  return Object.fromEntries(
    [...shown, ...forms].sort().flatMap((label) => {
      const explanation = forms.has(label)
        ? explainFormLabel(explanations, label, joined)
        : explainLabel(explanations, label);
      return explanation === undefined ? [] : [[label, explanation]];
    }),
  );
};

/**
 * The case labels the file's forms can show (`gen sg`, `dat`, `gen/dat/loc
 * sg`): each row's, those of each way it is said (`руки́`, `ру́ки`), each of
 * its readings' alone, and its readings narrowed to what each preposition
 * takes (`narrowedByPreposition`).
 */
const formLabelsOf = (
  db: DictionaryDb,
  language: Language,
): ReadonlySet<string> => {
  const settings = language.formGrammar;
  if (settings === undefined) return new Set();
  const numbers = new Set(Object.values(settings.numbers));
  const order = Object.values(settings.cases);
  const waysReadings = db.$client
    .query<{ marks: string }, []>(
      "SELECT DISTINCT marks FROM forms WHERE instr(marks, '; ') > 0",
    )
    .all()
    .flatMap(({ marks }) => parseMarks(marks))
    .flatMap(({ readings }) =>
      readings.length === 0 ? [] : [readings.join(", ")],
    );
  const rowReadings = db.$client
    .query<{ grammar: string }, []>(
      `SELECT grammar FROM forms WHERE grammar IS NOT NULL
       UNION SELECT grammar FROM archaic_forms WHERE grammar IS NOT NULL`,
    )
    .all();
  const readingsOf = (some: ReadonlyArray<string>) =>
    [...new Set(some)].map((grammar) => parseReadings(grammar, numbers));
  const waysGrammars = readingsOf(waysReadings);
  const grammars = [
    ...readingsOf(rowReadings.map(({ grammar }) => grammar)),
    ...waysGrammars,
  ];
  // What prepositions take, and with the genitive too where they take the
  // accusative (after a number, `на 5 людей`). All rows of a word together,
  // as in `prepositionCase.ts`: Russian `в` has a line for each case.
  const { genitive, accusative } = settings.cases;
  const prepositions = db.$client
    .query<{ grammar: string }, []>(
      `SELECT DISTINCT group_concat(grammar, ', ') AS grammar
       FROM forms WHERE grammar LIKE '%+%' GROUP BY form`,
    )
    .all()
    .map(({ grammar }) => parseReadings(grammar, numbers));
  const taken = [
    ...new Map(
      prepositions.flatMap((readings) => {
        const set = [
          ...new Set(
            readings.flatMap((r) => (r.takes === undefined ? [] : [r.takes])),
          ),
        ];
        if (set.length === 0) return [];
        const sets = [set];
        if (
          genitive !== undefined &&
          accusative !== undefined &&
          set.includes(accusative)
        ) {
          sets.push([...new Set([...set, genitive])]);
        }
        return sets.map((s) => [s.sort().join(" "), new Set(s)] as const);
      }),
    ).values(),
  ];
  const labelsOf = (readings: ReadonlyArray<Reading>) =>
    readingLabels(readings, order, [...numbers]);
  const splitLabelsOf = (readings: ReadonlyArray<Reading>) =>
    readingLabels(readings, order, [...numbers], MERGE_SPLIT_FROM);
  return new Set([
    ...waysGrammars.flatMap((readings) => [
      ...splitLabelsOf(readings),
      ...taken.flatMap((set) => splitLabelsOf(narrowReadings(readings, set))),
    ]),
    ...grammars.flatMap((readings) => [
      ...labelsOf(readings),
      ...readings.flatMap((r) => labelsOf([r])),
      ...taken.flatMap((set) => labelsOf(narrowReadings(readings, set))),
      // Only the plural ones (`agreement.ts`), then what a preposition takes.
      ...[readings.filter((r) => r.number === settings.numbers["plural"])]
        .filter((some) => some.length > 0)
        .flatMap((some) => [
          ...labelsOf(some),
          ...taken.flatMap((set) => labelsOf(narrowReadings(some, set))),
        ]),
    ]),
  ]);
};
