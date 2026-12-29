# Ukrainian (uk_en)

Tier: **Model only, unreviewed.** No reader of Ukrainian has checked the profile, the grammar file or a sample. The learner round is done (2026-12-26); no person has read it. No context benchmark, no tier-2 work.

Gates (2026-12-26, seed 11, the same 2,200 words before and after the learner's round): grammar 95.9 → **96.9%** (needs 97.5, fails), content 96.3 → **95.6%** (92.5, passes; the drop is within the noise), random 80.3 → **82.7%** (87.5, fails; 93.5% without missing words). English Wiktionary's Ukrainian is thin.

Corpus: `../corpus/uk`, videos, Wikipedia and Українська правда. No gaming or podcasts.

## Spelling and headword

- **Apostrophes:** texts write `’`, `ʼ` and `‘` for the dump's `'`; `lookupKey` reads them alike, for every language.
- **Stress:** `lookupKey` drops it; `stressedLemmas` shows it, and `markedForms` keeps it on each form, for a lookup's `marked`. A preposition moves it in pronouns (`тебе́`, `у те́бе`: `markedAfterPreposition`). On Wiktionary's own accented examples (`eval/marked-bench.ts`) 81% of words get a mark, 98.5% of them the editor's; most of the rest are said both ways.
- **ґ is not folded into г:** it would gain a few old spellings (`реґламент`) and merge real pairs (`ґрати` "bars", `грати` "to play").
- No `optionalLetters`: the dump has no ё.
- `standardPronNotes`: a few entries mark the standard IPA "Standard Ukrainian" beside regional ones.
- **Key forms:** a verb whose spelling changes in a way its infinitive doesn't tell shows its first and second person, `скребти́ (скребу́, скребе́ш)`, but the 1,000 commonest none (`писа́ти`): a learner learns those one by one (`import.principalParts`). Stress alone doesn't count.

## For learners

Every popover should open on what the word means in the sentence. A learner's round on 2026-12-25 and 26, on Tatoeba and the learner videos. A reader that can't know the language (Haiku, every word ciphered, 250 Tatoeba sentences, 3 runs) went from 68.0% to 78.7% right (95% interval of the gain: 6.5 to 14.9 points). With 2,270 lines written by a model it was 82.3%; they were taken out, being nobody's dictionary.

- **First senses** (`firstSenses.tsv`): proposed by a model, each line read. Some move a sense only before a preposition (fourth column), after the plain meaning.
- **One spelling, two words.** Ukrainian has many, told apart in three ways:
  - `usualWords`: one of them is nearly always meant (`стала` "became", not steel; `треба` "one has to", not the rite). The stress says which entry (`сім'я` "family", "seed").
  - `context.wordRule`: the neighbours say it. `його` before a noun is "his", else "him"; `може` with no infinitive after it is "maybe"; `мати` is mother or "to have"; `друга`, `чи`, `як`, `так`, `поки`, `рада`.
  - **`що`** is "that" after a verb of saying or thinking and a comma, "what" in a question or before `сталося` and `робити`. `про те, що` is "that" unless a verb of happening follows; `те, що` is "what".
- **A made word says what it means**, not how it is made: `знайдений` is "found", not "past passive participle of знайти"; the note stands last. So do `новіший` "newer", `тестування` "testing" and `гучно` "loudly" (`meaningsFirst`). A degree or an adverb is made of what its adjective opens on (`розумніший` "smarter"), and of adjectives only: `віконно` stays "window".
- **Cards** (`constructions.toml`) as in Russian: `у мене є`, `мені подобається`, `мені вдалося`. `у` with a noun takes people only (`у сестри є`), or "in the city there is" would read "the city has"; people are Wiktionary's categories (`import.people`).
- **Patterns** for words that mean something only together, and a verb's preposition where English has another (`чекати на` "for").
- `literalPhrases` and `clausePhrases`: `то є`, `я не знаю` have entries, but in a longer sentence say only their words.
- **Labels say who, how many and when** (`1st person`), explained in `labels.toml`.
- **No tagger:** the treebank (UD Ukrainian-IU) is non-commercial. The rules read parts of speech off the dictionary.
- **Dropped:** "the word before is `те`" as the whole rule for `що`: it made `про те, що він хворий` "what".

## Words Wiktionary has no page for

**No meaning is written by hand or by a model.** `grammar.tsv` is for grammar words (prepositions, pronouns, conjunctions, particles) and the lines `main` had. An ordinary word comes from Wiktionary, by a rule from a word it has, or not at all; what is missing needs a new source.

- **Made by rule** (`import.derivedWords`, `reflexiveSuffix`, `negationPrefix`): adverbs, degrees, participles, verbal nouns, verbs with `-ся`. A verb with `-ся` shows its verb's meaning and "reflexive of ...", not a guess: `лаятися` is "to swear", not "to be scolded".
- **`verbPrefix`:** a verb with a prefix is shown as the verb and the prefix, a segment each. Not `с-`, `о-`, `у-`: they split Russian words and nouns. Its `unless` lists what means something else than its parts (`пропав` "disappeared", not "fell"), read off the 875 commonest verbs it split: those find nothing until a source has them.
- **Other spellings** (`misspellings`): `утратив` for `втратив`, `прогулялась`, `йти` and `іти`, and Latin `i` typed for `і` (`вiд`).
- Words without an entry (lower case): learner texts 1,530 → 925 of 79,000, corpus 5,267 → 3,900 of 86,952.
- **Sources looked at:** the Ukrainian translations on English Wiktionary's English pages are good, but the import doesn't read them yet. Slovnyk (GPL) gives a word every English word it ever translated, in no order (`впіймати` "SHAG"). Wikidata has English meanings for 105 of its 16,317 Ukrainian lexemes.

## Import

- **`untrustedFormTags = ["error-unrecognized-form"]`:** the periphrastic future and conditional, written as heading plus phrase.
- **`ownEntryForms = ["passive", "active participle"]`:** passives and adjectival participles keep an entry with the verb's meaning. As bare links, `використовується` lost "is used". Adverbial participles stay links. Russian and Polish have the same problem and don't set it yet (the user kept other languages unchanged).
- Participles of a verb rank after an adjective of the same lemma.

## Grammar file

- It replaces Wiktionary's shared pronoun table, which `untrustedFormTags` can't single out: its rows carry ordinary person tags.
- **Order matters.** `що SCONJ` before `що PRON`, `та CCONJ` before `та DET`, `як CCONJ` before `як ADV`: the other way round made hundreds of popovers worse.
- **No phrase line for `так як`:** transcripts write the manner reading without a comma, so it fired on both.
- `року` has a line, or "rock music" comes before the year.
- **Cases on pronouns and prepositions** (fourth and fifth columns), as in Russian: `мені` is `я: dat, loc`, `у` and `в` take `+gen, +acc, +loc`: they alternate for sound, so `в мене є` "I have" is a genitive too. The `н`-forms after a preposition (`нього`, `неї`, `них`) are tagged `after-prep`; `ним` and `нею` aren't, being the only instrumentals.

## Case and number

- As in Russian: nouns keep their table's case and number, shown as labels last (`братові`: `dat sg`, `loc sg`), narrowed by a preposition before (`при братові`: `loc sg`). Animacy picks the accusative only for the few nouns whose table gives both.
- **Vocative** (`voc sg`) only where it is a form of its own (`брате!`, `мамо!`): every nominative plural is one too (`onlyUnlikeNominative`).

## With the sentence and compounds

- As in Russian: negation `не`, gap 2, `hyphenWords`. Few multi-word verb entries, so they matter little.
- `abbreviationLeads = ["і", "у", "в"]`.
- **Compounds:** Russian's linkers with Ukrainian stem endings. One-letter adjective endings are left out, being verb endings too. Measured only on the corpus diff.

## Known limits

- Homographs without a line in `usualWords` or a `wordRule` rank by how common the word is.
- Where a participle is used verbally, the adjective still leads (`зафіксована`).
- English Wiktionary lacks many words of news and Wikipedia texts (`акумулятор`): the random gate fails on them. Its English pages' translation lists hold few of them.
- No adverb is made from `конечний`: `конечно` is Russian "of course".
