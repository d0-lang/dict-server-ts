import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import {
  findEntriesByForm,
  type LookupResult,
  type Segment,
} from "../common/entries.ts";

/**
 * A word and the one written onto its end with an apostrophe, for a language
 * with `enclitics`: English `dog's` is `dog` and `'s`, with a segment each,
 * the word's entries first, since they carry the meaning. The word is looked
 * up by `lookupHost`, so it may be split again (`who'd've`).
 *
 * Undefined when `whole`, the word's own lookup, has an entry for the word
 * itself (`it's`, `don't`, `let's`), or when either part has no entry. A noun
 * or a name spelled so (`dog's`, short for a vulgar phrase; `John's`, a
 * college) is much rarer than the possessive, so it doesn't keep the word
 * whole, and follows the split. Entries the word only reaches as a form of
 * another (`we've` of `we`) give way to it.
 */
export const encliticResult = (
  db: DictionaryDb,
  enclitics: ReadonlyArray<string>,
  word: string,
  whole: LookupResult,
  lookupHost: (host: string) => LookupResult,
): LookupResult | undefined => {
  if (enclitics.length === 0) return undefined;
  const key = lookupKey(word);
  const enclitic = enclitics.find(
    (end) => key.endsWith(end) && key.length > end.length,
  );
  if (enclitic === undefined) return undefined;
  const own = whole.entries.filter((entry) => lookupKey(entry.lemma) === key);
  if (own.some((entry) => entry.pos !== "NOUN" && entry.pos !== "PROPN")) {
    return undefined;
  }
  // The key is as long as the word but where NFC joins letters, which an
  // enclitic's (`'s`) have none of: it is the word's last letters.
  const written = word.trimEnd().slice(-enclitic.length);
  const host = word.trim().slice(0, -enclitic.length);
  const found = lookupHost(host);
  if (found.entries.length === 0) return undefined;
  const ends = findEntriesByForm(db, enclitic).filter(
    (entry) => lookupKey(entry.lemma) === enclitic,
  );
  if (ends.length === 0) return undefined;
  const first = found.entries.length;
  const segments: ReadonlyArray<Segment> = [
    ...(found.segments ?? [
      { text: host, entries: found.entries.map((_, i) => i) },
    ]),
    { text: written, entries: ends.map((_, i) => first + i) },
  ];
  return { entries: [...found.entries, ...ends, ...own], segments };
};
