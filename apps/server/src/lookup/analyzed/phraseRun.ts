import { loadEntries, type LookupResult } from "../common/entries.ts";
import type { Click } from "./click.ts";
import { fusedEndingIds } from "./fusedEndings.ts";
import { type Part, splitResult } from "./parts/part.ts";
import { wordParts } from "./parts/wordParts.ts";
import { endOf, headOf, startOf, type Word } from "./words.ts";

/** A phrase or construction found in a language with spaces, and the text it takes. */
export type PhraseHit = {
  readonly ids: ReadonlyArray<number>;
  /** The words it runs over. */
  readonly span: ReadonlyArray<Word>;
  readonly from: number;
  /** Where it ends: before the endings of its last word, when that is in its base form. */
  readonly to: number;
  /** The spellings of the ending or particle it starts with (`-ㄹ`, `-을`); none for a phrase of whole words (`화가 나다`). */
  readonly lead?: ReadonlyArray<string>;
};

/** A part with where it is in the sentence, and the word it is from. */
type Placed = Part & {
  readonly from: number;
  readonly to: number;
  readonly word: Word;
};

/**
 * The answer for phrases in a language with spaces: the whole words they run
 * over, cut into parts, so that everything underlined can be picked. A
 * construction is one part, after the word it is said of: `갈` + ` 거예요`,
 * `벌` + `었` + `으면 좋겠` + `어요`. A phrase of whole words is above the
 * parts, as the word around a piece is (`화가 나다`, then `화`, `가`, `나`,
 * `셨`, `나요`). The parts are the same whichever word is clicked; the
 * answer opens on the one with the clicked word's head, whose own entries
 * follow the construction's.
 */
export const phraseRun = (
  c: Click,
  hits: ReadonlyArray<PhraseHit>,
): LookupResult => {
  // All of the clicked word too, which may run on past the construction
  // (`거예요` of `있는 거예요`, `거` + `예요`).
  const first = Math.min(startOf(hits[0]!.span[0]!), startOf(c.touched[0]!));
  const start =
    first - (/\S+$/u.exec(c.context.slice(0, first))?.[0].length ?? 0);
  const end = Math.max(
    endOf(c.touched.at(-1)!),
    ...hits.map((hit) => endOf(hit.span.at(-1)!)),
  );
  const words = c.words.filter((w) => startOf(w) >= start && endOf(w) <= end);
  const shown = new Set(hits.flatMap((hit) => hit.ids));
  const head = headOf(c.found, c.settings);
  const holds = (part: Placed, at: number) => part.from <= at && at < part.to;

  let parts = words.flatMap((word): ReadonlyArray<Placed> => {
    let at = startOf(word);
    return wordParts(c, word, shown, false).map((part) => {
      const from = at;
      at += part.text.length;
      return { ...part, from, to: at, word };
    });
  });
  for (const hit of hits) {
    if (hit.lead === undefined) continue;
    const stem = headOf(hit.span[0]!, c.settings);
    // A particle that is a word of its own (`에` of `급수에 따라`) is the
    // construction's start, not a word it is said of.
    const alone = stem.start === hit.from;
    const lead = new Set(
      hit.lead.flatMap((text) => c.rows(text).map((row) => row.id)),
    );
    // Its own ending, which the construction says it all of.
    parts = parts.map((part) =>
      part.word === hit.span[0]
        ? { ...part, ids: part.ids.filter((id) => !lead.has(id)) }
        : part,
    );
    const inside = parts.filter(
      (part) =>
        part.to > hit.from &&
        part.from < hit.to &&
        (alone || !holds(part, stem.start)),
    );
    if (inside.length === 0) continue;
    const from = inside[0]!.from;
    const to = inside.at(-1)!.to;
    const one: Placed = {
      text: c.context.slice(from, to),
      ids: [
        ...new Set([
          ...hit.ids,
          ...inside
            .filter((part) => part.word === c.found)
            .flatMap((part) => part.ids),
          // An ending written into its last syllable (`냈` of `해 냈다`:
          // `-어 내다`, then `-ㅆ-`) has no part of its own.
          ...fusedEndingIds(c, headOf(hit.span.at(-1)!, c.settings)),
        ]),
      ],
      from,
      to,
      word: inside[0]!.word,
    };
    parts = parts.flatMap((part) =>
      part === inside[0] ? [one] : inside.includes(part) ? [] : [part],
    );
  }
  const whole = hits
    .filter((hit) => hit.lead === undefined)
    .flatMap((hit) => hit.ids);
  const opens = parts.find((part) => holds(part, head.start)) ?? parts[0]!;
  const cut = parts.map((part, i): Part => ({
    // The space before a word goes with it: the texts join to the run.
    text: c.context.slice(i === 0 ? start : parts[i - 1]!.to, part.to),
    ids: part.ids,
    ...(part.form !== undefined ? { form: part.form } : {}),
    ...(part === opens ? { main: true } : {}),
  }));
  return splitResult(
    c.db,
    loadEntries(c.db, whole),
    cut,
    c.matchOf(start, end),
  );
};
