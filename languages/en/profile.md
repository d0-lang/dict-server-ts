# English (en_en)

English explained in English, for learners who already read simple English.

Tier: **Model only, unreviewed.** No teacher of English has checked the grammar file or a sample. No context benchmark, no tier-2 work.

Gates (tier 1, run `r4`, 2026-12-22, `--reader monolingual`): grammar 98.6%, content 98.4%, random 96.4%.

Corpus: `../corpus/en`, 32 texts: videos with human-made subtitles, Wikipedia, Wikivoyage, Global Voices, NASA, the NHS and two novels.

## Sources

- **Simple English Wiktionary first, then Wiktionary.** Simple alone was understood 87% of the time against 98% for Wiktionary (an early, partial run): it has 3.5 senses a word where Wiktionary has 16, and often lacks the one needed. Its definitions are plainer (a hard word in 30% of the first ones, against 63%), so they open the entry and Wiktionary's follow.
- **What the mix costs:** on 487 shared items, understood 98.2% against 96.9% for Wiktionary alone, but 34% of answers have a sense the judge calls clutter, against 26%. Some of it is a meaning given twice in other words, the rest rare senses. `isRepeated` drops the 15,000 plainest repeats.
- **Simple has no say on grammar words:** it is at its weakest there ("If you have you join something"), so the grammar file replaces it.
- **Quotations are left out** (`type: quotation`, or a `ref`): they are other people's text and were about 90 MB. Examples written for the entry stay.

## Import

- **Size:** 218 MB, from 350 MB for plain Wiktionary, by dropping quotations and all recordings but the first, the only one lookups send.
- **Spellings of another country** (`neighbourhood`, `grey`) are only named by Wiktionary, so `pointerWords` links them to the word.
- `language.toml` comments each other setting.

## Sentences

- **`literalPhrases`:** Wiktionary has entries for `to the`, `of a` and `do in`, which stood first on 4% of the words in the corpus. The list is picked by hand; phrases with an ordinary meaning as well (`go on`) still show.
- **`be` before a verb** is three cards (`constructions.toml`, `verbForms.ts`), not lines of the grammar file: `be + -ing` (`she is not really sleeping`), `be + past participle` (`it is made of wood`) and `be + to` (`she is to start on Monday`). All three are titled `be`, the word clicked. `is` in `it is cold` mentions none of them. The rules and the lists of adjectives (`interesting`, `tired`) come from 90,000 example sentences. On `I'm` and `isn't` the card comes last: first on them, it hid what they are short for.
- **`be + to` needs a person or a passive** (`the house is to be sold`): after another noun it mostly says what something is (`the goal is to win`), so `the prince was to declare the victor` is missed.
- **`hyphenWords`:** `built` in `built-in clock` opens on `built-in`.
- **Enclitics** (`dog's`, `John'll`) are split. Their lines are `VERB` in the grammar file, as Wiktionary files them, or its own entries stay beside them.

## Known limits

- Names of companies and products (`Ghibli`, `Celeron`) are missing or found as another word (`Freight`). They are the largest group of random misses.
- Compounds written otherwise than their headword: `band saw` (`bandsaw`), `re-sawing` (`resaw`).
- `not … anymore`, `not nearly as`, `unique to`: the meaning is in the pattern, and the entry gives only the word.
- `800th`, `4AM`, `CO2`: numbers with letters have few entries.
- `'s` still shows Wiktionary's "contraction of as" after the grammar lines.
- About 40 senses only point elsewhere ("See have to.").
