import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { Click } from "../click.ts";
import { hasPos, headOf, startOf, type Word } from "../words.ts";

/**
 * Words the dictionary writes with a space between them, written without one
 * (`spacedWords`): `떠나야돼` for `-어야 되다`, `신경쓰다` for `신경 쓰다`.
 */

/** Most words after the ending that a construction is looked for over (`-ㄹ 수 있다`). */
const MAX_AFTER = 3;

/**
 * The constructions that start at the ending of `before` and run over the
 * words after it, the last in its base form: `-어야 되다` over `떠나야|돼`,
 * `-을 수 있다` over `할|수|있다`, `-어 있다` over `들어|있다`; the longest
 * found. `after` holds each word as written, and its head's base forms.
 */
export const builtOnto = (
  c: Click,
  before: Word[number],
  after: ReadonlyArray<{
    readonly text: string;
    readonly bases: ReadonlyArray<string>;
  }>,
): ReadonlyArray<number> => {
  const ending = before.bases.at(-1);
  if (!c.settings.spacedWords || ending?.startsWith("-") !== true) return [];
  const leads = [ending, ...(c.settings.leadSpellings[ending] ?? [])];
  for (let size = Math.min(MAX_AFTER, after.length); size >= 1; size--) {
    const words = after.slice(0, size - 1).map((w) => w.text);
    const ids = leads.flatMap((lead) =>
      after[size - 1]!.bases.flatMap((base) =>
        c
          .rows([lead, ...words, base].join(" "))
          .filter(
            (row) =>
              row.lemma.startsWith("-") ||
              c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS,
          )
          .map((row) => row.id),
      ),
    );
    // The grammar file's line before a dictionary's entry of the same.
    const line = (id: number) =>
      Number(c.infoOf(id).sourcePos === GRAMMAR_SOURCE_POS);
    if (ids.length > 0) {
      return [...new Set(ids)].sort((a, b) => line(b) - line(a));
    }
  }
  return [];
};

/** The dictionary's entries for words written together, joined or with the space it puts there (`말씀드리다`, `신경 쓰다`). */
export const writtenTogether = (
  c: Click,
  words: ReadonlyArray<Word>,
): ReadonlyArray<number> => {
  if (!c.settings.spacedWords || words.length < 2) return [];
  const last = words.at(-1)!;
  const head = headOf(last, c.settings);
  // An ending or particle is no word of a compound.
  if (words.some((w) => w[0]!.bases[0]?.startsWith("-") === true)) return [];
  const before = words.slice(0, -1).map((w) => c.textOf(w));
  // A number and what it counts are two words (`두시` "two o'clock" is no
  // `두시` "douchi"), unless the whole is a number (`열여섯`).
  const number =
    hasPos(words[0]![0]!.pos, c.settings.numbers) ||
    c.uposOf(words[0]![0]!).has("NUM") ||
    c.settings.numberWords.includes(before[0]!);
  const prefix = c.context.slice(startOf(last), head.start);
  return [
    ...new Set(
      head.bases
        .filter((base) => !base.startsWith("-"))
        .flatMap((base) =>
          ["", " "].flatMap((space) =>
            c
              .rows([...before, prefix + base].join(space))
              .filter(
                (row) =>
                  c.uposOf(head).has(row.pos) && (!number || row.pos === "NUM"),
              ),
          ),
        )
        .map((row) => row.id),
    ),
  ];
};
