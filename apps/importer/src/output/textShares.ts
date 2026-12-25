import type { Database } from "bun:sqlite";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { EverydayWord } from "../everydayWords.ts";
import type { WordCounts } from "../source/frequencyWords.ts";
import type { CamelShares } from "./passes/camelMorph.ts";

/** What is kept of the guess for a word Camel Morph has but never saw in text. */
const UNSEEN = 0.02;
/** And for one it does not have: rarer than the count of its spelling says. */
const ABSENT = 0.05;

const CONTENT: ReadonlySet<string> = new Set(["NOUN", "ADJ", "VERB", "PROPN"]);

/**
 * What puts a line before the other words of its spelling, as many times as
 * common as the commonest: twice, and lookups count a name for a twentieth
 * (`NAME_SHARE`).
 */
const LINE_FIRST = 2;
const NAME_FIRST = 40;

/**
 * What an everyday word (`everydayWords.tsv`) counts for at least, as a share
 * of all words: more than the news words spelled like it. 23e-5 did worse on
 * 14,000 translated sentences and on the treebanks.
 */
const EVERYDAY = 9e-5;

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
 *
 * `first` are the lines in place of Wiktionary's noun, verb, adjective or
 * name: each is there because the spelling is mostly that word (`أَقَلّ`
 * "less", not `أَقُلْ` "I say"; `الْمَغْرِب` "Morocco", not "the sunset"), so
 * it counts for more than any other word spelled so.
 *
 * `everyday` are words the annotated text, news, hardly has. One with a
 * `before` counts for twice as much as that word, once that word's own line has
 * raised it.
 */
export const addTextShares = (
  sqlite: Database,
  shares: CamelShares,
  { counts, tokens }: WordCounts,
  first: ReadonlySet<string> = new Set(),
  everyday: ReadonlyArray<EverydayWord> = [],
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
    if (share !== undefined && share > 0) return share * tokens;
    if (isLine(row)) {
      const key = lookupKey(row.lemma);
      return (counts.get(key) ?? 0) * (known.has(key) ? ABSENT : 1);
    }
    if (share === 0) return row.frequency * UNSEEN;
    return kept(row) ? row.frequency : row.frequency * ABSENT;
  };
  const daily = new Set(everyday.map(({ lemma, pos }) => `${lemma}\t${pos}`));
  const commoner = new Map<string, string>(
    everyday.flatMap(({ lemma, pos, before }) =>
      before === undefined ? [] : [[`${lemma}\t${pos}`, before] as const],
    ),
  );
  const atLeast = (
    row: Row,
    passed: ReadonlySet<string> = new Set(),
  ): number => {
    const word = `${row.lemma}\t${row.pos}`;
    if (isLine(row) || !daily.has(word) || passed.has(word)) return 0;
    const before = commoner.get(word);
    const path = new Set([...passed, word]);
    return Math.max(
      EVERYDAY * tokens,
      ...rows
        .filter((other) => other.lemma === before && !isLine(other))
        .map(
          (other) =>
            Math.max(frequencyOf(other), atLeast(other, path)) * LINE_FIRST,
        ),
    );
  };
  const isFirst = (row: Row) =>
    isLine(row) && CONTENT.has(row.pos) && first.has(row.lemma);
  const commonest = sqlite.query<{ most: number | null }, [string, number]>(
    `SELECT MAX(e.frequency) AS most FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND e.id <> ?`,
  );
  sqlite.transaction(() => {
    for (const row of rows) {
      const frequency = Math.max(frequencyOf(row), atLeast(row));
      update.run(Math.round(frequency), row.id);
    }
    for (const row of rows.filter(isFirst)) {
      const most = commonest.get(lookupKey(row.lemma), row.id)?.most ?? 0;
      update.run(
        Math.max(
          Math.round(frequencyOf(row)),
          // At least one: nothing is before a word nobody counted either.
          Math.max(most, 1) * (row.pos === "PROPN" ? NAME_FIRST : LINE_FIRST),
        ),
        row.id,
      );
    }
  })();
};
