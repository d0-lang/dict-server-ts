import type { WiktextractForm } from "../source/wiktextract.ts";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import type { Features } from "@dict/core/features";
import type { DerivedWordRule, LanguageRules } from "./languages.ts";

/** A word a `derivedWords` rule spells from a base: its lemma, its forms (`lookupKey`s, lemma excluded) and the rule. */
export type SpelledWord = {
  readonly rule: DerivedWordRule;
  readonly lemma: string;
  readonly forms: ReadonlyArray<string>;
  /**
   * Its declined forms that lookups find from its lemma (`declinedEndings`):
   * not its forms, but the base gives them up where it has them (a dump
   * page for `dzimušais` links it to `dzimt`).
   */
  readonly declined: ReadonlyArray<string>;
};

/**
 * The `declinedEndings` rule for words a rule spells: of the same features,
 * for a lemma with the same ending.
 */
const declinedRule = (
  rules: LanguageRules,
  rule: DerivedWordRule,
  lemmaEnding: string,
) => {
  const features = Object.entries(rule.features);
  return (rules.declinedEndings ?? []).find(
    (declined) =>
      declined.lemma === lemmaEnding &&
      features.length > 0 &&
      features.length === Object.keys(declined.features).length &&
      features.every(([name, value]) => declined.features[name] === value),
  );
};

/** The base a rule reads: its lemma, part of speech (UD), features, line tags and table rows. */
export type DerivationBase = {
  readonly lemma: string;
  readonly pos: string;
  readonly features: Features;
  readonly tags?: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<WiktextractForm>;
};

/** The first table row with all of `tags` whose form ends in `ending`, cleaned. */
const rowOf = (
  rows: ReadonlyArray<WiktextractForm>,
  tags: ReadonlyArray<string>,
  ending: string,
  {
    unless = [],
    last = false,
  }: { unless?: ReadonlyArray<string>; last?: boolean } = {},
): string | undefined => {
  const fitting = rows
    .filter((row) => tags.every((tag) => (row.tags ?? []).includes(tag)))
    .map((row) => cleanWord(row.form))
    .filter(
      (word) =>
        word.endsWith(ending) &&
        !/\s/u.test(word) &&
        !unless.some((end) => word.endsWith(end)),
    );
  return last ? fitting.at(-1) : fitting[0];
};

/** `stem` with the first of `shifts` whose end fits it applied (`rok` -> `roc`). */
const shifted = (
  stem: string,
  shifts: ReadonlyArray<readonly [string, string]>,
): string => {
  const shift = shifts.find(([end]) => stem.endsWith(end));
  return shift === undefined
    ? stem
    : stem.slice(0, stem.length - shift[0].length) + shift[1];
};

/** The word `rule` spells from `base`, or undefined when the rule doesn't fit it. */
const spell = (
  rules: LanguageRules,
  rule: DerivedWordRule,
  base: DerivationBase,
): SpelledWord | undefined => {
  if (rule.of !== base.pos || /\s/u.test(base.lemma)) return undefined;
  if (
    rule.gender !== undefined &&
    !(base.features.Gender ?? []).includes(rule.gender)
  ) {
    return undefined;
  }
  if (rule.unlessTags.some((tag) => base.tags?.includes(tag))) return undefined;
  const source =
    rule.row === undefined
      ? base.lemma.endsWith(rule.ending) &&
        !rule.unlessEnding.some((end) => base.lemma.endsWith(end))
        ? base.lemma
        : undefined
      : rowOf(base.rows, rule.row, rule.ending, {
          unless: rule.unlessEnding,
          last: rule.lastRow,
        });
  if (source === undefined) return undefined;
  const stemSource =
    rule.stemRow === undefined
      ? source.slice(0, source.length - rule.ending.length)
      : rowOf(base.rows, rule.stemRow.tags, rule.stemRow.ending)?.slice(
          0,
          -rule.stemRow.ending.length || undefined,
        );
  if (stemSource === undefined || stemSource.length < 2) return undefined;
  const stem = shifted(stemSource, rule.shifts);
  const lemma =
    rule.lemma === undefined
      ? rule.row === undefined
        ? undefined
        : source
      : rule.prefix + shifted(stem, rule.lemmaShifts) + rule.lemma;
  if (lemma === undefined || lemma === base.lemma) return undefined;
  const key = lookupKey(lemma);
  const forms = [
    ...new Set(
      rule.endings.map((ending) => lookupKey(rule.prefix + stem + ending)),
    ),
  ].filter((form) => form !== key);
  const declined = declinedRule(rules, rule, rule.lemma ?? rule.ending);
  return {
    rule,
    lemma,
    forms,
    declined:
      declined === undefined
        ? []
        : [
            ...new Set(
              declined.endings
                .filter((ending) => !rule.keepDeclined.includes(ending))
                .map((ending) => lookupKey(rule.prefix + stem + ending)),
            ),
          ].filter((form) => form !== key && !forms.includes(form)),
  };
};

/**
 * The words `derivedWords` spells from a base (`runāt` -> `runāšana`,
 * `runājošs`; `zupa` -> `zupiņa`): of each kind, the first rule that fits.
 */
export const derivedWords = (
  rules: LanguageRules,
  base: DerivationBase,
): ReadonlyArray<SpelledWord> => {
  const done = new Set<string>();
  const words: Array<SpelledWord> = [];
  for (const rule of rules.derivedWords ?? []) {
    if (done.has(rule.kind)) continue;
    const word = spell(rules, rule, base);
    if (word === undefined) continue;
    done.add(rule.kind);
    words.push(word);
  }
  return words;
};

/**
 * Forms of a word whose page has no table, from the first `declensions` rule
 * whose ending fits its lemma (`arhitektūra` -> `arhitektūras`, `arhitektūrā`).
 */
export const declinedForms = (
  rules: LanguageRules,
  lemma: string,
  pos: string,
  features: Features,
): ReadonlyArray<string> => {
  if (/\s/u.test(lemma)) return [];
  const rule = (rules.declensions ?? []).find(
    (r) =>
      r.pos === pos &&
      lemma.endsWith(r.ending) &&
      (r.gender === undefined || (features.Gender ?? []).includes(r.gender)),
  );
  if (rule === undefined) return [];
  const stem = lemma.slice(0, lemma.length - rule.ending.length);
  if (stem.length < 2) return [];
  const key = lookupKey(lemma);
  return [
    ...new Set(rule.endings.map((ending) => lookupKey(stem + ending))),
  ].filter((form) => form !== key);
};

const PERSONS = ["first-person", "second-person", "third-person"];

/**
 * The keys of the base's plain forms: those with a person, the conditional,
 * the infinitive, and the headword line's present and past. A spelled word
 * spelled like one (`izveidotu` "would create", also a case of the participle
 * `izveidots`) shows beside the base, never instead of it.
 */
export const plainForms = (
  rows: ReadonlyArray<WiktextractForm>,
): ReadonlyArray<string> => [
  ...new Set(
    rows
      .filter((row) => {
        const tags = row.tags ?? [];
        if (PERSONS.some((person) => tags.includes(person))) return true;
        if (tags.includes("participle")) return false;
        return (
          tags.includes("conditional") ||
          tags.includes("infinitive") ||
          (row.source === undefined &&
            (tags.includes("present") || tags.includes("past")))
        );
      })
      .map((row) => lookupKey(cleanWord(row.form))),
  ),
];
