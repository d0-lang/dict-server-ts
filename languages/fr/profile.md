# French (fr_en)

Tier: **Model only, unreviewed.** No reader of French has checked the profile, the grammar file or a sample. No context benchmark, no tier-2 work.

Gates (tier 1, run `r6`, 2026-11-17): grammar 97.6%, content 93.6%, random 88.0%. The margins are within the judge's noise.

Corpus: `../corpus/fr`, videos, Wikipedia and service-public.fr guides. No history video (the candidates had synthetic voices) and no news.

## Spelling and headword

- Nothing to fold: texts write accented capitals and `œ`, and `lookupKey` already reads `’` as `'`.
- **Gender labels, not articles:** `le` and `la` both become `l'`, which would hide the gender.

## Import

- **`import.headwordInflections`:** plurals are on the headword line, and often have no page.
- **Auxiliary-only table rows are dropped** (every language): `avoir` reached 250 other verbs.
- **`participleDeclension`** with `sharedWithParticiple`: a participle's own adjective or noun entries may share a form, another word's still blocks it. Without the block, `plu` + `s` took `plus`.
- **A grammar-file word loses its form links to other listed words** (every language), except a link that differs only by optional letters (Russian `все`, `всё`).
- `import.reflexive` off: it needs "reflexive with se" glosses, which French lacks.

## With the sentence

- **`elision`:** splits `l'homme` into the host and the elided word when the whole has no entry of its own. Form-only entries (`qu'il`) and contraction entries naming their parts (`qu'on`) don't count as its own. `j'aime` is split although a noun of that spelling exists.
- The client opens the server's first entry, so the host word shows first.
- **`context.contractions`,** for a phrase's last word only (`à partir du`), so `du nouveau` isn't `de nouveau`.
- An elided word counts as content in a verb phrase when its host does (`à l'encontre de`).
- **`hyphenWords`** on. `-là` and `-ci` are grammar-file particles.
- **Neighbour hints** (`verbAfter`, `verbBeforeJoined`, `noVerbAfter`, `participleEndings`) rank a verb form before the noun spelled alike.
- **The sentence's part of speech** (`partOfSpeech`, a tagger learned from the treebanks `trainTagger.ts` names): `une belle maison` opens on `beau`, `il en parle` on the pronoun `en`. `phrasesAfterWord` lists phrases that mostly mean what their words say.
- **Constructions** (`constructions.toml`, cards of kind `pattern`), a course's list up to B1: `il n'en reste plus`, `n'a plus qu'à attendre`, `il vient de partir` open on the whole construction from any of its words.
- **Not relevant:** compounds, negation, verb bracket, separable particles.

## Grammar file

- Articles, contractions and elided forms: `des`, `au` opened on bare `de`, `à`.
- Forms of `être`, `avoir` and common irregular verbs are lines naming the form, pointing at the verb. A `VERB` line replaces Wiktionary's other verbs for the word. `vienne` has none: it took first place from `Vienne`.
- **Order:** `en ADP` before `en PRON`. No `point ADV` or `or CCONJ`, so the noun and "gold" stay first.

## Known limits

- The extension sends no sentence over 500 characters, so no phrase is found there.
- **False phrase matches** (`être à`, `histoire de`, `que de`, `à la`).
- After a hint, a participle's own adjective still comes first (`j'ai passé`, `j'ai pris`): the hint doesn't tell `avoir` from `être`.
- Pronominal verbs (`s'inscrire dans`) are not matched.
- Roman centuries (`XIXe`) and anglicisms have no entry.
- English Wiktionary lacks some senses (`droit` "law" as a body, `service` "department", `compte` in `unité de compte`).
