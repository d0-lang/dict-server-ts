import { lookupKey } from "@dict/core/lookupKey";
import { Effect, Stream } from "effect";
import { ImportError } from "../errors.ts";
import { openInput } from "./input.ts";

/**
 * Word counts from Hermit Dave's FrequencyWords (`<code>_full.txt`, from the
 * OpenSubtitles 2018 corpus, CC BY-SA 4.0; `supplements`): one `word count`
 * per line, lowercased, most common first. Spellings with the same
 * `lookupKey` add up, since lookups can't tell them apart.
 */
export type WordCounts = {
  /** Occurrences by `lookupKey`. */
  readonly counts: ReadonlyMap<string, number>;
  /** Every occurrence counted, for the file's `meta`. */
  readonly tokens: number;
};

/** A line's word and count, or undefined for a line that isn't one. */
export const parseCountLine = (
  line: string,
): readonly [string, number] | undefined => {
  const space = line.lastIndexOf(" ");
  if (space <= 0) return undefined;
  const count = Number(line.slice(space + 1));
  if (!Number.isInteger(count) || count <= 0) return undefined;
  return [line.slice(0, space), count];
};

/** The word counts in `input` (plain or .gz, local or a URL). */
export const readWordCounts = (input: string) =>
  Effect.gen(function* () {
    const counts = new Map<string, number>();
    let tokens = 0;
    yield* openInput(input).pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.sync(() => {
          const parsed = parseCountLine(line);
          if (parsed === undefined) return;
          const [word, count] = parsed;
          const key = lookupKey(word);
          counts.set(key, (counts.get(key) ?? 0) + count);
          tokens += count;
        }),
      ),
    );
    if (counts.size === 0) {
      return yield* Effect.fail(
        new ImportError({
          message: `${input} has no word counts (lines of "word count")`,
        }),
      );
    }
    return { counts, tokens } satisfies WordCounts;
  });
