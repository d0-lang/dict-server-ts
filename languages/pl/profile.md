# Polish (pl_en)

Tier: **Reviewed** in principle (the user reads Polish), but the profile and grammar lines are not reviewed yet. The learner round is done (2026-12-25); no person who knows no Polish has read it.

Corpus: `../corpus/pl`. Written texts are mostly Wikipedia; news and blogs would help.

## Spelling and headword

- No marks or letter variants to normalize.
- Default `[headword]` labels (gender, animacy, aspect, number); no articles.
- **Key forms:** a verb whose spelling changes in a way its infinitive doesn't tell shows its first and second person, `skrobać (skrobię, skrobiesz)`, but the 1,000 commonest none (`pisać`): a learner learns those one by one (`import.principalParts`). Two verbs of one infinitive show apart by them, common or not: `stać (stoję, stoisz)` "to stand", `stać (stanę, staniesz)` "to become". Wiktextract doesn't say which person a Polish form is, so the rule goes by endings.

## For a reader who knows none of it

- **Who does it:** Polish leaves the pronoun out, so a verb's form says it (`robię`: `1st person`), with the gender in the past (`była`: `3rd person f, past`). wiktextract loses the first and second person of the tables, so the ending gives them back (`formGrammar.endingTags`).
- **The infinitive, participles, `robiąc` and nouns made from verbs** (`nie do wytrzymania`) are labelled too: a bare "to do" would read as "they do".
- **First senses** (`firstSenses.tsv`): from the 4,000 commonest words with several senses. A model proposed them, each line was read.
- **A preposition says which sense** (`firstSenses.tsv`, fourth column), and it stands second, after the plain meaning: `wyszła za kolegę` is "to walk out", then "to get married", Wiktionary's 23rd sense of `wyjść`. The sense says what it is with: "to get married (with za + someone)". The noun counts too: `wyszedł za drzwi` is out the door, `za kolegą` after a friend, and `za nią`, spelled alike for "her" and "after her", moves nothing. People are the nouns tagged so and Wiktionary's categories of women, children and names (`import.people`); `pl:People` has "head" and "illness" too. Wiktionary notes about 1,250 such senses; the lines are those of the 770 on common words where the preposition decides nearly every time. All of them as a rule made more worse than better.
- **A preposition has a line per case**, and opens on the case of the noun after it (`na stole` "on", `na stół` "onto").
- **`się` goes with its verb:** `chciałbym się z nim jutro spotkać` opens on `spotkać się`, past a verb that passes it on (`cliticClimbing`), not past a comma or a verb that has it. `bać`, which the dictionary has only as `bać się`, is found too.
- **One spelling, two words,** told apart by where it stands (`context.wordRule`): `czy`, `może` (maybe where no infinitive follows), `je` (eats where the clause has no other verb), `ich`, `tak`, `droga`, `który`.
- **Cards** for what Polish builds with a dative or accusative (`udało mi się`, `boli mnie`), and patterns (`mieć` + verb, `zostać` + noun, `jest trzecia`). A card has its `się`: in `nie chce mi się gotować` the verb is `gotować`, "to cook", not `gotować się`, "to boil".
- **`za`** means six things, and what is around it says which: whom one marries, whom one follows (`wyszła za kolegą`), where one goes (`za drzwi`), what one misses, a price, what one holds (`za rękę`). Each has a pattern; the plain lines are the rest.
- **A verb's preposition** that English says otherwise has a pattern of its own (`czekać na` "for", `zależeć od` "on", `śmiać się z` "at"), since a click on `na` alone gives "onto". The noun's case keeps `czekam na dworcu` out.
- **`za` before an adjective or adverb is "too"** (`za późno`), from a list: `za małą kawę` is "for"; a neuter or plural one (`za drogie`), spelled as the accusative, only after "to be" and the like.
- **Comparatives say "younger", not "comparative degree of młody"** (`ADJ+` lines, so every form has it).
- **Commands in `-my`** are labelled `let's` (`chodźmy`), since "command" alone sounds like an order to someone else.
- **No tagger:** the treebanks are non-commercial (PDB) or GPL (LFG). Patterns read parts of speech off the dictionary, which is enough for the ones here.

## Import

- **Reflexive verbs** (`import.reflexive = "after"`, `context.reflexiveParticles`): learners learn `bawić` and `bawić się` as two words, so senses labelled reflexive become an entry of their own.
- **Declined participles** (`import.participleDeclension`): tables list them in the nominative only. `onlyNew` is off, unlike German: a Polish adjective often has only a figurative sense (`zniszczony` "beat-up"), and turning it on made more popovers worse than better.
- **`nie` written onto a word** (`negationPrefix`): `nieuczesane` is `uczesane` and `nie`, where Wiktionary has no entry.

## Grammar file

- `i` "and" has no Polish line in the dump, so it is a grammar line.
- Forms of `być`, the conditional particles (`by`, `bym`), units, fillers and set phrases Wiktionary lacks are lines.
- Pronouns give their person pronoun and cases (`mnie`: `ja: gen, acc, dat, loc`), the `n`-forms tagged `after-prep`.
- A form's line names its base word (`form of być: is`), which links it.

## Case and number

- As in Russian: nouns keep their table's case and number, shown as labels last (`kobiety`: `nom pl`, `gen sg`, `acc pl`), narrowed by a preposition before (`dla kobiety`: `gen sg`). The tables already resolve masculine personal and animate accusatives per noun, so animacy picks nothing.
- **Vocative** (`voc sg`) only where it is a form of its own (`kobieto!`, `panie!`): every nominative plural and neuter nominative singular is one too (`psy`, `okno`), which would add a label telling the reader nothing (`onlyUnlikeNominative`).
- **The Middle Polish table** some nouns have besides today's (`pl-mid-decl-noun`, `historicalTables`) gives no case: it lists `kobietę` as a genitive.

## With the sentence

- **Negation** (`nie`) puts the object in the genitive, as in Russian.
- **Gap stays 1** for phrases: 2 let in as many literal readings as idioms. `się` alone reaches further.

## Compounds

- Off: fewer than in Russian or German, mostly with entries of their own. Not measured.

## Known limits

- Of two entries spelled alike, one may lack a table (`dieta` "diet"), so its forms open on the other ("per diem"); the common ones have lines.
- Comparative adverbs (`intensywniej`) and many derived words (`maksymalnie`) have no entry.
- **Common grammar words miss the 97.5% gate** (96.6%, was 95.1% on the same items): fillers (`ale no`, `nie wiem`), and words with a use no line has.
- `będę` + past form (`będę mówił`) is labelled `past`, though it is the future.
- The declined noun of a verb opens on the verb's first sense (`nawyk palenia` "to burn", not "smoking").
- `my z Tomem` "Tom and I" and names spelled like a word (`Tom`, "volume") aren't recognised.
