import { Schema } from "effect";
import { strings, doc, orDefault } from "./fields.ts";

export const Compounds = doc(
  Schema.Struct({
    linkers: doc(
      strings,
      'Linking elements between a modifier and the next part, tried in order; "" is a plain join.',
    ),
    nounLinkers: orDefault(
      doc(
        strings,
        "Of `linkers`, those that join a modifier to any noun (German `s`, `es`: `Arbeit|s|zeit`), so a modifier that is a noun's lemma scores with them as with a plain join; other linkers mostly mark a plural (`n`, `en`). For compounds of words, not of stems (no `stemEndings`).",
      ),
      [],
    ),
    droppedEndings: orDefault(
      doc(
        strings,
        "Endings a noun drops as a plain modifier (German `e`: `Schul|gebäude` is `Schule`, `Grenz|soldat` is `Grenze`, `Kontroll|funktion` is `Kontrolle`). For compounds of words, not of stems (no `stemEndings`).",
      ),
      [],
    ),
    verbStems: Schema.optionalKey(
      doc(
        Schema.Struct({
          endings: doc(
            strings,
            "Endings of an infinitive that its stem drops, the first it has (German `en`, then `n`: `kleb` of `kleben`, `wander` of `wandern`).",
          ),
          linkers: doc(
            strings,
            'Of `linkers`, those that may follow a verb stem ("" and German `e`).',
          ),
        }),
        "A verb joins a compound as its stem, the infinitive without its ending (`Wohn|zimmer`, `Kleb|e|streifen`, `Ausweich|stelle`), which is often no form of its own. For compounds of words, not of stems (no `stemEndings`).",
      ),
    ),
    stemEndings: Schema.optionalKey(
      doc(
        strings,
        "Endings a modifier drops before its linker, when modifiers are stems rather than words.",
      ),
    ),
    adjectiveEndings: Schema.optionalKey(
      doc(
        strings,
        "With `stemEndings`: endings of adjective forms, which a verb form needs to be a compound's head.",
      ),
    ),
  }),
  "Compound splitting, for words without an entry. Leave the table out for no splitting.",
);
