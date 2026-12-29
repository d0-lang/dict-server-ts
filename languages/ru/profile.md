# Russian (ru_en)

Tier: **Reviewed**. The user reads Russian: they reviewed the profile and grammar file on 2026-11-04 and graded 56 of 57 benchmark cases right on 2026-11-05. Haiku generates and verifies benchmark cases, at the user's request.

Gates (tier 1, 2026-11-05): grammar 99.3%, content 97.0%, random 90.1%.

Latest judge run (2026-12-24, fresh sample of 1,200): grammar 95.5% (gate 97.5%), content 94.5%, random 91.9%; the right meaning comes first in 84%. The version before it scored 94.4, 96.4 and 91.5 on the same words, 77% first.

Context benchmark (run `i7-xverb`): recall 94.2%, false positives 11.9%. By type: hyphenated 97.7%, verb-idiom 83.9%, abbreviation 100%, clause 90.6%, fixed 97.8%, nominal 96.4%. Segments benchmark: precision 91.9%, 493 of 808 compounds split.

Corpus: `../corpus/ru`, mostly openly licensed or official written texts, few videos.

## Spelling and headword

- **Stress marks.** 86% of raw forms carry them and running text has none, so `lookupKey` drops U+0301 and U+0300 from words with Cyrillic letters. The lemma shown keeps its stress (`stressedLemmas`), and so does each form (`markedForms`), for a lookup's `marked`: `руки́` in `без руки`. A word that can be said two ways there gets none (`замок`), nor do those of `leftUnmarked`. On Wiktionary's own accented examples (`eval/marked-bench.ts`) 89% of words get a mark, 99.8% of them the editor's.
- **ё and е.** Most texts write `е`, so every `ё` form is also indexed with `е`, ranked after real `е` spellings. Lemmas keep `ё`.
- **Pre-reform spellings** (tagged `dated`) are kept: they collide with nothing, and readers of older text need them.
- **Key forms:** a verb whose spelling changes in a way its infinitive doesn't tell shows its first and second person, `скрести́ (скребу́, скребёшь)`, but the 1,000 commonest none (`писа́ть`): a learner learns those one by one (`import.principalParts`). Stress alone doesn't count (`дружи́ть`). Two verbs of one infinitive show apart by them, common or not: `жать (жму, жмёшь)` "to press", `жать (жну, жнёшь)` "to reap".

## Import

- **Form-of senses with no target are glosses.** Otherwise verbal nouns (`продолжение`) lose every sense.
- **`untrustedFormTags`** is set per language: Russian's misparsed tables carry `error-unrecognized-form`, but in Polish that tag sits on real adjective tables.
- **Letter entries rank after the word** (`в`, `к`, `и`).

## Grammar file

- It replaces Wiktionary's entries for pronouns, possessives, demonstratives, `кто`/`что`/`который`, `весь`, `сам` and prepositions, because one shared pronoun table made `мне` reach every personal pronoun. Each sense names its case.
- A phrase with its own entry (`так себе`) is left to that entry, which context shows first.
- **Cases on pronouns and prepositions** (fourth and fifth columns) are written by hand: Wiktionary's shared pronoun table tags `мне` and `нам` alike ("dative, first person"), so only the file can tell `я` from `мы`. The `н`-forms are tagged `after-prep`, which keeps `у его брата` ("his") from being `у него`.

## Case and number

- **Nouns** (`noun`, `name`) keep their table's case and number (`бра́та` `gen sg, acc sg`), shown as labels after the headword's grammar, one per reading (`gen sg`, `acc sg`), last. A preposition's case (`+gen` on `у`) is in the data for narrowing and cards, not a label: its senses' examples show it. Adjectives don't: their labels would list every gender too.
- **Animacy decides the accusative** where the table gives both (`ма́ма`: `мам`, not `ма́мы`).
- **A preposition narrows the label** (`у брата`: `gen sg`), past up to two adjectives or determiners. When it takes none of the form's cases (`по колено`) the labels keep them all. `по` is `+dat` only: its accusative and prepositional uses are rare, and they keep every label.
- **A noun fills a card's slot** (`брату нравится` "брат likes", `у моей сестры есть`), said with the `он`/`они` gloss, the noun in its dictionary form.

## For a reader who knows none of it

Checked with a reader that can't know Russian: every word ciphered, only the popovers to go by (`../corpus/eval/hidden`). Three things misled it: a verb with no hint of who or when, a word opening on a rarer meaning, and a phrase that means something only as a whole.

- **Verb forms say who and when** (`возьму`: `1st person`, `future`), the infinitive too: beside labelled forms a bare `лгать` read as "they lie". Cards say it in their gloss, so each has one card per tense (`мне придётся` "I will have to", `мне пришлось` "I had to").
- **Part of speech by a tagger** (`partOfSpeech.model`, learned from the treebanks UD Russian GSD and Taiga): `это трудно` is "it's hard", `я смог` is `смочь`, not "smog".
- **A preposition has a line per case**, and the noun after it picks the line (`в школу` "to", `в школе` "in"). Of two nouns spelled alike, the one that can be in that case comes first (`из пластика`: "plastic").
- **A noun after a plural adjective or determiner is plural** (`ваши сумки`, not a genitive singular).
- **`firstSenses.tsv`** names the usual meaning of common words whose first one in Wiktionary is rarer. It covers the 4,000 commonest words with several senses. A word no sense of Wiktionary's fits gets a line in `grammar.tsv` instead.
- **Set phrases as patterns** (`в пять часов`, `на неделю`, `чем …, тем …`, `так и` + verb): their words alone mislead.

## With the sentence

- **Hyphenated words.** The segmenter splits `что-то` and `по-русски`, so the parts are joined back (`hyphenWords`). Affixes count only if they start or end at least 3 hyphenated forms.
- **Negation** puts the object in the genitive (`не имеет значения`). Negation is decided at the match's own verb, not per clause.
- **Gap 2** for verb phrases. Polish stays at 1: 2 gave it as many literal readings as idioms.
- **Commas** may stand before the last word of a conjunction of 3 or more words (`после того, как`). Not in two-word ones, where the comma changes the meaning (`так, как`).
- **Not relevant:** verb bracket, separable verbs, reflexive pronouns (`-ся` is part of the verb).
- **Rejected:** free word order for verb idioms (`Свой талант он в землю зарыл`): it has the shape of the hard negatives.

## Compounds

- **On** (user decision): formal text makes up new compounds. Modifiers are combining forms, stems plus `о`/`е`, or spelled-out numbers.
- **Suffixes before compounds** (`compounds.suffixes`): `нудноватой` is `нудный` + `-оватый`, not `вата` "cotton wool", which was the commonest wrong head. Also `-енький`, `-ейший` and `-ость` (`светлость` is "lightness": the title comes from it, and it is the colour term; user decision). Only after a known adjective: a noun with the stem is mostly another word (`рановато` isn't `рана`), so `вороватый` finds nothing.
- **Never split as compounds:** capitalised words, 3 or more parts, word-forming prefixes, words that end like a verb.
- **Rejected:** the linker `и` (misread `дож|и|мать`) and prefix splitting (user).

## Phrase types

The definitions benchmark generation uses. Assigned by script from part of speech and shape.

### fixed

- **Membership:** a multi-word ADV, ADP, CCONJ, SCONJ or PART entry; a PRON or DET with no inflected multi-word form; or an X `phrase` starting with a preposition (`в лицо`, `от имени`). Examples: `так как`, `в том числе`, `по крайней мере`, `после того как`, `во время`, `вряд ли`, `всё равно`, `то есть`.
- **Variants:** `plain` (mid-sentence), `sentence-start` (first word capitalised), `comma` (only for conjunctions ending in `как`/`что`/`чтобы`/`если`/`когда`: written with the comma text uses, `после того, как`).
- **Hard negatives:** the same words in a row with a literal meaning (`так, как он хотел` "the way he wanted" against `так как` "because"; `всё равно нулю` "equal to zero"). The same words in one clause but not adjacent.

### nominal

- **Membership:** a multi-word NOUN, PROPN, NUM or ADJ entry, or a PRON or DET with inflected multi-word forms: adjective + noun, noun + genitive noun, a numeral, `тот же`. Examples: `железная дорога`, `точка зрения`, `уголовное дело`, `Нижний Новгород`, `Новый год`, `тот же`.
- **Variants:** `nominative`, `oblique` (another case, as the sentence requires: `в Нижнем Новгороде`, `с точки зрения`), `plural` where the phrase has a plural.
- **Hard negatives:** the phrase's words in one sentence, not forming the phrase (`с этой точки было плохо видно, но зрение у него хорошее`). An adjective of the phrase with another noun (`железная воля`).

### verb-idiom

- **Membership:** a multi-word VERB entry, or an X `phrase` entry whose first or last word is a verb lemma. Examples: `сойти с ума`, `иметь в виду`, `дать слово`, `выйти из строя`, `сыграть в ящик`, `проливать свет`.
- **Variants:** `inflected` (past or present tense, verb next to the rest), `gap` (one or two words between the verb and the rest: `имею это в виду`), `verb-after` (the rest first: `с ума сошёл`), `negated` (with `не`; the object in the genitive where Russian puts it there: `не имеет значения`).
- **Hard negatives:** the verb in its ordinary sense, with the rest absent (`он сошёл с поезда`). The rest in its literal sense with another verb, or in another clause (`он сказал слово, и ему дали чаю`).

### hyphenated

- **Membership:** a lemma with an inner hyphen between letters and no space; checked first (`что-то`, `кто-нибудь`, `по-русски`, `во-первых`, `юго-запад`, `штаб-квартира`, `научно-технический`, `всё-таки`, `вот-вот`).
- **Variants:** `first-half` (clicked word is the part before the hyphen), `second-half` (the part after), `inflected` (where it inflects: `кого-то`, `чего-нибудь`, `штаб-квартиры`).
- **Hard negatives:** the halves as separate words in one sentence (`Что он сказал, то и сделал`; `кто пришёл, тот и прав`).

### clause

- **Membership:** an INTJ entry, or any other X `phrase`/`proverb`: mostly complete utterances (`я не знаю`, `который час`, `большое спасибо`, `вот это да`, `надо же`, `как бы не так`, `да ну`, `с праздником`).
- **Variants:** `own-sentence` (the utterance alone, as dialogue), `in-dialogue` (followed by more speech after a comma or dash).
- **Hard negatives:** the same words inside a longer clause with their literal meaning (`вот как это работает`, against `вот как` "oh really"; `что это значит`).

### abbreviation

- **Membership:** a multi-word entry made of abbreviations with periods; checked second (`ж. д.`, `и т. п.`, `л. с.`).
- **Variants:** `spaced` (`и т. п.`), `unspaced` (`и т.п.`).
- **Hard negatives:** none meaningful; every case is a positive.

## Known limits

- Idioms used literally are still listed (`лить воду`); only meaning separates them.
- A hyphen part that also stands alone in the sentence doesn't add the hyphenated word.
- Some benchmark misses are noise: the case names the verb's other aspect.
- English Wiktionary lacks `проприетарный` and combining forms such as `пато-`, `космо-`, `грави-`, which makes those compounds misread.
