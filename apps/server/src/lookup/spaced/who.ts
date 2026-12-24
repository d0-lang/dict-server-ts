import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { formatReading, parseReadings } from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import type { LookupEntry } from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { reflexiveOf } from "../common/reflexives.ts";
import type { Hit } from "./hits.ts";
import type { Sentence } from "./sentence.ts";

/**
 * What the form `key` of a verb `isVerb` accepts says of who does it, for an
 * entry of several words to say too (`formGrammar.tagged`'s `onCards`): `voy a
 * viajar` is "going to", by "I".
 */
export const whoOf = (
  db: DictionaryDb,
  language: Language,
  key: string,
  isVerb: (lemma: string) => boolean,
): string | undefined => {
  const shown = new Set(
    (language.formGrammar?.tagged ?? []).flatMap((set) =>
      set.onCards.map((label) => set.prefix + label),
    ),
  );
  if (shown.size === 0) return undefined;
  const reading = formRows(db, key)
    .filter((row) => isVerb(row.lemma))
    .flatMap((row) => parseReadings(row.grammar, new Set()))
    .find(({ label }) => label !== undefined && shown.has(label));
  return reading === undefined ? undefined : formatReading(reading);
};

/**
 * Who does what a verb of several words says, from the words `hit` covers: `ci
 * troviamo` is `trovarsi`, by "we", `tengo ganas` `tener ganas`, by "I".
 */
export const whoOfHit = (
  s: Sentence,
  hit: Hit,
  entry: LookupEntry,
): string | undefined => {
  if (entry.pos !== "VERB") return undefined;
  const words = new Set(entry.lemma.split(/\s+/u));
  const isVerb = (lemma: string) =>
    words.has(lemma) || words.has(reflexiveOf(s.language, lemma));
  for (const i of hit.tokens) {
    const who = whoOf(s.db, s.language, s.tokens[i]!.key, isVerb);
    if (who !== undefined) return who;
  }
  return undefined;
};
