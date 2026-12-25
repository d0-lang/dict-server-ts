import { FormSource, GRAMMAR_SOURCE_POS, type UdPos } from "@dict/core/schema";
import {
  CAMEL_MORPH_PAGE,
  type CamelWord,
  vowelKey,
} from "../../source/camelMorph.ts";
import { isMadeFromGloss } from "../../transform/rules.ts";
import type { EntryStore } from "../store.ts";

/**
 * Parts of speech that are one word to a reader: Wiktionary has `فلسطيني`
 * "Palestinian" as a noun where Camel Morph has the adjective too.
 */
const NOMINAL: ReadonlySet<UdPos> = new Set(["NOUN", "ADJ", "NUM", "PROPN"]);
/** Parts of speech a phrase like `بَيْدَ أَنَّ` "however" and its first word have. */
const FUNCTION: ReadonlySet<UdPos> = new Set(["ADP", "ADV", "CCONJ", "SCONJ"]);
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
 * Camel Morph's meaning on an entry of Wiktionary that has none of its own,
 * only what it is made from ("verbal noun of هَزَمَ: to defeat"): before that.
 */
const addMeaning = (store: EntryStore, id: number, gloss: string) => {
  const { sqlite, counts } = store;
  const senses = sqlite
    .query<{ glosses: string }, [number]>(
      "SELECT glosses FROM senses WHERE entry_id = ?",
    )
    .all(id)
    .map((row) => (JSON.parse(row.glosses) as ReadonlyArray<string>)[0]!);
  if (!senses.every(isMadeFromGloss)) return;
  // By way of negative numbers: `idx` is unique in an entry.
  sqlite.run("UPDATE senses SET idx = -idx - 2 WHERE entry_id = ?", [id]);
  sqlite.run("UPDATE senses SET idx = -idx - 1 WHERE entry_id = ?", [id]);
  store.insertSense.run(id, 0, JSON.stringify([gloss]), null);
  store.addPages(id, [CAMEL_MORPH_PAGE]);
  counts.senses++;
};

/**
 * Camel Morph's words (`supplements`: `camelmorph`) after every Wiktionary
 * entry is in. A word is Wiktionary's when an entry has its headword, vowels
 * and all, and its kind of part of speech: spelled without vowels, `مدرسة`
 * "school" and `مدرسة` "teacher" are two. That entry gets the forms it lacks
 * (a page without a table, a broken plural); any other word is added. A word
 * the grammar file has a line for only says how common the line is, whatever
 * its part of speech here (`بَعْد` "after" is a noun). A noun Wiktionary has
 * as a preposition or the like that a phrase opens with (`بَيْد` "however", in
 * `بَيْدَ أَنَّ`) is left out: it is met in the phrase, and by its count `بيده`
 * "with his hand" would be read as it.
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
  const opening = new Set(
    sqlite
      .query<{ lemma: string; pos: UdPos }, []>(
        "SELECT lemma, pos FROM entries WHERE instr(lemma, ' ') > 0",
      )
      .all()
      .filter(({ pos }) => FUNCTION.has(pos))
      .map(({ lemma }) => vowelKey(lemma.slice(0, lemma.indexOf(" ")))),
  );
  /** Only the first word of a phrase, as a preposition or the like. */
  const isOfPhrase = (word: CamelWord): boolean => {
    const key = vowelKey(word.lemma);
    return (
      NOMINAL.has(word.pos) &&
      opening.has(key) &&
      [...FUNCTION].some((pos) => known.has(`${pos}\t${key}`))
    );
  };
  const lines = new Map<string, Array<{ id: number; pos: string }>>();
  for (const { id, lemma, pos } of sqlite
    .query<{ id: number; lemma: string; pos: string }, [string]>(
      "SELECT id, lemma, pos FROM entries WHERE source_pos = ?",
    )
    .all(GRAMMAR_SOURCE_POS)) {
    // A noun's, verb's or adjective's line is a word like Wiktionary's, and
    // with `+` becomes part of its entry.
    if (pos === "NOUN" || pos === "ADJ" || pos === "VERB") continue;
    const key = vowelKey(lemma);
    const same = lines.get(key);
    if (same === undefined) lines.set(key, [{ id, pos }]);
    else same.push({ id, pos });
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
      if (line !== undefined) {
        for (const { id, pos } of line) {
          if ((pos === "AUX") === (word.pos === "VERB")) {
            addShare(shares, id, share);
          }
        }
        if (word.pos !== "VERB") continue;
      }
      if (word.grammar === true) continue;
      const key = `${kindOf(word.pos)}\t${vowelKey(word.lemma)}`;
      const same = known.get(key) ?? [];
      const exact = same.filter(({ pos }) => pos === word.pos);
      const targets = exact.length > 0 ? exact : same;
      if (targets.length > 0) {
        for (const { id } of targets) {
          addShare(shares, id, share);
          if (exact.length > 0) addMeaning(store, id, glossOf(word));
          for (const form of word.forms) {
            store.insertForm.run(form, id, FormSource.Inflection);
          }
        }
        continue;
      }
      if (isOfPhrase(word)) continue;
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
