import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { grammarIds } from "../../common/forms.ts";
import type { Click } from "../click.ts";
import { fusedEndingIds } from "../fusedEndings.ts";
import { otherWordAfter } from "../grammarAfter.ts";
import {
  dictionaryWords,
  hasPos,
  headOf,
  startOf,
  type Word,
} from "../words.ts";
import { INFLECTING } from "./pos.ts";
import type { Part } from "./part.ts";
import { wholeIds } from "./whole.ts";
import { morphemeParts } from "./morphemeParts.ts";

/**
 * A word of a run over several words as parts: an inflected word the
 * dictionary has no headword for as written by its morphemes, with the
 * word's own entries in its head's part (`接続` with `接続する`, in
 * `接続|して|しまった`; `早かっ|た` in `早かった|な`, only a form of `早い`),
 * as a click inside it shows it; any other word as one part (`だった`,
 * `いけない`, `2900年`). The head's part is `main` when `main` is set. `shown` entries
 * are left out.
 */
export const wordParts = (
  c: Click,
  w: Word,
  shown: ReadonlySet<number>,
  main: boolean,
): ReadonlyArray<Part> => {
  // Endings the grammar file lists together as written are one part, with
  // that line alone: `인가요` "is it ...?", not `-이다` and `-ㄴ가요`.
  if (
    c.settings.spacedWords &&
    w.every((m) => m.bases.every((base) => base.startsWith("-")))
  ) {
    const lines =
      w.length > 1 || w[0]!.bases.length > 1
        ? grammarIds(c.db, `-${lookupKey(c.textOf(w))}`)
        : [];
    if (lines.length > 0) {
      const ids = lines.filter((id) => !shown.has(id));
      return [{ text: c.textOf(w), ids, ...(main ? { main } : {}) }];
    }
  }
  // Without spaces, the grammar file's line for the word as written first, as
  // a click on it alone shows it (`なかった`, not `ない` "nonexistent").
  const spelled =
    c.settings.spacedWords ||
    dictionaryWords(c.settings) ||
    w.length === 1 ||
    otherWordAfter(c, c.textOf(w), startOf(w))
      ? []
      : grammarIds(
          c.db,
          lookupKey(c.textOf(w)),
          (_, source) => source !== FormSource.Redirect,
        );
  const whole = [
    ...new Set([...spelled, ...wholeIds(c, w, c.textOf(w))]),
  ].filter((id) => !shown.has(id));
  // A verb or adjective in it (`し` of `接続|し|て`, the head a noun).
  const inflected = w.some((m) =>
    [...c.uposOf(m)].some((tag) => INFLECTING.has(tag)),
  );
  // In a language with spaces the endings carry the meaning a word of a
  // longer click needs (`처음|이니까`: `-니까` "because"; `돌리|면` "if"),
  // so a word with an ending after its head is split however the
  // dictionary lists it, as a word clicked alone is. Not one made with a
  // suffix or counter (`학|계`, `18|개월`).
  const headAt = w.indexOf(headOf(w, c.settings));
  const ending = w.some(
    (m, i) =>
      i > headAt &&
      !hasPos(m.pos, c.settings.suffixes) &&
      m.bases.some((base) => base.startsWith("-")),
  );
  // An ending fused of several is each of them, even alone, by its parts
  // rather than as written (`라는`: the copula with no letters + `-라는`
  // "called").
  if (
    c.settings.spacedWords &&
    w.length === 1 &&
    w[0]!.pos.includes("+") &&
    w[0]!.bases.every((base) => base.startsWith("-"))
  ) {
    const [part] = morphemeParts(c, w, shown);
    return [{ text: part!.text, ids: part!.ids, ...(main ? { main } : {}) }];
  }
  // A suffix the grammar file has a line for, of a word the dictionary has
  // only as a form of the word before it: `사람|들`, `-들` "more than one".
  const suffixed =
    !c.rows(c.textOf(w)).some((row) => row.source === FormSource.Lemma) &&
    w.some(
      (m, i) =>
        i > headAt &&
        hasPos(m.pos, c.settings.suffixes) &&
        m.bases.some((base) => grammarIds(c.db, base).length > 0),
    );
  const split = c.settings.spacedWords
    ? ending || suffixed
    : inflected &&
      !c.rows(c.textOf(w)).some((row) => row.source === FormSource.Lemma);
  if (w.length === 1 || !split) {
    // With spaces, one syllable of a stem and its ending shows both (`돼` of
    // `떠나야|돼`: `되다`, then `-어`).
    const ids =
      c.settings.spacedWords && w.length === 1
        ? [...new Set([...whole, ...fusedEndingIds(c, w[0]!)])]
        : whole;
    return [{ text: c.textOf(w), ids, ...(main ? { main } : {}) }];
  }
  const parts = morphemeParts(c, w, new Set([...shown, ...whole]));
  const head = parts.find((part) => part.main === true) ?? parts[0]!;
  return parts.map((withMain) => {
    const { main: _, ...part } = withMain;
    return withMain === head
      ? {
          ...part,
          ids: [...whole, ...part.ids],
          ...(part.form !== undefined
            ? {
                form: {
                  ...part.form,
                  ids: [
                    ...whole.filter((id) => INFLECTING.has(c.infoOf(id).pos)),
                    ...part.form.ids,
                  ],
                },
              }
            : {}),
          ...(main ? { main } : {}),
        }
      : part;
  });
};
