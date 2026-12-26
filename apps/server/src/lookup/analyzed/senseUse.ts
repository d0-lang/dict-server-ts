import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import type { Click } from "./click.ts";
import { hasPos, type Settings } from "./words.ts";

type Rule = Settings["senseUse"][number];
type Neighbour = NonNullable<Rule["after"]>[number];

/**
 * A grammar-file word with several jobs opens on the one its neighbours tell
 * (`senseUse`): `な` after an adjective is a feeling (`いいな`), not "don't"
 * (`行くな`), and `ない` there is "not", not "there isn't". Whichever step
 * answered, and whatever piece the browser cut.
 */
export const withSenseUse = (c: Click, result: LookupResult): LookupResult => {
  if (c.settings.senseUse.length === 0) return result;
  let changed = false;
  const entries = result.entries.map((entry) => {
    const rules = c.settings.senseUse.filter(
      (rule) => rule.line === entry.lemma && rule.pos === entry.pos,
    );
    if (rules.length === 0 || !isLine(c, entry)) return entry;
    const place = placeOf(c, entry.lemma);
    if (place === undefined) return entry;
    const rule = rules.find((r) => fits(r, place));
    const at = entry.senses.findIndex((sense) =>
      sense.glosses.join("; ").startsWith(rule?.sense ?? "\0"),
    );
    if (at <= 0) return entry;
    changed = true;
    const senses = [
      entry.senses[at]!,
      ...entry.senses.filter((_, i) => i !== at),
    ];
    return { ...entry, senses };
  });
  return changed ? { ...result, entries } : result;
};

/** Whether `entry` is a line of the grammar file. */
export const isLine = (c: Click, entry: LookupEntry): boolean =>
  c
    .rows(entry.lemma)
    .some(
      (row) =>
        row.sourcePos === GRAMMAR_SOURCE_POS &&
        row.lemma === entry.lemma &&
        row.pos === entry.pos,
    );

type Place = {
  readonly first: Morpheme;
  readonly before: Morpheme | undefined;
  readonly after: Morpheme | undefined;
};

/** Where the word of the line `lemma` stands: the morphemes the click touches that spell it, or are a form of it. */
const placeOf = (c: Click, lemma: string): Place | undefined => {
  const morphemes = c.words.flat();
  const key = lookupKey(lemma);
  const clicked = (i: number, end: number) =>
    morphemes[i]!.start < c.piece.end && end > c.piece.start;
  const run = (i: number): number | undefined => {
    const m = morphemes[i]!;
    if (m.bases.some((base) => lookupKey(base) === key)) return i;
    // Several morphemes that spell it (`なん|て`, `何|て`), in any spelling.
    let texts = [""];
    for (let k = i; k < Math.min(i + 3, morphemes.length); k++) {
      const next = morphemes[k]!;
      if (k > i && next.start !== morphemes[k - 1]!.end) return undefined;
      texts = texts.flatMap((text) =>
        [next.surface, ...next.bases].map((form) => text + form),
      );
      if (texts.some((text) => lookupKey(text) === key)) return k;
      // Written otherwise, as the dictionary knows it (`何て`).
      const written = c.context.slice(m.start, next.end);
      if (k > i && c.rows(written).some((row) => row.lemma === lemma)) return k;
    }
    return undefined;
  };
  // The one the piece is on, else one in the clicked word.
  const inWord = (i: number) => c.found.includes(morphemes[i]!);
  let place: Place | undefined;
  for (let i = 0; i < morphemes.length; i++) {
    const end = run(i);
    if (end === undefined) continue;
    const onPiece = clicked(i, morphemes[end]!.end);
    if (!onPiece && !(inWord(i) && place === undefined)) continue;
    const touching = (a: Morpheme | undefined, b: Morpheme | undefined) =>
      a !== undefined && b !== undefined && a.end === b.start;
    place = {
      first: morphemes[i]!,
      before: touching(morphemes[i - 1], morphemes[i])
        ? morphemes[i - 1]
        : undefined,
      after: touching(morphemes[end], morphemes[end + 1])
        ? morphemes[end + 1]
        : undefined,
    };
    if (onPiece) return place;
  }
  return place;
};

const isOneOf = (
  m: Morpheme | undefined,
  neighbours: ReadonlyArray<Neighbour>,
): boolean =>
  m !== undefined &&
  neighbours.some(
    (n) =>
      hasPos(m.pos, n.pos) &&
      (n.surface === undefined || n.surface.includes(m.surface)) &&
      (n.base === undefined ||
        m.bases.some((base) => n.base!.includes(base))) &&
      (n.inflected !== true || !m.bases.includes(m.surface)),
  );

const fits = (rule: Rule, { first, before, after }: Place): boolean =>
  (rule.itself === undefined || hasPos(first.pos, rule.itself)) &&
  (rule.clauseStart !== true || before === undefined) &&
  (rule.after === undefined || isOneOf(before, rule.after)) &&
  (rule.before === undefined || isOneOf(after, rule.before));
