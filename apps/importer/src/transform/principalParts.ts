import { parseFeatures } from "@dict/core/features";
import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import type { WiktextractForm } from "../source/wiktextract.ts";
import type { LanguageRules } from "./languages.ts";

type PartsRule = NonNullable<LanguageRules["principalParts"]>[number];
type Row = PartsRule["rows"][number];
type Forms = ReadonlyArray<WiktextractForm>;

/**
 * A word of two letters or more: tables write `-` for a person a verb doesn't
 * have (`snigt` "to snow"), some an ending alone, and `буду писать` is two.
 */
const WORD = /^\p{L}(?=.*\p{L})[\p{L}\p{M}'’]+$/u;

/** A stress mark on a Cyrillic vowel; Polish `ć` has the same accent as part of the letter. */
const STRESS = /(?<=\p{Script=Cyrillic}\p{M}*)\u0301/gu;
const unmarked = (text: string) =>
  text.normalize("NFD").replace(STRESS, "").normalize("NFC");
const isMarked = (text: string) => text.normalize("NFC") !== unmarked(text);

const VOWEL = /[аеёиоуыэюяіїє]/giu;
const hasOneVowel = (form: string) => (form.match(VOWEL) ?? []).length === 1;
/** Without the mark on its one vowel (`мо́г`), which needs none. */
const shown = (form: string) => (hasOneVowel(form) ? unmarked(form) : form);

/**
 * A set of forms is in use when it occurs this often, and this share as often
 * as the commonest: `szamocę` and `szamotam` beside `szamoczę` are neither.
 */
const IN_USE = { count: 100, share: 0.2 };

const formOfRow = (forms: Forms, { tags, endings }: Row) =>
  forms.find(
    (form) =>
      WORD.test(form.form) &&
      tags.every((tag) => form.tags?.includes(tag)) &&
      (endings.length === 0 ||
        endings.some((ending) => form.form.endsWith(ending))),
  )?.form;

const partsOf = (forms: Forms, rows: ReadonlyArray<Row>) => {
  const parts = rows.map((row) => formOfRow(forms, row));
  return parts.every((part) => part !== undefined) ? parts : undefined;
};

/** The tables of a line, each the rows after its `table-tags` one. */
const tablesOf = (forms: Forms): ReadonlyArray<Forms> => {
  const tables: Array<Array<WiktextractForm>> = [];
  for (const form of forms) {
    if (form.tags?.includes("table-tags")) tables.push([]);
    else tables.at(-1)?.push(form);
  }
  return tables;
};

const presentForms = (table: Forms): ReadonlyArray<string> =>
  table
    .filter(
      ({ form, tags = [] }) =>
        WORD.test(form) &&
        (tags.includes("present") || tags.includes("future")) &&
        !tags.includes("participle"),
    )
    .map(({ form }) => lookupKey(form));

/**
 * The sets of forms in use: the word's first, and those of its other tables
 * (`дви́жусь`, `дви́жешься` beside `дви́гаюсь`, `дви́гаешься`), by how often
 * the present forms only that table has occur in text. Sets that differ by
 * stress alone look the same there: the first stands for them.
 */
const setsInUse = (
  first: ReadonlyArray<string>,
  forms: Forms,
  rule: PartsRule,
  wordCount: LanguageRules["wordCount"],
): ReadonlyArray<ReadonlyArray<string>> => {
  if (wordCount === undefined) return [first];
  const keyOf = (parts: ReadonlyArray<string>) =>
    parts.map(lookupKey).join(" ");
  const sets = new Map([
    [keyOf(first), { parts: first, forms: new Set<string>() }],
  ]);
  for (const table of tablesOf(forms)) {
    const parts = partsOf(table, rule.rows);
    if (parts === undefined) continue;
    const key = keyOf(parts);
    const set = sets.get(key) ?? { parts, forms: new Set<string>() };
    for (const form of presentForms(table)) set.forms.add(form);
    sets.set(key, set);
  }
  if (sets.size === 1) return [first];
  const all = [...sets.values()].map((set, i, others) => ({
    parts: set.parts,
    count: [...set.forms]
      .filter((form) => !others.some((o, j) => j !== i && o.forms.has(form)))
      .reduce((sum, form) => sum + wordCount(form), 0),
  }));
  const most = Math.max(...all.map(({ count }) => count));
  const used = all.filter(
    ({ count }) => count >= IN_USE.count && count >= most * IN_USE.share,
  );
  return used.length === 0 ? [first] : used.map(({ parts }) => parts);
};

/** Whether the forms are those a language's words spelled like the lemma have (`regular`). */
const follows = (
  lemma: string,
  parts: ReadonlyArray<string>,
  regular: PartsRule["regular"],
): boolean => {
  const marked = isMarked(lemma);
  const word = lemma.normalize("NFC");
  const isSame = (part: string, expected: string) =>
    marked && !hasOneVowel(part)
      ? part.normalize("NFC") === expected
      : unmarked(part) === unmarked(expected);
  const fitting = regular.filter(({ ending }) =>
    word.endsWith(ending.normalize("NFC")),
  );
  const longest = Math.max(
    0,
    ...fitting.map(({ ending }) => unmarked(ending).length),
  );
  return fitting
    .filter(({ ending }) => unmarked(ending).length === longest)
    .some((rule) => {
      const stem = word.slice(
        0,
        word.length - rule.ending.normalize("NFC").length,
      );
      return parts.every((part, i) =>
        isSame(part, (stem + rule.parts[i]!).normalize("NFC")),
      );
    });
};

/**
 * The forms learned with the lemma (`import.principalParts`): for a word
 * whose part of speech and grammar fit a rule, the first form of each of its
 * rows (`liek`, `lika` of `likt`, a 1st-conjugation verb; `пишу́`, `пи́шешь`
 * of `писа́ть`), with those of its other tables in use (`дви́гаюсь/дви́жусь`).
 * Empty where they follow from the lemma (`де́лаю` of `де́лать`), undefined
 * when no rule fits or a row has no form.
 */
export const principalPartsOf = (
  rules: LanguageRules,
  pos: UdPos,
  lemma: string,
  features: string | undefined,
  forms: Forms,
): ReadonlyArray<string> | undefined => {
  const grammar = parseFeatures(features);
  const rule = (rules.principalParts ?? []).find(
    (rule) =>
      rule.pos === pos &&
      (rule.endings.length === 0 ||
        rule.endings.some((ending) => lemma.endsWith(ending))) &&
      Object.entries(rule.features).every(([name, values]) =>
        values.some(
          (value) =>
            grammar[name as keyof typeof grammar]?.includes(value) === true,
        ),
      ),
  );
  if (rule === undefined || rule.except.includes(unmarked(lemma))) {
    return undefined;
  }
  const first = partsOf(forms, rule.rows);
  if (first === undefined) return undefined;
  const sets = setsInUse(first, forms, rule, rules.wordCount);
  const more =
    rule.irregular === undefined
      ? undefined
      : formOfRow(forms, rule.irregular.row);
  const irregular =
    more !== undefined && !follows(lemma, [more], rule.irregular!.regular)
      ? [shown(more)]
      : [];
  if (
    irregular.length === 0 &&
    sets.length === 1 &&
    follows(lemma, sets[0]!, rule.regular)
  ) {
    return [];
  }
  return [
    ...rule.rows.map((_, i) =>
      [...new Set(sets.map((parts) => shown(parts[i]!)))].join("/"),
    ),
    ...irregular,
  ];
};
