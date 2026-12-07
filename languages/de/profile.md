# German (de_en)

Tier: **Reviewed** in principle (the user reads German), but the profile and grammar lines are not reviewed yet. No context benchmark; a segments benchmark exists.

Gates (tier 1, run `t1-r8`, 2026-11-06): grammar 98.4%, content 93.4%, random 88.3%.

Corpus: `../corpus/de`, spoken and written; several of the speeches are on politics.

## Spelling and headword

- Nothing to normalize; `ß` and `ss` stay apart.
- Nouns show their article (`[headword] articles`).
- **Capitals.** Without context a capitalized word ranks as a lowercase one. With `context.capitalNouns`, nouns rank first for a capitalized word inside a sentence, except single letters and adjectives before another capitalized word (`der Deutschen Bahn`). Polish and Russian leave it off: there such a capital usually starts a name.
- **`context.nominalizers`** (`zum`, `beim`, `das`, ...): after these a capitalized infinitive keeps the verb on top with the nouns (`zum Binden`). Decided with the user: it can't be perfect, so both entries stay.

## Import

- **Causatives keep their own entry:** read as form pointers, `legen` and `setzen` lost "to lay" and "to put".
- **Irregular comparatives and superlatives** (an umlaut or another stem) get both entries, base first; regular ones stay with the base (decided with the user). The importer has no word frequencies, so common regular ones get grammar lines.
- **Declined participles** (`import.participleDeclension` with `onlyNew`): added only where no other entry has the form, because many participles are adjectives of their own (`bestehend`, `folgend`).

## With the sentence

- **Separable verbs:** a conjunction inside the clause no longer stops the search for the particle, and a capitalized word inside a sentence is never the verb or particle (`in der Hand` is not `handhaben`).
- **Verb bracket** on.
- `import.reflexive` not used yet.

## Compounds

- **Of several cuts, the likeliest:** fewest parts; a noun (or infinitive) as the head of a capitalised word; a word's lemma or linked form as the modifier before a verb stem or a noun's form, and those before other forms; between the same modifier with and without a linker, the linker other compounds give it (`Geburt|s|tag`, `Zahn|seide`); then the commonest parts by word counts. Longest head first misread `Trau|erspiel`, `Supp|ortende`, `Rat|hau|sturm`.
- **Verb stems** (`verbStems`): `Kleb|e|streifen`, `Ausweich|stelle`; the stem is often no form of its own.
- Segments bench (cut before the etymology's second word): 97.8% → 99.0%.

## Grammar file

- Past and subjunctive forms of `sein`, `haben`, `werden` and the modals: Wiktionary only said "to be".
- Units and abbreviations the dump spells as other words (`kg` was `KG` "basement").
- Declined `weiter` "further", which Wiktionary has only as an adverb.
- Set phrases English Wiktionary lacks (`zur Verfügung stehen`).

## Judging

- The gate limits (97.5 / 92.5 / 87.5) were set with the user here, from the judge's noise of about a point.
- The user decided that a word whose meaning comes from another clickable word is no miss when its own popover gives its meaning (`mit` in `mit … rechnen`).

## Known limits

- **Sentence splitting** cuts at `z. B.` and `Abs. 1`: the client's job.
- **Hyphenated words** are split, and `hyphenWords` is off (`Orang-Utans`).
- **Separable verbs missed:** a particle after a comma, or followed by `wie`.
- **Phrases not placed:** a rest that is only an adverb (`daran liegen`), coordination, long gaps, `es geht um`.
- **Trade-offs:** `die Deutschen` leads with the noun; "wanted to" lines lead where the verb is the main verb; unit lines lead for initials (`Hans M.`); names without an entry split as compounds (`Hemmer|ich`, `Grüne|wald`).
- Superlatives read "superlative degree of wichtig", which the judge dislikes; the same goes for Russian comparatives.
- English Wiktionary lacks some senses (`eben` "namely", `gehen um`, `setzen auf`, `jünger` "recent") and many compounds and loanwords.
