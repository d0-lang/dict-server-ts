import type { ImportEntry } from "../transform/types.ts";

/**
 * What an entry of a supplement (`supplements`: JMdict, KRDict) adds, if
 * Wiktionary has none of its `spellings`.
 */
export type SupplementEntry = {
  /** `lookupKey`s that, if any is a Wiktionary form, mean it has the word. */
  readonly spellings: ReadonlyArray<string>;
  /**
   * Its spellings and readings without a first or last particle: if
   * Wiktionary has any, the entry is that word and the particle, and is left
   * out.
   */
  readonly stems: ReadonlyArray<string>;
  /** One per part of speech, the headword's other spellings as `forms`. */
  readonly entries: ReadonlyArray<ImportEntry>;
  /** Written in kana as a rule (`writtenInKana`): Wiktionary may have it under its kana. */
  readonly kana?: boolean;
  /** Its first sense is written in kana as a rule (`無い` "nonexistent"), though maybe not the rest. */
  readonly kanaFirst?: boolean;
  /** How common its most common spelling or reading is (`priorityCount`); none for a word no list has. */
  readonly priority?: number;
};
