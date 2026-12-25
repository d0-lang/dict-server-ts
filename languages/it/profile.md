# Italian (it_en)

Tier: **Model only, unreviewed.** No reader of Italian has checked the profile, the grammar file or a sample. No context benchmark, no tier-2 work.

Gates (tier 1, run `r3`, 2026-11-17): grammar 99.0%, content 94.7%, random 91.3%.

Corpus: `../corpus/it`, videos (two from learner channels), Wikipedia and INPS guides. No news: those sites refused automated fetches.

## Spelling and headword

- **Articles** (`il libro`, `lo studente`, `la casa`), by the word's first letters; `l'acqua` keeps the `f`. Initials and newer words in h get only the label.
- **`import.unmarkedStressForms`:** tables write stress marks that texts don't. A form is indexed without them only in a cell with no unmarked spelling, so `vòi` beside `vuoi` doesn't become `voi`. `lookupKey` stays: final accents tell words apart (`è`/`e`).
- Some current words have every sense tagged archaic, and so are dropped (`gente`, `carcere`).

## Import

- **`import.headwordInflections`** and **`headwordGenders`:** adjective genders are on the headword line and counted as related words. `headwordGenders` is off for French and Spanish, where it put rare adjectives first.
- **`import.participleDeclension`** for every form. With `onlyNew`, `posta`, `detta` and `messa` lost their verbs.
- **`import.untrustedFormTags`:** `error-unrecognized-form` rows are wrong. `error-unknown-tag` rows are real and stay.
- **Form labels say who does it** (`formGrammar.tagged`: `usiamo` is `who: we` of `usare`): the pronoun is mostly left out, and a reader without the language took a bare `tener` or `usare` for no person at all.
- `import.formGlosses` reads pages that only say what they are made of (`usarlo`, `ho`).

## With the sentence

- **`elision`:** a name with an apostrophe (`Dell'Acqua`) keeps the word whole only when the text writes its capitals.
- **`context.contractions`:** articulated prepositions end phrases (`a causa della`).
- **The sentence's part of speech** (`partOfSpeech`, a tagger learned from the treebanks `trainTagger.ts` names): `la prima volta` opens on `primo`, `le posso dare` on the pronoun `le`. `phrasesAfterWord` lists phrases that mostly mean what their words say.
- **Pronouns written onto a verb** (`attachedPronouns`): `usarlo`, `dimmi`, `dammelo` open on the verb, with the pronoun's entry after it. The reflexive comes first where the pronoun is the subject's own: `devo lavarmi`.
- **Constructions** (`constructions.toml`, cards of kind `pattern`), a course's list up to B1: `sta mangiando`, `non fuma più`, `due anni fa` open on the whole construction from any of its words.
- **Neighbour hints:**
  - `verbAfter`: `mi ti si ci vi ne li io tu`. Left out: `lo la le gli l'` (also articles), `non` (`non solo`), and pronouns that follow prepositions.
  - `noVerbAfter`: articles, articulated prepositions, possessives.
  - `participleEndings`: `-nto` only as `-nto`, `-nta`, since `-nti` and `-nte` also end present participles.
- **Not relevant:** compounds, hyphens, verb bracket, separable particles, negation.

## Grammar file

- Forms of `essere` and `avere` are `AUX` lines. `stato` and `stati` keep the noun line first.
- Articulated prepositions and clitics, which opened on plants, notes and letters.
- A line replaces Wiktionary's other grammar senses: check for lost ones (`sia` "both … and", passive `si`).
- `si tratta di` is a phrase line, or `tratta` opens on `trarre`.

## Known limits

- For an elided word with a phrase on the elided part (`tra l'altro`), the eval's API collection orders entries unlike the extension.
- Participles with clitics (`posizionatasi`) and elided articles before numbers (`l'11`) are not handled.
- English Wiktionary lacks some senses and phrases (`in termini di`, `entrare a far parte`).
