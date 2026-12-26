import { Schema } from "effect";
import { doc, orDefault, strings } from "./fields.ts";

export const VerbPrefix = doc(
  Schema.Struct({
    prefixes: doc(
      strings,
      "The prefixes, in the order they are tried: the first that fits a word splits it, so a longer one goes before the one it starts with.",
    ),
    eitherAspect: orDefault(
      doc(
        strings,
        'Verbs that a prefix leaves imperfective in some words (Ukrainian `виходити` "to go out", from `ходити`) and not in others (`походити` "to walk for a while"): with one, the word is shown without an aspect.',
      ),
      [],
    ),
    unless: orDefault(
      doc(
        strings,
        'How words start that mean something else than their parts say: Ukrainian `пропав` is "disappeared", not `про-` and "to fall". They find nothing.',
      ),
      [],
    ),
  }),
  "Prefixes written onto a verb to say how or how long it is done, mostly to make it perfective (Ukrainian `почитати` \"to read for a while\", from `читати`), for which Wiktionary has few pages. A word without an entry that is one of these and a form of a verb is shown by its two parts, with a segment each: the verb's entries first, as perfective, then the prefix's (`по-`).",
);
export type VerbPrefix = typeof VerbPrefix.Type;
