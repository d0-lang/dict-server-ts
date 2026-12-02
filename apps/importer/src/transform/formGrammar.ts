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
 * `бра́ту` is `dat sg`. Only table rows (the headword line gives a case
 * without its number), only forms the entry keeps (`forms`, and the lemma),
 * and of an accusative given for animate and inanimate nouns, the one the
 * noun's `Animacy` says (`мам` for `ма́ма`, not `ма́мы`).
 */
export const tableReadings = (
  rules: LanguageRules,
  lemma: string,
  pos: string,
  rawForms: ReadonlyArray<WiktextractForm>,
  forms: ReadonlySet<string>,
  features: string | undefined,
): ReadonlyArray<FormReading> => {
  const grammar = rules.formGrammar;
  if (grammar === undefined || !grammar.pos.includes(pos)) return [];
  const animacy = /Animacy=(\w+)/u.exec(features ?? "")?.[1];
  const lemmaKey = lookupKey(lemma);
  const seen = new Set<string>();
  return rawForms.flatMap((form) => {
    if (form.source === undefined) return [];
    const tags = form.tags ?? [];
    const kase = tags.find((tag) => grammar.cases[tag] !== undefined);
    if (kase === undefined) return [];
    if (
      animacy !== undefined &&
      ((animacy === "Anim" && tags.includes("inanimate")) ||
        (animacy === "Inan" && tags.includes("animate")))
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
