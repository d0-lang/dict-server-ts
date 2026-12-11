import { lookupKey } from "@dict/core/lookupKey";
import {
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";
import { APOSTROPHE } from "../word/elision.ts";
import type { Sentence } from "./sentence.ts";

const sameEntry = (a: LookupEntry, b: LookupEntry): boolean =>
  a.lemma === b.lemma && a.pos === b.pos && b.match === undefined;

/**
 * A hyphen-joined word written onto an elided word (`l'après-midi`), found
 * from a piece of it (`midi`, `l'après`): the first entry names the whole
 * word as its one `match`, so the segments split that word, not the piece
 * (protocol: the client sent only a piece of a word). They are the elided
 * word with its own entries and the rest (`l'` + `après-midi`), which holds
 * the hyphen-joined word first, then the piece's own entries.
 */
export const hyphenWordSplit = (
  s: Sentence,
  result: LookupResult,
): LookupResult => {
  if (!s.language.elision || !s.language.context.hyphenWords) return result;
  const [head] = result.entries;
  const whole = head?.match?.length === 1 ? head.match[0]! : undefined;
  if (
    whole === undefined ||
    whole === s.word ||
    /\s/u.test(whole) ||
    !whole.includes("-")
  ) {
    return result;
  }
  const at = whole.search(APOSTROPHE);
  if (at < 1) return result;
  const elided = whole.slice(0, at + 1);
  const host = whole.slice(at + 1);
  // An entry spelled with the elided word is the whole word's own.
  if (
    !/\p{L}/u.test(host) ||
    lookupKey(head!.lemma).startsWith(lookupKey(elided))
  ) {
    return result;
  }
  const clitics = findEntriesByForm(s.db, elided).map(
    (clitic) =>
      result.entries.find((entry) => sameEntry(clitic, entry)) ?? clitic,
  );
  if (clitics.length === 0) return result;
  // An entry spelled with the elided word reads the piece as a word the
  // hyphen-joined one takes apart: `d'après` "according to" of
  // `d'après-guerre`.
  const rest = result.entries.filter(
    (entry) =>
      !clitics.some((clitic) => sameEntry(clitic, entry)) &&
      !(
        entry.match === undefined &&
        lookupKey(entry.lemma).startsWith(lookupKey(elided))
      ),
  );
  return {
    entries: [...rest, ...clitics],
    segments: [
      { text: elided, entries: clitics.map((_, i) => rest.length + i) },
      { text: host, entries: rest.map((_, i) => i) },
    ],
  };
};
