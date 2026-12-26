# Japanese (ja_en)

Tier: **Model only, unreviewed.** No reader of Japanese has checked the profile, the grammar file or a sample. No tier-2 work.

Gates (v0.1.0, run `rc5`): grammar 97.7%, content 93.1%, random 88.2%.

Corpus: `../corpus/ja`, videos (none with synthetic voices), Wikipedia and two Aozora Bunko stories. No news, so the register is mostly encyclopedic.

The user steered the design: how words are found, and the eval's word units, came from their decisions.

## Words: no spaces

The browser's splitter cuts inflected words short (`食べました` → 食|べ|ま|した).

- **Analyzer** (`context.analyzer`, `lookup/analyzed/`): Lindera with UniDic. The word around the clicked piece is the `match`, and its parts are looked up by base form. The protocol lets `segments` split that match (user's decision).
- **Rejected: longest dictionary match.** Five rounds of rules still guessed wrong where kana words start, and it lost to the analyzer on every gate.
- **Cost:** UniDic takes about 600 MB. IPADIC would be about 120 MB with a 2007 dictionary. Still open.
- **Phrases** the dictionary lists come first (`手に入る`, `かも知れない`), also written in kana, with the clicked word's endings as segments (`手を|出さ|ず`).
- **A piece over several words** is split into them. Its own entry wins only when the dictionary lists it as a phrase, when it is content words alone that make a word (`年代`), or when the main word has no entry: the analyzer's cut is right far more often than the piece's own entry (`とも` for `と|も`).
- **Fused ば form:** UniDic reads `行きゃ`, `飲んできゃ` as one morpheme (`仮定形-融合`); their verbs are labelled [ば form] (`formLabels`). A verb's will and command (`見つけよう`, `行け`) are one morpheme too: [I'll, let's], [do it!]. "Can" (`使えません`) is filed under the plain verb (`使う`): [can] (`derivedLabels`).
- **は and も in phrases:** a phrase written with が or を is found with は or も in its place (`手はある` → `手がある`, `phraseParticles`), not a particle at its end.
- **A stem cut short** (`あ` of `あんだ`, ある) is its verb, not a word spelled alike (`あ` "ah").
- **Ranking:** a kana word whose entries lack the analyzer's part of speech gets the analyzer's kanji lemma first (`もの` → `物`).
- **The analyzer's part of speech first** (`ranksByPos`), except between noun, adverb and な-adjective (`ranksAlike`): UniDic tags `時々` a noun that may be an adverb, and there the dictionary's order is better. `から`, `が` and `と` after a clause are conjunctions, after a noun particles, each with a line of its own.
- **The analyzer's reading first** (`彼` かれ, not か; `本` ほん). `usualReadings` corrects the three everyday words UniDic always reads formally (`私`, `日本`, `明日`), and is not a list to extend.
- **Written in kanji:** a piece is the word as written (`採っ` → `採る`), not UniDic's lemma for every spelling read alike (`取る`).

## What a click opens on

A beginner reads the first line, so it has to be what the word means in this sentence.

- **An auxiliary that looks like a word opens on itself** (`いる` of `座っている`, `ほしい` of `来てほしい`), an ending on the verb it stands on (`食べました`, `座りなさい`), with its own line as a part. The first costs in the Tatoeba score, which counts such a click for the verb.
- **A phrase opens only where it is one.** One that only says its words never does in a sentence (`literalPhrases`: `時に`), one that is a phrase only at the start of a clause does there (`startPhrases`: `なんだ`, `だから`). A phrase in kanji written in kana must be made of the same morphemes (`かと` is no `過渡`).
- **Senses in the order of use:** JMdict's order decides between a word's entries too (`今` "now" before "another"), and `firstSenses.tsv` names 31 more.
- **である after で + a noun** (`東京であった`, `友達であった`) is cut alike for "happened in" and "was", so the line gives both.
- **Tried and dropped:** opening する on "to do" in する-verbs (`勉強する`), and taking every negative adjective for a word of its own (`つまらない` is one, `ならない` isn't "illegal").

- **Two words of one spelling** that the analyzer can't tell apart get one line with both (`米` "rice", "America").
- **Judged 2026-12-26**, before the review's fixes (`でんわした`, `寝な`, `教えてくれた`): grammar 89.7% (fails, 91.2 before), content 93.9% (91.3 before), random 89.8%; unread sentences told back right 45.1 → 54.2%. The fixes were checked by reading every popover that changed on 11,000 sentences.

Join rules, rereads and constructions are explained in `language.toml`.

## Import

- **Reading:** `pron.reading` comes from the canonical form's ruby.
- **Kana spellings** come from soft redirects, only for words with no entry of their own. They rank with lemmas. A piece reached only through a redirect isn't taken over the analyzer's reading (`よね` is not `米`).
- **Spelling notes:** a kana page's senses name their kanji (`採る, 取る: to adopt` on `とる`). Each named spelling that reaches the page gets an entry of its own, with its senses and no notes, except a name's spellings and a word plus a particle (`方に`). The kana word keeps the notes.
- **Syllable lines** are skipped.
- **Headword:** する-verbs are imported as `提供する` (`lemmaSuffixes`).

- **A particle and the start of a word** (`はま|だ`, `がい|る`): the browsers cut there, and the piece is the word's (`まだ`, `いる`).
- **て and what follows it** (`教え|てく|ださい`, `燃え|てい|た`): the auxiliary they make (`てください`, `ている`), wherever the cut falls.
- **Words UniDic files elsewhere:** `信じる` under `信ずる` (`baseEndings`).
- **Cuts UniDic gets wrong** (`cuts`): `おかけして` is かける, not 決して.
- **What comes first is told by grammar, not by word lists.** A noun or its な-adjective by the particle or copula after it (`危険を`, `暇だ`), and the use of a grammar line by its neighbours (`senseUse`: `あと三日`). Tried and dropped 2026-12-26: `辛い` つらい or からい and `下` もと by lists of words (20 of 30 unread `辛い` right, as many as UniDic alone), a noun or its adverb (`最近`, which needed a list of exceptions), `うち` after の ("among", but `わたしのうち` is home). Both meanings show, and the sentence tells.
- **A line with several jobs** opens on the one its neighbours tell (`senseUse`): `な`, `ない`, `なんて`, `そう`, `あと`.
- **A particle or an auxiliary shows its grammar lines and nothing else** (`linesAlone`). Wiktionary's tables put `で` under the Kansai や and じゃ and under 出る, `に` under 似る, the `ん` of `見たんだ` under れ "the wind". One click in five loses such entries (33,400 entries on 6,000 sentences). So a particle's line must cover every use of it: `や`, `じゃ`, `へ`, `より`, `など`, `さえ` and `たがる` got theirs with this rule. A verb that may be an auxiliary (`動詞-非自立可能`) counts as grammar inside a longer line: `行かなければなりません` is "must", not ならない "illegal, forbidden". The lines for must and must not list their polite and past spellings, since a line stands only as written.

## Chromium and Firefox

They cut half of all sentences differently. A click should open the same entry in both. The server numbers the words of a piece cut across several (`はま` is `は` and the start of `まだ`), and the client opens the clicked one. With that, 0.39% of letters differ, counted on 5,000 sentences not used for tuning (`v0.5.0-rc.1`: 1.99%). A client that ignores the numbers has 1.65%.

## Grammar file

Endings by their UniDic base form, particles Wiktionary describes poorly, set phrases, adverbs and fillers.

## Eval

The browser's pieces put `っ` and `め` among the common words, so the units are Sudachi's words (`../corpus/eval/units.py`), a different analyzer from the server's. The reader clicks a seeded letter of the word, and the judge sees the word, the piece and the underline.

## Known limits

- Content words fail mostly on senses Wiktionary lacks (`強化`, `流れ`), unmatched phrases, and endings shown only as their base (`大きく`).
- Kana words also list obscure kanji words written alike, after the right one.
- A compound with no entry shows its parts, not one meaning (`江戸前`).
- Brand names, slang and transcript fragments are misread.
- **No hand-patch list** (user's rule: only common words Wiktionary lacks get patches, and few qualify).
