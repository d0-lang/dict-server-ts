import { Schema } from "effect";
import { doc, orDefault, FeatureName, strings } from "./fields.ts";

export const Headword = doc(
  Schema.Struct({
    labels: orDefault(
      doc(
        Schema.Array(FeatureName),
        "Grammar features shown as labels next to the headword (`f`, `anim`, `pf`), in this order. Features an article already shows are left out.",
      ),
      ["Gender", "Animacy", "Aspect", "Number", "Style"],
    ),
    labelSpellings: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        'How this language writes a feature value\'s label, where the shared one (`packages/core/src/features.ts`) doesn\'t suit its learners: Latvian names participles by their ending (`{ PresAct = "-ošs", Conv = "-ot" }`). `labels.toml` explains them under these spellings.',
      ),
      {},
    ),
    implied: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            features: doc(
              Schema.Record(Schema.String, Schema.String),
              'Feature values the entry has, every one (`{ NounClass = "Decl1" }`).',
            ),
            endings: orDefault(
              doc(
                strings,
                "Lemma endings, one of which the lemma must have (`is`); none: any lemma.",
              ),
              [],
            ),
            hides: doc(
              strings,
              'The feature values that then show no label (`["Decl1", "Masc"]`).',
            ),
          }),
        ),
        'Labels a word already tells, which don\'t show: an entry with every value of `features`, whose lemma ends in one of `endings`, shows none of the values in `hides`. Latvian shows a declension only where the lemma doesn\'t tell it, and a gender only where the declension doesn\'t (`galds` none, `sirds` `6th decl`, `puika` `m`): `{ features = { NounClass = "Decl4" }, hides = ["Decl4", "Fem"] }`.',
      ),
      [],
    ),
    romanized: orDefault(
      doc(
        Schema.Boolean,
        "A headword in Hangul that the dictionary gives no reading of is shown with its Revised Romanization, as Wiktionary writes it (`-ㄹ 거예요`: -l geoyeyo): the grammar file's lines, and the words only a supplement has.",
      ),
      false,
    ),
    otherSpellings: orDefault(
      doc(
        Schema.Boolean,
        "Show the lemma's other spelling beside it (`import.otherScriptTags`): the spelling the text uses first, the other in brackets (`学习 (學習)` in simplified text, `學習 (学习)` in traditional).",
      ),
      false,
    ),
    articles: Schema.optionalKey(
      doc(
        Schema.Struct({
          Masc: Schema.optionalKey(Schema.String),
          Fem: Schema.optionalKey(Schema.String),
          Neut: Schema.optionalKey(Schema.String),
          Com: Schema.optionalKey(Schema.String),
          Ptan: Schema.optionalKey(Schema.String),
        }),
        "The article a noun's lemma starts with, by gender (`Ptan`: plural-only nouns, which get none without it), for languages whose learners learn nouns with it (German `der Hund`). Several genders give `der/das Bonbon`. The gender is then not a label.",
      ),
    ),
    articlesBefore: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            gender: doc(
              Schema.Literals(["Masc", "Fem", "Neut", "Com"]),
              "The gender whose article changes.",
            ),
            article: doc(Schema.String, "The article it takes instead."),
            before: doc(
              Schema.String,
              "A regular expression, matched from the lemma's start, ignoring case: the words it takes it before.",
            ),
          }),
        ),
        "Articles that depend on how the word starts: Italian `lo` for `il` (`lo studente`, `lo/la stilista`), Spanish `el` for `la` (`el agua`). One that is another gender's in `articles` hides the gender, which then stays a label, and isn't used for a noun of both genders (`el/la árabe`).",
      ),
      [],
    ),
    otherArticles: orDefault(
      doc(
        strings,
        "Articles besides `articles` that a lemma may start with, which then gets none of its own and keeps its gender label (French `un`: `un contre un` `m`).",
      ),
      [],
    ),
    elision: Schema.optionalKey(
      doc(
        Schema.Struct({
          article: doc(
            Schema.String,
            "What every article is before a word that elides it, written onto the word (`l'`: `l'eau`).",
          ),
          before: doc(
            Schema.String,
            "A regular expression, matched from the lemma's start, ignoring case: the words the article elides before.",
          ),
          unsure: Schema.optionalKey(
            doc(
              Schema.String,
              "The same, for words whose spelling doesn't tell (French `h`): the word's `Elision` feature says (`import.featureCategories`), and one without it gets no article but the gender as a label.",
            ),
          ),
        }),
        "How `articles` elide before a vowel (French `l'eau`, `l'homme`, but `le héros`). The elided article is the same for every gender, so the gender stays a label.",
      ),
    ),
  }),
  "How the headword shows its grammar.",
);
