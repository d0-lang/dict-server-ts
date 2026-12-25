import { lookupKey } from "@dict/core/lookupKey";
import { grammarIds } from "../common/forms.ts";
import { type LookupResult, loadEntries } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import type { Click } from "./click.ts";
import { linesOfPos } from "./parts/pos.ts";

/**
 * In a language with spaces (`spacedWords`), a word the analyzer reads as one
 * morpheme fused of a stem and its endings (`빠른`: `빠르다` + `-ㄴ`;
 * `일어날`: `일어나다` + `-ㄹ`) can't be cut into parts, so the plain lookup
 * shows the stem's word alone. The endings carry meaning (`-ㄴ` makes it
 * describe the noun after it), so their entries follow the word's: each
 * ending by its grammar-file line, else its own entries. Entries already
 * shown stay where they are.
 */
export const withFusedEndings = (
  c: Click,
  result: LookupResult,
): LookupResult => {
  // Parts would hold them; entries outside any part come first.
  if (
    !c.settings.spacedWords ||
    c.found.length !== 1 ||
    result.segments !== undefined
  ) {
    return result;
  }
  const shown = new Set(result.entries.map((entry) => lookupKey(entry.lemma)));
  const added = loadEntries(c.db, fusedEndingIds(c, c.found[0]!)).filter(
    (entry) => !shown.has(lookupKey(entry.lemma)),
  );
  return added.length === 0
    ? result
    : { ...result, entries: [...result.entries, ...added] };
};

/** The entries of the endings fused into a stem (`-ㄹ` of `갈`): each by its grammar-file line, else its own. None for another morpheme. */
export const fusedEndingIds = (
  c: Click,
  m: Morpheme,
): ReadonlyArray<number> => {
  const { bases, pos } = m;
  if (!pos.includes("+") || bases.length < 2 || bases[0]!.startsWith("-")) {
    return [];
  }
  // What the endings are, without the stem: a particle's line for `난` (`나`
  // + `-ㄴ`), an ending's for `빠른`.
  const upos = c.uposOf({ ...m, pos: pos.split("+").slice(1).join("+") });
  const ids = bases.slice(1).flatMap((base) => {
    if (!base.startsWith("-")) return [];
    const lines = linesOfPos(c, upos, grammarIds(c.db, base));
    if (lines.length > 0) return lines;
    return c
      .rows(base)
      .filter((row) => lookupKey(row.lemma) === lookupKey(base))
      .map((row) => row.id);
  });
  return [...new Set(ids)];
};
