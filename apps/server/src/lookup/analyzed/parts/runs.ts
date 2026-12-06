import { lookupKey } from "@dict/core/lookupKey";
import { grammarIds } from "../../common/forms.ts";
import type { Click } from "../click.ts";
import type { Word } from "../words.ts";

/** Runs of morphemes shown as one part: endings the grammar file lists together, and words the dictionary has. */

/**
 * Endings after the head that the grammar file lists together, as one part:
 * the longest run from `from` whose spelling has a line (`なかっ|た` is
 * `なかった`, "past of ない"), or whose last morpheme in its base form does
 * (`て|おい` is `ておく`, `て|い` is `ている`). Not by a base form that the
 * ending only adds to, since it then says more than its base: `たら` is `た`
 * and "if", so `なかっ|たら` is not `なかった`. Undefined when no run of two
 * or more has one.
 */
export const endingGroup = (
  c: Click,
  w: Word,
  from: number,
):
  { readonly end: number; readonly ids: ReadonlyArray<number> } | undefined => {
  for (let end = w.length; end >= from + 2; end--) {
    const run = w.slice(from, end);
    const rest = run
      .slice(1, -1)
      .map((m) => m.surface)
      .join("");
    // The first ending also by its base form: `で|い` is `ている`.
    const befores = [
      ...new Set([run[0]!.surface, ...run[0]!.bases].map((f) => f + rest)),
    ];
    const last = run.at(-1)!;
    const bases = last.bases.filter(
      (base) => last.surface === base || !last.surface.startsWith(base),
    );
    for (const before of befores) {
      for (const form of [last.surface, ...bases].map((f) => before + f)) {
        const ids = grammarIds(c.db, lookupKey(form));
        if (ids.length > 0) return { end, ids };
      }
    }
  }
  return undefined;
};

export const NONE: ReadonlyMap<
  number,
  { readonly end: number; readonly ids: ReadonlyArray<number> }
> = new Map();

/**
 * Runs of two or more morphemes from `from` on that the dictionary has as
 * a word (`製|品` is `製品`, a spelling of `制品`), by where each starts.
 * Found from the word's end, the longest first, since a compound ends in
 * its head: `日本|国内`, not `日本国|内`; `帽子屋|さん`.
 */
export const knownRuns = (
  c: Click,
  w: Word,
  from: number,
): ReadonlyMap<
  number,
  { readonly end: number; readonly ids: ReadonlyArray<number> }
> => {
  const runs = new Map<
    number,
    { readonly end: number; readonly ids: ReadonlyArray<number> }
  >();
  let end = w.length;
  while (end - from >= 2) {
    let found = false;
    for (let start = from; start <= end - 2; start++) {
      const text = w
        .slice(start, end)
        .map((m) => m.surface)
        .join("");
      const ids = c.rows(text).map((row) => row.id);
      if (ids.length > 0) {
        runs.set(start, { end, ids: [...new Set(ids)] });
        end = start;
        found = true;
        break;
      }
    }
    if (!found) end--;
  }
  return runs;
};
