import { parseFeatures } from "@dict/core/features";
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

const VOWEL = /[аеёиоуыэюяіїє]/giu;
const hasOneVowel = (form: string) => (form.match(VOWEL) ?? []).length === 1;
/** Without the mark on its one vowel (`мо́г`), which needs none. */
const shown = (form: string) => (hasOneVowel(form) ? unmarked(form) : form);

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

/**
 * Whether the forms are spelled as those of a language's words with the
 * lemma's ending (`regular`). Stress doesn't count: `говорю́`, `говори́шь`
 * and `смотрю́`, `смо́тришь` are written alike.
 */
const follows = (
  lemma: string,
  parts: ReadonlyArray<string>,
  regular: PartsRule["regular"],
): boolean => {
  const word = unmarked(lemma);
  const fitting = regular.filter(({ ending }) => word.endsWith(ending));
  const longest = Math.max(0, ...fitting.map(({ ending }) => ending.length));
  return fitting
    .filter(({ ending }) => ending.length === longest)
    .some(({ ending, parts: endings }) => {
      const stem = word.slice(0, word.length - ending.length);
      return parts.every((part, i) => unmarked(part) === stem + endings[i]!);
    });
};

/**
 * The forms learned with the lemma (`import.principalParts`): for a word
 * whose part of speech and grammar fit a rule, the first form of each of its
 * rows (`liek`, `lika` of `likt`, a 1st-conjugation verb; `скребу́`,
 * `скребёшь` of `скрести́`). Empty where they follow from the lemma (`де́лаю`
 * of `де́лать`), undefined when no rule fits or a row has no form.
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
  const parts = partsOf(forms, rule.rows);
  if (parts === undefined) return undefined;
  return follows(lemma, parts, rule.regular) ? [] : parts.map(shown);
};
