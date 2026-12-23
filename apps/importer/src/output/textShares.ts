import type { Database } from "bun:sqlite";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { WordCounts } from "../source/frequencyWords.ts";
import type { CamelShares } from "./passes/camelMorph.ts";

/** What is kept of the guess for a word Camel Morph has but never saw in text. */
const UNSEEN = 0.02;
/** And for one it does not have: rarer than the count of its spelling says. */
const ABSENT = 0.05;

const CONTENT: ReadonlySet<string> = new Set(["NOUN", "ADJ", "VERB"]);

type Row = {
  id: number;
  lemma: string;
  pos: string;
  sourcePos: string;
  frequency: number;
};

/**
 * How common each word is in annotated text (`CamelShares`), in place of
 * the guess word counts make from its spellings (`addFrequencies`): with its
 * vowels left out most of a word's spellings are other words' too, and only
 * a person's reading of the text tells them apart. In the unit of the counts
 * (`tokens` words). A word Camel Morph has but never saw, or doesn't have,
 * keeps a part of its guess, an interjection, which news rarely has, and an
 * adverb all of it. A grammar line it doesn't have (`لَهُ` "to him", two words there) takes
 * its spelling's whole count, unless another line spelled so is there
 * (`لٰكِنْ` "but" before `لَكُنَّ` "to you").
 */
export const addTextShares = (
  sqlite: Database,
  shares: CamelShares,
  { counts, tokens }: WordCounts,
): void => {
  const update = sqlite.prepare<void, [number, number]>(
    "UPDATE entries SET frequency = ? WHERE id = ?",
  );
  const rows = sqlite
    .query<Row, []>(
      "SELECT id, lemma, pos, source_pos AS sourcePos, frequency FROM entries WHERE frequency IS NOT NULL",
    )
    .all();
  const isLine = (row: Row) => row.sourcePos === GRAMMAR_SOURCE_POS;
  const known = new Set(
    rows
      .filter((row) => isLine(row) && (shares.get(row.id) ?? 0) > 0)
      .map((row) => lookupKey(row.lemma)),
  );
  const listed = new Set(
    rows.filter(isLine).map((row) => lookupKey(row.lemma)),
  );
  // Text it is annotated from has them as nouns (`جِدًّا` "very" as `جِدّ`).
  const kept = (row: Row) =>
    row.pos === "INTJ" ||
    (row.pos === "ADV" && !listed.has(lookupKey(row.lemma)));
  const frequencyOf = (row: Row): number => {
    const share = shares.get(row.id);
    // A line in place of Wiktionary's noun, verb or adjective is there because
    // the spelling is mostly that word (`أَقَلّ` "less", not `أَقُلْ` "I say").
    if (isLine(row) && CONTENT.has(row.pos)) {
      return Math.max(
        (share ?? 0) * tokens,
        counts.get(lookupKey(row.lemma)) ?? 0,
      );
    }
    if (share !== undefined && share > 0) return share * tokens;
    if (isLine(row)) {
      const key = lookupKey(row.lemma);
      return (counts.get(key) ?? 0) * (known.has(key) ? ABSENT : 1);
    }
    if (share === 0) return row.frequency * UNSEEN;
    return kept(row) ? row.frequency : row.frequency * ABSENT;
  };
  sqlite.transaction(() => {
    for (const row of rows) update.run(Math.round(frequencyOf(row)), row.id);
  })();
};
