import { Schema } from "effect";
import { doc, orDefault } from "./fields.ts";

/**
 * The `pairs` table: a dictionary of the language in a target language other
 * than its record's `target` (`[pairs.lv]` makes `lv_lv`). Settings left out
 * are those of the record's own pair.
 */

/** Where a pair's entries come from. */
export const PAIR_SOURCES = ["wiktionary", "tezaurs"] as const;

/**
 * The file a pair's source is read from, as a dump snapshot stores it, for
 * a source other than the language's own dump file (`tezaurs_tei.xml.zip`).
 */
export const pairSourceFile = (
  source: (typeof PAIR_SOURCES)[number],
): string | undefined =>
  source === "tezaurs" ? "tezaurs_tei.xml.zip" : undefined;

export const Pair = doc(
  Schema.Struct({
    source: orDefault(
      doc(
        Schema.Literals(PAIR_SOURCES),
        "Where the entries come from: `wiktionary`, the English Wiktionary dump, or `tezaurs`, Tēzaurs.lv's dictionary file (`tezaurs_<edition>_tei.xml.zip`), whose definitions are in Latvian.",
      ),
      "wiktionary",
    ),
    grammarFiles: orDefault(
      doc(
        Schema.Boolean,
        "Whether the language's grammar, numerals and construction card files are read. They are written in the record's `target`, so a pair in another language leaves them out.",
      ),
      true,
    ),
    examples: orDefault(
      doc(
        Schema.Boolean,
        "Senses keep the source's examples, at most three each, without their citation.",
      ),
      false,
    ),
    relativeWords: orDefault(
      doc(
        Schema.Array(Schema.String),
        'Words that start a relative clause in the target language (`kas`, `kurš`). A short meaning that one of them follows is no meaning by itself: a derived word\'s base meaning ("tāds, kas ir skaists") leaves it out ("tāds").',
      ),
      [],
    ),
    glosses: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        'The glosses the importer writes, in the pair\'s target language, by their English text: each `import.derivedWords` rule\'s `gloss` ("verbal noun of"), and "reflexive of" of `import.reflexiveSuffix`. A pair whose target isn\'t English must give every one the record uses.',
      ),
      {},
    ),
  }),
  "A dictionary of the language in another target language (`[pairs.lv]` in Latvian's record is `lv_lv`).",
);
export type Pair = typeof Pair.Type;
