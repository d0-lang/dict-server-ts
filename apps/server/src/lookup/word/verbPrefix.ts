import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { formatFeatures, parseFeatures } from "@dict/core/features";
import { lookupKey } from "@dict/core/lookupKey";
import {
  entryIdOf,
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";
import { surfaceSlices } from "./compounds/lookup.ts";

/** Fewest letters the verb may have: shorter ones match by chance. */
const MIN_VERB = 4;

/**
 * The verb's entry as the prefixed verb's: perfective, so its present forms
 * speak of the future (`почитаю` "I will read a little").
 */
const perfective = (entry: LookupEntry): LookupEntry => {
  const features = parseFeatures(entry.features);
  if (!features.Aspect?.includes("Imp")) return entry;
  const grammar = entry.formGrammar;
  const present =
    grammar !== undefined &&
    /\bperson\b/u.test(grammar) &&
    !/=(?:future|past)\b/u.test(grammar);
  return {
    ...entry,
    features: formatFeatures({ ...features, Aspect: ["Perf"] })!,
    ...(present ? { formGrammar: `${grammar}, =future` } : {}),
  };
};

/**
 * A word with no entry that is one of the language's `verbPrefixes` and a
 * form of a verb: Ukrainian `почитати` is `читати` "to read" and `по-` "for
 * a while", with a segment each, the verb first. `lookupRest` looks the verb
 * up; its other readings (`співи` "singing") are left out.
 *
 * Undefined when the word has an entry of its own (`побачити`), when no
 * prefix fits, or when the rest is short or no verb.
 */
export const prefixedVerb = (
  db: DictionaryDb,
  prefixes: ReadonlyArray<string>,
  word: string,
  whole: LookupResult,
  lookupRest: (rest: string) => LookupResult,
): LookupResult | undefined => {
  if (prefixes.length === 0 || whole.entries.length > 0) return undefined;
  const key = lookupKey(word);
  for (const prefix of prefixes) {
    const prefixKey = lookupKey(prefix);
    if (prefixKey === "" || !key.startsWith(prefixKey)) continue;
    const slices = surfaceSlices(word, [
      prefixKey,
      key.slice(prefixKey.length),
    ]);
    if (slices === undefined) continue;
    const [written, rest] = slices as [string, string];
    if ([...rest].length < MIN_VERB) continue;
    const found = lookupRest(rest);
    // A verb that is itself split isn't one the dictionary has.
    if (found.segments !== undefined) continue;
    const verbs = found.entries
      .filter(({ pos }) => pos === "VERB")
      .map(perfective);
    if (verbs.length === 0) continue;
    // In import order, which puts the grammar file's line first.
    const own = [
      ...findEntriesByForm(db, `${prefix.replace(/['’]$/u, "")}-`),
    ].sort((a, b) => entryIdOf(a)! - entryIdOf(b)!);
    return {
      entries: [...verbs, ...own],
      segments: [
        {
          text: written,
          ...(own.length > 0
            ? { entries: own.map((_, i) => verbs.length + i) }
            : {}),
        },
        { text: rest, entries: verbs.map((_, i) => i) },
      ],
    };
  }
  return undefined;
};
