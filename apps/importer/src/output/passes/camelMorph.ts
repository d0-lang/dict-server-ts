import { FormSource, GRAMMAR_SOURCE_POS, type UdPos } from "@dict/core/schema";
import {
  CAMEL_MORPH_PAGE,
  type CamelWord,
  vowelKey,
} from "../../source/camelMorph.ts";
import type { EntryStore } from "../store.ts";

/**
 * Parts of speech that are one word to a reader: Wiktionary has `فلسطيني`
 * "Palestinian" as a noun where Camel Morph has the adjective too.
 */
const NOMINAL: ReadonlySet<UdPos> = new Set(["NOUN", "ADJ", "NUM", "PROPN"]);
const kindOf = (pos: UdPos): string => (NOMINAL.has(pos) ? "nominal" : pos);

/** How common the file's words are in text, by entry: `share` 0 for one Camel Morph has but never saw. */
export type CamelShares = ReadonlyMap<number, number>;

/** Of the shares two words give one entry (a noun and its adjective), the sum. */
const addShare = (shares: Map<number, number>, id: number, share: number) =>
  shares.set(id, (shares.get(id) ?? 0) + share);

/** A word's meanings as one sense, a verb's with "to" as Wiktionary writes them. */
const glossOf = (word: CamelWord): string =>
  word.equivalents
    .map((en) => (word.pos === "VERB" ? `to ${en}` : en))
    .join(", ");

/**
 * Camel Morph's words (`supplements`: `camelmorph`) after every Wiktionary
 * entry is in. A word is Wiktionary's when an entry has its headword, vowels
 * and all, and its kind of part of speech: spelled without vowels, `مدرسة`
 * "school" and `مدرسة` "teacher" are two. That entry gets the forms it lacks
 * (a page without a table, a broken plural); any other word is added. A word
 * the grammar file has a line for only says how common the line is, whatever
 * its part of speech here (`بَعْد` "after" is a noun).
 */
export const addCamelMorph = (
  store: EntryStore,
  words: ReadonlyArray<CamelWord>,
): CamelShares => {
  const { sqlite, counts } = store;
  const shares = new Map<number, number>();
  const known = new Map<string, Array<{ id: number; pos: string }>>();
  for (const { id, lemma, pos } of sqlite
    .query<{ id: number; lemma: string; pos: UdPos }, []>(
      "SELECT id, lemma, pos FROM entries",
    )
    .all()) {
    const key = `${kindOf(pos)}\t${vowelKey(lemma)}`;
    const same = known.get(key);
    if (same === undefined) known.set(key, [{ id, pos }]);
    else same.push({ id, pos });
  }
  const lines = new Map<string, Array<number>>();
  for (const { id, lemma } of sqlite
    .query<{ id: number; lemma: string }, [string]>(
      "SELECT id, lemma FROM entries WHERE source_pos = ?",
    )
    .all(GRAMMAR_SOURCE_POS)) {
    const key = vowelKey(lemma);
    const same = lines.get(key);
    if (same === undefined) lines.set(key, [id]);
    else same.push(id);
  }
  // A listed word's other entries (`أَنّ` "moaning" beside `أَنَّ` "that") have
  // only the share a word of their own gives them.
  for (const [key, same] of known) {
    if (!lines.has(key.slice(key.indexOf("\t") + 1))) continue;
    for (const { id } of same) shares.set(id, 0);
  }
  const before = counts.entries;
  sqlite.transaction(() => {
    const added = new Map<string, number>();
    for (const word of words) {
      const share = word.logShare === undefined ? 0 : Math.exp(word.logShare);
      const line = lines.get(vowelKey(word.lemma));
      if (line !== undefined && word.pos !== "VERB") {
        for (const id of line) addShare(shares, id, share);
        continue;
      }
      if (word.grammar === true) continue;
      const key = `${kindOf(word.pos)}\t${vowelKey(word.lemma)}`;
      const same = known.get(key) ?? [];
      const exact = same.filter(({ pos }) => pos === word.pos);
      const targets = exact.length > 0 ? exact : same;
      if (targets.length > 0) {
        for (const { id } of targets) {
          addShare(shares, id, share);
          for (const form of word.forms) {
            store.insertForm.run(form, id, FormSource.Inflection);
          }
        }
        continue;
      }
      const homonym = `${word.lemma}\t${word.sourcePos}`;
      const etymology = (added.get(homonym) ?? 0) + 1;
      added.set(homonym, etymology);
      const entry = {
        lemma: word.lemma,
        page: CAMEL_MORPH_PAGE,
        pos: word.pos,
        sourcePos: word.sourcePos,
        etymology,
        senses: [{ glosses: [glossOf(word)], see: [] }],
        pronunciations: [],
        forms: word.forms.slice(1),
        derived: [],
        verbalNouns: [],
      };
      store.writeEntry(entry);
      addShare(shares, store.idOf(entry)!, share);
    }
  })();
  counts.supplementEntries += counts.entries - before;
  return shares;
};
