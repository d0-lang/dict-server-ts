# Korean (ko_en)

Tier: **Model only, unreviewed.** No reader of Korean has checked the profile, the grammar file or a sample. No tier-2 work.

Gates (tier 1, run `r13`, 2026-11-21): **grammar 91.6%, fails**; content 93.2%; **random 73.2%, fails** (91.7% without missing words). English Wiktionary has no usable entry for about a fifth of the words a reader meets, so passing would take hand patches on the scale of a dictionary, not rules.

Corpus: `../corpus/ko`, videos and ko.wikipedia. Written texts are all encyclopedic: no news, blogs or guides.

Learners (2026-12-24): a reader that can't know the language, on 150 beginner sentences nobody had read, understood 43% before the learner round and 59% after. On the corpus sample above, whose misses are partly fixed by hand: grammar 97.8%, content 96.6%, random 88.7%.

## Words

An eojeol is a word with its particles and endings, and stems fuse with them (`했` = `하` + `았`), so lookups take the analyzer path (`context.analyzer`).

- **Kiwi, not Lindera's ko-dic.** ko-dic's build lacks mecab-ko-dic's entries for `이`, has no language model and takes no user dictionary (`생각이` → `생|각이`, `들었는데` → `들다`). Working around it took four settings and still left misreadings.
- **Cost:** Kiwi's model isn't on npm (`bun run kiwi:model`), and its WebAssembly build loads it unquantized: about 0.63 GB at rest against ko-dic's 0.30 GB. It fits the production box. A smaller model would need quantized loading.
- **Fused morphemes** are one piece as written, with each base form.
- **Base forms** are respelled as Wiktionary writes them (`baseSpellings`, `baseLetters`).
- **Words:** endings and auxiliaries join the stem, `하다`/`되다` and suffixes join a noun, counters a number. Particles and the copula stay words, as a grammar teaches them. `공부했어요` is looked up as `공부하다` first.
- **Compounds** without an entry show the longest parts Wiktionary has. An unknown noun is cut only into a known head and no single letters, so names stay whole.
- **`spacedWords`:** an adverb or conjunction spelled as the eojeol comes first (`하지만`). Kiwi's multi-word dictionary is off: its entries span spaces.
- **Ranking:** entries of Kiwi's part of speech first (`ranksByPos`). A particle doesn't show the ending spelled like it (`-은` of `사람은`, not of `좋은`).
- **Misreadings** Kiwi repeats are read again by rule (`reread`: `네` before a noun is "your").
- **Words written without their space** are found as the dictionary writes them (`신경쓰다`, `신용카드`, `떠나야돼`). A number and its counter stay two words (`두시` is no `두시` "douchi").
- **A form that is also a word** (`와` "wow") is that word only as a clause of its own, or before no sentence ending (`finalEndings`).
- **Tried and dropped:** Wiktionary's nouns as Kiwi's user words. They override its readings (`이제` as a noun), and the useful subset needs a second Kiwi at startup.

## Headword and spelling

- Hangul needs no normalizing; no labels.
- **Reading:** Revised Romanization (`import.readingTags`), a script the user can sound out.
- **`import.pointerWords`:** "allomorphic form of" glosses with no form-of link become links.

## Grammar file

- Particles and endings Wiktionary lacks or explains only by naming a form.
- Constructions over a space, matched from an ending (`-을 수 있다`), since Wiktionary mostly lacks them.
- **Hand patches** for common words Wiktionary lacks (`인슐린`, `농도`, `효율`).

- **`firstSenses.tsv`:** the usual meaning first where the dictionaries start with another (`지구` "Earth", `부르다` "call").

## Eval

Units are Kiwi's (`../corpus/eval/units_ko.py`), the same model as the server's, so a word both misread is ranked under the wrong lemma. Rare misreadings put rare words into common lemmas' samples.

## Known limits

- Two common words spelled alike aren't told apart by context (`차` car or tea, `말` words or horse).
- Many words have no entry (`엔지니어`, `결제하다`, `역대`), and names and science terms.
- Kiwi misreads (`아니하고`, `식이`) and cuts some names.
- A compound after a prefix isn't looked up whole (`저출산`).
- Numbers with counters and units aren't one click (`2024년에`).
