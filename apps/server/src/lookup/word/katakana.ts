import { hiragana } from "@dict/core/kana";
import { cleanWord } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";

/** A word written in katakana alone (`タマ`, `ワクワク`). */
const KATAKANA = /^[\p{Script=Katakana}ー]+$/u;

/**
 * A word written in katakana with no entry of its own, by its hiragana
 * spelling (`katakanaWords`): a native word written in katakana for slang or
 * emphasis (`タマ`, under `たま`: `玉`, `球`, `魂`), which the dictionary
 * lists in kanji and hiragana only. Undefined when the word has entries
 * (`ネコ`), isn't katakana alone, or is one letter.
 */
export const katakanaResult = (
  enabled: boolean,
  word: string,
  whole: LookupResult,
  lookup: (spelling: string) => LookupResult,
): LookupResult | undefined => {
  // Composed, so `ハ` + the combining voicing mark is `バ`.
  const written = cleanWord(word);
  const spelling = hiragana(written);
  if (
    !enabled ||
    whole.entries.length > 0 ||
    !KATAKANA.test(written) ||
    // One letter is a piece the segmenter cut from a longer word (`ク` of
    // `クク…`), not a word written so.
    [...written].length < 2 ||
    // `ー` alone has no hiragana spelling.
    spelling === written
  ) {
    return undefined;
  }
  const found = lookup(spelling);
  return found.entries.length > 0 ? found : undefined;
};
