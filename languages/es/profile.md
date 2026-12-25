# Spanish (es_en)

Tier: **Model only, unreviewed.** No reader of Spanish has checked the profile, the grammar file or a sample. No context benchmark, no tier-2 work.

Gates (tier 1, run `r3`, 2026-11-17): grammar 98.4%, content 95.0%, random 91.6%.

Corpus: `../corpus/es`. Spoken mostly from Spain; written all from Spain (Wikipedia and government guides), with no news.

## Spelling and headword

- Accents tell words apart (`el`/`él`, `si`/`sí`), so `lookupKey` keeps them.
- **Articles** (`el libro`, `la casa`). Feminine nouns with a stressed first a take `el` and keep the `f` (`el agua` `f`), told by the spelling; `headword.articlesBefore` names the exceptions.

## Import

- **`import.headwordInflections`:** nouns and adjectives have no tables; plurals and feminines are on the headword line.
- **`import.untrustedFormTags`:** rows tagged `error-unrecognized-form` are wrong (`vete` under `ver`, `este` under `ese`).
- `participleDeclension` off: tables list all four participle forms.
- **Form labels say who does it** (`formGrammar.tagged`: `tenemos` is `who: we` of `tener`): the pronoun is mostly left out, and a reader without the language took a bare `tener` or `usare` for no person at all.
- A sense labelled `pronominal` or `reflexive, intransitive` is the reflexive's (`llamarse`, `sentarse`, `quedarse`).

## With the sentence

- **`context.contractions`:** a phrase ending in `de` or `a` also matches before `del` and `al`.
- **The sentence's part of speech** (`partOfSpeech`, a tagger learned from the treebanks `trainTagger.ts` names): `¿qué dice esa?` opens on the pronoun `esa`. `phrasesAfterWord` lists phrases that mostly mean what their words say.
- **Pronouns written onto a verb** (`attachedPronouns`): `verlo`, `dámelo`, `quédate` open on the verb, with the pronoun's entry after it. The reflexive comes first where the pronoun is the subject's own: `voy a sentarme`.
- **Constructions** (`constructions.toml`, cards of kind `pattern`), a course's list up to B1: `voy a comer`, `lleva una hora esperando`, `ya no vive aquí` open on the whole construction from any of its words.
- **Neighbour hints,** because a noun lemma ranks before the verb whose form it is (`trata`, `cuenta`):
  - `verbAfter`: the clitics `me te se nos os le les` and `yo tú usted ustedes`. **Left out:** `no` and the other pronouns (`entre ellos uno` opened on `unir`).
  - `noVerbAfter`: articles and possessives that are never pronouns. Left out: demonstratives (`esto es`) and `al` (`al llegar`).
  - `participleEndings`: from the dump's tables.
- **Not relevant:** compounds, `hyphenWords`, verb bracket, separable particles, negation.

## Grammar file

- Letter names opened first (`de`, `te`).
- Forms of `ser`, `estar`, `haber`, `ir`, `poder` are `AUX` lines naming the tense.
- `vosotros`: its only sense is tagged archaic, so the importer drops it.
- Set phrases Wiktionary lacks or glosses wrongly; a longer grammar-file phrase beats Wiktionary's shorter one (`la verdad es que`).

## Known limits

- The extension sends no sentence over 500 characters, so no phrase is found there.
- `a. C.` is split at `a.`.
- **Pronominal verb phrases** don't match (`se hizo cargo` against `hacerse cargo`).
- **Phrase entries match ordinary text** (`una de`, `de una`, `de esta`, `se puede`, `ser de`); the word's own entries follow.
- Productive diminutives and Roman numerals have no entry.
- English Wiktionary lacks some senses and phrases (`poder` "branch of government", `tomar una decisión`).
