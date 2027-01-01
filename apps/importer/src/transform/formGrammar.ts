import { parseFeatures } from "@dict/core/features";
import { formatReading, type Reading } from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { marksOf, UNKNOWN_MARKS } from "@dict/core/marks";
import type { WiktextractForm } from "../source/wiktextract.ts";
import type { LanguageRules } from "./languages.ts";
import { participleForms, verbalNounForms } from "./participles.ts";
import { withoutInnerStress } from "./stress.ts";

/** A form of an entry and one thing it is in the grammar (`gen sg`). */
export type FormReading = {
  readonly form: string;
  readonly reading: string;
};

/** A form with the marks on it (`@dict/core/marks`), and what it is then. */
export type MarkedReading = {
  readonly form: string;
  readonly marks: string;
  readonly reading?: string;
};

/** `formGrammar` of `language.toml`. */
type FormGrammar = NonNullable<Language["formGrammar"]>;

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

/** Whether a row is only for nouns of the animacy the noun isn't (`мам` "accusative, animate"). */
const isOtherAnimacy = (
  tags: ReadonlyArray<string>,
  animacy: ReadonlyArray<string>,
): boolean =>
  animacy.length > 0 &&
  ((tags.includes("inanimate") && !animacy.includes("Inan")) ||
    (tags.includes("animate") && !animacy.includes("Anim")));

/** The reading of a row with the case tag `kase` and the number tag `number` (`gen sg`). */
const caseReading = (
  grammar: FormGrammar,
  kase: string,
  number: string | undefined,
): string => {
  const reading: Reading = {
    case: grammar.cases[kase]!,
    ...(number === undefined ? {} : { number: grammar.numbers[number]! }),
    tags: [],
  };
  return formatReading(reading);
};

/**
 * How each form is said (`import.markedForms`): the marks the dump writes on
 * it (`marksOf`), with its case for a noun, as `tableReadings` names it:
 * `руки` is `руки́` as `gen sg`, `ру́ки` as `nom pl`. A case no row writes
 * with its stress is there with none (`UNKNOWN_MARKS`), so that the stress of
 * another case isn't taken for its own.
 */
export const markedReadings = (
  rules: LanguageRules,
  pos: string,
  rawForms: ReadonlyArray<WiktextractForm>,
  forms: ReadonlySet<string>,
  features: string | undefined,
  keep: (form: WiktextractForm) => boolean,
): ReadonlyArray<MarkedReading> => {
  if (rules.markedForms !== true) return [];
  const grammar = rules.formGrammar?.pos.includes(pos)
    ? rules.formGrammar
    : undefined;
  const animacy = parseFeatures(features ?? "")["Animacy"] ?? [];
  const seen = new Set<string>();
  const readings = rawForms.flatMap((form) => {
    const tags = form.tags ?? [];
    const key = lookupKey(form.form);
    if (!forms.has(key) || !keep(form)) return [];
    if (isOtherAnimacy(tags, animacy)) return [];
    const marks = marksOf(form.form) ?? UNKNOWN_MARKS;
    const kase = tags.find((tag) => grammar?.cases[tag] !== undefined);
    const number = tags.find((tag) => grammar?.numbers[tag] !== undefined);
    const reading =
      grammar === undefined || kase === undefined
        ? undefined
        : caseReading(grammar, kase, number);
    const known = `${key}\u0000${marks}\u0000${reading}`;
    if (seen.has(known)) return [];
    seen.add(known);
    return [
      { form: key, marks, ...(reading === undefined ? {} : { reading }) },
    ];
  });
  return readings.filter(
    ({ form, marks, reading }) =>
      marks !== UNKNOWN_MARKS ||
      (reading !== undefined &&
        !readings.some(
          (other) =>
            other.form === form &&
            other.reading === reading &&
            other.marks !== UNKNOWN_MARKS,
        )),
  );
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
    if (isOtherAnimacy(tags, animacy)) return [];
    const key = lookupKey(form.form);
    if (key !== lemmaKey && !forms.has(key)) return [];
    const number = numberOf(tags);
    if (
      grammar.onlyUnlikeNominative.includes(kase) &&
      nominatives.has(`${key}\u0000${number}`)
    ) {
      return [];
    }
    const text = caseReading(grammar, kase, number);
    if (seen.has(`${key}\u0000${text}`)) return [];
    seen.add(`${key}\u0000${text}`);
    return [{ form: key, reading: text }];
  });
};

/** A row's tags, with the one its form's ending says it lacks (`formGrammar.endingTags`). */
const tagsOf = (
  rules: LanguageRules,
  pos: string,
  row: WiktextractForm,
): ReadonlyArray<string> => {
  const tags = row.tags ?? [];
  const lost = rules.formGrammar?.endingTags;
  if (
    lost === undefined ||
    !lost.pos.includes(pos) ||
    lost.unless.some((tag) => tags.includes(tag))
  ) {
    return tags;
  }
  const found = Object.entries(lost.endings).find(([, endings]) =>
    endings.some((ending) => row.form.endsWith(ending)),
  );
  return found === undefined ? tags : [...tags, found[0]];
};

/**
 * The labels with no case a part of speech's forms get (`formGrammar.tagged`),
 * each set's own: German `Kinder` is `=plural` of `Kind`, Spanish `hablaba`
 * `=1st person/3rd person` and `=past` of `hablar`. A form gets a set's only where every
 * row spelling it has one of its tags (but with `partly`), so `Lehrer`, singular too, gets none,
 * and neither does `Menschen`, the only genitive singular of `Mensch`. A row
 * that is one of its cell's spellings (rows with the same tags) doesn't count
 * against it: `Freunde`, the old dative singular beside `Freund`, and
 * `Frauen`, the genitive singular of an old second table beside `Frau`, are
 * plurals. Rows with a `skip` tag are left out (Russian participles, tagged
 * `past` too), and so are those with a `rather` tag where the form has
 * another row (Italian `parli`, "you speak" before a subjunctive). A page
 * with no table has its headword line's forms (`headwordInflections`:
 * `montañas`). The lemma gets only a set's `lemma` label (Russian
 * `inf`), or its own rows' in a set with `onLemma` (Arabic `كتب`, "he
 * wrote"), and a form the entry doesn't keep gets none.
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
  const table = tableRows(rules, rawForms, keep);
  const rows =
    table.length > 0 || rules.headwordInflections !== true
      ? table
      : rawForms.filter((form) => (form.tags ?? []).length > 0);
  // Italian tables write stress marks texts don't (`dicévo`): a row labels
  // its unmarked spelling too, and `pàrlo` beside `parlo` is one spelling
  // of its cell, not two.
  const unmarked = (key: string) =>
    rules.unmarkedStressForms ? withoutInnerStress(key) : key;
  const lemmaKey = lookupKey(lemma);
  const spelled = rows.flatMap((row) => {
    const marked = lookupKey(row.form);
    const tags = tagsOf(rules, pos, row);
    const cell = [...tags].sort().join(" ");
    return [
      { tags, cell, keys: [...new Set([marked, unmarked(marked)])] },
      // The declined forms of a participle or a verb's noun, which the table
      // leaves out.
      ...[
        ...participleForms(rules, marked, tags),
        ...verbalNounForms(rules, marked, tags),
      ].map((form) => ({
        tags,
        cell: `${cell} ${form}`,
        keys: [form],
      })),
    ];
  });
  const bothAspects = rawForms.some(
    ({ tags = [] }) =>
      tags.includes("canonical") &&
      tags.includes("imperfective") &&
      tags.includes("perfective"),
  );
  return sets.flatMap((set) => {
    const readings = setReadings(set, spelled, lemmaKey, forms);
    return bothAspects && set.notBothAspects.length > 0
      ? readings.filter(
          ({ reading }) => !set.notBothAspects.includes(reading.slice(1)),
        )
      : readings;
  });
};

/** A table row: its tags, its cell (the tags as one), and what it spells. */
type SpelledRow = {
  readonly tags: ReadonlyArray<string>;
  readonly cell: string;
  readonly keys: ReadonlyArray<string>;
};

/** One `formGrammar.tagged` set's readings (`taggedReadings`). */
const setReadings = (
  set: FormGrammar["tagged"][number],
  all: ReadonlyArray<SpelledRow>,
  lemmaKey: string,
  forms: ReadonlySet<string>,
): ReadonlyArray<FormReading> => {
  // As in `tags`, one may name several tags, all of which the row has.
  const has = (row: SpelledRow, keys: ReadonlyArray<string>) =>
    keys.some((key) => key.split(" ").every((tag) => row.tags.includes(tag)));
  const rows = all.filter((row) => !has(row, set.skip));
  // A key may name several tags (`imperfect indicative`): a row with all of
  // them gets its label, the key with the most tags winning.
  const keys = Object.entries(set.tags)
    .map(([key, label]) => ({ tags: key.split(" "), label }))
    .sort((a, b) => b.tags.length - a.tags.length);
  const labelOf = (row: SpelledRow) =>
    keys.find(({ tags }) => tags.every((tag) => row.tags.includes(tag)))?.label;
  /** A cell -> the forms spelling it. */
  const spellings = new Map<string, Set<string>>();
  for (const row of rows) {
    spellings.set(
      row.cell,
      (spellings.get(row.cell) ?? new Set()).add(row.keys.at(-1)!),
    );
  }
  /** The forms a row without a `rather` tag spells. */
  const settled = new Set(
    rows.flatMap((row) => (has(row, set.rather) ? [] : row.keys)),
  );
  /** form -> its rows' labels, `all` unless a row spelling it has none. */
  const labels = new Map<string, { list: Array<string>; all: boolean }>();
  for (const row of rows) {
    const label = labelOf(row);
    for (const key of row.keys) {
      if (key === lemmaKey ? !set.onLemma : !forms.has(key)) continue;
      if (settled.has(key) && has(row, set.rather)) continue;
      const known = labels.get(key) ?? { list: [], all: true };
      labels.set(key, known);
      if (label === undefined) {
        if (set.variants || spellings.get(row.cell)!.size === 1) {
          known.all = false;
        }
      } else if (!known.list.includes(label)) known.list.push(label);
    }
  }
  const order = [...new Set(Object.values(set.tags))];
  const own =
    set.lemma === undefined || rows.length === 0
      ? []
      : [
          {
            form: lemmaKey,
            reading: formatReading({ label: set.lemma, tags: [] }),
          },
        ];
  const ofForms = [...labels].flatMap(([form, { list, all }]) => {
    if (list.length === 0 || (!all && set.partly === undefined)) return [];
    // Every person at once (Russian `есть`) says nothing. Both of two still
    // does: Arabic `مختلف` is the active or the passive participle.
    if (set.joined && order.length > 2 && list.length === order.length) {
      return [];
    }
    const shown = set.joined
      ? [order.filter((label) => list.includes(label)).join("/")]
      : list;
    const before = all ? "" : set.partly;
    return shown.map((label) => ({
      form,
      reading: formatReading({ label: before + label, tags: [] }),
    }));
  });
  return [...own, ...ofForms];
};
