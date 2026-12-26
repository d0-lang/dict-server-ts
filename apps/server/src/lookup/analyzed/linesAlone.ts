import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { entryIdOf, type LookupResult } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import type { Click } from "./click.ts";
import { fitsParticle } from "./parts/pos.ts";
import { isLine } from "./senseUse.ts";
import { hasPos } from "./words.ts";

/** What the analyzer calls a particle or an auxiliary. */
const GRAMMAR_UPOS = new Set(["PART", "ADP", "AUX", "SCONJ", "CCONJ"]);

/**
 * Where the analyzer reads only particles and auxiliaries, and the grammar
 * file has a line for them, the lines are all that shows (`linesAlone`):
 * `で` has no Kansai や "to be", whose table lists it, nor the verb 出る, and
 * the `ん` of `見たんだ` no れ "the wind; five". So in each segment. An entry
 * that names a longer run (`朝が早い` for its `が`) stays.
 */
export const withLinesAlone = (
  c: Click,
  result: LookupResult,
): LookupResult => {
  if (c.settings.linesAlone === undefined) return result;
  const { entries, segments } = result;
  const lines = entries.map((entry) => {
    const id = entryIdOf(entry);
    return id === undefined
      ? isLine(c, entry)
      : c.infoOf(id).sourcePos === GRAMMAR_SOURCE_POS;
  });
  if (!lines.includes(true)) return result;
  // The lines for a longer run, and where in the context they stand: at the
  // end of the run, which may take in the word before (`見|てください`).
  const runs = entries.flatMap(({ lemma, match, pos }, index) => {
    if (match?.length !== 1 || !lines[index] || !GRAMMAR_UPOS.has(pos)) {
      return [];
    }
    const text = match[0]!;
    const at = c.context.lastIndexOf(text, c.piece.start);
    const lead = Array.from(text).findIndex((_, k) =>
      c.rows(text.slice(k)).some((row) => row.lemma === lemma),
    );
    return at < 0 || lead < 0
      ? []
      : [
          {
            index,
            lemma: lookupKey(lemma),
            start: at + lead,
            end: at + text.length,
          },
        ];
  });
  /**
   * A verb that is part of a line: the `なり` of `行かなければなりません`.
   * Not one that starts it: `いる` alone is as well the verb (`兄弟がいる`).
   */
  const isVerbInLine = (m: Morpheme): boolean =>
    hasPos(m.pos, c.settings.linesAlone!.verbs) &&
    runs.some(({ start, end }) => start < m.start && m.end <= end);
  const morphemesIn = (start: number, end: number) =>
    c.words.flat().filter((m) => m.start < end && m.end > start);
  const isGrammar = (start: number, end: number): boolean => {
    const inside = morphemesIn(start, end);
    return (
      inside[0]?.start === start &&
      inside.at(-1)!.end === end &&
      inside.every((m) => {
        const upos = [...c.uposOf(m)];
        return (
          isVerbInLine(m) ||
          (upos.length > 0 && upos.every((tag) => GRAMMAR_UPOS.has(tag)))
        );
      })
    );
  };
  // They stand for their parts (`ん` of `んだ` "explains"), and for the words
  // spelled like them (`んだ` "that's right").
  const grammarRuns = runs.filter(({ start, end }) => isGrammar(start, end));
  const inGrammarRun = (m: Morpheme): boolean =>
    grammarRuns.some(({ start, end }) => start <= m.start && m.end <= end);
  /** Those of `own` the lines at `[start, end)` make superfluous. */
  const superfluous = (
    start: number,
    end: number,
    own: ReadonlyArray<number>,
  ): ReadonlyArray<number> => {
    const inside = morphemesIn(start, end);
    if (!isGrammar(start, end)) return [];
    const formsOf = (m: Morpheme) => [m.surface, ...m.bases].map(lookupKey);
    // A line of another kind is not what stands there: `ただ` the noun, nor
    // `ねえ` the casual `ない` for the particle.
    const isExplained = (m: Morpheme) =>
      inGrammarRun(m) ||
      own.some((i) => {
        const { lemma, pos } = entries[i]!;
        return (
          lines[i] &&
          GRAMMAR_UPOS.has(pos) &&
          fitsParticle(c.uposOf(m), pos) &&
          formsOf(m).some((form) => lookupKey(lemma).includes(form))
        );
      });
    if (!inside.some(isExplained)) return [];
    // The word of a morpheme without a line stays (`たがる`).
    const left = new Set(
      inside.filter((m) => !isExplained(m)).flatMap(formsOf),
    );
    // Only what is spelled like it: `好き` for the `なん` of `好きなんだ` stays.
    const spelled = new Set(
      [c.context.slice(start, end), ...inside.flatMap(formsOf)]
        .flatMap(c.rows)
        .map(({ lemma, pos }) => `${lemma} ${pos}`),
    );
    const whole = inside.every(inGrammarRun);
    return own.filter((i) => {
      const { lemma, pos } = entries[i]!;
      if (runs.some(({ index }) => index === i)) return false;
      // In a longer line, neither the line of another kind (`ん` "not" in
      // `んだ`) nor the end of the line (`いけない` "must not" in
      // `ないといけない` "must").
      if (whole && inside.some(isVerbInLine)) {
        const key = lookupKey(lemma);
        if (grammarRuns.some((run) => run.lemma.endsWith(key))) return true;
      }
      if (lines[i]) {
        return whole && inside.every((m) => !fitsParticle(c.uposOf(m), pos));
      }
      return !left.has(lookupKey(lemma)) && spelled.has(`${lemma} ${pos}`);
    });
  };
  const dropped = new Set<number>();
  entries.forEach(({ lemma, match }, i) => {
    const key = lookupKey(lemma);
    if (
      !lines[i] &&
      match !== undefined &&
      grammarRuns.some((run) => run.lemma === key)
    ) {
      dropped.add(i);
    }
  });
  if (segments === undefined) {
    const own = [...entries.keys()].filter(
      (i) => entries[i]!.match === undefined,
    );
    for (const i of superfluous(c.piece.start, c.piece.end, own)) {
      dropped.add(i);
    }
  } else {
    const run = segments.map(({ text }) => text).join("");
    let start = c.context.lastIndexOf(run, c.piece.start);
    if (start < 0) return result;
    const kept = new Set<number>();
    for (const { text, entries: own = [] } of segments) {
      const end = start + text.length;
      const extra = superfluous(start, end, own);
      for (const i of own) (extra.includes(i) ? dropped : kept).add(i);
      start = end;
    }
    for (const i of kept) dropped.delete(i);
  }
  if (dropped.size === 0) return result;
  const left = entries.flatMap((_, i) => (dropped.has(i) ? [] : [i]));
  return {
    entries: left.map((i) => entries[i]!),
    ...(segments === undefined
      ? {}
      : {
          segments: segments.map((segment) =>
            segment.entries === undefined
              ? segment
              : {
                  ...segment,
                  entries: segment.entries
                    .filter((i) => !dropped.has(i))
                    .map((i) => left.indexOf(i)),
                },
          ),
        }),
  };
};
