import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import {
  findEntriesByForm,
  type LookupResult,
  type Segment,
} from "../common/entries.ts";
import { surfaceSlices } from "./compounds/lookup.ts";

/** Fewest letters the negated word may have: shorter ones match by chance. */
const MIN_REST = 3;

/**
 * A word with no entry that is the language's `negationPrefix` and a word
 * with one: Latvian `nesanāca` is `sanāca` (a form of `sanākt`) and `ne-`,
 * with a segment each, the word's entries first, since they carry the
 * meaning. The rest is looked up by `lookupRest`, so it may be split again.
 * The prefix shows its own entry (`ne-`) where the dictionary has one, not
 * the word spelled like it (`ne` the conjunction and particle, `Ne` neon);
 * else that word.
 *
 * Undefined when the word has an entry of its own (`nekas` "nothing",
 * `nevarēt`), when it doesn't start with the prefix, when the rest is short
 * (`neto`) or has no entry, or when the prefix has neither entry.
 */
export const negatedResult = (
  db: DictionaryDb,
  prefix: string | undefined,
  word: string,
  whole: LookupResult,
  lookupRest: (rest: string) => LookupResult,
): LookupResult | undefined => {
  if (prefix === undefined || whole.entries.length > 0) return undefined;
  const key = lookupKey(word);
  const prefixKey = lookupKey(prefix);
  // An empty prefix would split a word into itself, without end.
  if (prefixKey === "" || !key.startsWith(prefixKey)) return undefined;
  const slices = surfaceSlices(word, [prefixKey, key.slice(prefixKey.length)]);
  if (slices === undefined) return undefined;
  const [written, rest] = slices as [string, string];
  if ([...rest].length < MIN_REST) return undefined;
  const found = lookupRest(rest);
  if (found.entries.length === 0) return undefined;
  const asPrefix = findEntriesByForm(db, `${prefix}-`);
  const negation =
    asPrefix.length > 0 ? asPrefix : findEntriesByForm(db, prefix);
  if (negation.length === 0) return undefined;
  const first = found.entries.length;
  const segments: ReadonlyArray<Segment> = [
    { text: written, entries: negation.map((_, i) => first + i) },
    ...(found.segments ?? [
      { text: rest, entries: found.entries.map((_, i) => i) },
    ]),
  ];
  return { entries: [...found.entries, ...negation], segments };
};
