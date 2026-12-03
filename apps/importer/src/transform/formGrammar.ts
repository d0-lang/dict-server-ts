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

/**
 * The case and number of each form a noun's table lists (`formGrammar`):
 * `бра́ту` is `dat sg`. Only table rows the entry keeps (`keep`: the headword
 * line gives a case without its number), only forms the entry keeps
 * (`forms`, and the lemma), and of an accusative given for animate and
 * inanimate nouns, the one the noun's `Animacy` says (`мам` for `ма́ма`, not
 * `ма́мы`); a noun that is both keeps both.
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
  const seen = new Set<string>();
  return rawForms.flatMap((form) => {
    if (form.source === undefined || !keep(form)) return [];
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
    const number = tags.find((tag) => grammar.numbers[tag] !== undefined);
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
