---
name: improve-for-learners
description: Make a language's popovers work for a beginner, who reads the first line and stops. Finds words that open on a wrong or rare meaning, phrases that hide their words, patterns with no entry, and verbs that don't say who; fixes them by mechanism; proves it on unread text with a reader who can't know the language, and with a real one. Use when asked to improve a language that already passes tier 1 of add-language, or to apply the learner method to it.
---

# Improve a language for learners

The gates of `add-language` ask whether the right meaning is somewhere in the popover, and the judge knows the language, so it forgives what a beginner can't. A beginner (A0–B1) reads the first line and stops. This method works on that line: **every popover opens on what the word means in this sentence.** What stands below the right meaning doesn't matter.

**The goal is that the sentence is understood, not that the first line is right.** The two go together, but a first line is only a means: where both meanings show and the sentence tells which (Japanese `辛い` "painful", "spicy"), a rule that only puts one before the other is not worth its code, least of all with a list of words. One that reads the grammar next to the word (a particle, the copula) can be. Spend rules on what a reader can't work out: grammar, and common expressions whose words don't say what they mean (Polish `wyjść za`). A figure that counts right first lines finds faults; it is not what a round is for. In Japanese one word (`彼`) was 59% of its gain.

It was worked out on French, Spanish and Italian, then used on Arabic. The language must pass tier 1 first (`.agents/skills/add-language/SKILL.md`), which also says where settings, lines and rules go, and how to branch and commit.

Tools marked † are in `../corpus` and run from there; the others run here. Steps 1–3 use no model, so do all of them before spending tokens. Before a step that does (4 and 6), tell the user how many sentences and runs, and wait for their go.

## The loop

1. Build and serve the current state as **old**, and collect a run.
2. Find what opens wrong (step 2), fix it by mechanism (step 3), build **new**.
3. Read every first line that changed (`openings.ts changes`). Fix what got worse.
4. Repeat until the lists read clean. Only then use the hidden reader, then a real one.

Aim for 100%, never at the cost of the gates. Never excuse a miss or loosen the counting to get there.

## 1. A run to work from

```sh
DATA_DIR=<folder> LANGUAGES=<pair> PORT=<port> bun run start                       # one server per build, each with its own data
bun eval/collect.ts --texts <lang> --lang <pair> --base <url> --every-word --out eval/out/<lang>/<run>     # †
```

- A script without spaces needs `--units` (`../corpus/eval/README.md`). A language with `learner-video` texts gets a second run of only those (`--genres learner-video`).
- Decide now which text stays unread for the end: other seeds, the `held` half of Tatoeba. Everything you read while fixing is spent. Write down what you read.

## 2. Find what opens wrong

Do all of these. Each finds what the others miss.

| Look at | With | What it finds |
|---|---|---|
| The 450 commonest words, one by one | `openings.ts words` † | A rare sense or entry first (Arabic `الذكاء` "burning" before "intelligence"). The step that is easiest to skip and pays most: about 25 of Arabic's 450 were wrong after a round that had skipped it |
| The 110 commonest phrases | `openings.ts phrases` † | Phrases that only mean their words (`de la`), or are a sentence only at the end of a clause (`ya está`) |
| Words whose first meaning isn't in a human translation | `translations.ts --half fix --misses 60` † | Everyday words that texts like news and wikis lack |
| Two readings of one spelling, for the 20 commonest grammar words | a treebank, if there is one | Whether the next word decides (below) |
| The grammar a course teaches up to B1, topic by topic | your knowledge, against `constructions.toml` and `grammar.tsv` | Patterns with no entry: words that mean something only together (`ne … plus`, `venir de` + verb) |
| 20 plain sentences you write, every word of them | the API | Everything else. Read as someone who knows nothing |

For each line ask: is this the meaning in most sentences? Would someone who knows only this line understand the sentence? Is it plain English (not "elative degree of", "strike (cessation of work)")?

Check the sentence reaches the server before you believe a report from a real reader: look at `context` in the request. A whole reading test once ran without it.

## 3. Fix by mechanism

Take the first row that fits. A rule or a card by topic beats a line for one word, and Wiktionary's own text beats ours. Never paste a sentence a reader reported into a line or a card.

| What is wrong | Fix |
|---|---|
| The right sense is there, but not first | `firstSenses.tsv`: word, part of speech, how the sense starts. It moves Wiktionary's sense and writes nothing |
| The preposition after the word decides between its senses (`wyjść` "walk out", `wyjść za` + accusative "marry") | The same file with a fourth column, the preposition (`za+acc`), which puts the sense second: the plain meaning stays on top, so a wrong guess costs nothing. Ask of each line what else the same words can be: `wyszedł za drzwi` is out the door, `za kolegą` after a friend. Name the nouns (`za+acc!:someone`, `na+acc:-ucho`). Wiktionary's `+obj` notes in the dump (`info_templates`: `:za(acc)<whom>`) are the list to read. Never take them all: for Polish that made 306 translated sentences worse and 137 better (`iść do kina` is no special sense), the 140 lines read by hand 15 and 518 |
| The right entry is there, but not first | An order rule in `[context]`: the neighbours (`verbAfter`, `noVerbAfter`), a tagger (`partOfSpeech`), a rare headword after the common word whose form it is |
| The next word decides between two readings | A rule on it. Try this before asking for a tagger: Arabic `أن` is "to" before a verb and "that" elsewhere, which took 92 of 148 right to 143 |
| A phrase that only means its words opens first | `literalPhrases`; `clausePhrases` if it means more only at the end of a clause; `orderedPhrases` if only with its verb first |
| Words that mean something only together | Next to each other: a phrase line in `grammar.tsv`. With others between them, or for any verb: a card in `constructions.toml` |
| The sense is missing or can't be understood | A line in `grammar.tsv`. Plain replaces Wiktionary's, `NOUN+` adds to it |
| A heading stands as the first sense | The importer drops it (`isHeadingGloss`) |
| The form carries meaning the headword doesn't (who, how many, when) | Labels from `[formGrammar]`, explained in `labels.toml` |
| A definition is hard where an example would do | `examples = true` in `[pairs.en]`: one short example per sense, with its English |

What we learned the hard way:

- **Labels:** grammar names (`1st person`), not made-up ones (`who: I`): 84 against 77 of 101 right, and a real reader found the made-up ones odd. No label for what the English already says ("negative").
- **Keep lines like "form of avoir: I have".** They look redundant next to the label. Without them the reader got 113 of 240 right, with them 138.
- **Name a card after the words in the sentence** (`hace calor`, not `hacer calor`; `za`, not `za + place, where to`, which readers took for nonsense: that is the card's `id`), and say in it what goes with what (`me gusta`: the verb goes with the thing liked).
- **A click on a content word shows that word first**, then the phrase around it (`de l'eau` opens on water).
- **A rule that forces one reading hurts the other.** Arabic's `أن` forced a verb on the word after it, so "that the house" opened on "to spend the night". Test a rule on the words it should leave alone.
- **Lists read by hand beat a blanket boost.** Let translations or a model propose the candidates, then read each one yourself.
- **A setting for one pair can hide another file.** After touching `[pairs.*]`, look at `/v1/get-labels`.

After every build, read the changes:

```sh
bun eval/openings.ts changes --before eval/out/<lang>/<old> --after eval/out/<lang>/<new>     # †
```

Every line is one you meant, or a bug. When shared code changed, collect and compare every language it touches.

## 4. The reader who can't know the language

`../corpus/eval/hidden` † hides the sentence and the popovers behind a letter cipher, so Haiku has only what the popover says. It is the one bench that can't cheat, and the worst case: a person sees patterns it doesn't.

1. Run it on `none` first: without lookups it must fail every sentence. If it doesn't, the cipher leaks.
2. Run **old** on about 150 sentences. Read every failure and its popovers, and sort them: the popover, the reader, or a bad sentence. Before you blame the reader, repeat the sentence 6 times: 0 of 6 is the popover.
3. Fix by mechanism (step 3), not by sentence.
4. Finish on **unread** sentences, old and new, three runs each. One run of 150 moves by about 6 by chance.
5. A fix that touches single words changes about 1 sentence in 7, so unread totals hardly move. Compare the sentences whose first lines changed as well, and treat a loss on identical popovers as noise.

A new script needs its own cipher in `mask.ts` before anything else, and names and romanised spellings hidden in the glosses.

## 5. A real reader

Nothing above replaces it: the first test, 13 lines long, found wrong first lines that the judges had passed.

```sh
bun eval/reader-page.ts --lines lines.json --log answers.jsonl                        # † with the extension
bun eval/reader-page.ts --lines lines.json --log answers.jsonl --latin                # † reads the script, slowly
bun eval/reader-page.ts --lines lines.json --log answers.jsonl --popovers <url>       # † can't read the script
```

- The best reader knows the script and none of the language: they test the real extension and can't guess. Ask who reads what before you settle for less.
- For someone who can't read the script, `--popovers` is a mock: the sentence in Latin letters, with popovers of its own that show what the extension would, in Latin letters too. It tests what the popovers say, not the extension. The letters must not say more than the script: Arabic keeps its missing vowels. A Japanese sentence needs its words and readings written into `lines.json`. Compare it only with another round in the mock.
- Run the lines once on **old**, before the round, and new lines of the same kind on **new**: a reader remembers the first ones.

- 10 lines at most, each understandable alone, 5–8 words, one new thing in each. A story turns one lost line into a lost rest.
- The reader's level is zero to A2. Someone fluent can check the lines, not test them.
- Before they start, click one word yourself: the extension on this server, sentences sent, labels fresh (it fetches them at browser start or once a day). The mock needs none of that.
- Read what they wrote about each word, not only right or wrong, and answer every note. A right answer can sit on a bad popover.
- No reader? Say so in the profile and the PR. For Arabic nobody has read the lines.

## 6. Prove it

All on text nobody read while fixing, old and new on the same items:

- the gates of tier 1, no lower by more than a point;
- `translations.ts --half held` †, where Tatoeba has the language;
- the hidden reader (step 4.4);
- `bun run dump:lookups` for the lookup diff, and the tests, with one per mechanism that fails without it.

In the PR give each figure before and after, how many still fail and why, and what nobody checked. In `profile.md` keep the decisions and what was tried and dropped, not the rounds.

A new source (a treebank, translations that ship, word counts) is also a legal change: see "A new data source" in `CLAUDE.md`. Tatoeba only measures here, nothing of it is kept. A treebank under a non-commercial licence may measure, never train.

## What a language needs first

Checked against the code on 2026-12-24; Japanese on 2026-12-25.

| Language | Is there | Has to be made or decided |
|---|---|---|
| Russian | Cards, case labels, learner texts, a spaced reader: every setting above works | A Cyrillic cipher. No `firstSenses.tsv`, no examples yet. The past tense shows gender, not person, so a label for who does it only helps in the present and future |
| Japanese | Round done 2026-12-26 without the hidden reader: grammar lines, `firstSenses.tsv`, `startPhrases` and `literalPhrases` in the analyzed reader, a cipher by script | The hidden reader's runs and the gates |
| Korean | Round done 2026-12-24 (43 → 59% of unread sentences right): grammar lines, `firstSenses.tsv`, `reread` and `finalEndings` in `context.analyzer`, words written without their space, a cipher by syllable | Words spelled alike that only context tells apart (`차` car or tea). No examples yet |

`firstSenses.tsv` runs after the supplements are merged in, so it orders JMdict's and KRDict's senses too. `examples` are Wiktionary's own: count first how many of the senses shown would have one.
