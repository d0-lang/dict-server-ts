import type { WiktextractEntry, WiktextractSense } from "./wiktextract.ts";

/**
 * wiktextract tags senses `obsolete` or `archaic` where Wiktionary says it of
 * something else: one gender of a headword (`das Pony`, "n or (obsolete) m"),
 * another stress (`судья`), the section before (`merito` "merit"). Such a tag
 * would hide a living word, so only a tag the line itself shows is kept.
 *
 * A label written after the headword with `{{lb}}` (`чаяти`) leaves no trace
 * but its category, "terms with archaic senses". The other kind, "archaic
 * terms", comes from a term label, which is read directly; it spills over
 * between sections just as the tags do (`zdeb` "fool"), so it doesn't count.
 */

const OUT_OF_USE: ReadonlySet<string> = new Set(["obsolete", "archaic"]);

/**
 * How a label or gloss says it. wiktextract also reads "now rare" and
 * "Formerly standard spelling of ... which was deprecated" as `archaic`.
 */
const SAID =
  /obsolete|archaic|now rare|formerly standard|superseded|deprecated/i;

/** The category a label after the headword adds. */
const LABEL_CATEGORY = /terms with (?:obsolete|archaic) senses$/;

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

/** "Ukrainian terms with archaic senses", on the entry or one of its senses. */
const hasLabelCategory = (entry: WiktextractEntry): boolean =>
  [entry, ...(entry.senses ?? [])].some((level) =>
    level.categories?.some(
      (name) => typeof name === "string" && LABEL_CATEGORY.test(name),
    ),
  );

/**
 * The entry with only the `obsolete` and `archaic` tags its line shows: in the
 * sense's own label or gloss, in a term label on the headword line, or, when
 * no sense has a label that would explain it, in a label's category.
 */
export const withoutLeakedTags = (
  entry: WiktextractEntry,
): WiktextractEntry => {
  const senses = entry.senses;
  if (senses?.some(isTagged) !== true || hasTermLabel(entry)) return entry;
  if (hasLabelCategory(entry) && !senses.some(saysItself)) return entry;
  return {
    ...entry,
    senses: senses.map((sense) =>
      !isTagged(sense) || saysItself(sense)
        ? sense
        : { ...sense, tags: sense.tags!.filter((tag) => !OUT_OF_USE.has(tag)) },
    ),
  };
};
