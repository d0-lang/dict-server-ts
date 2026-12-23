import { ownEntries } from "../word/ownEntries.ts";
import type { Sentence } from "./sentence.ts";

/** What a noun phrase opens with: `معلمي هذه المدرسة`, `ممثلي كل`, `لاعبي 5 فرق`. */
const NOMINAL: ReadonlySet<string> = new Set([
  "NOUN",
  "PROPN",
  "NUM",
  "DET",
  "PRON",
]);

/**
 * Whether the word after the clicked one, with no punctuation between, opens
 * a noun phrase, so that the clicked word may be the first of "the teachers
 * of the school" (`معلمي المدرسة`): a noun, with an article or none, but not
 * with "and", "in" or the like written onto it. A word with no entry is
 * taken for a name. An adjective doesn't count: `أستاذي العزيز` is "my dear
 * teacher".
 */
export const nounNext = (s: Sentence): boolean =>
  s.clicked.some((i) => {
    const next = s.tokens[i + 1];
    if (next === undefined || next.breakBefore) return false;
    const { entries, segments } = ownEntries(
      s.db,
      s.language,
      s.context.slice(next.start, next.end),
    );
    const [first] = entries;
    if (first === undefined) return true;
    const own = segments?.findIndex((part) => part.entries?.includes(0)) ?? 0;
    const before = segments?.slice(0, Math.max(0, own)) ?? [];
    return (
      NOMINAL.has(first.pos) &&
      before.every((part) =>
        part.entries?.every((k) => entries[k]!.pos === "DET"),
      )
    );
  });
