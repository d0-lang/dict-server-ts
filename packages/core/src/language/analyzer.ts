import { Schema } from "effect";
import { strings, doc, orDefault } from "./fields.ts";

/** A morpheme next to a word, as `nounUse` and `adjectiveUse` name one. */
const Neighbour = Schema.Struct({
  pos: doc(strings, "Its parts of speech, as in `join`."),
  surface: Schema.optionalKey(
    doc(strings, "Only these spellings of it (`が`, `を`)."),
  ),
  base: Schema.optionalKey(
    doc(strings, "Only these base forms of it (`する`)."),
  ),
});

/** The `context.analyzer` table: a morphological analyzer, for a script without spaces. */
export const Analyzer = doc(
  Schema.Struct({
    dictionary: doc(
      Schema.Literals([
        "unidic",
        "ipadic",
        "ko-dic",
        "cc-cedict",
        "kiwi",
        "words",
      ]),
      "The morphological analyzer and its dictionary. Lindera's: `unidic` or `ipadic` for Japanese, `ko-dic` for Korean, `cc-cedict` for Chinese. `words`: no analyzer, the dictionary's own words, for a script whose words don't inflect (Chinese): a run of Han letters is cut into the fewest words with an entry, reverse maximum matching breaking ties; each letter is a morpheme, tagged `B` where a word starts and `I` inside one (a `join` rule with `pos = [\"I\"]` makes the words of them, and a word's letters are its parts), and the settings that name other parts of speech don't apply. `kiwi`: Kiwi, a Korean analyzer with a language model (npm `kiwi-nlp`), whose model files `bun run kiwi:model` fetches into `KIWI_MODEL_DIR` (default `models/kiwi`); it reads Korean better than ko-dic, which lacks `이`, and takes about 0.75 GB of memory alone, against ko-dic's 0.35 GB.",
    ),
    baseFields: orDefault(
      doc(
        Schema.Array(Schema.Int),
        "Which of the dictionary's detail fields hold a morpheme's base forms, looked up in this order (UniDic: 10, the written base form `いる`; 7, the lemma `要る`). Lindera's only; Kiwi gives each morpheme's base form itself.",
      ),
      [],
    ),
    baseSpellings: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(
              strings,
              "Parts of speech of the morpheme, as in `join`; of a fused morpheme, of the part.",
            ),
            spellings: doc(
              strings,
              "The base forms, `*` standing for the analyzer's (`*다`, `-*`).",
            ),
            affix: orDefault(
              doc(
                Schema.Boolean,
                "A particle or ending: in a fused morpheme, its base forms come after the stem's (`걸` is `거` + `-ㄹ`: `거` first).",
              ),
              false,
            ),
          }),
        ),
        "How the dictionary spells base forms the analyzer gives otherwise, by part of speech, the first rule that matches: Kiwi gives a verb's stem (`먹`) where Wiktionary lists `먹다` (`*다`), and particles and endings bare where Wiktionary writes them with hyphens (`-에서`, `-었-`).",
      ),
      [],
    ),
    baseLetters: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        "Letters the analyzer writes in base forms otherwise than the dictionary, replaced in them: Kiwi writes a final consonant ending with the jamo that ends a syllable (`ᆯ` in `가` + `ᆯ`), Wiktionary with the letter (`-ㄹ`).",
      ),
      {},
    ),
    baseEndings: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        "Endings of base forms the analyzer files a word under that the text doesn't write, with the ending people use, in hiragana (UniDic files `信じる` under its older form `信ずる`: `ずる` is `じる`). The reading ends so too. A morpheme written with the older ending (`信ずる`, `信ず`) keeps it.",
      ),
      {},
    ),
    kanaLemmas: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        'Lemmas the analyzer files several words under that share a reading, with the one people mean when they write it in kana (UniDic has `書く` and `掻く` "to scratch" as `掻く`: `かきます` is `書く`). A word written in kanji keeps its lemma.',
      ),
      {},
    ),
    stemSuffixes: orDefault(
      doc(
        strings,
        "Parts of speech of suffixes that make a verb or adjective of the word before them, as in `join` (Kiwi's `XSV`, `XSA`: `공부` + `했어요`): the word is looked up as its head written with the suffix's base forms first (`공부하다`), then by the head's own.",
      ),
      [],
    ),
    readingField: Schema.optionalKey(
      doc(
        Schema.Int,
        "Which detail field holds the reading of a morpheme's lemma (UniDic: 6, `ニン` for `人` after a number). Entries with that reading rank first among those the morpheme finds (`人` as にん, not ひと). Katakana and hiragana compare alike.",
      ),
    ),
    usualReadings: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        "Headwords the analyzer reads formally or wrongly, with the reading people use, in hiragana (UniDic reads `私` わたくし: `わたし`; `何時` as いつ: `なんじ`): the popover opens on the entry with that reading.",
      ),
      {},
    ),
    readingUse: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            word: doc(Schema.String, "The headword (`辛い`)."),
            reading: doc(Schema.String, "Its reading there, in hiragana."),
            after: Schema.optionalKey(
              doc(
                Schema.Array(Neighbour),
                "Only right after one of these morphemes.",
              ),
            ),
            before: Schema.optionalKey(
              doc(
                Schema.Array(Neighbour),
                "Only right before one of these morphemes.",
              ),
            ),
            notBefore: Schema.optionalKey(
              doc(
                Schema.Array(Neighbour),
                "Not right before one of these morphemes.",
              ),
            ),
            about: Schema.optionalKey(
              doc(
                Schema.Array(Neighbour),
                "Only where the first word before it that is no particle or adverb is one of these: what the word is said of (`生活` of `生活がとても辛い`, `音楽家` of `音楽家の下で`).",
              ),
            ),
          }),
        ),
        "The reading a word has by its neighbours, where the analyzer always gives one: `辛い` is つらい before `人生` and からい (`usualReadings`) before `カレー`. Comes before `usualReadings`; the first rule that fits decides.",
      ),
      [],
    ),
    numbers: orDefault(
      doc(
        strings,
        'Parts of speech of numerals, as in `pos` (`名詞-数詞`). A run of them is one number (`1|0` is `10`), shown by one entry or none, and the word after it is read as a counter (`人` "counter for people" in `3人`).',
      ),
      [],
    ),
    numberWords: orDefault(
      doc(
        strings,
        'Words for a number before a counter, as written (Korean `두` in `두 개`). After one of them, or after a numeral (`numbers`), what counts comes first among the entries of a word (`개` counting things, before `개` "dog"): grammar-file lines of part of speech `X`, then entries of `counters`. Empty leaves their order alone.',
      ),
      [],
    ),
    numerals: Schema.optionalKey(
      doc(
        Schema.Struct({
          digits: doc(
            Schema.String,
            "The characters for 0 to 9, in order (`〇一二三四五六七八九`).",
          ),
          units: doc(
            strings,
            "The characters for ten, a hundred and a thousand (`十`, `百`, `千`), written without a 1 before them.",
          ),
          myriads: doc(
            strings,
            "The characters for each fourth power of ten from 10,000 on (`万`, `億`, `兆`), written with a 1 before them.",
          ),
        }),
        "How the language writes a number in characters, to find a number written in digits under its entry (`10` as `十`, `10月` as `十月`).",
      ),
    ),
    counterReadings: Schema.optionalKey(
      doc(
        Schema.Struct({
          tags: doc(
            strings,
            "Parts of speech of a counter, as in `pos` (`接尾辞-名詞的`: `匹`, `人`; `名詞-普通名詞-助数詞可能`: `年`, `センチ`), right after a number.",
          ),
          digits: doc(
            strings,
            "How 0 to 9 are read, in order (`ゼロ`, `いち`, …).",
          ),
          units: doc(
            strings,
            "How ten, a hundred and a thousand are read (`じゅう`, `ひゃく`, `せん`).",
          ),
          myriads: doc(
            strings,
            "How each fourth power of ten from 10,000 on is read (`まん`, `おく`, `ちょう`).",
          ),
          fused: orDefault(
            doc(
              Schema.Record(Schema.String, Schema.String),
              "A digit and the unit after it, written in numerals, that are read otherwise than their readings put together (`三百`: `さんびゃく`).",
            ),
            {},
          ),
          joins: orDefault(
            doc(
              Schema.Record(Schema.String, strings),
              "How the number's last sound and the counter's first change where they meet. The key is the end of the number's reading and the counter's first kana row, by its consonant (`いち|h`: `一` before `本` ほん); the value is what they become, the reading said most first (`いっ|p`: いっぽん; `じゅっ|k` and `じっ|k`). The first key that matches is used.",
            ),
            {},
          ),
          loanwordsPlainFirst: orDefault(
            doc(
              strings,
              "Kana rows, by their consonant, before which a counter written in katakana is read with the number unchanged first (`p`: `1ページ` いちページ, then いっページ); before others it is read as `joins` says first (`1センチ` いっセンチ, then いちセンチ).",
            ),
            [],
          ),
          exceptions: orDefault(
            doc(
              Schema.Record(Schema.String, strings),
              "A numeral and a counter, as written, read otherwise than `joins` says, with their readings, the reading said most first (`三階`: `さんがい`, `さんかい`; `四時`: `よじ`). The numeral is the number's last (`23階` ends in `三階`).",
            ),
            {},
          ),
          senses: orDefault(
            doc(
              strings,
              'Parts of speech a sense is besides its entry\'s (the dictionary\'s `also_pos`) that give a counter\'s meaning, in order. Of the entries read as the counter is, a supplement\'s counter entry or a sense tagged the first of these comes first (`回` "counter for occurrences"; `局` "game (of go, shogi, etc.)", JMdict\'s `n, n-suf, ctr`, not "bureau", `n, n-suf`), then one tagged the next, then a counter entry only Wiktionary has (`番`: JMdict\'s "number (in a series)", `n, n-suf`, not Wiktionary\'s counter "matches"). After a tagged sense, another entry\'s adds its meaning, one per entry (`度` ど: "counter for occurrences; degree (angle, temperature, scale, etc.)"; `番`\'s "bout; match", in the entry of "number (in a series)", is left out).',
            ),
            [],
          ),
          meanings: orDefault(
            doc(
              Schema.Record(Schema.String, Schema.String),
              "A counter, as written, with the meaning shown for a number before it, where the dictionary's entries read as the counter is give none that fits.",
            ),
            {},
          ),
          suffixes: orDefault(
            doc(
              Schema.Record(Schema.String, Schema.String),
              "Endings of a counter the analyzer reads as one word with them, with their readings (`間`: `かん`, in `時間`, `日間`): the number and the counter before the ending are read as a pair of their own, by the dictionary or by these rules, and the ending after them (`4時間` よじかん, as `4時` よじ; `3日間` みっかかん).",
            ),
            {},
          ),
        }),
        "How to read a number and the counter after it when the dictionary has no entry for the two (`3匹` さんびき, `2026年`): the number by its numerals, then the counter as the analyzer reads it, changed where they meet. Each reading is an entry of the two, with the counter's meaning; a counter written in katakana keeps its own first sound, and is also read with the number unchanged (`1キロ`: いっキロ, いちキロ). Needs `numerals`.",
      ),
    ),
    fullWidth: orDefault(
      doc(
        strings,
        "Characters the analyzer reads only in their full-width form, read as that (`%` as `％`, a counter after a number). Each is one character, as its full-width form is, so a morpheme stays where it is in the text.",
      ),
      [],
    ),
    counters: orDefault(
      doc(
        strings,
        'Wiktionary\'s parts of speech for a counter (`counter`: `人` "counter for number of people"). For the word after a number, entries of these come before its other entries (`年` "years" before `年` "a year").',
      ),
      [],
    ),
    join: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(
              strings,
              "Parts of speech of the morpheme, as the dictionary tags them, each a prefix of its tags joined with `-` (`助動詞`, `動詞-非自立可能`).",
            ),
            surface: Schema.optionalKey(
              doc(strings, "Only these spellings of it (`て`, `で`)."),
            ),
            base: Schema.optionalKey(
              doc(strings, "Only these base forms of it (`する`)."),
            ),
            after: Schema.optionalKey(
              doc(
                strings,
                "Parts of speech of the morpheme before it, as in `pos`; left out, any morpheme with letters.",
              ),
            ),
            afterSurface: Schema.optionalKey(
              doc(strings, "Only after these spellings (`て`)."),
            ),
          }),
        ),
        "Rules that join a morpheme to the word before it: a word is a morpheme and what the rules join to it (`食べ` + `まし` + `た`).",
      ),
      [],
    ),
    stretchMarks: orDefault(
      doc(
        strings,
        "Marks that stretch a sound in casual writing (Japanese `～`: `ち～っと`, `ず～っと`), which the analyzer reads letter by letter. Where a run of text between spaces and punctuation has one, the analyzer also reads it with the mark as the long-vowel mark `ー` and without it, and takes the reading that leaves the fewest letters unread (unknown, or read as symbols); on a tie, the text as written.",
      ),
      [],
    ),
    katakanaAsHiragana: orDefault(
      doc(
        Schema.Boolean,
        "Katakana written onto hiragana is also read as hiragana, as `stretchMarks` are, where that leaves fewer letters unread: a casual word spelled half in katakana (`ヤベえ` is `やべえ`, `やばい`), which the analyzer doesn't know so. Katakana words it reads (`クロムが`) stay as written.",
      ),
      false,
    ),
    cuts: orDefault(
      doc(
        strings,
        "Runs the analyzer cuts wrong wherever they stand, each with `|` where a morpheme ends (UniDic cuts `おか|けして`, 決して: `おかけ|して`). The parts are read apart; what is around them keeps its reading.",
      ),
      [],
    ),
    kanaVerbs: Schema.optionalKey(
      doc(
        Schema.Struct({
          forms: doc(
            Schema.Array(
              Schema.Struct({
                written: doc(
                  Schema.String.check(Schema.isMinCodePoints(2)),
                  "The form's ending as written: the letter that ends the stem, then the particle (`んで`).",
                ),
                bases: doc(
                  strings,
                  "The last letters of the verbs that make it (`む`, `ぶ`, `ぬ`: `組んで` of `組む`).",
                ),
              }),
            ),
            "The forms, by how they end.",
          ),
          feature: doc(
            Schema.String,
            "A feature the verb's entry has (`VerbClass=Godan`): only verbs of that class make the forms so.",
          ),
          verb: doc(
            strings,
            "Parts of speech of the verb, as in `join` (`動詞`).",
          ),
          read: doc(
            strings,
            "Parts of speech, as in `join`, of a word that, ending where the form's particle starts, is read right: the form stays as read (`といて` is `とく`, `助動詞`; `ないで`).",
          ),
          keep: doc(
            strings,
            "Parts of speech, as in `join`, of a stem that stays as read (`助詞-終助詞`: `なって` is `な` and the quoting `って`).",
          ),
          then: doc(
            strings,
            "Parts of speech of the word after the particle, as in `join` (`動詞-非自立可能`: `きた`, `いる`, `ください`). Only then is the form read as the verb's.",
          ),
        }),
        "Forms of verbs written in kana that the analyzer misreads when no word before them tells it a verb comes (`くんできた` as `くれる` + `できる`; `しんでください` with `芯`). Where the text has one and the analyzer reads no verb there, it is read again with the stem in kanji, for each verb of the dictionary whose reading makes the form (`組んできた`), and the first reading as that verb, the particle and `then` is kept: the morpheme spans the letters as written, its base forms the verb in kana first (`くむ`), so the lookup shows every verb read so.",
      ),
    ),
    reread: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(
              strings,
              "Parts of speech the analyzer gives the morpheme, as in `join`.",
            ),
            surface: Schema.optionalKey(
              doc(strings, "Only these spellings of it (`よ`)."),
            ),
            after: Schema.optionalKey(
              doc(
                strings,
                "Only after a morpheme of these parts of speech, as read by the rules before; left out, after anything.",
              ),
            ),
            before: Schema.optionalKey(
              doc(
                strings,
                "Only before a morpheme of these parts of speech; left out, before anything.",
              ),
            ),
            notBefore: Schema.optionalKey(
              doc(
                strings,
                'Not before a morpheme spelled so (`감사` after `네` "yes").',
              ),
            ),
            as: doc(
              Schema.Struct({
                pos: doc(
                  Schema.String,
                  "Its part of speech instead (`助詞-終助詞`).",
                ),
                base: Schema.optionalKey(
                  doc(
                    Schema.String,
                    "Its base form instead (`よ`); left out, it keeps its own.",
                  ),
                ),
              }),
              "How to read it.",
            ),
          }),
        ),
        "Rules for morphemes the analyzer misreads in a known place, applied in order from the sentence's start, before `join`: `よ` between two nouns is the particle, not the stem of `よい` (`鏡|よ|鏡|よ`). A reread morpheme has no reading.",
      ),
      [],
    ),
    constructions: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            line: doc(
              Schema.String,
              "The grammar-file line shown for it, by its word (`お…する`).",
            ),
            before: doc(
              strings,
              "Spellings of the morpheme before the slot (`お`, `ご`).",
            ),
            slot: doc(
              strings,
              "Parts of speech of the one morpheme in the slot, as in `join` (`動詞`, `名詞-普通名詞-サ変可能`).",
            ),
            after: doc(
              strings,
              "What follows the slot, its last morpheme written or in its base form (`する`, `になる`, `ください`).",
            ),
          }),
        ),
        "Constructions with a word in them, which no fixed spelling finds: `お` + a verb's stem + `する` is humble (`お待ちします`, `ご案内します`). The run shows `line` first, then the clicked word's entries. Phrases the dictionary spells out come first (`お願いします`).",
      ),
      [],
    ),
    formEndings: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(strings, "Parts of speech of the ending, as in `join`."),
            surface: Schema.optionalKey(
              doc(strings, "Only these spellings of it (`て`, `で`)."),
            ),
            label: doc(
              Schema.String,
              "The label on the entries of the piece it ends (`て form`), explained in the language's `labels.toml`.",
            ),
          }),
        ),
        "Endings that make a form of the piece before them, as a reader takes it: the ending closes that piece's segment, whose entries get `label`, with the ending's own line after them (`並んで`: `並ぶ` [て form] and `て`). What follows starts a segment that runs to the word's end or the next such ending (`並んで|います`, `作って|みました`).",
      ),
      [],
    ),
    phraseParticles: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            pos: doc(strings, "Parts of speech of the particle, as in `join`."),
            surface: doc(strings, "Its spellings in the text (`は`, `も`)."),
            spelled: doc(
              strings,
              "How the dictionary's phrases write it (`が`, `を`).",
            ),
          }),
        ),
        'Particles, or other short words, a phrase takes in the text in place of the one the dictionary writes: a phrase is also looked up with each swapped (`手はある` finds `手がある`, "there is a way"; Korean `거` for `것`: `온 거 같다` finds `-ㄴ 것 같다`).',
      ),
      [],
    ),
    leadSpellings: orDefault(
      doc(
        Schema.Record(Schema.String, strings),
        "An ending that starts a construction over words a space apart (`spacedWords`), as the analyzer writes it, and the other spellings the dictionary may write that construction with: Korean `-ㄹ` after a vowel is `-을` after a consonant, and a dictionary often lists only one of them (`될 것이다` finds `-을 것이다`).",
      ),
      {},
    ),
    formLabels: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            field: doc(
              Schema.Int,
              "The detail field to read (UniDic: 5, the conjugation form).",
            ),
            values: doc(
              strings,
              "Its values that give the label (`仮定形-融合`, the fused conditional).",
            ),
            label: doc(
              Schema.String,
              "The label, explained in the language's `labels.toml`.",
            ),
          }),
        ),
        "Forms the analyzer reads inside one morpheme, which no ending of their own shows: the morpheme's entries that inflect get `label` (`行きゃ`, `飲んできゃ`: `行く`, `ていく` [ば form], for `行けば`, `飲んでいけば`).",
      ),
      [],
    ),
    grammarAfter: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            lines: doc(
              strings,
              "Grammar-file phrases, as written in the file (`うちに`).",
            ),
            pos: doc(
              strings,
              "Parts of speech of the morpheme right before, as in `join`.",
            ),
            surface: Schema.optionalKey(
              doc(strings, "Only these spellings of it (`の`)."),
            ),
          }),
        ),
        'Grammar-file phrases found over several words only right after one of these: `うちに` "while" after a verb, an adjective, an ending or `の` (`若いうちに`, `今日のうちに`), not `うち` "home" and `に` at the start of a clause (`うちに帰る`). A phrase in several rules is found after any of them.',
      ),
      [],
    ),
    grammarNotAfter: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            lines: doc(
              strings,
              "Grammar-file words, as written in the file (`いけない`).",
            ),
            pos: doc(
              strings,
              "Parts of speech of the morpheme right before, as in `join`.",
            ),
            surface: Schema.optionalKey(
              doc(strings, "Only these spellings of it (`て`)."),
            ),
          }),
        ),
        'Grammar-file words that are other words right after one of these, though spelled alike: `いけない` "must not" after `は` (`行ってはいけない`), but after the て form `いけ` is `行く` (`ついて|いけない` "can\'t keep up").',
      ),
      [],
    ),
    senseUse: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            line: doc(
              Schema.String,
              "The grammar-file word, as written in the file (`な`).",
            ),
            pos: doc(Schema.String, "The line's part of speech in the file."),
            sense: doc(
              Schema.String,
              "How the sense starts, which then comes first; the others keep their order.",
            ),
            itself: Schema.optionalKey(
              doc(
                strings,
                "Only where the analyzer reads the word, or the first morpheme of it, as one of these parts of speech.",
              ),
            ),
            clauseStart: Schema.optionalKey(
              doc(
                Schema.Boolean,
                "Only where the word starts a sentence or clause.",
              ),
            ),
            after: Schema.optionalKey(
              doc(
                Schema.Array(Neighbour),
                "Only right after one of these morphemes.",
              ),
            ),
            before: Schema.optionalKey(
              doc(
                Schema.Array(Neighbour),
                "Only right before one of these morphemes.",
              ),
            ),
          }),
        ),
        'The sense a grammar-file word opens on where its neighbours tell which one it is: `な` after an adjective, たい or だ is a feeling (`いいな`), not "don\'t" (`行くな`); `ない` after an adjective is "not" (`高くない`), not "there isn\'t". The first rule that fits decides.',
      ),
      [],
    ),
    adverbUse: Schema.optionalKey(
      doc(
        Schema.Struct({
          pos: doc(
            strings,
            "Parts of speech of a noun that may be an adverb, as in `join` (`名詞-普通名詞-副詞可能`).",
          ),
          except: orDefault(
            doc(
              strings,
              'Words whose adverb entry means something else (`今` "another; more"), by base form.',
            ),
            [],
          ),
          notBefore: doc(
            strings,
            "Parts of speech of what makes the noun before it a noun: a particle or the copula (`万一に備える`).",
          ),
        }),
        'A noun the dictionary also has as an adverb (`万一` "emergency", "by some chance"): before anything but one of `notBefore`, its adverb entries come before its noun entries (`万一失敗したら`).',
      ),
    ),
    nounUse: Schema.optionalKey(
      doc(
        Schema.Struct({
          pos: doc(
            strings,
            "Parts of speech of a noun, as in `join` (`名詞`).",
          ),
          before: doc(
            Schema.Array(Neighbour),
            "What makes the noun before it a noun: a particle that marks one (`が`, `を`, `は`, `も`) or `する`, which makes it a verb's noun (`満足した`), not one that may make an adverb (`に`) or a modifier (`の`).",
          ),
        }),
        'A noun the dictionary also has as an adjective (`危険` "danger", "dangerous"): before one of `before`, its noun entries come before its adjective entries (`危険も` "danger"); elsewhere they keep their order (`危険な`, `異常に高い`).',
      ),
    ),
    adjectiveUse: Schema.optionalKey(
      doc(
        Schema.Struct({
          pos: doc(
            strings,
            "Parts of speech of a noun that may be an adjective, as in `join` (`名詞-普通名詞-形状詞可能`).",
          ),
          before: doc(
            Schema.Array(Neighbour),
            "What makes the noun before it an adjective: the copula (`な`, `だ`, `じゃ`).",
          ),
        }),
        'The other way round from `nounUse`: before one of `before`, its adjective entries come before its noun entries (`馬鹿な` "stupid", not "idiot"; `暇だ` "free").',
      ),
    ),
    prefixes: orDefault(
      doc(
        strings,
        "Parts of speech of morphemes that join the word after them (`接頭辞`: `お` + `茶`).",
      ),
      [],
    ),
    suffixes: orDefault(
      doc(
        strings,
        'Parts of speech of morphemes that make a new word of the word before them (`接尾辞`: `機械` + `屋` "mechanic"). Such a word without an entry of its own is shown by its parts, each with its own entries, not as its head.',
      ),
      [],
    ),
    auxiliaries: orDefault(
      doc(
        strings,
        "Parts of speech of auxiliary verbs that a `join` rule writes onto the verb before them (Kiwi's `VX`): the word is looked up as its text up to the auxiliary with the auxiliary's base forms first (`전해` + `지다`: `전해지다` \"to be passed down\"; `도와주다`), then by the head's own.",
      ),
      [],
    ),
    compoundPos: orDefault(
      doc(
        strings,
        'Parts of speech of morphemes that make a compound when a `join` rule writes them together (Korean `NNG`, `NNP`: `양자` + `역학`, "quantum mechanics"). Such a word without an entry of its own is shown by its parts, as a word made with `suffixes` is, the longest the dictionary has first (`발색|단`).',
      ),
      [],
    ),
    compoundVerbs: orDefault(
      doc(
        strings,
        "Parts of speech of a verb the analyzer may read as one morpheme though it is two verbs written together (Japanese `動詞`: `住み着く` is `住む` + `着く`). One the dictionary lacks, by its spelling and its base forms, is cut into the two verbs it has: the first in the stem form written, the second by the rest of the base form (`住み|着い`), so each shows its own entries.",
      ),
      [],
    ),
    compoundPiece: orDefault(
      doc(
        Schema.Int,
        'Fewest letters a piece of a `compoundPos` morpheme the dictionary lacks may have when it is cut into nouns the dictionary has: shorter pieces match by chance (Korean `2`: not `간` "liver" in the name `간송`).',
      ),
      2,
    ),
    spacedWords: orDefault(
      doc(
        Schema.Boolean,
        'The language writes a space after each word with its particles and endings (Korean eojeols), so the piece the segmenter gives is a whole word. A headword spelled as it is written, other than a noun, verb or adjective, is that word, even where the analyzer cuts it into a stem and endings: it comes first (`하지만` "but", cut `하` + `-지만`). A word the analyzer reads as a verb with endings is no noun spelled alike (`하지` "summer solstice", for `하` + `-지`). Off for Japanese, written without spaces, where `だったら` after a noun is the copula, not the conjunction.',
      ),
      false,
    ),
    finalEndings: orDefault(
      doc(
        strings,
        'Parts of speech of an ending that closes a sentence, as in `join` (Kiwi\'s `EF`), in a language with `spacedWords`: a verb or adjective with one is what the sentence says, not an adverb or determiner spelled alike (`와` of `집에 와` is `오다`, not `와` "stampedingly").',
      ),
      [],
    ),
    ranksByPos: orDefault(
      doc(
        Schema.Boolean,
        'A word\'s or part\'s entries of the parts of speech `upos` gives the analyzer\'s reading come before its others, which keep their order (Korean `우리` the pronoun "we" before `우리` "cage"; the particle `-는` before the ending). A word written in kanji is ranked by the analyzer\'s reading of it first, where it gives one (`彼` かれ "he", not か "that").',
      ),
      false,
    ),
    ranksAlike: orDefault(
      doc(
        Schema.Array(strings),
        'Groups of UD tags that `ranksByPos` doesn\'t tell apart where `upos` gives a reading several of them: UniDic tags `時々` a noun that may be an adverb, and whether "sometimes" or "seasonal" comes first is the dictionary\'s order.',
      ),
      [],
    ),
    upos: orDefault(
      doc(
        Schema.Record(Schema.String, strings),
        "The dictionary's parts of speech (a prefix of its tags, as in `pos`) as Universal Dependencies tags (`名詞`: `NOUN`), to tell which entries fit the analyzer's reading of a word.",
      ),
      {},
    ),
  }),
  "A morphological analyzer finds the word around the clicked piece, for a script without spaces whose segmenter cuts words short (`食|べ|ま|した`). With context, the word is returned as `match` and its morphemes as `segments`, each looked up by its base form. Leave the table out for no analyzer.",
);
