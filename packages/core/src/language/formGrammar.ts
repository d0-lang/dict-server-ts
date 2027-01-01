import { Schema } from "effect";
import { strings, doc, orDefault } from "./fields.ts";

export const FormGrammar = doc(
  Schema.Struct({
    cases: doc(
      Schema.Record(Schema.String, Schema.String),
      'Wiktionary\'s case tags and their labels, in the order labels list them (`{ nominative = "nom", genitive = "gen" }`). Grammar-file lines use the labels too.',
    ),
    numbers: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        'Wiktionary\'s number tags and their labels (`{ singular = "sg", plural = "pl" }`).',
      ),
      {},
    ),
    pos: orDefault(
      doc(
        strings,
        "wiktextract parts of speech whose table forms keep their case and number (`noun`, `name`).",
      ),
      ["noun", "name"],
    ),
    onlyAfterPreposition: orDefault(
      doc(
        strings,
        "Cases (keys of `cases`) a noun is in only after a preposition (`prepositional`): with none before it, a construction card asking whether a noun can be in another case than its slot's doesn't count them.",
      ),
      [],
    ),
    onlyUnlikeNominative: orDefault(
      doc(
        strings,
        'Cases (keys of `cases`) a form isn\'t labelled with where it is the nominative of the same number too: Polish `psy` "dogs" is the vocative plural as well, as every nominative plural is, which tells a reader nothing; `kobieto` "woman!" stays `voc sg`.',
      ),
      [],
    ),
    quantifiers: orDefault(
      doc(
        strings,
        "Words that count without being numbers, as written: the noun after one is in the genitive though the preposition before takes the accusative (Polish `za kilka minut`, as `za pięć minut`).",
      ),
      [],
    ),
    smallNumbers: orDefault(
      doc(
        strings,
        "Numbers a noun is in another form after than a plural adjective between them says, as written: Russian `две новые трубы` (`трубы́`, gen sg, not `тру́бы`), Ukrainian `дві нові книжки` (`кни́жки`, as the genitive is said).",
      ),
      [],
    ),
    endingTags: Schema.optionalKey(
      doc(
        Schema.Struct({
          pos: strings,
          unless: doc(strings, "Rows with one of these tags get none."),
          endings: doc(
            Schema.Record(Schema.String, strings),
            "The tag, and the endings of the forms that get it.",
          ),
        }),
        "A tag wiktextract loses from a language's tables, read from how the row's form ends, for `tagged`: Polish verb tables tag the third person only, and `piszesz` and `pisałaś` are the second by their endings.",
      ),
    ),
    tagged: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(
              strings,
              "wiktextract parts of speech whose table forms get these labels (`noun`).",
            ),
            tags: doc(
              Schema.Record(Schema.String, Schema.String),
              'Wiktionary tags and the label a form with one shows (`{ plural = "plural" }`). A key may name several tags, all of which the row must have (`"imperfect indicative" = "past"`), and the key with the most tags wins. A label must not be one the language\'s headwords show for something else (German `pl` is "plural only", on `Eltern`).',
            ),
            skip: orDefault(
              doc(
                strings,
                "Tags whose rows are left out, as if the table had no such row: Russian `participle`, as `сде́ланный` is a past participle, not the past (`сде́лал`).",
              ),
              [],
            ),
            notBothAspects: orDefault(
              doc(
                strings,
                "Labels a verb of both aspects doesn't get: its table has its present forms once, tagged as the perfective's future, and they are the present too (Ukrainian `рекомендую` \"I recommend\").",
              ),
              [],
            ),
            rather: orDefault(
              doc(
                strings,
                'Tags (or several, as in `tags`) whose rows count only for a form with no other row: Italian `subjunctive`, as `parli` is "you speak" first.',
              ),
              [],
            ),
            joined: orDefault(
              doc(
                Schema.Boolean,
                'A form\'s labels are one, joined by `/` in the order of `tags`: Spanish `hablaba` is `1st person/3rd person`. Its parts are explained each (`["form:I"]`).',
              ),
              false,
            ),
            onLemma: orDefault(
              doc(
                Schema.Boolean,
                'The headword gets the labels of its own rows too, for a language whose headword is an inflected form: Arabic `كتب` is "he wrote", `3rd person m`.',
              ),
              false,
            ),
            partly: Schema.optionalKey(
              doc(
                Schema.String,
                'A form with rows that have none of the tags still gets the label, after this: Spanish `manda`, "he sends" and "send!", is `or command`. Without it, it gets none.',
              ),
            ),
            variants: orDefault(
              doc(
                Schema.Boolean,
                'A row that is one of several spellings of its cell counts against a label too, which it doesn\'t without it (`Freunde` beside `Freund`): German `erinnere`, beside `erinnre`, is "I remind" and "remind!".',
              ),
              false,
            ),
            lemma: Schema.optionalKey(
              doc(
                Schema.String,
                "The lemma's label, where the entry has a table: Russian `inf`. Without it, the lemma gets none.",
              ),
            ),
            onCards: orDefault(
              doc(
                strings,
                'The labels (of `tags`) that a construction card shows too when its verb has only them (`voy a viajar`: `1st person`). Not "he" or "they", which its verb is in where nobody does it (`c\'è`, "there is").',
              ),
              [],
            ),
          }),
        ),
        "Labels with no case on a part of speech's table forms (or its headword line's, on a page without a table), from Wiktionary's tags: German nouns' `plural` (`Kinder`, of `Kind`). A form gets a set's only where every table row that spells it has one of the tags (`Lehrer` is singular too, so it gets none), and the lemma gets none but `lemma`, or its own rows' with `onLemma`.",
      ),
      [],
    ),
  }),
  "Case and number on forms (`forms.grammar`): a noun's table forms from Wiktionary's tags, a grammar word's from its grammar-file line. A lookup shows them as labels (`dat sg`), a preposition before the word narrows them, and construction cards fill their slots by case. Leave the table out for none.",
);
