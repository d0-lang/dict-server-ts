import type { FormOfLink } from "./types.ts";

/** How weak a link is: a pointer or a marked spelling is weaker than a plain link. */
const weakness = (link: FormOfLink): number =>
  (link.pointer ? 1 : 0) + (link.marked ? 1 : 0);

/** One link per form and lemma; the strongest link to the same word wins. */
export const dedupeLinks = (links: ReadonlyArray<FormOfLink>) => {
  if (links.length < 2) return links;
  const byKey = new Map<string, FormOfLink>();
  for (const link of links) {
    const k = `${link.form}\u0000${link.lemma}`;
    const seen = byKey.get(k);
    if (seen === undefined || weakness(link) < weakness(seen)) {
      byKey.set(k, link);
    }
  }
  return [...byKey.values()];
};
