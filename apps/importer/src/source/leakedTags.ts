import type { WiktextractEntry, WiktextractSense } from "./wiktextract.ts";

/**
 * wiktextract tags senses `obsolete` or `archaic` where Wiktionary says it of
 * something else: one gender of a headword (`das Pony`, "n or (obsolete) m"),
 * another stress (`судья`), the section before (`merito` "merit"). Such a tag
 * would hide a living word, so only a tag the line itself shows is kept.
 *
 * A label written after the headword with `{{lb}}` (`valenza`) leaves no trace
 * but a category, and categories spill over between sections just as tags do
 * (`zdeb` "fool"), so those few senses count as living.
 */

const OUT_OF_USE: ReadonlySet<string> = new Set(["obsolete", "archaic"]);

/** How a label says it; wiktextract reads "now rare" as `archaic`. */
const SAID = /obsolete|archaic|now rare/i;

const isTagged = (sense: WiktextractSense): boolean =>
  sense.tags?.some((tag) => OUT_OF_USE.has(tag)) === true;

/** The sense's own label or gloss ("Obsolete spelling of ...") says it. */
const saysItself = (sense: WiktextractSense): boolean =>
  [...(sense.raw_glosses ?? []), ...(sense.glosses ?? [])].some((text) =>
    SAID.test(text),
  );

/** A term label on the headword line (`{{tlb|it|obsolete}}`). */
const hasTermLabel = (entry: WiktextractEntry): boolean =>
  entry.head_templates?.some(
    (head) => head.name === "tlb" && SAID.test(JSON.stringify(head.args ?? "")),
  ) === true;

/**
 * The entry with only the `obsolete` and `archaic` tags its line shows: in the
 * sense's own label or gloss, or in a term label on the headword line.
 */
export const withoutLeakedTags = (
  entry: WiktextractEntry,
): WiktextractEntry => {
  const senses = entry.senses;
  if (senses?.some(isTagged) !== true || hasTermLabel(entry)) return entry;
  return {
    ...entry,
    senses: senses.map((sense) =>
      !isTagged(sense) || saysItself(sense)
        ? sense
        : { ...sense, tags: sense.tags!.filter((tag) => !OUT_OF_USE.has(tag)) },
    ),
  };
};
