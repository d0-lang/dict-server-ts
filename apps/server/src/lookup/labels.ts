import {
  CONSTRUCTION_LABEL,
  CONSTRUCTION_SOURCE_POS,
} from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { parseReadings, readingLabels } from "@dict/core/formGrammar";
import {
  explainFormLabel,
  explainLabel,
  readLabels,
  type LabelExplanation,
} from "@dict/core/labels";
import type { Language } from "@dict/core/language";
import { headwordOf } from "./headword.ts";

/**
 * The explanations `/v1/get-labels` sends for a pair: one for each label
 * string its lookups can show, and no others. Which those are depends on the
 * dictionary (the grammar its entries have, `m/f` included) and the language
 * (German shows gender as the article, so `de_en` has no `m`), so they are
 * read from the file, as `headwordOf` would show them. A label with no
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
  // then shows the gender as a label.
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
          row.article === 1 ? `${articles[0]} -` : "-",
          row.pos,
          row.features,
        ).labels,
    ),
  );
  // Labels the lookup adds to a form (`て form`, `ば form`).
  for (const ending of language.context.analyzer?.formEndings ?? []) {
    shown.add(ending.label);
  }
  for (const rule of language.context.analyzer?.formLabels ?? []) {
    shown.add(rule.label);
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
  return Object.fromEntries(
    [...shown, ...forms].sort().flatMap((label) => {
      const explanation = forms.has(label)
        ? explainFormLabel(explanations, label)
        : explainLabel(explanations, label);
      return explanation === undefined ? [] : [[label, explanation]];
    }),
  );
};

/**
 * The case labels a form's grammar can show (`gen/acc sg`), and those a
 * preposition before it narrows it to (`gen sg`): each set of its cases.
 */
const formLabelsOf = (
  db: DictionaryDb,
  language: Language,
): ReadonlySet<string> => {
  const settings = language.formGrammar;
  if (settings === undefined) return new Set();
  const numbers = new Set(Object.values(settings.numbers));
  const order = Object.values(settings.cases);
  const labels = new Set<string>();
  const rows = db.$client
    .query<{ grammar: string }, []>(
      "SELECT DISTINCT grammar FROM forms WHERE grammar IS NOT NULL",
    )
    .all();
  for (const { grammar } of rows) {
    const readings = parseReadings(grammar, numbers);
    const cases = [
      ...new Set(
        readings.flatMap((r) => (r.case === undefined ? [] : [r.case])),
      ),
    ];
    // Every set of its cases a preposition could leave (at most 2^n).
    for (let mask = 1; mask < 1 << cases.length; mask++) {
      const kept = new Set(cases.filter((_, i) => (mask & (1 << i)) !== 0));
      for (const label of readingLabels(
        readings.filter((r) => r.case === undefined || kept.has(r.case)),
        order,
      )) {
        labels.add(label);
      }
    }
    for (const label of readingLabels(readings, order)) labels.add(label);
  }
  return labels;
};
