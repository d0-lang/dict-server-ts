# Chinese (zh_en)

Tier: **Model only, unreviewed.** No reader of Chinese has checked the profile, the grammar file or a sample. No tier-2 work.

Gates (tier 1, run `r8`, 2026-11-23): grammar 97.5%, content 96.8%, random 90.9%.

Corpus: `../corpus/zh`, videos with the uploaders' subtitles in both scripts (auto-captions are rare), punctuated by Haiku, and zh.wikipedia, news and sspai.com.

## Scripts: one language, both spellings

One pair, `zh_en`, with the headword in both scripts, the text's first (user's decision).

- **`import.otherScriptTags`:** the simplified spelling is a lemma of the traditional entry.
- **Soft redirects** count as the other script only letter for letter; the rest are variants, or `的` would list `ㄉ`, `旳`.
- **Letter pairs** (`机` for `機`) are read off words spelled in both scripts, for letters with no redirect, kept at 3 words and 10% of a letter's words.
- **Ranking** follows the text's script: in simplified text `后` opens on `後`. `只` is the one the counts get wrong.
- **`import.markedAlternatives`:** variants on headword lines are often other words (`悅` lists `說`), so they apply only when nothing else does.

## Varieties

- Cantonese, Hokkien and other varieties' senses are dropped unless also Mandarin or literary (user's decision). Sichuanese and Dungan too: not the standard.
- Taiwanese Mandarin stays, after the word's other senses (`varieties.later`), but not with Jin: that put "famous" on `着`.
- Classical and literary senses stay, labelled (user's decision).

## Reading and pronunciation

- Pinyin, each etymology's own. A line with no sounds borrows a reading only when there is one choice; otherwise none.
- IPA of standard Mandarin only.
- Pinyin typed as a word isn't looked up.

## Words: the dictionary's own

Words don't inflect, so no morphological analyzer is needed (`context.analyzer.dictionary = "words"`): each run is cut into the fewest words that have entries.

- **Measured** against jieba's words: the browser's piece 80.6%; the piece where the dictionary has it, else the word around it, 84.1%; on a tie, leaving fewest letters without a grammar line, then the longer last word, 82.8% against 82.0%.
- **Rejected: Lindera's CC-CEDICT:** misreads more, no parts of speech, 125 MB.
- A word shows its letters as parts; a piece over several words is shown by them; a phrase starts and ends where words do.

## Grammar file

- Particles, adverbs, locatives, prepositions, auxiliaries and classifiers, which a character's page lists late or not at all, and senses Wiktionary lacks.
- Lines are written traditional first, then simplified after `/`.
- **A phrase line changes how sentences are cut** (`是因為` broke `就是因为`), and a letter's line counts in the tie between cuts.

## Eval

Units are jieba's on simplified text (`../corpus/eval/units_zh.py`). Run `collect-browser.ts` once per sample: it rewrites the sample, so a second run compares the extension with itself.

## Known limits

- The fewest words misread some runs (`过|年前`, `更|好的`, `为我|的`). A word-frequency model would fix them.
- Popovers are long and noisier, since every letter's entries show; trimming rare senses is open.
- Grammar lines have no reading, and their examples are traditional only.
- English Wiktionary lacks some phrases and senses (`以…为代表`, `天` "dawn").
