# Japanese (ja_en)

Tier: **Model only, unreviewed.** No reader of Japanese has checked the profile, the grammar file or a sample. No tier-2 work.

Gates (v0.1.0, run `rc5`): grammar 97.7%, content 93.1%, random 88.2%.

Corpus: `../corpus/ja`, videos (none with synthetic voices), Wikipedia and two Aozora Bunko stories. No news, so the register is mostly encyclopedic.

The user steered the design: how words are found, and the eval's word units, came from their decisions.

## Words: no spaces

The browser's splitter cuts inflected words short (`食べました` → 食|べ|ま|した).

- **Analyzer** (`context.analyzer`, `features/analyzedWords/`): Lindera with UniDic. The word around the clicked piece is the `match`, and its parts are looked up by base form. The protocol lets `segments` split that match (user's decision).
- **Rejected: longest dictionary match.** Five rounds of rules still guessed wrong where kana words start, and it lost to the analyzer on every gate.
- **Cost:** UniDic takes about 600 MB. IPADIC would be about 120 MB with a 2007 dictionary. Still open.
- **Phrases** the dictionary lists come first (`手に入る`, `かも知れない`), also written in kana, with the clicked word's endings as segments (`手を|出さ|ず`).
- **A piece over several words** is split into them. Its own entry wins only when the dictionary lists it as a phrase, when it is content words alone that make a word (`年代`), or when the main word has no entry: the analyzer's cut is right far more often than the piece's own entry (`とも` for `と|も`).
- **Fused ば form:** UniDic reads `行きゃ`, `飲んできゃ` as one morpheme (`仮定形-融合`); their verbs are labelled [ば form] (`formLabels`).
- **は and も in phrases:** a phrase written with が or を is found with は or も in its place (`手はある` → `手がある`, `phraseParticles`), not a particle at its end.
- **A stem cut short** (`あ` of `あんだ`, ある) is its verb, not a word spelled alike (`あ` "ah").
- **Ranking:** a kana word whose entries lack the analyzer's part of speech gets the analyzer's kanji lemma first (`もの` → `物`).
- **Written in kanji:** a piece is the word as written (`採っ` → `採る`), not UniDic's lemma for every spelling read alike (`取る`).

Join rules, rereads and constructions are explained in `language.toml`.

## Import

- **Reading:** `pron.reading` comes from the canonical form's ruby.
- **Kana spellings** come from soft redirects, only for words with no entry of their own. They rank with lemmas. A piece reached only through a redirect isn't taken over the analyzer's reading (`よね` is not `米`).
- **Spelling notes:** a kana page's senses name their kanji (`採る, 取る: to adopt` on `とる`). Each named spelling that reaches the page gets an entry of its own, with its senses and no notes, except a name's spellings and a word plus a particle (`方に`). The kana word keeps the notes.
- **Syllable lines** are skipped.
- **Headword:** する-verbs are imported as `提供する` (`lemmaSuffixes`).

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
