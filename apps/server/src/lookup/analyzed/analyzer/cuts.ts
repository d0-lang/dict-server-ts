import type { AnalyzerSettings, Morpheme } from "./morpheme.ts";

/**
 * `morphemes` of `text` with the runs the analyzer always cuts wrong
 * (`cuts`: `おかけ|して`, which UniDic reads as 置か + 決して) read in the parts
 * the language gives, each by itself. A run that is only a piece of other
 * morphemes, or already cut so, is left alone.
 */
export const withCuts = (
  text: string,
  morphemes: ReadonlyArray<Morpheme>,
  cuts: AnalyzerSettings["cuts"],
  morphemesOf: (text: string, from: number) => ReadonlyArray<Morpheme>,
): ReadonlyArray<Morpheme> => {
  let out = morphemes;
  for (const cut of cuts) {
    const parts = cut.split("|");
    const run = parts.join("");
    for (
      let start = text.indexOf(run);
      start >= 0;
      start = text.indexOf(run, start + run.length)
    ) {
      const end = start + run.length;
      const starts = new Set(out.map((m) => m.start));
      const ends = new Set(out.map((m) => m.end));
      if (!starts.has(start) || !ends.has(end)) continue;
      let from = start;
      const places = parts.map((part) => {
        const place = { part, from };
        from += part.length;
        return place;
      });
      if (places.every((place) => starts.has(place.from))) continue;
      out = [
        ...out.filter((m) => m.end <= start),
        ...places.flatMap((place) => morphemesOf(place.part, place.from)),
        ...out.filter((m) => m.start >= end),
      ];
    }
  }
  return out;
};
