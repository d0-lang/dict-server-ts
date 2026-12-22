import type { UdPos } from "@dict/core/schema";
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
  /**
   * Its licence keeps its entries apart from Wiktionary's (KRDict, CC BY-SA
   * 2.0 KR): never merged into one by `supplementFirst`, whatever the
   * language sets.
   */
  readonly apart?: true;
  /**
   * With `supplementSenses`, its senses come before Wiktionary's and replace
   * none (Simple Wiktionary, which defines a word's common meanings in plain
   * words and lacks the rest), those of particles and prepositions too.
   */
  readonly before?: true;
  /**
   * Its part of speech, where a Wiktionary form of another word keeps it out
   * only if it is a headword or a form of the same part of speech: `거리낌`
   * the noun is added though it is a form of the verb `거리끼다`. None: any
   * Wiktionary form keeps it out (JMdict).
   */
  readonly pos?: UdPos;
  /** Written in kana as a rule (`writtenInKana`): Wiktionary may have it under its kana. */
  readonly kana?: boolean;
  /** Its first sense is written in kana as a rule (`無い` "nonexistent"), though maybe not the rest. */
  readonly kanaFirst?: boolean;
  /**
   * The kanji of a loanword under its katakana (`屯`, `噸` of `トン`), as
   * `lookupKey`s: forms of the Wiktionary entry that takes it too.
   */
  readonly rareKanji?: ReadonlyArray<string>;
  /**
   * Its kanji spellings only for search or written wrongly (JMdict's `sK`,
   * `rK`, …: `草` of `壮` そう), as `lookupKey`s: they find the word, but a
   * Wiktionary headword spelled so is another entry's word when that entry
   * writes it plainly (`草` くさ, そう "draft"), not this one's.
   */
  readonly oddSpellings?: ReadonlyArray<string>;
  /** How common its most common spelling or reading is (`priorityCount`); none for a word no list has. */
  readonly priority?: number;
};
