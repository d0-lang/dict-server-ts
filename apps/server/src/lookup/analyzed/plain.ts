import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { loadEntries, type LookupResult } from "../common/entries.ts";
import { ownEntries } from "../word/ownEntries.ts";
import type { Click } from "./click.ts";
import { fitsParticle } from "./parts/pos.ts";

/** What a step's `PLAIN` stands for: the clicked word's own entries. */

/** The word's own entries as the plain lookup gives them, a misfitting line last (`plainLookup`). */
export const plainEntries = (c: Click): LookupResult =>
  plainLookup(c) ?? ownEntries(c.db, c.language, c.word);

/**
 * The plain lookup's entries, or undefined to leave them as they are. A
 * grammar-file line that can't be the particle or interjection the analyzer
 * reads at the piece (`fitsParticle`) goes last when it would come first:
 * `ねえ` the particle ("right?") is not `ねえ` the casual `ない`, nor the `ん`
 * of the filler `んんっ` the negative.
 */
export const plainLookup = (c: Click): LookupResult | undefined => {
  const upos = new Set(
    c.touched
      .flat()
      .filter((m) => m.start < c.piece.end && m.end > c.piece.start)
      .flatMap((m) => [...c.uposOf(m)]),
  );
  const ids = [...new Set(c.rows(c.word).map((row) => row.id))];
  const misfit = (id: number) => {
    const info = c.infoOf(id);
    return (
      info.sourcePos === GRAMMAR_SOURCE_POS && !fitsParticle(upos, info.pos)
    );
  };
  if (ids.length < 2 || !misfit(ids[0]!)) return undefined;
  return {
    entries: loadEntries(c.db, [
      ...ids.filter((id) => !misfit(id)),
      ...ids.filter(misfit),
    ]),
  };
};
