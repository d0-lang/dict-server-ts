import { Schema } from "effect";
import { strings, doc, orDefault } from "./fields.ts";
import { Analyzer } from "./analyzer.ts";

export const Context = doc(
  Schema.Struct({
    verbBracket: orDefault(
      doc(
        Schema.Boolean,
        "The rest of a verb phrase goes to the end of the clause (German `tritt morgen in Kraft`).",
      ),
      false,
    ),
    hyphenWords: orDefault(
      doc(
        Schema.Boolean,
        "Some words are hyphen-joined parts (`что-нибудь`), which the segmenter splits; with context the parts are joined back into one word.",
      ),
      false,
    ),
    reflexive: Schema.optionalKey(
      doc(
        Schema.String,
        "The reflexive pronoun phrases are written with (German `sich` in `sich vorstellen`), which stands for any of `reflexives` in a sentence (`ich stelle mich vor`).",
      ),
    ),
    reflexives: orDefault(
      doc(strings, "Reflexive pronouns a phrase's `reflexive` stands for."),
      [],
    ),
    reflexiveSubjects: orDefault(
      doc(
        Schema.Record(Schema.String, strings),
        "Reflexive pronouns that are also a plain object, with the subjects that make them reflexive: German `mich` stands for `sich` only with `ich` in its clause (`ich freue mich`, not `das freut mich`). A pronoun not listed always may (`sich`). An elided subject (French `j'`) counts in the word it is written onto (`j'en ai marre et me lève`). Without `reflexive`, where a reflexive's forms spell the person's pronoun, a verb phrase opening with one of these needs its subject alike (French `me lève`: `je me lève`, not `il me lève`).",
      ),
      {},
    ),
    cliticClimbing: orDefault(
      doc(
        strings,
        "Verbs whose pronoun may belong to the infinitive after them (Spanish `te puedes encontrar`, `me voy a dar una ducha`), each with the word that comes before the infinitive, if any (`poder`, `ir a`). A reflexive's form that ends in a form of one (`te puedes`, of `poderse`) is no match where its infinitive follows. Another verb keeps its pronoun (`me levanto a comer` is `levantarse`).",
      ),
      [],
    ),
    causatives: orDefault(
      doc(
        strings,
        'Verbs that make or let the infinitive after them happen, or perceive it (Italian `fare`, `lasciare`, `sentire`): with a pronoun other than `impersonal.pronoun`, the pronoun is the infinitive\'s doer (`ti fa addormentare`, "it makes you fall asleep", not `farsi`), so `cliticClimbing` holds for them; with that pronoun they are the reflexive (`si fece sentire`, `farsi`).',
      ),
      [],
    ),
    imperativeReflexives: orDefault(
      doc(
        strings,
        "Of `reflexiveSubjects`, those that stand for `reflexive` without their subject when the verb opens the clause, as an imperative's does (`Freu dich!`).",
      ),
      [],
    ),
    preverbalNegation: orDefault(
      doc(
        strings,
        "The negation standing before a verb and its object pronouns (French `ne`, `n'`). A part of the clause opening with a conjunction, it and a reflexive pronoun shares the subject before it (`je mange et ne me lève pas`), and a clause opening with it, one of `imperativeReflexives` and a verb is an imperative (`Ne te lève pas !`).",
      ),
      [],
    ),
    imperativeStem: Schema.optionalKey(
      doc(
        Schema.Struct({
          pronouns: doc(
            strings,
            "Of `imperativeReflexives`, those whose imperative is the verb's stem, with or without `-e` (`freu dich`, `halt dich fest`).",
          ),
          infinitiveEndings: doc(
            strings,
            "Endings an infinitive drops to give the stem (`en` of `freuen`), longest first.",
          ),
          notEndings: doc(
            strings,
            "Endings that, added to the stem, make a statement or question and no imperative (`t`: `Freut dich das?`).",
          ),
        }),
        "How an imperative with one of `pronouns` is told from a verb that only opens a question.",
      ),
    ),
    impersonal: Schema.optionalKey(
      doc(
        Schema.Struct({
          pronoun: doc(
            Schema.String,
            "The third-person reflexive pronoun that also makes a verb impersonal or passive (Spanish `se`, Italian `si`).",
          ),
          markers: doc(
            strings,
            "Words that, right after the verb, mark it impersonal (`que`: `se dice que`, `se estima que`).",
          ),
          elided: Schema.optionalKey(
            doc(
              Schema.String,
              "`pronoun` as written onto a verb starting with a vowel (French `s'`: `ça s'achète`).",
            ),
          ),
          subjects: orDefault(
            doc(
              strings,
              "Subject pronouns that, before the pronoun in its clause, make it the subject's own reflexive (`ella se acuerda que`, `ella ya se acuerda que`).",
            ),
            [],
          ),
          label: doc(
            Schema.String,
            "The label the plain verb gets where its reflexive's form opens with `pronoun` (`impersonal se`): the pronoun may mean people in general, or that something is done (`se venden casas`). Explained in `labels.toml`.",
          ),
        }),
        'A reflexive verb\'s form opening with `pronoun` is no match where one of `markers` follows it and no subject or content word stands before it (`se dice que` is "it is said that", not `decirse`): the plain verb comes first, the reflexive after it. Wherever such a form matches, the plain verb gets `label`.',
      ),
    ),
    negation: Schema.optionalKey(
      doc(
        Schema.String,
        "The particle that negates a verb, where negation changes the case of the verb's object (`не имеет значения` for `иметь значение`).",
      ),
    ),
    maxGap: orDefault(
      doc(
        Schema.Int,
        "Words allowed between a verb and the rest of its phrase.",
      ),
      1,
    ),
    phrasePlaceholders: orDefault(
      doc(
        Schema.Array(Schema.String),
        "Words a multi-word entry writes for any word in their place (`kāda` in `iet kāda pēdās`). One stands for any word of the sentence there (`iet tēva pēdās`), though not the clicked word, and one at either end may be left out (`asinis sakāpj galvā kādam`: `man asinis sakāpj galvā`).",
      ),
      [],
    ),
    possessivePlaceholders: orDefault(
      doc(
        strings,
        "Of `phrasePlaceholders`, those that stand for a possessive (`one's` in `on one's way`): one of `possessives`, or a word ending in one of `possessiveEndings` (`on my way`, `on Tom's way`, not `on the way`).",
      ),
      [],
    ),
    possessives: orDefault(
      doc(
        strings,
        "With `possessivePlaceholders`: the possessive words (`my`).",
      ),
      [],
    ),
    possessiveEndings: orDefault(
      doc(
        strings,
        "With `possessivePlaceholders`: what a noun's possessive ends in (`'s`).",
      ),
      [],
    ),
    literalPhrases: orDefault(
      doc(
        strings,
        'Headwords of several words that a sentence nearly always writes literally: `to the` is an entry ("to the power of"), and `went to the shop` has nothing of it. A word of the sentence doesn\'t show them; looked up themselves, they answer as any entry.',
      ),
      [],
    ),
    clausePhrases: orDefault(
      doc(
        strings,
        'Headwords that are a sentence of their own, and mean something else before more words: Spanish `ya está` "that\'s it" (`ya está en casa`), `dónde está` "where are you?" (`¿dónde está el baño?`). In a sentence they show only where the clause ends after them.',
      ),
      [],
    ),
    startPhrases: orDefault(
      doc(
        strings,
        'With `context.analyzer`: headwords of several words that mean something else after other words of the clause: Japanese `なんだ` "what!" (`そうなんだ` "I see"), `ところで` "by the way" (`今のところで`). In a sentence they show only where a clause starts. One the grammar file has as a conjunction and as a particle (`でも` "but", "even") opens on the conjunction there and on the particle elsewhere (`子供でも`).',
      ),
      [],
    ),
    orderedPhrases: orDefault(
      doc(
        strings,
        'Verb phrases that mean only their words when the verb stands after the rest: Polish `mieć miejsce` "to take place" (`to miejsce ma duszę`, "this place has a soul"). Any other verb phrase is found in either order.',
      ),
      [],
    ),
    interjectionsInside: orDefault(
      doc(
        Schema.Boolean,
        'Interjections of several words show inside a sentence too: Arabic `أراك غدا إن شاء الله` ("God willing"), `صباح الخير يا أمي`. Elsewhere they show only as a clause of their own, since Polish `Może być.` is "that will do" and `nie może być gorzki` is literal.',
      ),
      false,
    ),
    headwordAfter: orDefault(
      doc(
        strings,
        'Of `verbAfter`, the words a verb spelled as its headword can follow, where that is a finite form: Arabic `عندما عاش` ("when he lived"), not `لم`, which no past follows (`لم تحقق` is `حَقَّقَ`, not `تَحَقَّقَ`). After the others such a verb goes behind those the word is a form of, as an infinitive does.',
      ),
      [],
    ),
    nameArticles: orDefault(
      doc(
        strings,
        "Articles that open names (English `The Valley`): a headword of one and a capitalised word matches a sentence only where that word is capitalised, so `the valley` stays a valley.",
      ),
      [],
    ),
    separableVerbs: orDefault(
      doc(
        Schema.Boolean,
        "Separable verbs: the finite verb with its particle at the end of the clause (`fand ... statt` -> `stattfinden`).",
      ),
      false,
    ),
    infinitiveMarkers: orDefault(
      doc(
        strings,
        "With `separableVerbs`: words that mark an infinitive (German `zu`), which may follow a separable verb's particle in its clause without a comma, apart (`fing an zu schreien`) or inside the infinitive after its particle (`fing an aufzuräumen`).",
      ),
      [],
    ),
    clauseConjunctions: orDefault(
      doc(
        strings,
        "Conjunctions that end a clause without punctuation, where the verb bracket and separable verbs look for the clause's end, and a reflexive pronoun for its subject (`reflexiveSubjects`).",
      ),
      [],
    ),
    participleStemEndings: orDefault(
      doc(
        strings,
        "With `separableVerbs`: what a verb's participle ends in before an adjective ending (`import.participleDeclension.endings`), so a declined participle counts as an adjective (`befestigt` + `en`) and a past form (`stand` + `en`) doesn't. A comma between two adjectives with the same ending is a list's, inside the clause (`lassen sich in isolierten, befestigten Außenposten nieder`).",
      ),
      [],
    ),
    phrasalParticles: orDefault(
      doc(
        strings,
        "Particles that make another verb of the one before them (English `off`: `take off`, `turn off`). In a verb phrase they may stand after the verb, apart from it by its object (`took his coat off`, at most `maxGap` words), though they are no content word; not where a word of `noVerbAfter` or a content word follows, whose preposition they are (`put it in the box` is not `put in`). Such a phrase is no match either right after a word of `noVerbAfter` (`turn the lights off` is not `light off`).",
      ),
      [],
    ),
    reflexiveParticles: orDefault(
      doc(
        strings,
        "Words that make a verb reflexive (`się` in `bawić się`). In a verb phrase they may stand on either side of the verb, apart from it, though they are no content word (`Dobrze się bawię`).",
      ),
      [],
    ),
    capitalNouns: orDefault(
      doc(
        Schema.Boolean,
        "Nouns are written with a capital letter (German), so a capitalised word of two or more letters inside a sentence ranks entries with a capitalised lemma first (`In wenigen Tagen`: `der Tag` before `tagen`).",
      ),
      false,
    ),
    nominalizers: orDefault(
      doc(
        strings,
        "With `capitalNouns`: words after which a capitalised infinitive is likely the verb used as a noun (`zum Binden`, `das Tragen`), so the verb keeps its place among the capitalised lemmas. With `nounOrVerb`, a noun spelled as the word goes first (`das Leben`).",
      ),
      [],
    ),
    contractions: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        "Forms a phrase's last word takes when it merges with the word after it, by form: a preposition with the article (French `du` for `de`, so `à partir du siècle` is `à partir de`; Spanish `del` for `de`), or an elided word written onto the next one, keyed by its apostrophe form, which stands for any word starting with it (`qu'` for `que`: `parce qu'il` is `parce que`).",
      ),
      {},
    ),
    verbAfter: orDefault(
      doc(
        strings,
        "Words a verb follows (subject and object pronouns, the negation): after one, in its clause, a word's one-word verb and auxiliary entries come before its others (French `je passe` opens on `passer`, not the noun `passe`), a verb whose lemma is the word itself after the verbs it is a form of (`dire` before `dit` \"called\"). With `elision`, an elided word counts in either place: the host of `n'oublie` follows `n'`, and the word after `qu'il` follows `il`.",
      ),
      [],
    ),
    afterOpeningVerb: orDefault(
      doc(
        strings,
        "Words before which a clause opens on its verb (German subject and object pronouns: `Hast du Zeit?`, `Versuch es!`): there a word that opens on a noun opens on its verb instead (`haben`, not `die Hast`). For a language whose nouns are capitalised, as every sentence's first word is.",
      ),
      [],
    ),
    verbBeforeJoined: orDefault(
      doc(
        strings,
        "Words a hyphen joins to the verb before them (French inverted subjects and imperative objects: `dit-il`, `donne-moi`, `vas-y`): before one, a word's verb and auxiliary entries come before its others, as after `verbAfter`.",
      ),
      [],
    ),
    noVerbAfter: orDefault(
      doc(
        strings,
        "Words no verb follows (determiners that are never a pronoun: French `des`, `ces`, `mon`): after one, in its clause, a word's one-word verb entries come after its others (`des mesures` opens on the noun, not `mesurer`).",
      ),
      [],
    ),
    nounOrVerb: Schema.optionalKey(
      doc(
        Schema.Struct({
          keep: doc(
            strings,
            "Labels of verb forms that stay beside the noun (German `past ptcp`: `das Geschriebene`).",
          ),
          subjects: doc(
            strings,
            "Pronouns that open a clause with their verb right after (`Ich warte`): a lowercase word there shows no noun.",
          ),
          shortForms: doc(
            strings,
            "Endings of a verb's form that is rarely written without its last vowel (German `hunger` for `hungere`): a noun spelled so goes before the verb, whose infinitive is the word and `n`.",
          ),
          shortBefore: doc(
            strings,
            "Words that, right after it, make it the verb all the same (`ärger dich nicht`).",
          ),
          overAdjective: orDefault(
            doc(
              strings,
              "Of those, nouns that go before an adjective spelled so too (`ärger`, of `arg`; not `alter`, of `alt`).",
            ),
            [],
          ),
        }),
        "In a language that capitalises nouns, what tells a noun from a verb spelled alike (`nounOrVerb.ts`): a word with a capital inside a sentence that opens on its noun shows no verb, but for one whose infinitive it is (`Ich habe Hunger`, not `hungern`; `beim Essen` keeps `essen`).",
      ),
    ),
    nextWord: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            words: doc(
              strings,
              "The clicked words the rule is for, as the text spells them.",
            ),
            opens: Schema.optionalKey(
              doc(
                Schema.String,
                "The entry (its headword) that comes first when the rule holds. Without it, the one whose headword is the clicked word (with `pos`: German `das` is a pronoun in `das ist gut`).",
              ),
            ),
            sense: Schema.optionalKey(
              doc(
                Schema.String,
                'How a sense of that entry starts, which comes first in it (German `sie kommen`: "they"). These rules come after the others; with `pos`, one speaks only of a word that opens on it.',
              ),
            ),
            subjectOf: Schema.optionalKey(
              doc(
                Schema.Struct({
                  endings: orDefault(strings, []),
                  verbs: orDefault(strings, []),
                  notVerbs: orDefault(strings, []),
                  objects: orDefault(strings, []),
                }),
                "The clicked word is a pronoun, and the verb whose subject it is, by where it stands, ends in one of `endings` or is one of `verbs`, and none of `notVerbs`: all the rule asks. `objects` may stand before the verb with the subject still to come (`was machen sie?`) (German `sie kommen`, `kommen sie?`, `dass sie morgen kommen`, not `sie kommt`). A subject keeps no case label.",
              ),
            ),
            clauseVerb: Schema.optionalKey(
              doc(
                Schema.Struct({
                  endings: doc(
                    Schema.Record(Schema.String, strings),
                    "What stands in the verb's form for the ending of its infinitive.",
                  ),
                  verbs: orDefault(
                    doc(strings, "Forms the endings don't give."),
                    [],
                  ),
                  notVerbs: orDefault(
                    doc(strings, "Forms that rarely are its verb."),
                    [],
                  ),
                  objectVerbs: orDefault(
                    doc(
                      strings,
                      "Forms that right before the word have it as their object as often (`Tom glaubt ihr`): there they only count in a question, or after no more than adverbs and a preposition's noun (`Am Montag schreibt ihr einen Test`).",
                    ),
                    [],
                  ),
                  notWith: orDefault(
                    doc(
                      strings,
                      "Forms of another person: beside one in the clause, only `verbs` count, since what else ends so is a participle (`Tom hat ihr alles erklärt`).",
                    ),
                    [],
                  ),
                }),
                "With `stands`: a verb of the clause has the form the clicked pronoun asks for (German `wenn ihr das macht`, `Nachrichten findet ihr dort`: `en` is `t`; not `sie half ihr`).",
              ),
            ),
            noCase: orDefault(
              doc(
                Schema.Boolean,
                'With `sense`: the entry loses its case label, which speaks of another of its senses (German `ihr` "you" is no dative).',
              ),
              false,
            ),
            next: Schema.optionalKey(
              doc(
                Schema.Literals([
                  "verb",
                  "onlyVerb",
                  "notVerb",
                  "nominal",
                  "noun",
                  "function",
                  "adjective",
                  "infinitive",
                  "noInfinitive",
                  "noVerb",
                ]),
                'What the next word, looked up alone, opens on: a verb (`verb`), a verb with no noun, adjective or name among its first entries (`onlyVerb`), anything else (`notVerb`), or a noun, name, adjective, determiner or number (`nominal`). `noun`: a word with a capital, where nouns have one (`capitalNouns`; German `wie Tom`, "like"). `function`: a pronoun, determiner, preposition or conjunction (German `der Mann, der mich kennt`). `adjective`: an adjective or adverb in its dictionary form (`zu spät`, "too"). `infinitive`: a verb\'s dictionary form (`zu gehen`, "to"). `noInfinitive`: words follow in the clause, and none is an infinitive (Polish `może Tom przyjdzie`, "maybe", beside `Tom może przyjść`, "can"). `noVerb`: no other word of the clause opens on a verb (Polish `Tom je obiad`, "eats", beside `kupiłem je`, "them").',
              ),
            ),
            begins: orDefault(
              doc(
                strings,
                "With `next`: the next word starts with one of these.",
              ),
              [],
            ),
            nextWords: orDefault(
              doc(strings, "Next words that make the rule hold by themselves."),
              [],
            ),
            skipping: orDefault(
              doc(
                strings,
                "Words between that are passed over: the next word is the one after them (`who doesn't work`).",
              ),
              [],
            ),
            opensQuestion: orDefault(
              doc(
                Schema.Boolean,
                "The rule also holds when the word opens a sentence that ends in a question mark.",
              ),
              false,
            ),
            notBefore: orDefault(
              doc(strings, "Next words the rule never holds before."),
              [],
            ),
            notAfter: orDefault(
              doc(
                strings,
                "Words right before the clicked one that the rule never holds after.",
              ),
              [],
            ),
            pos: Schema.optionalKey(
              doc(
                Schema.String,
                'The part of speech of the entry `opens` names, as a UD tag, where several share the headword (Arabic `حَتَّى`: "until" and "even").',
              ),
            ),
            stands: Schema.optionalKey(
              doc(
                Schema.Struct({
                  opensStatement: orDefault(
                    doc(
                      Schema.Boolean,
                      "It opens a sentence that doesn't end in a question mark.",
                    ),
                    false,
                  ),
                  opensSentence: orDefault(
                    doc(Schema.Boolean, "It opens a sentence."),
                    false,
                  ),
                  opensClause: orDefault(
                    doc(
                      Schema.Boolean,
                      "It opens a sentence, or follows punctuation (Polish `nie wiem, czy`).",
                    ),
                    false,
                  ),
                  endsClause: orDefault(
                    doc(Schema.Boolean, "No word of its clause follows it."),
                    false,
                  ),
                  insideClause: orDefault(
                    doc(
                      Schema.Boolean,
                      "Another word of its clause stands before it (German `er sieht aus wie Tom`, not `ich weiß, wie Tom denkt`).",
                    ),
                    false,
                  ),
                  alone: orDefault(
                    doc(
                      Schema.Boolean,
                      "It is a clause of its own (Polish `Tak, wiem`).",
                    ),
                    false,
                  ),
                  after: orDefault(
                    doc(
                      strings,
                      "It comes right after one of these; a longer one is several words, and a comma before it says that it opens the clause (German `, und`: `Und ihr?`).",
                    ),
                    [],
                  ),
                  afterComma: orDefault(
                    doc(
                      strings,
                      "One of these ends right before it, with punctuation between; a longer one is several words (Ukrainian `про те, що`).",
                    ),
                    [],
                  ),
                  earlierInClause: orDefault(
                    doc(
                      strings,
                      "One of these is earlier in its clause (German `ich gebe ihr`).",
                    ),
                    [],
                  ),
                  earlier: orDefault(
                    doc(
                      strings,
                      "One of these is earlier in its sentence, a comma or not between.",
                    ),
                    [],
                  ),
                }),
                'Where the word has to stand for the rule to hold, any one of these; without `next` and `nextWords`, that is all it asks (Arabic `بعد` ending a clause is "yet", elsewhere "after").',
              ),
            ),
          }),
        ),
        'Words spelled alike that the next word tells apart, where it stands with no punctuation between: Arabic `من` is "who" before a verb and "from" before a noun. The first rule that holds moves its entry first (`nextWord.ts`).',
      ),
      [],
    ),
    onlyAtEnd: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            word: Schema.String,
            pos: Schema.String,
            alone: orDefault(
              doc(
                Schema.Boolean,
                "Only as a clause of its own (`Du kommst, nicht?`, not `Ich komme nicht.`).",
              ),
              false,
            ),
          }),
        ),
        'Entries a word has only at the end of a clause, by their UD tag, left out elsewhere in one: German `nicht` as the interjection "right?", `alle` as the adjective "gone".',
      ),
      [],
    ),
    determiners: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            words: doc(strings, "The determiners, as the text spells them."),
            genders: orDefault(
              doc(
                strings,
                "The genders a singular noun after one has (`Neut`); none after one that is only plural (`zwei`).",
              ),
              [],
            ),
            plural: orDefault(
              doc(Schema.Boolean, "Or the noun is plural (German `die`)."),
              false,
            ),
            pluralEndings: orDefault(
              doc(
                strings,
                "With `plural`: how a plural after one ends (German `den`, a dative: `den Lehrern`; `den Lehrer` is one). Any way, when empty.",
              ),
              [],
            ),
            singularFirst: orDefault(
              doc(
                Schema.Boolean,
                "With `plural`: only where no singular of `genders` is spelled so (German `keinen Zeugen`: one witness; `meinen Kindern`: children).",
              ),
              false,
            ),
            notNames: orDefault(
              doc(
                Schema.Boolean,
                "A plural after one is no name (`keine Mauern`: walls, not the town), as it is none after any with an adjective between (`die nationalen Wahlen`).",
              ),
              false,
            ),
            after: Schema.optionalKey(
              doc(
                Schema.Literals(["preposition", "noun"]),
                "Only right after one (German `auf der Leiter`: feminine; `der Leiter` alone is masculine).",
              ),
            ),
            afterWords: orDefault(
              doc(
                strings,
                "Only right after one of these (German `mit den Sklaven`, a dative: more than one).",
              ),
              [],
            ),
          }),
        ),
        "Determiners that say a noun's gender: of nouns spelled alike, the one of that gender comes first (German `das Steuer` the wheel, `die Steuer` the tax). A form that can be plural too (`or plural`) is one or the other after them. Adjectives may stand between. The first one that fits counts (`determiners.ts`).",
      ),
      [],
    ),
    participle: Schema.optionalKey(
      doc(
        Schema.Struct({
          label: doc(
            Schema.String,
            "The label of `formGrammar.tagged` that a participle's form has (`past ptcp`).",
          ),
          after: doc(
            strings,
            "Verbs that make a tense with it, wherever they stand in the clause (German `haben`).",
          ),
        }),
        'A word that ends its clause, or stands before one of these verbs there, and is both an adjective and a participle, opens on its verb where the clause has a form of one of them: German `hast du das gelernt?` is `lernen`, not `gelernt` "skilled". So does another form of the verb that is the only verb of its clause: `das interessiert mich`.',
      ),
    ),
    verbFirst: Schema.optionalKey(
      doc(
        Schema.Struct({
          share: doc(
            Schema.Finite,
            "How common the verb has to be, as a share of the word that would come first.",
          ),
          after: orDefault(
            doc(
              strings,
              "Words the verb follows as if it opened the sentence: question words.",
            ),
            [],
          ),
        }),
        'The verb stands before its subject (Arabic): where a sentence opens with a word whose first entry is a noun or an adjective, the verb whose headword is spelled the same comes first if it is common enough (`طلب المدير`, "the director asked", not "a request"). Needs `mostCommonFirst`.',
      ),
    ),
    noVerbAfterAdjectiveEndings: orDefault(
      doc(
        strings,
        "Endings of adjective forms no verb follows (Latvian definite `-o`, `-ais`, `-ajā`): after a word that can be an adjective (it has an `ADJ` entry) and ends in one, as after one of `noVerbAfter` (`mīļo pasaku` opens on the noun `pasaka`, not `pasacīt`).",
      ),
      [],
    ),
    participleEndings: orDefault(
      doc(
        strings,
        "Endings of past participles (French `é`, `i`, `it`). After a word that can be an auxiliary (it has an `AUX` entry), with at most two adverbs between, a word shaped like a past participle of a verb it is a form of shows that verb before its first noun entry, passing no adjective or adverb (`elle est partie`: `partir` before `partie` \"part\"). Shaped like one: the word, with one of `import.participleDeclension.endings` or nothing taken off, ends in one of these and is itself a form of that verb, so `j'ai envie` keeps the noun (`envi` is no form of `envier`). These hints apply with `context` only, to the word's own entries: a participle after an auxiliary first, then a verb after `verbAfter` or before `verbBeforeJoined`, then `noVerbAfter`.",
      ),
      [],
    ),
    partOfSpeech: orDefault(
      doc(
        Schema.Boolean,
        "The language has a tagger (`partOfSpeech.model` next to this file, from `bun run train:tagger`), which reads the clicked word's part of speech from its sentence: the word's entries of that part of speech come first (`une belle maison` opens on `beau`, not `la belle`), after the hints above.",
      ),
      false,
    ),
    perfectAuxiliary: Schema.optionalKey(
      doc(
        Schema.String,
        'With `partOfSpeech`: the auxiliary of the perfect (French `avoir`). A participle after a form of it is the verb (`j\'ai travaillé`); elsewhere an adjective the word also is stays first (`la porte est ouverte`: "open").',
      ),
    ),
    openingVerb: Schema.optionalKey(
      doc(
        Schema.Struct({
          label: doc(
            Schema.String,
            "The label of a form by the speaker (`1st person`), from `formGrammar.tagged`.",
          ),
          notBefore: doc(
            strings,
            "Words that keep it a noun: the preposition of what a thing is of (`Juego de mesa`).",
          ),
        }),
        "With `partOfSpeech`, in a language that leaves the subject unsaid: a sentence may open with its verb, which the tagger, learned from newspapers, often takes for a noun (`Trabajo en casa`, `Gioco a calcio`). A clause with no other verb that opens with a word that can be either, before an article or a pronoun, or in the speaker's form before a preposition or an adverb, opens on the verb.",
      ),
    ),
    phrasesAfterWord: orDefault(
      doc(
        strings,
        'Phrase entries shown after the word\'s own entries, because their words mostly mean what they say (`le chercher` "to have it coming": `elle le cherche`): a lemma, or an opening with a final space (`le `), which stands for every verb phrase that starts with it.',
      ),
      [],
    ),
    abbreviationLeads: orDefault(
      doc(
        strings,
        "Words that may stand before an abbreviation as part of it (`и` in `и т. д.`).",
      ),
      [],
    ),
    analyzer: Schema.optionalKey(Analyzer),
  }),
  "What the sentence around a word (`context`) adds to its lookup.",
);
