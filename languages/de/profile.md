# German (de_en)

Tier: **Reviewed** in principle (the user reads German), but the profile and grammar lines are not reviewed yet. No context benchmark; a segments benchmark exists.

Gates (tier 1, run `t1-r8`, 2026-11-06): grammar 98.4%, content 93.4%, random 88.3%. For learners (2,200 other words, 2026-12-27): 97.5 / 93.1 / 89.5, the grammar gate only just (16 of 641 fail), after two misses of this sample were fixed; before the round 97.3 / 92.8 / 89.0 on the same words. The right meaning is the first sense for 73.3%, before 70.2%.

Corpus: `../corpus/de`, spoken and written; several of the speeches are on politics.

## Spelling and headword

- Nothing to normalize; `ß` and `ss` stay apart.
- Nouns show their article (`[headword] articles`).
- **Capitals.** Without context a capitalized word ranks as a lowercase one. With `context.capitalNouns`, nouns rank first for a capitalized word inside a sentence, except single letters and adjectives before another capitalized word (`der Deutschen Bahn`). Polish and Russian leave it off: there such a capital usually starts a name.
- **`context.nominalizers`** (`zum`, `beim`, `das`, ...): after these a capitalized infinitive keeps the verb on top with the nouns (`zum Binden`). Decided with the user: it can't be perfect, so both entries stay. A noun spelled as the word itself, of a gender that fits, comes first (`das Leben`, `zum Essen`; `das Krachen` is no `der Krachen`): on 6,614 translated sentences the first meaning is in the translation for 87%, before 68%. It costs a few rare nouns (`das Übersetzen` "ferrying").

## Import

- **Causatives keep their own entry:** read as form pointers, `legen` and `setzen` lost "to lay" and "to put".
- **Irregular comparatives and superlatives** (an umlaut or another stem) get both entries, base first; regular ones stay with the base (decided with the user). The importer has no word frequencies, so common regular ones get grammar lines.
- **Declined participles** (`import.participleDeclension` with `onlyNew`): added only where no other entry has the form, because many participles are adjectives of their own (`bestehend`, `folgend`).

## With the sentence

- **Separable verbs:** a conjunction inside the clause no longer stops the search for the particle, and a capitalized word inside a sentence is never the verb or particle (`in der Hand` is not `handhaben`).
- **Verb bracket** on.
- **Reflexive verbs** are words of their own (`sich freuen`), a sense labelled "dative reflexive" too (`sich vorstellen` "to imagine"). A separable one is found from the verb, the pronoun and the particle (`Ich stelle mich vor`), before the plain verb. A grammar word is never the reflexive's verb (`kauft sich ein Eis` is no `sich einen`).

## The first line, for learners

- **No tagger** (tried 2026-12-27, see below). Words spelled alike are told apart by the next word and by where they stand (`context.nextWord`): `das`, `der`, `die` before a verb or another grammar word are pronouns, `zu` before an infinitive "to", before an adjective "too", `als` opening a clause "when", `wie` before a noun "like". A capital makes the next word a noun, which decides most of it.
- **`usualWords`** for forms that are nearly always one word, by hand. Not where the other word is common too (`glauben` is `der Glaube`).
- **`gehört`, `gelernt`:** the participle is the verb where the clause has a form of `haben` (`context.participle`), and `das gehört mir` is `gehören` because its clause has no auxiliary. The only verb of its clause is no adjective either (`das interessiert mich`), where the clause has a subject for it: a rest that a comma cut off (`mit einem Messer bewaffnet`) or a notice (`Zutritt verboten`) keeps the adjective. A main clause that ends on the word after a noun does too (`Musik vereint.` like `Tisch reserviert.`). After `werden` the adjective stays: it mostly means the same (`wurde verkauft`), and the verb is wrong for `verrückt`, `berühmt`.
- **`literalPhrases`:** phrases that only mean their words (`sehr gut` is no school mark, `auf dem Sofa` no betting term).
- **A verb's preposition** (`rechnen mit`) brings up its sense second, about 40 lines read by hand. The preposition may stand before a verb that ends its clause.
- **Cards** for words that mean something together (`nicht mehr`, `weder … noch`, `vor zwei Jahren` "ago", `nicht müssen` "don't have to", `es geht ihm schlecht`). A number, article or pronoun in them opens on itself.
- **`noch einen Kaffee`** keeps "still, yet" first and "another" second: `noch eine andere Geschichte` is "still".
- **`sie` and `ihr`** open on what their verb says (`subjectOf`; for `ihr` also `clauseVerb`: "you" only where a verb of the clause has its form, `wenn ihr das macht`, else "her", `Gib ihr das`; on 4,000 translated sentences 96.5% right, before the round 78.3%): `sie kommen`, `kommen sie?`, `dass sie morgen kommen` is "they", `sie kommt` "she", `ihr kommt` "you" without the dative label. The endings decide, the place of the verb says whose they are. `Sie leisteten` at the start of a sentence can be the polite "you" too, which stands second.
- **The article** says which of two nouns it is (`context.determiners`: `ans Steuer` the wheel) and whether one with a single form for both is plural (`die Schwimmer`, `Sklaven` alone is `or plural`). After `den`, `meinen` and the like such a noun is one (`keinen Zeugen`), but plural after `mit`, `von`, `unter` (`mit den Sklaven`). It passes a place name only for a plural after `keine`, a number or an adjective (`keine Mauern`): `kein Französisch` opened on a rare noun.
- **Labels** for what an ending says: `superlative` (`der wichtigste Punkt` read as "important"), `to-infinitive` (`umzubringen`), `past` on a separable verb in two pieces. `erinnere` is no `command`: it is "I remind" too.
- **`darauf, dass …`** gets a card second, that it points past the comma. `die`, `der` are "who" only after a comma. `nicht?` "right?" shows only where it is a clause of its own.
- **Spellings before 1996** (`mußte`) open on today's word (`misspellings`), as their own entry only says they are old.
- **Every sense that goes with a preposition says so**, in the sentence or not (`import.prepositionNotes`, decided with the user: it tells the senses apart), from Wiktionary's `+obj` and `firstSenses.tsv`: "(with auf)" where the sense needs it, "(also with nach)" where it does without. Named plainly, `auf` for `darauf` too. Wiktionary rarely marks what is optional, so the list of words that do without is read by hand; a noun always does.
- **`context.nounOrVerb`:** `Hunger` with its capital inside a sentence shows no `hungern`; `ich warte` no `die Warte`. In lowercase the noun goes before a verb without its `e` (`die steuer`, for `ich steuere`), but not before `dich`.
- **`am`** opens on "the most, -est" before a superlative with no noun after it, and on "in the middle of doing it" in `ich bin am Arbeiten`.
- **`sich … lassen`** with an infinitive is a card ("can be done", then "to have it done"): `literalPhrases` hides Wiktionary's `sich lassen`.
- **No cards for set phrases above a beginner's level** (`recht behalten`): the user's decision.
- **Tried and dropped: a tagger.** Learned from UD German GSD it is worse than the rules on `das`, `die`. Learned from 80,000 Tatoeba sentences tagged by spaCy it could replace 12 of the 42 `nextWord` rules, for 0.2 points of first meanings (84.7 → 84.9%), a 2.6 MB file and Python to rebuild it: not worth it.
- **Tried and dropped:** the participle's verb over the grammar file's own line (`gesehen` "seen"), which also put `fallen` over `gefallen`.

## Compounds

- **Of several cuts, the likeliest:** fewest parts; a noun (or infinitive) as the head of a capitalised word, and only a word as written (`Tasting` is no `Tast|ing` from `Inge`); a word's lemma or linked form as the modifier before a verb stem, a noun less its `e` or a noun's form, and those before other forms; between the same modifier with and without a linker, the way more of the dictionary's compounds join it (`Geburt|s|tag`, `Aussicht|s|turm`, `Zahn|seide`); then the commonest parts by word counts. Longest head first misread `Trau|erspiel`, `Supp|ortende`, `Rat|hau|sturm`.
- **Modifiers that are no word as written:** verb stems (`verbStems`: `Kleb|e|streifen`, `Ausweich|stelle`); nouns less their `e` (`droppedEndings`: `Schul|gebäude` was the verb `schulen`, `Grenz|soldat` was `grenzen`), only where the modifier is no word itself (`Nicht|zustimmung`, not `Nichte`), is no verb prefix (`ent-`, not `Ente`), and begins another compound of the dictionary the same way (else names split: `Got|land`, `Huss|ein`, `Mur|doch`; it costs `Birn|baum`). When it is a verb stem too, both show, the commoner first (`Schweb|stoffe` is `schweben`, `Schul|buch` `Schule`; `Woll|schläger` gets `wollen`); prefix entries that mostly begin nouns (`Gegen|entwurf` was `Geg|en|entwurf`, `Binnen|see`).
- **A part shows every word it may be** (judged: right meaning shown somewhere 88.2% → 94.3% of compounds): a modifier its prefix entry (`Ober|see` `ober-`), the noun it is a form of (`Rechts|form` `Recht`, `Firmen|…` `Firma`, and no longer the verb `firmen`: a verb spelled as the modifier shows only where no noun does), the noun less its `e` (`Sprach|norm` `Sprache`, `Elb|…` `Elbe`; not beside grammar words or adjectives: `nicht`, `alt`), and the verb it is the stem of, with its linker or not, when that verb is commoner (`Koch|wasser` `kochen`, `Lese|übungen` `lesen`; no `hausen` for `Haus|tür`); an infinitive head its verb after the nouns (`Nase|rümpfen`). Word counts can't order these (`stehlen` over `Stahl`, `Recht` counted under `recht`); the dictionary's compounds do: the importer writes how each compound's etymology reads its first part (`modifiers`), and a modifier's readings go in that order, the word split left out (`Elb|tunnel` `Elbe` before `Elb` "elf", `Koch|` `kochen`, `Rechts|` `Recht`; judged right meaning first 76.4% → 80.6%). Without such compounds the word as written stays first. Left: `Kosten|` reads `kosten` first, `Oster|ende` `Ostern`. A part also shows its word's archaic and obsolete senses, which a lookup of the word alone leaves out (`old_senses`: `Gegen|wehr`, `Wehr|turm` `Wehr` "defence"), and a "short for X: meaning" sense keeps its meaning where X has no entry (`shortForMeanings`: `Klausur|en|phase` "exam"); judged shown 94.8% → 95.0%, not shown 150 → 140. Most of the meanings still not shown are senses Wiktionary lacks (`Satz` "rate", `Beschäftigung` "employment").
- **Particle verbs Wiktionary lacks** (`particleInfix`): the separable particles are read from verb forms with `zu` inside (`anzufangen`), and adverbs join them (`vorweg`); a lowercase word that is a particle, `zu` or not, and a verb form reads so, the longest particle first (`mit|zu|führen`, `herab|fallen`, `zu|geschickt`, `weiter|mordet`), where the split's head is a verb form too: not an adjective's (`schiefer|grau`) nor, capitalised, a noun's (`Außen|posten`). A noun and its linker alone is a compound's first part (`Produktion|s` in "Produktions- und …"). Judged: wrong cuts 73 → 54. Ranking cuts by how many compounds begin with the modifier was tried and dropped (bench 97 worse, 42 better: `Fuß|ballspieler`), and so was reading a modifier and linker spelled as a prefix entry as the prefix (`Hunde|futter`).
- Segments bench (cut before the etymology's second word): 97.8% → 99.1%. Judged on words with no entry (corpus and Wiktionary examples, `segments.ts` in the corpus repo): wrong cuts 141 → 74 of about 4,700 splits; of compounds (names left out), right meaning first 74.8% → 76.4%. The judge sees every entry and sense, as the extension shows them.
- **Tried and dropped:** shortest head first, or a mix with frequency (bench worse); grouping `A|BC` vs `AB|C` to the left (`Handball|spieler`: as many lost as won, and `Ostdeutsch|land`); two-letter parts (`Öl`, `Ei`): they barely occur in the corpus, and two-letter nouns (`Du`, `Do`, `Be`) would split junk.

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
- **Trade-offs:** `die Deutschen` leads with the noun; "wanted to" lines lead where the verb is the main verb; unit lines lead for initials (`Hans M.`); names without an entry split as compounds (`Hemmer|ich`, `Got|land`); of `A|BC` and `AB|C`, word counts often take the common short word (`Hand|ballspieler`, `Buch|weizenmehl`); `Elb|tunnel` reads `Elb` "elf", which the counts (from film subtitles) rank above `Elbe`; `Öl` and `Ei` are never parts.
- Some superlatives have an entry of their own that reads "superlative degree of schön: beautiful".
- English Wiktionary lacks some senses (`eben` "namely", `gehen um`, `setzen auf`, `jünger` "recent") and many compounds and loanwords.
