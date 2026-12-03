# Polish (pl_en)

Tier: **Reviewed** in principle (the user reads Polish), but the profile and grammar lines are not reviewed yet. No context benchmark, no tier-2 work.

Gates (tier 1, run `round4`, 2026-11-06): grammar 97.6%, content 98.1%, random 89.1%.

Corpus: `../corpus/pl`. Written texts are mostly Wikipedia; news and blogs would help.

## Spelling and headword

- No marks or letter variants to normalize.
- Default `[headword]` labels (gender, animacy, aspect, number); no articles.

## Import

- **Reflexive verbs** (`import.reflexive = "after"`, `context.reflexiveParticles`): learners learn `bawić` and `bawić się` as two words, so senses labelled reflexive become an entry of their own. The judge rated it about neutral; kept because it is the right structure. `oglądać się` and `zawężać się` can lead where they mislead.
- **Declined participles** (`import.participleDeclension`): tables list them in the nominative only. `onlyNew` is off, unlike German: a Polish adjective often has only a figurative sense (`zniszczony` "beat-up"), and turning it on made more popovers worse than better.

## Grammar file

- `i` "and" has no Polish line in the dump, so it is a grammar line.
- Forms of `być`, the conditional particles (`by`, `bym`), units, fillers and set phrases Wiktionary lacks are lines.
- **Prepositions** are lines, so they say the cases they take (`w`: `+loc, +acc`): Wiktionary's senses named them in jargon ("denotes inessive position"). Pronouns give their person pronoun and cases (`mnie`: `ja: gen, acc, dat, loc`), the `n`-forms tagged `after-prep`.

## Case and number

- As in Russian: nouns keep their table's case and number, shown as labels last (`kobiety`: `nom pl`, `gen sg`, `acc pl`), narrowed by a preposition before (`dla kobiety`: `gen sg`). The tables already resolve masculine personal and animate accusatives per noun, so animacy picks nothing.
- **Vocative** (`voc sg`) only where it is a form of its own (`kobieto!`, `panie!`): every nominative plural and neuter nominative singular is one too (`psy`, `okno`), which would add a label telling the reader nothing (`onlyUnlikeNominative`).
- **The Middle Polish table** some nouns have besides today's (`pl-mid-decl-noun`, `historicalTables`) gives no case: it lists `kobietę` as a genitive.
- No construction cards.

## With the sentence

- **Negation** (`nie`) puts the object in the genitive, as in Russian.
- **Gap stays 1:** 2 let in as many literal readings as idioms.

## Compounds

- Off: fewer than in Russian or German, mostly with entries of their own. Not measured.

## Known limits

- The matcher misses some phrases that have entries (`od czasu do czasu`, `w zależności od`, `nie da rady`).
- `panie` opens with `pani`.
- English Wiktionary lacks some senses (`oj`, `właśnie` "or rather"), `maksymalnie`, `bonus` and technical terms.
