import { lookupKey } from "@dict/core/lookupKey";
import {
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";
import { JOINING_HYPHEN } from "../common/tokenize.ts";
import { APOSTROPHE } from "../word/elision.ts";
import type { Sentence } from "./sentence.ts";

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
    ![...whole].some((char) => JOINING_HYPHEN.test(char))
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
  // The elided word's entries as the lookup placed them, each reading once
  // (`le` the article and `le` the pronoun of `l'`), or as the dictionary
  // has them when the piece is the host's (`midi`).
  const found = findEntriesByForm(s.db, elided);
  if (found.length === 0) return result;
  const isClitic = (entry: LookupEntry) =>
    entry.match === undefined &&
    found.some(
      (clitic) => clitic.lemma === entry.lemma && clitic.pos === entry.pos,
    );
  const placed = result.entries.filter(isClitic);
  const clitics = placed.length > 0 ? placed : found;
  // An entry spelled with the elided word reads the piece as a word the
  // hyphen-joined one takes apart: `d'après` "according to" of
  // `d'après-guerre`.
  const rest = result.entries.filter(
    (entry) =>
      !isClitic(entry) &&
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
