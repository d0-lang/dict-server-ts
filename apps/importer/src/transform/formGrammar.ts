import { parseFeatures } from "@dict/core/features";
import { formatReading, type Reading } from "@dict/core/formGrammar";
import { lookupKey } from "@dict/core/lookupKey";
import type { WiktextractForm } from "../source/wiktextract.ts";
import type { LanguageRules } from "./languages.ts";
import { withoutInnerStress } from "./stress.ts";

/** A form of an entry and one thing it is in the grammar (`gen sg`). */
export type FormReading = {
  readonly form: string;
  readonly reading: string;
};

/** The tag of a table's first case, which `onlyUnlikeNominative` compares with. */
const NOMINATIVE = "nominative";

/**
 * The rows of a page's tables the entry keeps (`keep`), not those of a
 * historical stage's table (`historicalTables`).
 */
const tableRows = (
  rules: LanguageRules,
  rawForms: ReadonlyArray<WiktextractForm>,
  keep: (form: WiktextractForm) => boolean,
): ReadonlyArray<WiktextractForm> => {
  let historical = false;
  return rawForms.filter((form) => {
    if ((form.tags ?? []).includes("inflection-template")) {
      historical = (rules.historicalTables ?? []).includes(form.form);
    }
    return form.source !== undefined && !historical && keep(form);
  });
};

/**
 * The case and number of each form a noun's table lists (`formGrammar`):
 * `бра́ту` is `dat sg`. Only table rows the entry keeps (`keep`: the headword
 * line gives a case without its number), only forms the entry keeps
 * (`forms`, and the lemma), not the rows of a historical stage's table
 * (`historicalTables`: Middle Polish `kobietę` is a genitive), and of an
 * accusative given for animate and inanimate nouns, the one the noun's
 * `Animacy` says (`мам` for `ма́ма`, not `ма́мы`); a noun that is both keeps
 * both. A case of `onlyUnlikeNominative` is left out where the form is the
 * nominative of the same number too (Polish `psy` "dogs" is no `voc pl`).
 */
export const tableReadings = (
  rules: LanguageRules,
  lemma: string,
  pos: string,
  rawForms: ReadonlyArray<WiktextractForm>,
  forms: ReadonlySet<string>,
  features: string | undefined,
  keep: (form: WiktextractForm) => boolean,
): ReadonlyArray<FormReading> => {
  const grammar = rules.formGrammar;
  if (grammar === undefined || !grammar.pos.includes(pos)) return [];
  const animacy = parseFeatures(features ?? "")["Animacy"] ?? [];
  const lemmaKey = lookupKey(lemma);
  const rows = tableRows(rules, rawForms, keep);
  const numberOf = (tags: ReadonlyArray<string>) =>
    tags.find((tag) => grammar.numbers[tag] !== undefined);
  const nominatives = new Set(
    rows.flatMap((form) =>
      (form.tags ?? []).includes(NOMINATIVE)
        ? [`${lookupKey(form.form)}\u0000${numberOf(form.tags ?? [])}`]
        : [],
    ),
  );
  const seen = new Set<string>();
  return rows.flatMap((form) => {
    const tags = form.tags ?? [];
    const kase = tags.find((tag) => grammar.cases[tag] !== undefined);
    if (kase === undefined) return [];
    if (
      animacy.length > 0 &&
      ((tags.includes("inanimate") && !animacy.includes("Inan")) ||
        (tags.includes("animate") && !animacy.includes("Anim")))
    ) {
      return [];
    }
    const key = lookupKey(form.form);
    if (key !== lemmaKey && !forms.has(key)) return [];
    const number = numberOf(tags);
    if (
      grammar.onlyUnlikeNominative.includes(kase) &&
      nominatives.has(`${key}\u0000${number}`)
    ) {
      return [];
    }
    const reading: Reading = {
      case: grammar.cases[kase]!,
      ...(number === undefined ? {} : { number: grammar.numbers[number]! }),
      tags: [],
    };
    const text = formatReading(reading);
    if (seen.has(`${key}\u0000${text}`)) return [];
    seen.add(`${key}\u0000${text}`);
    return [{ form: key, reading: text }];
  });
};

/**
 * The labels with no case a part of speech's table forms get
 * (`formGrammar.tagged`): German `Kinder` is `=plural` of `Kind`. A form gets
 * them only where every table row spelling it has one of the tags, so
 * `Lehrer`, singular too, gets none, and neither does `Menschen`, the only
 * genitive singular of `Mensch`. A row that is one of its cell's spellings
 * (rows with the same tags) doesn't count against it: `Freunde`, the old
 * dative singular beside `Freund`, and `Frauen`, the genitive singular of an
 * old second table beside `Frau`, are plurals. Rows with a `skip` tag are
 * left out (Russian participles, tagged `past` too). The lemma gets none,
 * and neither does a form the entry doesn't keep.
 */
export const taggedReadings = (
  rules: LanguageRules,
  lemma: string,
  pos: string,
  rawForms: ReadonlyArray<WiktextractForm>,
  forms: ReadonlySet<string>,
  keep: (form: WiktextractForm) => boolean,
): ReadonlyArray<FormReading> => {
  const sets = (rules.formGrammar?.tagged ?? []).filter((set) =>
    set.pos.includes(pos),
  );
  if (sets.length === 0) return [];
  // A key may name several tags (`imperfect indicative`): a row with all of
  // them gets its label, the key with the most tags winning.
  const keys = sets
    .flatMap((set) => Object.entries(set.tags))
    .map(([key, label]) => ({ tags: key.split(" "), label }))
    .sort((a, b) => b.tags.length - a.tags.length);
  const labelOf = (row: WiktextractForm) =>
    keys.find(({ tags }) => tags.every((tag) => row.tags?.includes(tag)))
      ?.label;
  const skip = new Set(sets.flatMap((set) => set.skip));
  const lemmaKey = lookupKey(lemma);
  const rows = tableRows(rules, rawForms, keep).filter(
    (row) => !(row.tags ?? []).some((tag) => skip.has(tag)),
  );
  const cellOf = (row: WiktextractForm) =>
    [...(row.tags ?? [])].sort().join(" ");
  // Italian tables write stress marks texts don't (`dicévo`): a row labels
  // its unmarked spelling too, and `pàrlo` beside `parlo` is one spelling
  // of its cell, not two.
  const unmarked = (key: string) =>
    rules.unmarkedStressForms ? withoutInnerStress(key) : key;
  /** A cell (its tags) -> the forms spelling it. */
  const spellings = new Map<string, Set<string>>();
  for (const row of rows) {
    const cell = cellOf(row);
    spellings.set(
      cell,
      (spellings.get(cell) ?? new Set()).add(unmarked(lookupKey(row.form))),
    );
  }
  /** form -> its rows' labels, or null where a row spelling it has none. */
  const labels = new Map<string, Array<string> | null>();
  for (const row of rows) {
    const label = labelOf(row);
    const marked = lookupKey(row.form);
    for (const key of new Set([marked, unmarked(marked)])) {
      if (key === lemmaKey || !forms.has(key)) continue;
      const known = labels.get(key);
      if (label === undefined) {
        if (spellings.get(cellOf(row))!.size === 1) labels.set(key, null);
      } else if (known === undefined) labels.set(key, [label]);
      else if (known !== null && !known.includes(label)) known.push(label);
    }
  }
  return [...labels].flatMap(([form, list]) =>
    list === null
      ? []
      : list.map((label) => ({
          form,
          reading: formatReading({ label, tags: [] }),
        })),
  );
};
