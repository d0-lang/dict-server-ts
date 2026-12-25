import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { loadEntries, type LookupEntry } from "../common/entries.ts";
import { grammarIds } from "../common/forms.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import { type Answer, type Click, PLAIN } from "./click.ts";
import { derivedWord, morphemeParts } from "./parts/morphemeParts.ts";
import { type Part, splitResult } from "./parts/part.ts";
import { INFLECTING } from "./parts/pos.ts";
import { wholeIds } from "./parts/whole.ts";
import { endOf, hasPos, startOf } from "./words.ts";

/**
 * The word around the piece (`食べました` for `食`), or the piece itself read
 * as several morphemes (`新|幹線`): its own entries, underlining it when it
 * is more than the piece, then each morpheme as a part.
 */
export const aroundWord = (c: Click): Answer => {
  const { found } = c;
  const derived = derivedWord(c, found);
  const whole = derived ? [] : wholeIds(c, found, c.text);
  // Without the word's own entries there is nothing to show it by; with
  // spaces, its endings still say what they add (`허우적거리|며`: `-며`
  // "while", though the dictionary lacks the verb).
  if (whole.length === 0 && !derived) {
    if (!c.settings.spacedWords || found.length === 1) return PLAIN;
    const parts = morphemeParts(c, found, new Set());
    return parts.some((part) => part.ids.length > 0)
      ? splitResult(c.db, [], parts, c.matchOf(startOf(found), endOf(found)))
      : PLAIN;
  }
  const match = c.matchOf(startOf(found), endOf(found));
  const wholeEntries = loadEntries(c.db, whole);
  // A word the grammar file lists as a whole (`します`, "polite する"): its
  // line first, then the word's entries, as one piece. Not a line for a word
  // in kana that this one, in kanji, is only spelled like (`行けない` "can't
  // go", for `いけない` "must not").
  const spelled =
    found.length > 1
      ? grammarIds(
          c.db,
          lookupKey(c.text),
          (_, source) => source !== FormSource.Redirect,
        )
      : [];
  if (spelled.length > 0) {
    return {
      entries: [
        ...loadEntries(c.db, spelled),
        ...loadEntries(
          c.db,
          whole.filter((id) => !spelled.includes(id)),
        ),
      ].map((entry) => ({ ...entry, ...match })),
    };
  }
  if (found.length === 1) {
    return derived
      ? PLAIN
      : { entries: wholeEntries.map((entry) => ({ ...entry, ...match })) };
  }
  const split = morphemeParts(c, found, new Set(whole));
  if (derived && split.every((part) => part.ids.length === 0)) {
    return PLAIN;
  }
  // A word shown by its parts (`電化|製品`) opens on the clicked one.
  // So does a word on one of its auxiliary verbs or adjectives (`ほしい` of
  // `来て|ほしい`, `たがって` of `行き|たがって`), which look like words.
  const auxiliary = !derived && onAuxiliary(c, split, wholeEntries);
  const parts = derived || auxiliary ? clickedFirst(c, split) : split;
  // The word's entries are its head's, not the whole word's, when a form
  // ending closes the head (`並んで`: `並ぶ` [て form]) or the head has none
  // of its own (`飲ま` of `飲ませて`, `電流` of `過電流`): the client opens on
  // the part of the first entry in one, and can't pick a part without
  // entries.
  const head = split.find((part) => part.main === true);
  if (
    head !== undefined &&
    whole.length > 0 &&
    (head.form !== undefined || head.ids.length === 0 || auxiliary)
  ) {
    const at = split.indexOf(head);
    const moved = parts.map((part, k) =>
      k === at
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
          }
        : part,
    );
    return splitResult(c.db, [], moved, match);
  }
  return splitResult(c.db, wholeEntries, parts, match);
};

/**
 * Whether the piece is inside an auxiliary verb or adjective after the head,
 * or what follows a verb or adjective whole as the dictionary writes it
 * (`らしい` of `来る|らしい`), in a language without spaces. A particle or an
 * ending of the verb (`ました`, `ない`) isn't one: the word itself is what a
 * click on it asks for. Nor is a verb that the word's own entry has in it
 * (`する` of `勉強|する`).
 */
const onAuxiliary = (
  c: Click,
  parts: ReadonlyArray<Part>,
  whole: ReadonlyArray<LookupEntry>,
): boolean => {
  if (c.settings.spacedWords) return false;
  let at = startOf(c.found);
  let afterHead = false;
  let wholeHead = false;
  for (const part of parts) {
    const from = at;
    at += part.text.length;
    if (afterHead && c.piece.start >= from && c.piece.start < at) {
      const first = c.found.find((m) => m.start >= from);
      const before = c.context.slice(startOf(c.found), from);
      const lemmas = new Set(
        first?.bases.map((base) => lookupKey(before + base)),
      );
      const itself = whole.some(
        (entry) =>
          lemmas.has(lookupKey(entry.lemma)) ||
          // The dictionary may list the verb as the noun (`勉強` "to study").
          (!wholeHead && entry.pos === "VERB" && entry.lemma === before),
      );
      if (itself) return false;
      return (
        part.ids.length > 0 &&
        first !== undefined &&
        first.start === from &&
        (wholeHead || inflects(c, first))
      );
    }
    if (part.main === true) {
      const last = c.found.find((m) => m.end === at);
      afterHead = true;
      wholeHead =
        last !== undefined &&
        inflects(c, last) &&
        last.bases.includes(c.textOf([last]));
    }
  }
  return false;
};

const inflects = (c: Click, m: Morpheme): boolean =>
  ["VERB", "ADJ"].some((tag) => c.uposOf(m).has(tag));

/**
 * `parts` with the one that holds most of the clicked piece as `main`
 * (`製品` in `電化|製品`, `企業` for `中小企業`), unless it is one prefix
 * or suffix (`お` of `お|星|さま`, `たち` of `選手|たち`): the stem carries
 * the meaning then.
 */
const clickedFirst = (
  c: Click,
  parts: ReadonlyArray<Part>,
): ReadonlyArray<Part> => {
  const spans: Array<{ readonly from: number; readonly to: number }> = [];
  let at = startOf(c.found);
  for (const part of parts) {
    spans.push({ from: at, to: at + part.text.length });
    at += part.text.length;
  }
  const overlap = (k: number) =>
    Math.min(spans[k]!.to, c.piece.end) -
    Math.max(spans[k]!.from, c.piece.start);
  let clicked = -1;
  parts.forEach((_, k) => {
    if (overlap(k) > 0 && (clicked < 0 || overlap(k) > overlap(clicked))) {
      clicked = k;
    }
  });
  if (clicked < 0) return parts;
  // One morpheme that is a prefix or suffix; `製|品`, two of them, is a word.
  const inside = c.found.filter(
    (m) => m.start >= spans[clicked]!.from && m.end <= spans[clicked]!.to,
  );
  const affix =
    inside.length === 1 &&
    hasPos(inside[0]!.pos, [...c.settings.prefixes, ...c.settings.suffixes]);
  if (affix) return parts;
  return parts.map(({ main: _, ...part }, k) =>
    k === clicked ? { ...part, main: true } : part,
  );
};
