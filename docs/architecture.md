# How the code is laid out

Two apps share one file format. The importer turns the Wiktionary dump into one SQLite file per language; the server answers lookups from those files. Both are pipelines: data goes through steps in a fixed order, each step a plain function in its own file. What differs between languages is data, in `languages/<lang>/language.toml`, never a test of the language code.

```
packages/core       the file format both share: schema, lookup keys, the Language settings
apps/importer       wiktextract dump  ->  data/<lang>_en.sqlite
apps/server         /v1/lookup        ->  entries, from that file
```

## A lookup (`apps/server/src/lookup/`)

```
lookup.ts       a headword with its article?  ->  reader.alone / reader.inSentence  ->  headwords (headword.ts) and the form looked up (forms.ts)
reader.ts       which reader a language takes: analyzed/ if language.toml names an analyzer, else spaced/
word/           a word's own entries, no sentence: forms, compounds, declined endings, elision, a negation prefix, a verb's prefix, pronouns written onto a verb, the word a form nearly always is (both readers start here)
spaced/         the reader of languages written with spaces
analyzed/       the reader of scripts without spaces (ja, ko, zh)
common/         what both use: loading entries (`entries.ts`), their order (`ranking.ts`, then by word counts, `byFrequency.ts`), forms, tokenizing, the Reader type
```

A reader (`common/reader.ts`) reads a word alone and in its sentence. The two never import each other (`paths.test.ts`), so a change for one kind of language can't reach the other.

**`spaced/reader.ts`**, in order:

1. `sentence.ts`: the sentence cut into words once, and which one was clicked. Each `Word` answers what a rule asks of it, when it is asked: its neighbours in its clause, where it stands (the period of an ordinal or an abbreviation ends nothing: German `am 17. Oktober`, `nach Art. 5`; `context.ordinals`, `context.abbreviations`), its capital, what the dictionary says it can be. Rules never look for the end of a clause themselves (`sentence.test.ts`).
2. The word's own entries (`word/`), as its capitals there say, with the word a form nearly always is first (`usualWords.ts`: `жила` "lived", not "vein"). A verb no page has is its prefix and the verb (`verbPrefix.ts`: `почитати`).
3. `OWN_STEPS`: the words around it leave out what it is only as a clause of its own (`onlyAtEnd.ts`: German `nicht?`) and reorder the rest (`neighbours.ts`: `je passe` opens on `passer`; then `partOfSpeech.ts`, a tagger: `une belle maison` opens on `beau`; then `verbFirst.ts`: `طلب المدير` opens on "to ask", not "a request", German `Hast du` on `haben`, where the verb opens the sentence; then `participle.ts`: `du hast es gelernt` on `lernen`, `das interessiert mich` on `interessieren`, not "interested"; then `nounOrVerb.ts`: `Ich habe Hunger` has no `hungern`, `ich warte` no `die Warte`; then `speaker.ts`: `ich find` is no command; then `wordRules.ts`, by patterns of the words around it, `[[context.wordRule]]` in `language.toml` (German `zu (VERB:Inf)`; the notation is in `packages/core/src/wordRules.ts`): `من يعمل` opens on "who", not "from", `لم يصل بعد` on "yet", German `sie kommen` on "they"; then `determiners.ts`: `ans Steuer` opens on the wheel, not the tax; then `attachedReflexives.ts`: `voy a sentarme` opens on `sentarse`) or narrow their case (`prepositionCase.ts`: `у брата`) and number (`agreement.ts`: `новые книги`), and a preposition with a line per case opens on its noun's (`в школу`, "to").
4. `hits.ts`: the features that find entries the sentence adds, in the order they show: construction cards, what a word means before a verb's form (`verbForms.ts`: `is sleeping`), constructions whose words stand apart (`patterns.ts`: `ne … plus`, `n'a plus qu'à attendre`), phrases (`phrases/match.ts`: words in a row in `inARow.ts`, a verb away from the rest in `apart.ts`, what both must pass in `checks.ts`), abbreviations, hyphen-joined words, separable verbs. An entry an earlier feature found is not found again; a phrase of only a construction's words is left out, one that has them all and more goes before it.
5. `place.ts`: those go before the own entries (or after them, for an impersonal reflexive, a phrase that mostly means what its words say, `context.phrasesAfterWord`, or a name written in lowercase), and duplicates go. A verb of several words says who does it, as its verb's form does (`who.ts`: `ci troviamo` is `who: we` on `trovarsi`). In a word with segments, a card goes inside one, since a client shows entries outside them first.
6. `hyphenSplit.ts`: a hyphen-joined word written onto an elided word, found from a piece of it (`midi` of `l'après-midi`), is split as the whole word: `l'` + `après-midi`.
7. `prepositionSense.ts`: a preposition with the word puts the sense it says is meant second, after the plain one (`wyszła za kolegę`: `wyjść` "to walk out", then "to get married"), from the lines of `firstSenses.tsv` that name one, with its noun's case and which noun it is where those decide (`@dict/core/takes`; not `wyszedł za drzwi`, "out the door"), or first with `^` (`an der Wache vorbeikommen`, "to get past"). In a language that tells a verb's object by its place (French, Spanish, Italian), `prepositionObject.ts` finds the noun or the infinitive after it (`trata de salir` "to try", `trata de la guerra` "to be about"), and one after the verb's object is the object's own, and one in a set phrase (`por favor`) says nothing. One with a noun of time before the verb (`context.timeNouns`: `на следующий день он показал`) says when. The importer writes the preposition into the sense where the language says so (`prepositionNotes.ts`: "to wait (for) (with auf)"). `someone.ts` tells the people, whom the importer marks (`import.people`).
8. Nothing found: maybe a form of a word the dictionary gives no part of speech (`word/untypedEndings.ts`: `reģistrēti` is `reģistrēts`), or a word written with a common mistake (`word/misspellings.ts`: Arabic `إنتظر` is `انتظر`).
9. `marked.ts`: how the word is said there (the protocol's `marked`), in a language whose texts leave the stress out (`import.markedForms`): `без руки` is `руки́`. Every entry of the word still there has a say, and it is left out unless all agree, since a client writes it on the page.

**`analyzed/reader.ts`**: `analyzer/` cuts the sentence into morphemes (`analyzer.ts`: the backend, Lindera, Kiwi or the dictionary's own words, then variants, kana verbs, runs it cuts wrong, rereading), `click.ts` finds the word around the clicked piece, and `STEPS` are tried in order until one answers: phrase, construction, known piece, number, single word, piece of a one-morpheme word, across words, piece in a word, the word around. The number step reads a number and its counter the dictionary lacks by `counterReadings.ts` (`3匹` さんびき). A grammar-file phrase that `grammarAfter` lists only answers after the word its rule asks for (`grammarAfter.ts`: うちに "while" after 若い or の, not in うちに帰る). The answer's parts come from `parts/`. Those of a piece cut across words (`はま` of `は|まだ`) are numbered by word (`acrossWords.ts`), so the client opens the word that was clicked. Whichever step answers, `nounUse.ts` puts a noun's entries before its adjective entries where a particle marks it a noun (`危険も`) and after them before the copula (`暇だ`), `firstEntry.ts` puts a conjunction before its particle only where a clause starts (`でも高い`, `子供でも`), `linesAlone.ts` leaves a particle or an auxiliary only its lines in the grammar file (`で` is not also 出る), `senseUse.ts` opens a grammar line on the sense its neighbours tell (いいな, 行くな), and its form labels are added (`行きゃ`).

## An import (`apps/importer/src/`)

```
source/       read the dump (wiktextract.ts), JMdict and its sense decisions (jmdictSenses.ts), KRDict (krdict.ts), Tēzaurs forms (tezaurs.ts) and its dictionary for lv_lv (tezaursDictionary.ts), Simple Wiktionary (simpleWiktionary.ts), Camel Morph (camelMorph.ts), word counts
transform/    one dump line  ->  its entries      (transformEntry, pure)
output/       entries        ->  the SQLite file  (makeWriter)
```

**`transform/transform.ts`**, one line at a time:

1. `lemma.ts`, `readings.ts`: the word, as written and as shown, and its reading.
2. `senses.ts`: each sense where it belongs: the entry's own, a reflexive's, out of use, historical, a later variety's, a link to another word.
3. `forms.ts`: the forms it is found by, what each is in the grammar, and where its stress is (`markedReadings` in `formGrammar.ts`).
4. `reflexive.ts`: a reflexive's forms with its pronoun.
5. `entry.ts` builds the entries, with the forms a headword shows (`principalParts.ts`: `скрести́ (скребу́, скребёшь)`; `output/principalParts.ts` takes them from the commonest words); `spelled.ts` the words spelled from this one (`sākties`, `runāšana`).

**`output/writer.ts`**:

1. `fileEntries.ts`: the language's own files (grammar, numerals, cards), first.
2. `writeBatch`: each batch of lines, merged into entries by word (`store.ts`). Entries that need the whole dump wait (`Later`).
3. `formMarks.ts`: how each form is said, once all of them are in place (`import.markedForms`).
4. `finish`: the passes in `output/passes/`, in the order `finish` lists them (`formPronunciations.ts`, how each form sounds on its own page, comes once no form is dropped any more). Each pass is one file and reads its own settings.

## Where a new rule goes

| A rule about | Goes in |
| --- | --- |
| a word alone, any language (compounds, elision) | `lookup/word/` |
| the sentence, in a language with spaces | a feature in `lookup/spaced/`: an entry in `FEATURES` (`hits.ts`) if it adds entries, in `OWN_STEPS` (`reader.ts`) if it orders them, saying why with `s.because?.(…)`, which `bun run dev` prints |
| the sentence, in a language with an analyzer | `lookup/analyzed/`: a step in `STEPS`, or the analyzer's steps in `analyzer/` |
| one dump line | the step of `transform/` it belongs to |
| the whole dump | a pass in `output/passes/`, called from `finish` |

Each rule is switched on by a setting in the `Language` schema (`packages/core/src/language/`), described there, and tested next to its file (`<feature>.<lang>.test.ts`). A file past a few hundred lines, or a function past about 150, is a sign it holds two steps.

## Effect

Effect is the shell: the HTTP API, config, keys, loading dictionaries, the CLIs. The steps above are plain synchronous functions over the open file: data in, data out, no `Effect`. They are called many times per lookup, and they read best as plain code.

## Checking a change

A change meant to keep behaviour checks that it does: `bun run dump:all` replays every corpus word and compares the answers with a base run, and `--import` rebuilds every dictionary first ([development](development.md#checking-an-importer-change)). For a pure restructuring, the answers are all unchanged and the files' contents are the same (`sqlite3 <file> .dump`, `imported_at` aside).
