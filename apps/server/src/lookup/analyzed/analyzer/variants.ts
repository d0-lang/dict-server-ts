import type { AnalyzerSettings, Morpheme } from "./morpheme.ts";

/**
 * A run of text written otherwise, with where each of its letters came from
 * in the run as written (`from[i]`), one more for its end.
 */
type Variant = {
  readonly text: string;
  readonly from: ReadonlyArray<number>;
  /** Where katakana was read as hiragana, in the run as written. */
  readonly katakana: ReadonlyArray<{
    readonly start: number;
    readonly end: number;
  }>;
};

const KATAKANA_ON_HIRAGANA = /[\u30a1-\u30f6\u30fc]+(?=[\u3041-\u3096])/gu;

/**
 * `run` with every stretch mark as `ー`, and without them; each also, with
 * `katakana`, with katakana written onto hiragana as hiragana. None when the
 * run has nothing to write otherwise.
 */
const runVariants = (
  run: string,
  stretch: ReadonlySet<string>,
  katakana: boolean,
): ReadonlyArray<Variant> => {
  const chars = [...run];
  const hasStretch = chars.some((c) => stretch.has(c));
  const kana = new Set<number>();
  const spans: Array<{ start: number; end: number }> = [];
  if (katakana) {
    for (const m of run.matchAll(KATAKANA_ON_HIRAGANA)) {
      spans.push({ start: m.index, end: m.index + m[0].length });
      for (let i = m.index; i < m.index + m[0].length; i++) kana.add(i);
    }
  }
  if (!hasStretch && kana.size === 0) return [];
  const build = (mark: "keep" | "long" | "drop", hira: boolean): Variant => {
    let text = "";
    const from: Array<number> = [];
    let at = 0;
    for (const c of chars) {
      if (stretch.has(c) && mark === "drop") {
        at += c.length;
        continue;
      }
      const written =
        stretch.has(c) && mark === "long"
          ? "ー"
          : hira && kana.has(at) && c !== "ー"
            ? String.fromCharCode(c.charCodeAt(0) - 0x60)
            : c;
      for (let k = 0; k < written.length; k++) from.push(at);
      text += written;
      at += c.length;
    }
    from.push(at);
    return { text, from, katakana: hira ? spans : [] };
  };
  const marks = hasStretch
    ? (["keep", "long", "drop"] as const)
    : (["keep"] as const);
  const kanas = kana.size > 0 ? [false, true] : [false];
  return marks
    .flatMap((mark) => kanas.map((hira) => ({ mark, hira })))
    .filter(({ mark, hira }) => mark !== "keep" || hira)
    .map(({ mark, hira }) => build(mark, hira));
};

/**
 * Letters the analyzer didn't read as a word: unknown to it (Lindera's
 * `UNK`), or taken for symbols (UniDic's `記号` and `補助記号`, as it
 * takes kana it can't place: `ち`, the `っ` of `ず～っと`).
 */
const unreadLetters = (morphemes: ReadonlyArray<Morpheme>): number =>
  morphemes
    .filter(
      (m) => m.pos === "UNK" || m.pos === "" || /^(?:補助)?記号/.test(m.pos),
    )
    .reduce((n, m) => n + (m.surface.match(/\p{L}/gu)?.length ?? 0), 0);

/**
 * The morphemes of a variant, placed back in the text as written: each
 * spans the letters it was read from, and a dropped mark goes with the
 * morpheme before it.
 */
const mapBack = (
  morphemes: ReadonlyArray<Morpheme>,
  variant: Variant,
  original: string,
  offset: number,
): ReadonlyArray<Morpheme> =>
  morphemes.map((m, i) => {
    const start = i === 0 ? 0 : variant.from[m.start]!;
    const end =
      i === morphemes.length - 1 ? original.length : variant.from[m.end]!;
    const surface = original.slice(start, end);
    return {
      ...m,
      surface,
      start: offset + start,
      end: offset + end,
      spellings: [...new Set([surface, ...m.spellings])],
    };
  });

/**
 * The morphemes of `text` (`read` reads a text from 0), where a run of it
 * between spaces and punctuation reads better written otherwise
 * (`stretchMarks`, `katakanaAsHiragana`): that run as the variant reads it,
 * each morpheme spanning the letters it was read from (`ち～っと` for
 * `ちっと`), its surface as written, and the variant's spelling among its
 * spellings.
 */
export const variantReader =
  (
    settings: AnalyzerSettings,
    morphemesOf: (text: string, from: number) => ReadonlyArray<Morpheme>,
  ) =>
  (text: string): ReadonlyArray<Morpheme> => {
    const whole = morphemesOf(text, 0);
    if (settings.stretchMarks.length === 0 && !settings.katakanaAsHiragana) {
      return whole;
    }
    const stretch = new Set(settings.stretchMarks);
    // Letters, digits and stretch marks: a run ends at a space or any
    // other punctuation or symbol.
    const marks = [...stretch]
      .map((c) => c.replace(/[\\\]^-]/g, "\\$&"))
      .join("");
    const runs = [
      ...text.matchAll(new RegExp(`[\\p{L}\\p{M}\\p{N}${marks}]+`, "gu")),
    ].map((m) => ({ start: m.index, end: m.index + m[0].length }));
    let out = whole;
    for (const run of runs) {
      const original = text.slice(run.start, run.end);
      const variants = runVariants(
        original,
        stretch,
        settings.katakanaAsHiragana,
      );
      if (variants.length === 0) continue;
      // Only a run the whole analysis cuts at its edges can be replaced.
      if (
        whole.some(
          (m) =>
            (m.start < run.start && m.end > run.start) ||
            (m.start < run.end && m.end > run.end),
        )
      ) {
        continue;
      }
      let best = {
        unread: unreadLetters(morphemesOf(original, 0)),
        morphemes: undefined as ReadonlyArray<Morpheme> | undefined,
      };
      for (const variant of variants) {
        const morphemes = morphemesOf(variant.text, 0);
        const unread = unreadLetters(morphemes);
        const placed = mapBack(morphemes, variant, original, 0);
        // Katakana read as hiragana only for a casual word whose ending is
        // written in hiragana: one adjective or verb that takes two or more
        // of the katakana's letters into the hiragana (`ヤベえ`, `ダセえ` of
        // `クッソダセえ`), not a name the analyzer doesn't know and the
        // particle after it (`モリトたち`), nor a verb made of its last
        // letter (`スマホって` as `ほって`).
        const inflected = variant.katakana.every(({ start, end }) => {
          const m = placed.find((p) => p.start < end && p.end > end);
          return (
            m !== undefined &&
            m.start >= start &&
            end - m.start >= 2 &&
            /^(?:形容詞|動詞)/.test(m.pos)
          );
        });
        if (unread < best.unread && inflected)
          best = {
            unread,
            morphemes: mapBack(morphemes, variant, original, run.start),
          };
      }
      if (best.morphemes === undefined) continue;
      out = [
        ...out.filter((m) => m.end <= run.start),
        ...best.morphemes,
        ...out.filter((m) => m.start >= run.end),
      ];
    }
    return out;
  };
