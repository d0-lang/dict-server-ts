import type { SentenceQuery } from "../common/reader.ts";
import {
  capitalisedInside,
  capitalisedNext,
  positionsOf,
  preceded,
  type Token,
  tokenize,
} from "../common/tokenize.ts";
import type { Capitals } from "../word/ownEntries.ts";

/**
 * A word clicked in a sentence of a language written with spaces, with the
 * sentence cut into words once: `clicked` are the indexes of the clicked
 * word among `tokens` (one, when the client says where).
 */
export type Sentence = SentenceQuery & {
  readonly tokens: ReadonlyArray<Token>;
  readonly clicked: ReadonlyArray<number>;
};

export const sentenceOf = (query: SentenceQuery): Sentence => {
  const { context, at, word, language } = query;
  const tokens = tokenize(context, language.code);
  return {
    ...query,
    tokens,
    clicked: positionsOf(tokens, word, language.code, { context, at }),
  };
};

/**
 * What the sentence says of the clicked word's capitals. In a language that
 * capitalises nouns (`context.capitalNouns`), a capital inside the sentence
 * makes it a noun, before another capital maybe a name, after a nominalizer
 * (`das Laufen`) a nominalized verb; in others, a name (`asName`).
 */
export const capitalsOf = (s: Sentence): Capitals => {
  const inside = capitalisedInside(s.context, s.tokens, s.clicked);
  const capitalInside = s.language.context.capitalNouns && inside;
  return {
    asName: inside && !capitalInside,
    capitalInside,
    capitalNext: capitalInside && capitalisedNext(s.tokens, s.clicked),
    nominalized:
      capitalInside &&
      preceded(s.tokens, s.clicked, new Set(s.language.context.nominalizers)),
  };
};
