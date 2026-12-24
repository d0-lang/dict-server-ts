import { Schema } from "effect";
import { doc, orDefault, strings } from "./fields.ts";

/** One word written onto another, before or after it. */
const Affix = Schema.Struct({
  notWith: orDefault(
    doc(
      strings,
      'Labels (`formGrammar.tagged`) the word it is written onto never has: with "me" on it a verb isn\'t "I" (Arabic `أعطني` is "give me!", its form `أعط` also "I give").',
    ),
    [],
  ),
  text: doc(Schema.String, "As the text writes it, without vowels (`و`)."),
  shows: doc(
    Schema.String,
    "The lemma of the entry that explains it, as its grammar-file line spells it (`وَـ`).",
  ),
  pos: Schema.optionalKey(
    doc(
      Schema.String,
      'Of the entries with that lemma, the part of speech to show (`DET` for `ـه` "his" on a noun, `PRON` for "him" on a verb), as a UD tag.',
    ),
  ),
  hosts: orDefault(
    doc(
      strings,
      "The parts of speech of the words it is written onto, as UD tags; empty for any.",
    ),
    [],
  ),
  hostStarts: orDefault(
    doc(
      Schema.String,
      "The letters the word starts with, any of them (the future `س` stands before `ي`, `ت`, `ن`, `أ`: `سيكتب`); empty for any.",
    ),
    "",
  ),
  share: doc(
    Schema.Finite,
    "How often a word is written with it, as a share of the word's own count: what a reading loses for each one it takes, against the word read whole.",
  ),
});

export const Attached = doc(
  Schema.Struct({
    before: doc(
      Schema.Array(Schema.Array(Affix)),
      "The words written before another, one list per place, from the outside in: at most one of each list, in this order (Arabic `و` or `ف`, then `ب`, `ل`, `ك` or `س`: `وبالقلم`).",
    ),
    after: doc(
      Schema.Array(Affix),
      "The words written after another, at most one (Arabic object and possessive pronouns: `كتابه`, `رأيتها`).",
    ),
    merged: orDefault(
      doc(
        Schema.Array(
          Schema.Tuple([Schema.String, Schema.String, Schema.String]),
        ),
        "[written, affix, start] triples: where an affix and the start of the word are spelled together otherwise (Arabic `لل` is `ل` and `ال`: `للكتاب`).",
      ),
      [],
    ),
    hostEnds: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            written: Schema.String,
            spelled: Schema.String,
            hosts: orDefault(strings, []),
          }),
        ),
        "How the word's end changes before an `after`: `written` there is `spelled` without it, for a word of one of `hosts` (Arabic `مدرسته` is `مدرسة` and `ه`; `كتبوه` is `كتبوا`). The word as written is tried too.",
      ),
      [],
    ),
    noneAfter: orDefault(
      doc(
        strings,
        'Starts of a word that takes no `after` (the Arabic article: `الكتاب` has no possessive), unless its headword starts so too (`اِلْتَقَطَ` "to pick up", `التقطه`).',
      ),
      [],
    ),
    splits: orDefault(
      doc(
        strings,
        'Parts of speech, as UD tags, whose entries give way to a split though the word is one of their forms: Wiktionary lists `فيه` as a form of `في`, which leaves out "it".',
      ),
      [],
    ),
    participles: orDefault(
      doc(
        strings,
        'Labels (`formGrammar.tagged`) of a verb\'s participles: a verb whose participle has an entry of its own comes after it, however common it is (`مشغول` is "busy", then "to occupy").',
      ),
      [],
    ),
    rarelyWhole: orDefault(
      doc(
        strings,
        'Labels (`formGrammar.tagged`) of forms that give way to a split spelled the same: Arabic `صديقي` is "my friend", hardly ever the dual "the two friends of". A form with another label too (dual and plural) gives way unless a noun comes next: `معلمي المدرسة` "the teachers of the school".',
      ),
      [],
    ),
  }),
  "Short words written onto the next or the last with nothing between them (Arabic `وبكتابه`: and, with, book, his; Hebrew works alike), which segmenters keep as one word. A word is read whole and split every way both the rest and the affixes' `hosts` allow, and the most common reading comes first (each reading's word by its count, times the `share` of every affix), with a segment for each part; the word's entries come before the affixes'. Needs word counts (`frequencywords`), which the importer counts by the same splits.",
);
export type Attached = typeof Attached.Type;
export type Affix = Attached["after"][number];
