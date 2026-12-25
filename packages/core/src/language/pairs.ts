import { Schema } from "effect";
import { doc, orDefault } from "./fields.ts";

/**
 * The `pairs` table: a dictionary of the language in a target language other
 * than its record's `target` (`[pairs.lv]` makes `lv_lv`), or settings of the
 * record's own pair (`[pairs.en]` of English, whose own pair is `en_en`).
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
        "Senses keep the source's examples, without their citation: at most three each in a pair in its own language, and one short one with its translation in any other. Quotations from books and other works (Wiktionary's `quotation`) are left out.",
      ),
      false,
    ),
    grammarExamples: orDefault(
      doc(
        Schema.Boolean,
        "A grammar-file line's examples are shown as the sense's examples, not in its gloss: `if: a condition: if it rains (비가 오면)` is the gloss `if: a condition` and the example `비가 오면` \"if it rains\". An example has the line's word or another script than its English, so a note (`it (neuter)`) stays in the gloss. In a dictionary of a language in itself, the examples are what follows the last colon.",
      ),
      false,
    ),
    definitions: orDefault(
      doc(
        Schema.Boolean,
        'The glosses are definitions, sentences in the target language ("tāds, kas pārvietojas ātri"), not lists of short meanings. A derived word quotes its base\'s first definitions whole, where short parts would leave nothing ("tāds").',
      ),
      false,
    ),
    moreCommonThanSpelled: Schema.optionalKey(
      doc(
        Schema.Finite,
        "With word counts: how many times as common a word must be (each count over the square root of the word's number of forms) for lookups to rank it before a word spelled as the clicked form, which otherwise comes first (Latvian `laika` is `laiks` \"time\" before the dog breed `laika`). Written into the file's meta; without it, the spelled word always comes first. For a dictionary with many rare words whose lemma is a common word's form (Tēzaurs); Wiktionary's are mostly as common as the words they look like (German `damit`, Italian `cui`) or are a form's own entry (Latvian `tai` \"to that\"), so a Wiktionary pair leaves it out.",
      ),
    ),
    mostCommonFirst: orDefault(
      doc(
        Schema.Boolean,
        'With word counts: order a form\'s words by how common each is (its count over the square root of its number of forms), whichever is spelled as the form; names last, since the counts are of spellings. For a script that leaves the vowels out, where most words are spelled like forms of several others and the spelling tells nothing (Arabic `كبيرة`: "big", a form, before "major sin", the headword; `يكون` is `كان` "to be" before `كوّن` "to form"). Written into the file\'s meta.',
      ),
      false,
    ),
    labelSpellings: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        'How the pair writes a feature value\'s label, over `headword.labelSpellings`: in the target language, as its own dictionaries abbreviate it (`lv_lv`: `{ Masc = "v.", Dim = "dem." }`). Its `labels.<target>.toml` explains them under these spellings.',
      ),
      {},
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
