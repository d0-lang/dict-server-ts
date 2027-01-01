import type { FormOfLink } from "./types.ts";

/** How weak a link is: a pointer or a marked spelling is weaker than a plain link. */
const weakness = (link: FormOfLink): number =>
  (link.pointer ? 1 : 0) + (link.marked ? 1 : 0);

/**
 * One link per form and lemma; the strongest link to the same word wins. Two
 * as strong that spell the lemma differently keep no spelling (`written`).
 */
export const dedupeLinks = (links: ReadonlyArray<FormOfLink>) => {
  if (links.length < 2) return links;
  const byKey = new Map<string, FormOfLink>();
  for (const link of links) {
    const k = `${link.form}\u0000${link.lemma}`;
    const seen = byKey.get(k);
    if (seen === undefined) {
      byKey.set(k, link);
      continue;
    }
    // The kept link takes the other's meaning (`short for X: …`) if it has none.
    const [kept, other] =
      weakness(link) < weakness(seen) ? [link, seen] : [seen, link];
    const { written, ...rest } =
      kept.gloss === undefined && other.gloss !== undefined
        ? { ...kept, gloss: other.gloss }
        : kept;
    // A lemma's own label (`outOfUse`) and an `alt-of` sense hold whichever
    // link is kept.
    const merged = {
      ...rest,
      ...(other.outOfUse === true ? { outOfUse: true as const } : {}),
      ...(other.altOf === true ? { altOf: true as const } : {}),
    };
    byKey.set(
      k,
      written === undefined ||
        (weakness(link) === weakness(seen) && other.written !== written)
        ? merged
        : { ...merged, written },
    );
  }
  return [...byKey.values()];
};
