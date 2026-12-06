import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { loadEntries, type LookupEntry } from "../common/entries.ts";
import type { ContextHit } from "../common/tokenize.ts";

/**
 * What labels the plain verbs of `hits`, reflexives' forms opening with
 * `context.impersonal.pronoun` (`se vende`, of `venderse`): an entry is one
 * if it is a verb whose lemma starts as the reflexive's does without the
 * pronoun (`vender`; `alzare` of `alzarsi`; `vendre` of `se vendre`), and is
 * no such reflexive itself. Undefined where there is none.
 */
export const impersonalLabel = (
  db: DictionaryDb,
  language: Language,
  hits: ReadonlyArray<ContextHit>,
): ((entry: LookupEntry) => LookupEntry) | undefined => {
  const rule = language.context.impersonal;
  if (rule === undefined || hits.length === 0) return undefined;
  const pronoun = lookupKey(rule.pronoun);
  const elided = rule.elided === undefined ? undefined : lookupKey(rule.elided);
  const reflexives = new Set(
    loadEntries(
      db,
      hits.map((hit) => hit.id),
    ).map((entry) => lookupKey(entry.lemma)),
  );
  const stems = [...reflexives].flatMap((lemma) => {
    if (lemma.startsWith(`${pronoun} `))
      return [lemma.slice(pronoun.length + 1)];
    if (elided !== undefined && lemma.startsWith(elided)) {
      return [lemma.slice(elided.length)];
    }
    if (lemma.endsWith(pronoun) && lemma.length > pronoun.length) {
      return [lemma.slice(0, -pronoun.length)];
    }
    return [];
  });
  if (stems.length === 0) return undefined;
  return (entry) => {
    const lemma = lookupKey(entry.lemma);
    return entry.pos === "VERB" &&
      !reflexives.has(lemma) &&
      stems.some((stem) => lemma.startsWith(stem)) &&
      entry.labels?.includes(rule.label) !== true
      ? { ...entry, labels: [...(entry.labels ?? []), rule.label] }
      : entry;
  };
};
