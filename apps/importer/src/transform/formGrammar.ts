import { parseFeatures } from "@dict/core/features";
import { formatReading, type Reading } from "@dict/core/formGrammar";
import { lookupKey } from "@dict/core/lookupKey";
import type { WiktextractForm } from "../source/wiktextract.ts";
import type { LanguageRules } from "./languages.ts";

/** A form of an entry and one thing it is in the grammar (`gen sg`). */
export type FormReading = {
  readonly form: string;
  readonly reading: string;
};

/** The tag of a table's first case, which `onlyUnlikeNominative` compares with. */
const NOMINATIVE = "nominative";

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
  let historical = false;
  const rows = rawForms.filter((form) => {
    if ((form.tags ?? []).includes("inflection-template")) {
      historical = (rules.historicalTables ?? []).includes(form.form);
    }
    return form.source !== undefined && !historical && keep(form);
  });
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
