import type { Word } from "../sentence.ts";
import {
  exactCount,
  isGrammarWord,
  isNounPlace,
  isOthersParticle,
  isParticleVerb,
  isPhrasal,
  isReflexiveSlot,
  type Matcher,
  type PhraseMatch,
  runMatches,
} from "./matcher.ts";
import type { Phrase } from "./phraseIndex.ts";

/** The words from `first` to `last` are the phrase's, but mean what each says, or belong to others. */
const isLiteral = (
  m: Matcher,
  phrase: Phrase,
  first: Word,
  last: Word,
): boolean => {
  // The noun of `turn the lights off` is no verb of `light off`.
  if (isPhrasal(m, phrase) && isNounPlace(m, first)) return true;
  if (isParticleVerb(m, phrase) && isOthersParticle(m, first)) return true;
  // `Może być.` is "OK, that will do"; `nie może być gorzki` is literal.
  if (
    phrase.interjection &&
    !m.interjectionsInside &&
    !(first.opensClause && last.endsClause)
  ) {
    return true;
  }
  const endsPart = () => last.endsPart(m.conjunctions);
  // `Ya está.` is "that's it"; `ya está en casa` is literal.
  if (phrase.clause && !endsPart()) return true;
  if (!m.bracket || !phrase.verbEntry) return false;
  // `Er kauft sich ein Eis`: no `sich einen`.
  const rest = phrase.tokens.slice(0, -1);
  return (
    (rest.every((_, p) => isReflexiveSlot(m, phrase, p)) &&
      isGrammarWord(m, last)) ||
    (!m.info(phrase.tokens.at(-1)!).verbLemma && !endsPart())
  );
};

/**
 * How `phrase` covers the context word `clicked` with all its words in a row
 * (`macht Spaß`), if it does.
 */
export const placeInARow = (
  m: Matcher,
  phrase: Phrase,
  clicked: Word,
): PhraseMatch | undefined => {
  const all = phrase.tokens.map((_, p) => p);
  for (const p of all) {
    // The clicked word is no placeholder's: `tēva` of `iet tēva pēdās` is `tēvs`.
    if (phrase.slots[p]) continue;
    const first = m.words[clicked.index - p];
    if (first === undefined || !runMatches(m, phrase, all, first)) continue;
    const placed = m.words.slice(first.index, first.index + all.length);
    if (isLiteral(m, phrase, first, placed.at(-1)!)) continue;
    return {
      phrase,
      contiguous: true,
      exact: exactCount(phrase, placed),
      placed,
    };
  }
  return undefined;
};
