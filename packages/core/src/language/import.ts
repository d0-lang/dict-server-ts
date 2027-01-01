import { Schema } from "effect";
import { strings, doc, orDefault, FeatureName } from "./fields.ts";

/** The `import` table: what the importer does differently for the language. */

/** What `import.supplements` may name. */
const SUPPLEMENTS = [
  "jmdict",
  "krdict",
  "frequencywords",
  "tezaurs",
  "simplewiktionary",
  "camelmorph",
] as const;

/** A form of a word's table. */
const partRow = Schema.Struct({
  tags: doc(strings, "The tags of its table row, all of them."),
  endings: orDefault(
    doc(
      strings,
      "What it ends in, one of these, where the tags are other forms' too: Polish tables don't say which person `robię` and `robisz` are.",
    ),
    [],
  ),
});

/** Forms that follow from a lemma. */
const regularParts = Schema.Struct({
  ending: doc(
    Schema.String,
    "What the lemma ends in (`овать`), without stress marks.",
  ),
  parts: doc(
    strings,
    "What stands in its place in each form, in the order of the rows (`ую`, `уешь`), without stress marks either.",
  ),
});

export const Import = doc(
  Schema.Struct({
    historicalStages: orDefault(
      doc(
        Schema.Array(strings),
        'Historical stages of the language. A sense, form or pronunciation is dropped when its tags contain every tag of a stage. Each stage is a list because wiktextract splits "Middle Polish" into the tags "Middle" and "Polish".',
      ),
      [],
    ),
    standardPronNotes: orDefault(
      doc(
        strings,
        "`note` values on `sounds` that still mean the standard pronunciation; other notes are regional variants, kept only when nothing else exists.",
      ),
      [],
    ),
    homePronTags: orDefault(
      doc(
        strings,
        "Tags of the accent a learner is taught, taken where every pronunciation of an entry names a region: German `Germany` (`November`: `/noˈvɛmbɐ/`, not Austria's `/noˈfɛmbɐ/`, listed first).",
      ),
      [],
    ),
    ipaAlsoReplacing: orDefault(
      doc(
        Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
        'An entry keeps its first pronunciation. Pairs of [from, to], applied to it in order, keep another: the listed one they spell, stress marks aside. Spanish `[["sθ", "s"], ["θ", "s"]]` keeps Latin America\'s `/sjuˈdad/` beside Spain\'s `/θjuˈdad/`, and `/piˈsina/` beside `/pisˈθina/`.',
      ),
      [],
    ),
    ipaAccents: orDefault(
      doc(
        Schema.Array(strings),
        "Accents an entry's pronunciation is given in, each as the tags that name it: of each, the first phonemic (`/…/`) one is kept, and no other (English lists `water` in 15 accents: `/ˈwɔː.tə/` and `/ˈwɑ.tɚ/` stay). An entry with none of them keeps its first phonemic one that names no accent, else its first.",
      ),
      [],
    ),
    wordRecordings: Schema.optionalKey(
      doc(
        Schema.Struct({
          prefix: doc(
            Schema.String,
            "How the recordings' file names start; they end with the word (`LL-Q150_(fra)-Poslovitch-maison.wav`).",
          ),
          accent: Schema.optionalKey(
            doc(
              Schema.String,
              "The tag of the accent to take first, where several speakers recorded the word.",
            ),
          ),
          hyphenatedSpeakers: Schema.optionalKey(
            doc(
              strings,
              "Speakers with a hyphen in their name. In other files a second hyphen before the word means a longer word was recorded (`LL-Q150_(fra)-X-Javier-tige.wav` says `tige`, `LL-Q150_(fra)-Lyokoï-cranio-facial.wav` isn't of `facial`).",
            ),
          ),
        }),
        "Recordings that say only the word, played before the others, of which some say more: French `Fr-maison.ogg` may say `une maison` or `la maison`, Lingua Libre's (`LL-`) `maison`. An entry without one keeps its first recording.",
      ),
    ),
    untrustedFormTags: orDefault(
      doc(
        strings,
        "Form tags that mark a misparsed table in this language's data; such rows are dropped.",
      ),
      [],
    ),
    reflexive: Schema.optionalKey(
      doc(
        Schema.Literals(["before", "after", "suffix"]),
        "Senses Wiktionary labels `reflexive with <particle>` (or a bare `reflexive`, with `reflexiveParticle`) become an entry of their own, with the particle before or after the lemma (`after`: Polish `bawić się`, `wyobrażać sobie`; `before`: French `se lever`), or written onto it (`suffix`: Spanish `levantarse`). A label that also names a valency (`transitive, reflexive`) leaves the sense with the verb, which means it both ways. Learners learn these as words of their own.",
      ),
    ),
    reflexiveParticle: Schema.optionalKey(
      doc(
        Schema.String,
        "The particle a sense labelled only `reflexive` (or `dative reflexive`) takes, where Wiktionary doesn't name it: French `se`, German `sich`. Without it such senses stay with the verb.",
      ),
    ),
    reflexiveIntransitive: orDefault(
      doc(
        Schema.Boolean,
        "A sense labelled `reflexive, intransitive` is the reflexive's alone, which takes no object (Spanish `(reflexive, intransitive) to stay` on `quedar`: `quedarse`). Without it, naming a valency leaves the sense with the verb.",
      ),
      false,
    ),
    reflexiveForms: Schema.optionalKey(
      doc(
        Schema.Struct({
          lemmaEndings: orDefault(
            doc(
              Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
              'How a `suffix` reflexive\'s lemma is spelled, as [the verb\'s ending, the reflexive\'s]; the first that fits applies, and with none the particle is added: Italian `["rre", "rsi"]` and `["re", "rsi"]` (`porre`, `porsi`; `alzare`, `alzarsi`).',
            ),
            [],
          ),
          elided: orDefault(
            doc(
              Schema.Record(Schema.String, Schema.String),
              "Pronouns written onto a word that starts with one of `elidesBefore`: French `se` as `s'` (`s'habiller`, `t'es levé`).",
            ),
            {},
          ),
          elidesBefore: orDefault(
            doc(
              Schema.String,
              "The letters a word starts with that make an `elided` pronoun elide.",
            ),
            "",
          ),
          noElisionCategory: Schema.optionalKey(
            doc(
              Schema.String,
              "A Wiktionary category whose verbs take no elision though they start with one of `elidesBefore`: French `French terms with aspirated h` (`se hâter`).",
            ),
          ),
          rows: orDefault(
            doc(
              Schema.Array(
                Schema.Struct({
                  tags: strings,
                  before: orDefault(strings, []),
                  after: orDefault(strings, []),
                  endings: Schema.optionalKey(strings),
                }),
              ),
              "Forms of the reflexive spelled from the verb's table: the first rule whose `tags` a row has all of gives the row's form with each of `before` in front of it (`me lève`) and each of `after` behind it (`lève-toi`). A rule with `endings` gives the row's form as it is, if it ends in one of them (Spanish `levántate`, not `levántame`). A rule that gives nothing stops later rules for the row.",
            ),
            [],
          ),
          compound: Schema.optionalKey(
            doc(
              Schema.Struct({
                tags: strings,
                before: strings,
                ending: orDefault(Schema.String, ""),
                endings: orDefault(strings, [""]),
              }),
              "Compound tenses: each of `before` (a pronoun and an auxiliary, `se est`) in front of the participle the row with `tags` gives, its `ending` replaced by each of `endings` (French `s'est levé`, `s'est levée`).",
            ),
          ),
          pronouns: orDefault(
            doc(
              strings,
              "Pronouns a reflexive page's own table writes before its forms (Italian `mi àlzo` on `alzarsi`): such rows are its forms though they have a space.",
            ),
            [],
          ),
        }),
        "How a reflexive verb is found in a sentence where its pronoun changes with the person (`je me lève`, `me levanto`, `mi alzo`): forms spelled from the verb's table, written to the reflexive entry only. A phrase lookup finds them, so the pronoun has to agree with the verb: `me levanta` (he lifts me) stays `levantar`.",
      ),
    ),
    reflexiveSuffix: Schema.optionalKey(
      doc(
        Schema.Struct({
          infinitive: doc(
            Schema.Struct({ ending: Schema.String, reflexive: Schema.String }),
            "How the reflexive infinitive is spelled from the verb's: Latvian `t` becomes `ties` (`sākt`, `sākties`).",
          ),
          rules: doc(
            Schema.Array(
              Schema.Struct({
                tags: strings,
                ending: Schema.String,
                reflexive: Schema.String,
                keepsShared: Schema.optionalKey(Schema.Boolean),
              }),
            ),
            "Each table row with all of `tags` that ends in `ending` gives the reflexive form with `reflexive` in its place; the first rule that fits a row applies, and an empty `ending` adds `reflexive` (`sākam` + `ies`). A row no rule fits gives none. With `keepsShared`, the reflexive gets the form even when another entry has it: Latvian `gribētos` would like is also a case of the participle `gribēts`.",
          ),
        }),
        'A reflexive verb is the verb with a suffix (Latvian `sākt` "to begin", `sākties` "to begin, intransitive": `sākās`, `sākas`; Lithuanian works alike), and Wiktionary has a page for few of them. A verb with a table and no reflexive entry in the dump gets one, "reflexive of sākt" with the verb\'s meanings, found by the forms the rules spell from its table that no other entry has.',
      ),
    ),
    participleDeclension: Schema.optionalKey(
      doc(
        Schema.Struct({
          tags: orDefault(
            doc(
              strings,
              "The tags a table's participle row has, all of them (Polish: the masculine singular adjectival participle; German: any participle).",
            ),
            ["adjectival", "participle", "masculine", "singular"],
          ),
          ending: Schema.String,
          endings: strings,
          onlyNew: orDefault(
            doc(
              Schema.Boolean,
              'Add a declined form only where no other entry has it, so a participle Wiktionary lists as an adjective keeps its forms (German `bestehende` stays `bestehend`\'s). Off where those adjectives carry only figurative senses and the verb is needed (Polish `zniszczony` "beat-up" for `zniszczonych` "destroyed").',
            ),
            false,
          ),
          sharedWithParticiple: orDefault(
            doc(
              Schema.Boolean,
              "With `onlyNew`: a form the participle's own adjective or noun has is added to the verb too, since only another word's form blocks it. French `adopté` \"male adoptee\" has `adoptés`, which is also `adopter`'s, and the noun `arrivée` \"arrival\" is `arrivé` + `e`, so it is `arriver`'s too, while `plus` the adverb stays out of `plu` (of `plaire`) + `s`.",
            ),
            false,
          ),
        }),
        "Adjectival participles decline like adjectives, but verb tables list only one form (`wymagany`, `ausgelegt`). A participle row with all of `tags` that ends in `ending` also gets its stem with each of `endings` as forms of the verb (`wymaganego`, `wymaganej`; `ausgelegte`, `ausgelegten`).",
      ),
    ),
    verbalNounDeclension: Schema.optionalKey(
      doc(
        Schema.Struct({
          tags: strings,
          ending: Schema.String,
          endings: strings,
        }),
        'A verb table lists the noun made from the verb in one form (`wytrzymanie`), and Wiktionary has a page for few of them. A row with all of `tags` that ends in `ending` also gets its stem with each of `endings` as forms of the verb, where no other entry has the form (Polish `nie do wytrzymania`, "unbearable").',
      ),
    ),
    derivedWords: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            kind: doc(
              Schema.String,
              "What the rule makes (`verbal noun`, `diminutive`). Of the rules of one kind, only the first that fits a word applies, so a rule for `is` before one for `s` keeps `brālis` from the `s` rule.",
            ),
            of: doc(
              Schema.String,
              "The part of speech of the base word (`VERB`, `NOUN`), as a UD tag.",
            ),
            gender: Schema.optionalKey(
              doc(
                Schema.String,
                "The gender the base must have (`Fem`), when the spelling depends on it.",
              ),
            ),
            row: Schema.optionalKey(
              doc(
                strings,
                "The tags of the base's table row the word is spelled from, all of them (`noun-from-verb`). Left out, the word is spelled from the base's lemma.",
              ),
            ),
            ending: doc(
              Schema.String,
              "The rule fits a row or lemma ending in this, which is taken off to give the stem (`runāt` - `t` = `runā`).",
            ),
            unlessEnding: orDefault(
              doc(
                strings,
                "Endings that keep a row, or for a rule without `row` the lemma, from fitting: Latvian's third person present never ends in `u`, so a headword line that lists only the first person (`runāju`) gives no debitive. Without a table, a Latvian `-st` verb gives no -dams, whose stem may take z (`mest`, `mezdams`).",
              ),
              [],
            ),
            unlessTags: orDefault(
              doc(
                strings,
                'Tags of the base\'s line, any of which keeps the rule from fitting: a Latvian adverb that is `not-comparable` (`ļoti` "very") has no comparative.',
              ),
              [],
            ),
            unlessFormOf: Schema.optionalKey(
              doc(
                Schema.Struct({ pos: Schema.String, feature: Schema.String }),
                'The word isn\'t written where its spelling is a form of a word of this part of speech with this feature (`Aspect=Perf`): Ukrainian `померло` is "died", not an adverb of `померлий` "dead".',
              ),
            ),
            lastRow: orDefault(
              doc(
                Schema.Boolean,
                "Take the last row that fits, not the first: the headword line lists the present's first person before its third (`palieku`, `paliec`, `paliek`).",
              ),
              false,
            ),
            prefix: orDefault(
              doc(
                Schema.String,
                'Written before the new word and each of its forms (Latvian `jā`: `jāpaliek` "must stay").',
              ),
              "",
            ),
            stemRow: Schema.optionalKey(
              doc(
                Schema.Struct({ tags: strings, ending: Schema.String }),
                "The stem comes from this table row instead, with `ending` taken off: Latvian past active participles decline on the stem of the past (`palicis`, `palikuša`, from `paliku`).",
              ),
            ),
            shifts: orDefault(
              doc(
                Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
                "[end, replacement] pairs: a stem ending in `end` ends in `replacement` instead, the first that fits (`roka` -> `roc` + `iņa`; `ēst` -> `ē` + `šana`).",
              ),
              [],
            ),
            lemma: Schema.optionalKey(
              doc(
                Schema.String,
                "The new word is the stem with this (`šana`). Left out, the new word is the row itself (`runājošs`).",
              ),
            ),
            lemmaShifts: orDefault(
              doc(
                Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
                "Like `shifts`, for the new word's lemma only: Latvian `palicis` beside `palikuša`, both from `palik`.",
              ),
              [],
            ),
            endings: doc(
              strings,
              "The new word's forms: the stem with each of these.",
            ),
            keepDeclined: orDefault(
              doc(
                strings,
                "Endings of the new word's `declinedEndings` whose forms stay the base's, where they are the base's own form first: Latvian `tu`, as `paliktu` \"would stay\" is the conditional of `palikt` before it is a case of `palikts`.",
              ),
              [],
            ),
            pos: doc(
              Schema.String,
              "The new word's part of speech, as a UD tag.",
            ),
            features: orDefault(
              doc(
                Schema.Record(Schema.String, Schema.String),
                'The new word\'s grammar features, by name and value as in `packages/core/src/features.ts`, shown as labels (`{ VerbForm = "Vnoun", Gender = "Fem" }`).',
              ),
              {},
            ),
            gloss: doc(
              Schema.String,
              'The new word\'s sense, before the base\'s lemma, to which the base\'s meanings are added ("verbal noun of" gives "verbal noun of runāt: to speak").',
            ),
            meanings: orDefault(
              doc(
                Schema.Literals(["brief", "link", "same"]),
                "How the base's meaning shows. `brief`: one sense, the gloss and the base's short meanings, at most three of five words or fewer, brackets left out, as for every derived sense of the dump (\"-ot form of izmantot: to use, to utilise, to employ\"). `link`: the gloss alone (\"one who does it, from uzvarēt\"). `same`: the base's senses as they are, for a form that means what its base means (`showsBase`). With `brief` and `link` the base's lemma is a link.",
              ),
              "brief",
            ),
            showsBase: orDefault(
              doc(
                Schema.Boolean,
                "The entry shows the base's headword, found only by the spelled word: a form with its own label rather than a word (Latvian debitive `jāpaliek` shows `palikt` with `deb`).",
              ),
              false,
            ),
          }),
        ),
        "Words spelled from another word by a regular rule, which Wiktionary has few pages for: Latvian verbal nouns (`runāšana` from `runāt`), participles from a verb's table (`runājošs`, `runājis`), diminutives (`zupiņa` from `zupa`). Each gets an entry of its own, with its features as labels and the base's meanings (`meanings`), where the dump has none, found by the forms no other entry has; the base gives those forms up, so it doesn't show twice. Where the dump has the word and its glosses name the base (`domādams` \"participle of domāt\"), that entry gets the features. A rule fits a word of part of speech `of` (and `gender`) whose `row` or lemma ends in `ending`.",
      ),
      [],
    ),
    principalParts: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(Schema.String, "The word's part of speech, as a UD tag."),
            features: orDefault(
              doc(
                Schema.Record(Schema.String, strings),
                'Features the word has, one of the values listed for each (`{ VerbClass = ["Conj1", "Irreg"] }`).',
              ),
              {},
            ),
            rows: doc(
              Schema.Array(partRow),
              "The forms, in order: the first form of the word's table that fits each row.",
            ),
            regular: orDefault(
              doc(
                Schema.Array(regularParts),
                "How a word's forms follow from its lemma. One whose `rows` do shows none: Russian `де́лать` has `де́лаю`, `де́лаешь`, but `скрести́` `скребу́`, `скребёшь`. Written without stress marks, which don't count. The longest `ending` the lemma has decides, and any of its lines will do.",
              ),
              [],
            ),
            common: orDefault(
              doc(
                Schema.Number,
                "How many of the commonest words of the part of speech, by word counts, show none: a learner learns those one by one. Two of one spelling with different forms still show them, to be told apart.",
              ),
              0,
            ),
            except: orDefault(
              doc(
                strings,
                "Words that show none, as written without stress marks: `быть`, whose present is one form.",
              ),
              [],
            ),
          }),
        ),
        "Forms a learner learns with the lemma, which the headword shows after it, where the lemma doesn't tell them: a Latvian 1st-conjugation verb's present and past (`likt (liek, lika)`, `iet (iet, gāja)`), a rarer Slavic verb's first and second person (`скрести́ (скребу́, скребёшь)`), from its table (`entries.principal_parts`). A word gets them only when it has every row.",
      ),
      [],
    ),
    declensions: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(Schema.String, "The part of speech, as a UD tag."),
            gender: Schema.optionalKey(
              doc(
                Schema.String,
                "The gender the word must have (`Masc`), where endings depend on it.",
              ),
            ),
            ending: doc(
              Schema.String,
              "The rule fits a lemma ending in this, which is taken off to give the stem.",
            ),
            endings: doc(
              strings,
              "The forms: the stem with each of these. Empty for lemmas whose forms can't be spelled so (Latvian `-is`, which changes its stem).",
            ),
          }),
        ),
        "Forms of a word whose Wiktionary page has no table, spelled from its lemma, for declensions regular enough to spell (Latvian `arhitektūra`: `arhitektūras`, `arhitektūrā`). The first rule whose `ending` fits applies. A form is added only where no other entry has it.",
      ),
      [],
    ),
    ownEntryForms: orDefault(
      doc(
        strings,
        'Form glosses that describe a word a reader meets on its own, so the word keeps an entry with its base\'s meaning ("passive of використовувати: to use") instead of only linking to the base. Each item is a set of words, all of which must open the gloss before its "of": `passive` matches "passive of" and "adjectival past passive participle of", `active participle` matches "past active participle of". Ukrainian sets them because its participles are also adjectives (`поширений` "widespread"), which a link to the verb would rank behind it.',
      ),
      [],
    ),
    pointerWords: orDefault(
      doc(
        strings,
        "Words that may make up the opening of a gloss that only names another word's form, before \"of\" and the linked word: `Yang-vowel form of -어서 (-eoseo)`, `topic-marked form of 나 (na)`, `Post-vowel and post-liquid allomorphic form of -으면`, `UK and Canada standard spelling of center`. Every word of the opening must be one of these, compared in lower case. wiktextract reads no `form-of` link there, so without this the reader gets the form's name and not its meaning: the sense becomes a link to the word, as a `form-of` sense is.",
      ),
      [],
    ),
    formGlosses: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            gloss: doc(
              Schema.String,
              "A regular expression the whole gloss must fit; its first group is the word the sense links to, needed only where wiktextract reads no `form-of` link.",
            ),
            label: Schema.optionalKey(
              doc(
                Schema.String,
                "The label the form gets, one of `formGrammar.tagged`'s (`command`).",
              ),
            ),
          }),
        ),
        "Glosses that say how a form is made of another word: Italian `compound of the infinitive usare with lo` on `usarlo`, in which wiktextract reads no `form-of` link. The sense becomes a link to the word, as a `form-of` sense is, and the form gets the label where the word's table gives it none. The first that fits applies.",
      ),
      [],
    ),
    readingTags: orDefault(
      doc(
        strings,
        "Form tags that mark a headword's reading in a script the reader can sound out, shown as `pron.reading` where the headword has no ruby: Korean `romanization`, the Revised Romanization (`먹다`: `meokda`). The first form with one of these tags is the reading. Japanese takes its reading from the headword's ruby instead.",
      ),
      [],
    ),
    otherScriptTags: orDefault(
      doc(
        strings,
        'Form tags that name the word in the language\'s other script, for a language written in two whose dump keeps each word under one: Chinese `Simplified-Chinese`, on the traditional page (`學習` lists `学习`), whose own page is a soft redirect there. Such a form, and a soft redirect of a word written in that script, is the word\'s lemma too, as the lemma is found and ranked, even where the spelling is also a word of its own (`后` "empress", and `后` for `後` "after"). A form also tagged `alternative` is a variant, not the word in the other script.',
      ),
      [],
    ),
    markedAlternatives: orDefault(
      doc(
        Schema.Boolean,
        'Every alternative form on a headword line is a marked spelling, not a form: it reaches the word only when it reaches nothing else. Chinese lists variant characters there, which are often other words (`悅` "joy" lists `說` "to say" and `兌`).',
      ),
      false,
    ),
    varieties: Schema.optionalKey(
      doc(
        Schema.Struct({
          others: doc(
            strings,
            "Tags of varieties a reader of this language doesn't read (Chinese `Cantonese`, `Hokkien`, `Wu`).",
          ),
          keep: doc(
            strings,
            'Tags that keep a sense with one of `others`: it is used in this language too (`Mandarin`; `literary`, as in "(literary or Hakka) my" for `吾`).',
          ),
          later: Schema.optionalKey(
            doc(
              strings,
              "Tags of a variety that is this language but not its main one (Chinese `Taiwanese-Mandarin`): such a sense stays, also with one of `others` (`喬` \"to negotiate\", tagged Hokkien too), after the word's other senses, and an entry of only such senses after the word's other entries.",
            ),
          ),
          laterNotWith: Schema.optionalKey(
            doc(
              strings,
              "Tags of `others` with which a `later` tag doesn't keep a sense: the pair notes a spelling, not a sense (Chinese `Jin`: `著` zhù \"famous\" is tagged Jin and Taiwanese Mandarin, the varieties that spell it so, though `着` doesn't mean it).",
            ),
          ),
        }),
        "Varieties written under this language's header that its readers don't use: a sense tagged with one of `others` and none of `keep` is dropped, and so is a form tagged with one of `others`. A word left with no sense has no entry (Cantonese `咩`), unlike a historical stage's.",
      ),
    ),
    readingSounds: orDefault(
      doc(
        Schema.Array(strings),
        'Tag sets of the `sounds` that give the headword\'s reading, each a sound\'s whole set of tags (Chinese `["Mandarin", "Pinyin"]`, and the same with `Standard-Chinese`; not `["Mandarin", "Chengdu", "Sichuanese", "Pinyin"]`): their text (`zh_pron`), without a respelling in brackets (`shuō (shuo¹)`), is `pron.reading`, several joined with `, ` (`le, liǎo`).',
      ),
      [],
    ),
    standardPronTags: orDefault(
      doc(
        strings,
        "Tags the standard pronunciation has, all of them (Chinese `Mandarin`, `Standard-Chinese`), where every sound has tags: a sound without them, or tagged `variant`, is regional. Where every sound is tagged `variant`, the first with these tags is kept (Chinese `名字`, said one way on the mainland and another in Taiwan), and another variety's never. Left empty, the standard sound has no tags but `standard`.",
      ),
      [],
    ),
    glossLabels: orDefault(
      doc(
        strings,
        "Sense tags shown in brackets before the gloss, hyphens as spaces (`(literary) to go`, `(Taiwan) potato`): where the sense is used, which the reader needs to know and the gloss doesn't say.",
      ),
      [],
    ),
    shortForMeanings: orDefault(
      doc(
        Schema.Boolean,
        'A "short for X: meaning" sense whose X has no entry keeps its meaning (German `Klausur`, "short for Klausurarbeit: a formal written exam"); where X has one, the link reads it. Off where those glosses are mostly obscure senses of common words or not meanings at all (Japanese `西` "short for 西本願寺: a Buddhist temple in Kyoto", Chinese classifier notes).',
      ),
      false,
    ),
    stressedLemmas: orDefault(
      doc(
        Schema.Boolean,
        "Show the lemma with its stress marks: the headword's `canonical` form, when it spells the same word. Lookups still match unstressed text.",
      ),
      false,
    ),
    markedForms: orDefault(
      doc(
        Schema.Boolean,
        "Texts leave out where a word is stressed, and the dictionary's tables say it: each form keeps its marks (`forms.marks`), and a lookup says how the word in the text is said (`marked`: `руки́` for `руки`), when only one way is possible.",
      ),
      false,
    ),
    formLines: orDefault(
      doc(
        Schema.Boolean,
        "The language inflects, so an entry found by a form says which (the protocol's `forms`): the file keeps how each form sounds (`form_pronunciations`) and which `grammar.tsv` lines only say what a form is (`senses.form_gloss`), which the word's own entry replaces. Not for one whose other spellings are mostly variants of the word (Japanese `日本` of `大和`, Chinese `有` of `又`).",
      ),
      false,
    ),
    headwordGenders: orDefault(
      doc(
        Schema.Boolean,
        'With `headwordInflections`, an adjective or determiner also has the genders its headword line gives as forms (Italian `bancario`, feminine `bancaria`, `bancari`, `bancarie`), where Wiktionary often has no page for them or only a noun\'s (`piccole` "plural of piccola", a small beer). A noun\'s other gender stays another word (`attore`, `attrice`). Off where most of those forms have pages of their own: a form both reach then opens on the adjective, by dump order (French `journaux` on "daily").',
      ),
      false,
    ),
    unmarkedStressForms: orDefault(
      doc(
        Schema.Boolean,
        "Forms carry stress marks texts don't write: an accented vowel before another letter of the word (Italian tables write `bisógna`, `dàto`; texts `bisogna`, `dato`). Each such form is also indexed without those marks, unless a form with the same tags is written without any (`vuoi` beside the variant `vòi`). An accent on a word's last letter is spelling and stays (`città`, `perché`).",
      ),
      false,
    ),
    headwordInflections: orDefault(
      doc(
        Schema.Boolean,
        "A word without an inflection table has the cases and numbers its headword line gives as its forms: French nouns and adjectives have no tables (`structure`, plural `structures`), and Wiktionary often has no page of its own for a regular plural. Off where headword lines also name other words (German `der` for `CIA`).",
      ),
      false,
    ),
    verbChainsThroughEntries: orDefault(
      doc(
        Schema.Boolean,
        'A verb form\'s chain of links goes on through a word with entries but no verb entry, by that word\'s own verb links: French `partie` is "feminine singular of parti", whose entries are an adjective and a noun and whose verb line is "past participle of partir", so `partie` also reaches `partir`. Otherwise a chain stops at any word with an entry. Off where a participle used as an adjective is mostly read as one: the verb it reaches then ranks with the adjective, and often first (German `naheliegende`, Russian `удаленный`).',
      ),
      false,
    ),
    dropMistakenLinks: orDefault(
      doc(
        Schema.Boolean,
        'Form pages copied from another word\'s and not corrected are left out: Wiktionary\'s `fatiguée` is "feminine singular of parlé", so it opened on `parler` "to speak", and German `Wachstumsraten` is "plural of Inflationsrate". A page counts as one when its word is also a form of another word (`fatigué`) by an ending with which the named word has a form of its own (`parlée`). Only for a word that starts with another letter than the one it names. Off where pages name a word\'s other spelling or an irregular form\'s word the same way (Ukrainian `внук` and `онук`), or where no mistake was found.',
      ),
      false,
    ),
    meaningsFirst: orDefault(
      doc(
        Schema.Boolean,
        'Whether a sense that says how the word is made ("verbal noun of كَاتَبَ") goes after the word\'s meanings ("book"), as a comparative\'s does. The dump puts it first, since a table of the word\'s derivation opens the page.',
      ),
      false,
    ),
    singleItems: Schema.optionalKey(
      doc(
        Schema.Struct({
          ending: doc(Schema.String, "What makes one item of the noun: `َة`."),
          before: doc(
            strings,
            "What the ending becomes before others, and in the plural: `ت` (`زجاجتان`), `ات`.",
          ),
          article: doc(Schema.String, "The article written on a form."),
          plural: doc(
            Schema.String,
            'The label of a plural: such a form stays with the other noun too (`قردة` "monkeys", and "a female monkey").',
          ),
        }),
        'The noun for one item, made of the noun for many or for the material: Arabic `تُفَّاحَة` "an apple" of `تُفَّاح` "apples". Their tables hold each other\'s forms; where both have an entry, each keeps its own (`زجاجة` is "a bottle", `الزجاج` "the glass").',
      ),
    ),
    supplements: orDefault(
      doc(
        Schema.Array(Schema.Literals(SUPPLEMENTS)),
        "Data read besides Wiktionary. `jmdict` is EDRDG's JMdict (CC BY-SA 4.0), for Japanese: words, compounds and expressions Wiktionary lacks (`滅法`, `どう見ても`), each added only where no Wiktionary entry has any of its spellings and credited to its own page; the import reads it from `--jmdict` (`data/raw/JMdict_e.gz` by default). `krdict` is the National Institute of Korean Language's Basic Korean Dictionary (한국어기초사전, CC BY-SA 2.0 KR; its recordings and pictures, under terms of their own, are left out), for Korean: words, idioms, proverbs and grammar expressions Wiktionary lacks (`취합하다`, `미역국(을) 먹다`, `-는 탓`), each added only where no Wiktionary entry has any of its spellings as a headword or a form of its part of speech, credited to its own page, and never merged into a Wiktionary entry (its licence differs, so `supplementFirst` leaves it alone) unless `supplementSenses` gives its senses to Wiktionary's entries; the import reads the site's JSON download from `--krdict` (`data/raw/krdict.zip` by default). `frequencywords` is the language's word counts from film and TV subtitles (Hermit Dave's FrequencyWords, OpenSubtitles 2018, CC BY-SA 4.0; `<code>_full.txt`), which lookups rank entries by; the import reads it from `--frequency` (`data/raw/FrequencyWords-<code>.txt.gz` by default). `camelmorph` is Camel Morph's MSA database (New York University Abu Dhabi, CC BY 4.0), for Arabic: words Wiktionary lacks, with their forms and short meanings, credited to the project's page; forms for the words Wiktionary has; and the share of annotated text each word is, which sets its count in place of what its spellings' counts say; the import reads it from `--camelmorph` (`data/raw/camel_morph_msa_v1.0.db.gz` by default). `tezaurs` is the word forms appendix of Tēzaurs.lv (the University of Latvia's Dictionary and Thesaurus of Latvian, CC BY-SA 4.0), for Latvian: a Wiktionary line without a table gets the forms of the word Tēzaurs has under its lemma and part of speech, as its table, except negated forms, comparatives and the declined forms of participles; the import reads the zip from `--tezaurs` (`data/raw/tezaurs_wordforms_tei.xml.zip` by default). `simplewiktionary` is the Simple English Wiktionary (CC BY-SA 4.0), for English explained in English: definitions of about 22,000 common words in plain words, each credited to its own page, whose senses `supplementSenses` puts before Wiktionary's; lines about a word's form (\"The plural form of cat\") are left out; the import reads wiktextract's extract of it from `--simplewiktionary` (`data/raw/simplewiktionary.jsonl.gz` by default). For a language written with spaces: the lists of languages without them are cut into other units than the dictionary's words.",
      ),
      [],
    ),
    supplementFirst: orDefault(
      doc(
        Schema.Boolean,
        "The supplement (`jmdict`; never `krdict`, whose licence keeps its entries apart) as the main source: for a word both have, spelled and read alike, its senses replace Wiktionary's, which keeps the word's headword, forms, pronunciations and page; parts of speech only Wiktionary gives the word, and function words, stay Wiktionary's; words Wiktionary lacks or reads otherwise are added. Otherwise the supplement adds only words Wiktionary has no spelling of.",
      ),
      false,
    ),
    supplementSenses: orDefault(
      doc(
        Schema.Boolean,
        "The supplement's senses on Wiktionary's entries (for `krdict` and `simplewiktionary`): for a word both have, by headword and part of speech, the supplement's senses replace Wiktionary's word for word, and the entry keeps Wiktionary's headword, forms, pronunciations and page, credited to the supplement's page as well. Homographs pair by the words their glosses share; one Wiktionary lacks, or a part of speech it lacks, is an entry of its own under the headword. Particles and endings stay Wiktionary's. `simplewiktionary` replaces nothing: its senses come first, on particles too (`of`), and Wiktionary's follow, since it defines only a word's common meanings; the entries it has senses for also come before the word's others (`reveal` the verb before the noun). Words Wiktionary has no headword of are added as `supplements` says.",
      ),
      false,
    ),
    skippedPos: orDefault(
      doc(
        strings,
        'wiktextract parts of speech whose lines are not imported. Japanese `syllable` is a kana\'s own line ("The hiragana syllable は"), which names no word a reader looks up. `character` is a letter\'s own line ("The third letter of the Russian alphabet"), and `letter-name` a one-letter noun that only names the letter: a beginner clicking `в` or `у` reads them as meanings of the word.',
      ),
      [],
    ),
    formlessPos: orDefault(
      doc(
        strings,
        "wiktextract parts of speech whose inflection tables are not indexed. Japanese `suffix` lines conjugate endings that the analyzer splits off and finds by their base form (`た`, `ます`), and their tables, Classical forms included, spell short words: `な` as a form of `ず`, `は` of the Old Japanese `ふ`.",
      ),
      [],
    ),
    historicalTables: orDefault(
      doc(
        strings,
        "Inflection templates whose tables are a historical stage's. A `formlessPos` line indexes its tables when the grammar file lists the word (`ている`), but not when they are all such tables: Japanese `ja-conj-bungo` is the Classical conjugation, and Classical `ず`'s spells `な`, `に`, `ね`, `ぬ`. Their rows give no case (`formGrammar`): Middle Polish `pl-mid-decl-noun` lists `kobietę` as a genitive.",
      ),
      [],
    ),
    featureTags: orDefault(
      doc(
        Schema.Record(
          Schema.String,
          Schema.Tuple([FeatureName, Schema.String]),
        ),
        'This language\'s wiktextract tags that give a headword feature, besides the shared ones (`masculine`, `perfective`), for a line all of whose senses have the tag: `godan = ["VerbClass", "Godan"]`. They apply to nouns, verbs and adjectives (`-na` on a Japanese な-adjective), not to suffixes, where a tag may mean something else. The value must be one of the feature\'s values in `packages/core/src/features.ts`.',
      ),
      {},
    ),
    untaggedPlurals: orDefault(
      doc(
        Schema.Boolean,
        'Take a noun for plural-only (`Ptan`) where Wiktionary doesn\'t tag it so: the page lists no plural of its own, and either every sense is tagged `plural` (Italian `spaghetti`) or another sense is "plural of" a word (`soldi` "money", also "plural of soldo"). Without it a language with `headword.articles` writes `il soldi`.',
      ),
      false,
    ),
    featureCategories: orDefault(
      doc(
        Schema.Record(
          Schema.String,
          Schema.Tuple([FeatureName, Schema.String]),
        ),
        'Wiktionary categories that give a noun a headword feature, where no tag does: French `French terms with aspirated h` = `["Elision", "NoElision"]` (`le héros`).',
      ),
      {},
    ),
    people: Schema.optionalKey(
      doc(
        Schema.Struct({
          tag: Schema.optionalKey(
            doc(
              Schema.String,
              "The tag of a noun whose first sense is a person, where the grammar says so: Polish `person` (`kolega`, masculine personal).",
            ),
          ),
          categories: doc(
            Schema.Array(Schema.String),
            "Wiktionary categories of nouns and names that are people, for those without the tag: women, children, given names. One another word on the page may be in too (`pl:Male people`) doesn't belong here.",
          ),
        }),
        "How to tell nouns and names for people (`Referent=Person`). `someone` in the fourth column of `firstSenses.tsv` and `SOMEONE` in a pattern of `constructions.toml` need it.",
      ),
    ),
    prepositionNotes: Schema.optionalKey(
      doc(
        Schema.Struct({
          prepositions: doc(
            strings,
            "The prepositions a note may name, in their plain form (German `auf`, not `darauf`).",
          ),
          optional: orDefault(
            doc(
              strings,
              "Words whose senses are as good without it, though Wiktionary's note doesn't say so (`arbeiten`), or a word and the preposition (`vorbeikommen auf`).",
            ),
            [],
          ),
        }),
        'A sense says which preposition goes with it, in the sentence or not, from Wiktionary\'s `+obj` notes and the fourth column of `firstSenses.tsv`: "to wait (for) (with auf)", and "(also with nach)" where an object without one does too. It tells the senses of a word apart (`bestehen aus`, `bestehen auf`). Lookups add no note of their own then.',
      ),
    ),
    lemmaSuffixes: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        "Head templates whose words a reader learns with something added, by template name: the lemma gets it (`ja-verb-suru` = `する`: the verb on the page `勉強` is `勉強する`, its reading `べんきょうする`), the bare word stays a form, and table forms without the word are dropped (Wiktionary's tables of katakana する-verbs give `し` and `しろ` for `カール`).",
      ),
      {},
    ),
  }),
  "How the importer reads this language's wiktextract data.",
);

export type Supplement = (typeof SUPPLEMENTS)[number];

/**
 * The file a supplement is read from, by name: `data/raw/<file>` by default,
 * and the name it is stored as in a dump snapshot, beside the languages'
 * extracts.
 */
export const supplementFile = (name: Supplement, lang: string): string =>
  name === "jmdict"
    ? "JMdict_e.gz"
    : name === "krdict"
      ? "krdict.zip"
      : name === "tezaurs"
        ? "tezaurs_wordforms_tei.xml.zip"
        : name === "simplewiktionary"
          ? "simplewiktionary.jsonl.gz"
          : name === "camelmorph"
            ? "camel_morph_msa_v1.0.db.gz"
            : `FrequencyWords-${lang}.txt.gz`;
