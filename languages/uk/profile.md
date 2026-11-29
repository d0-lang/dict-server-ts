# Ukrainian (uk_en)

Tier: **Model only, unreviewed.** No reader of Ukrainian has checked the profile, the grammar file or a sample. No context benchmark, no tier-2 work.

Gates (tier 1, run `r6`, 2026-11-07): grammar 99.7%, content 96.2%, **random 80.6%, fails** (93.8% without missing words). The failure is data: English Wiktionary's Ukrainian is thin.

Corpus: `../corpus/uk`, videos, Wikipedia and Українська правда. No gaming or podcasts.

## Spelling and headword

- **Apostrophes:** texts write `’`, `ʼ` and `‘` for the dump's `'`; `lookupKey` reads them alike, for every language.
- **Stress:** `lookupKey` drops it; `stressedLemmas` shows it.
- **ґ is not folded into г:** it would gain a few old spellings (`реґламент`) and merge real pairs (`ґрати` "bars", `грати` "to play").
- No `optionalLetters`: the dump has no ё.
- `standardPronNotes`: a few entries mark the standard IPA "Standard Ukrainian" beside regional ones.

## Import

- **`untrustedFormTags = ["error-unrecognized-form"]`:** the periphrastic future and conditional, written as heading plus phrase.
- **`ownEntryForms = ["passive", "active participle"]`:** passives and adjectival participles keep an entry with the verb's meaning. As bare links, `використовується` lost "is used". Adverbial participles stay links. Russian and Polish have the same problem and don't set it yet (the user kept other languages unchanged).
- Participles of a verb rank after an adjective of the same lemma.

## Grammar file

- It replaces Wiktionary's shared pronoun table, which `untrustedFormTags` can't single out: its rows carry ordinary person tags.
- **Order matters.** `що SCONJ` before `що PRON`, `та CCONJ` before `та DET`, `як CCONJ` before `як ADV`: the other way round made hundreds of popovers worse.
- **No phrase line for `так як`:** transcripts write the manner reading without a comma, so it fired on both.
- `року` has a line, or "rock music" comes before the year.

## With the sentence and compounds

- As in Russian: negation `не`, gap 2, `hyphenWords`. Few multi-word verb entries, so they matter little.
- `abbreviationLeads = ["і", "у", "в"]`.
- **Compounds:** Russian's linkers with Ukrainian stem endings. One-letter adjective endings are left out, being verb endings too. Measured only on the corpus diff.

## Known limits

- Homographs rank by dump order (`стане`, `діє`).
- Where a participle is used verbally, the adjective still leads (`зафіксована`).
- English Wiktionary lacks common words (`класно`, `максимально`, `реально`, `смачно`, `акумулятор`).
- Adverbs in `-о` from adjectives in `-ий` have no entry; deriving them would also turn the Russian `конечно` into `конечний` "finite".
