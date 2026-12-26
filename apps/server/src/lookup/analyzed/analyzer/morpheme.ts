import type { Language } from "@dict/core/language";

/**
 * What a morphological analyzer (`analyzer.ts`) gives for a sentence: its
 * morphemes, each with its part of speech and base forms.
 */

export type Morpheme = {
  readonly surface: string;
  /** Where it starts and ends in the text, as UTF-16 indexes. */
  readonly start: number;
  readonly end: number;
  /**
   * Its part-of-speech tags joined with `-`, unset tags left out
   * (`動詞-非自立可能`); a fused morpheme's parts' joined with `+` (Kiwi's
   * `VV+EP`, `했`).
   */
  readonly pos: string;
  /**
   * Its base forms, from the language's `baseFields` (Kiwi's: of each of a
   * fused morpheme's parts), spelled as `baseSpellings` says, in that order,
   * without repeats.
   */
  readonly bases: ReadonlyArray<string>;
  /**
   * The surface, then as spelled by each later base form where it differs
   * from the first only in its head: `しれ` is also `知れ` (base `しれる`,
   * lemma `知れる`), so phrases written either way are found.
   */
  readonly spellings: ReadonlyArray<string>;
  /**
   * A `baseSpellings` rule spelled its base forms: the dictionary writes it
   * otherwise than the text (`에서` is `-에서`; `에서` alone is "Esau").
   */
  readonly respelled?: boolean;
  /** Its lemma's reading, from the language's `readingField` (`ニン` for `人` the counter), when the dictionary gives one. */
  readonly reading?: string;
  /** Labels for a form read inside it (`formLabels`: `ば form` for `行きゃ`). */
  readonly labels?: ReadonlyArray<string>;
  /** What it says when it is a verb made from another (`derivedLabels`). */
  readonly derived?: Derived;
  /** Its stem and its ending apart (`Piece.cut`), which take its place once it is reread. */
  readonly cut?: readonly [Morpheme, Morpheme];
};

/**
 * A verb the analyzer files under the one it is made from: `帰れる` (`own`)
 * is `帰る` (`from`), spelled as the text does, and its ending says `label`.
 */
export type Derived = {
  readonly label: string;
  readonly own: string;
  readonly from: string;
};

export type Analyzer = (text: string) => ReadonlyArray<Morpheme>;

/** A language's `context.analyzer`. */
export type AnalyzerSettings = NonNullable<Language["context"]["analyzer"]>;

/**
 * `pos` is one of `tags` or starts with one and a `-`. A fused morpheme's
 * tags (`VV+EP`) are each of its parts', so it is any of them.
 */
export const hasPos = (pos: string, tags: ReadonlyArray<string>): boolean =>
  pos
    .split("+")
    .some((part) =>
      tags.some((tag) => part === tag || part.startsWith(`${tag}-`)),
    );

/**
 * A run of text the analyzer read as one piece, with what it is made of:
 * Lindera's token, or Kiwi's tokens that share a span (`했` is `하` + `었`).
 */
export type Piece = {
  readonly surface: string;
  readonly start: number;
  readonly end: number;
  readonly pos: string;
  readonly parts: ReadonlyArray<{
    readonly base: string;
    readonly pos: string;
  }>;
  readonly reading?: string;
  readonly labels?: ReadonlyArray<string>;
  readonly derived?: Derived;
  /**
   * The same run as two pieces, when an ending that starts in the stem's last
   * syllable goes on after it: `만날|까요` (`만나` + `ᆯ까요`), `좋아해|요`.
   */
  readonly cut?: readonly [Piece, Piece];
};
