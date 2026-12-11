# The importer

Each language pair is one SQLite file, `data/<lang>_en.sqlite` (e.g. `data/pl_en.sqlite`), built from the [wiktextract](https://github.com/tatuylonen/wiktextract) extract of the English Wiktionary published on [kaikki.org](https://kaikki.org/dictionary/rawdata.html). All files share one schema (`packages/core/src/schema.ts`); the server opens one Drizzle instance per file.

```bash
# stream the raw all-language dump (~3 GB .gz) straight from kaikki.org, keep Polish
bun run import --lang pl

# or use a local copy: the raw dump, or a JSONL already filtered to one language, plain or .gz
curl -LO https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz
bun run import --lang pl --input raw-wiktextract-data.jsonl.gz --out data/pl_en.sqlite
```

| Flag | Default | What it does |
| --- | --- | --- |
| `--lang` | `pl` | The language to import. It needs `languages/<lang>/language.toml`. |
| `--input`, `-i` | the raw dump on kaikki.org | Where to read from: a path or URL, plain or `.gz`, the whole dump or a file already filtered to the language. |
| `--out`, `-o` | `data/<lang>_en.sqlite` | The dictionary file to write. |
| `--force` | off | Overwrite `--out` if it exists. Without it, the import stops before doing any work. |
| `--no-form-of-fallback` | off | Don't add `form -> lemma` rows from separate form-of entries (see [What gets imported](#what-gets-imported)). |
| `--dump <snapshot>` | none | The dump snapshot the input comes from, such as `dump-2026-10-30`. It's kept in the file's `meta` as `dump`. |
| `--limit <n>` | none | Stop after `n` lines of the language, for samples. |

The file is built as `<out>.tmp` and renamed when the import succeeds, so a running server never sees a half-written file. An input with no entry of the language (empty, wrong or cut off before its first one) fails the import and leaves `<out>` as it was. A JSON summary (counts, size, time) is printed at the end.

To avoid scanning the whole dump on every run, copy each language's lines into its own file and import that (`data/` is gitignored). One pass over the dump writes every language asked for, as `<out-dir>/<lang>.jsonl`:

```bash
bun run filter --lang pl,de --input raw-wiktextract-data.jsonl.gz --out-dir data/raw
bun run import --lang pl --input data/raw/pl.jsonl
```

| Flag | Default | What it does |
| --- | --- | --- |
| `--lang` | `all` | The languages to keep, joined by commas; `all` is every language in `languages/`. |
| `--input`, `-i` | required | The raw dump: a path or URL, plain or `.gz`. |
| `--out-dir`, `-o` | `data/raw` | Where to write one `<lang>.jsonl` per language. |
| `--force` | off | Overwrite files that exist. |

## Dump snapshots

kaikki replaces the dump about once a week and keeps no old ones, so the dictionaries a release ships are built from stored snapshots instead: pre-releases of this repo named `dump-<date>`, each with one gzipped `<lang>.jsonl` per language, the supplements a language reads besides Wiktionary (`JMdict_e.gz` for Japanese, downloaded from EDRDG when the snapshot is stored, and `FrequencyWords-<lang>.txt.gz` for a language with word counts; `bun run dumps supplements <lang>` names a language's) and a `SHA256SUMS`. `dumps.toml` pins the snapshot each language is imported from. The dump canary (`.github/workflows/canary.yml`, Mondays and by hand) stores every new dump as a snapshot, imports each language from it and from its pin, and opens a PR that moves the pins with the two builds compared (import counts, and the entries and forms added, removed and changed), or an issue when an import fails. `bun run dumps pinned <lang>`, `bun run dumps pin <snapshot>`, `bun run dumps diff <before.sqlite> <after.sqlite>` and `bun run dumps report <dir>` are what it runs.

For Polish, a run over the full local dump takes about 60 s (about 15 s from a pre-filtered `pl` JSONL) and produces a ~43 MB file. German is about the same: 371,793 lines, 99,321 entries, ~44 MB, about 19 s from `data/raw/de.jsonl`.

## What gets imported

What gets imported:

- one entry per word + etymology + part of speech (wiktextract lines that repeat that key are merged); `pos` is mapped to a Universal Dependencies tag, `X` if unknown
- senses: the most specific gloss of each sense; senses out of use (archaic, obsolete, the language's historical stages such as Middle/Old Polish) are skipped (see the last two points below). An obsolete sense that only links to another word stays, so an old spelling reaches its word
- pronunciation: standard IPA (regional variants only when nothing else exists) and `upload.wikimedia.org` audio URLs
- the Wiktionary page each entry comes from (`entries.pages`), for credit: a lookup links it in `sources` (`https://en.wiktionary.org/wiki/Mutter#German`, the section named by `name` in `language.toml`), and each recording in `pron.audio` carries its Commons file page as `source`. `/v1/get-meta` lists Wiktionary (CC BY-SA 4.0) and Wikimedia Commons in `sources` (`apps/server/src/lookup/common/sources.ts`); every link a lookup sends is on one of their origins
- `forms`: every form from the lemma's inflection table plus the lemma itself, normalized (NFC, lowercase, diacritics kept); template rows, multi-word analytic forms and related words (diminutives, aspect partners, ...) are dropped. The `(form, entry_id)` primary key deduplicates
- grammar words (articles, pronouns, possessives, contractions) come from a hand-written file, `languages/<lang>/grammar.tsv`, because Wiktionary only redirects their forms (`des` -> `der`, Polish `mi` -> `ja` "I"). Each line is one word as written, a UD part of speech and its senses; in a language with `formGrammar`, optionally what the word is in the grammar (a pronoun's person pronoun and cases, `я: dat, prep` on `мне`; a preposition's cases, `+gen` on `у`) and tags (`after-prep` on `него`). For a word in the file, Wiktionary's determiner, pronoun, preposition, conjunction, particle and auxiliary entries are dropped; its nouns, verbs and other content words stay. The file's entries are written first
- construction cards come from `languages/<lang>/constructions.toml` (`@dict/core/constructions`): set patterns the language builds differently from the target language, with a slot in a case that a pronoun or a noun fills (Russian `мне нравится` "I like", `брату нравится`). Each card becomes one entry per person (`у тебя есть` "you have"), the person's form taken from the grammar file's lines (`мне` is `я: dat`), with source_pos `construction`, part of speech `X`, two senses: the person's gloss, then the card's explanation with the card's examples. The server matches the pattern in the sentence and builds the lemma it looks up
- case and number of forms (`forms.grammar`, `formGrammar` in `language.toml`): a noun's table forms keep Wiktionary's case and number tags (`бра́ту` `dat sg`; of an accusative given for animate and inanimate nouns, the one the noun's animacy says; no case listed in `onlyUnlikeNominative` where the form is the nominative too, Polish `psy` being no `voc pl`; nothing from a historical stage's table, `historicalTables`), and a grammar-file word what its fourth and fifth columns say. A spelling with an optional letter written plainly (`нее`) gets the grammar of the one with it (`неё`)
- words Wiktionary lacks, for a language whose `supplements` name another dictionary: Japanese takes [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) (EDRDG, CC BY-SA 4.0; `JMdict_e`, read from `--jmdict`, `data/raw/JMdict_e.gz` by default; download it from `https://www.edrdg.org/pub/Nihongo/JMdict_e.gz`; its date is kept in the file's `meta` as `jmdict`). After every Wiktionary form is in, a JMdict entry is added only when none of its spellings, in either kana, is a form of anything (`滅法`, `耐熱`, `フッ`). Its headword is its first regular kanji spelling, its reading a `reading` pronunciation, its senses grouped by part of speech as Wiktionary's names them (`n` noun, `exp` phrase, `ctr` counter), archaic and obsolete ones left out. A kanji word is found by its kanji spellings only, not by its readings, which would answer kana it isn't (`ここに` as `個々に`): the analyzer gives kana its kanji lemma. Left out: a kana word (or one written in kana as a rule, `uk`) that is an expression, particle, conjunction, auxiliary, pronoun or unclassified (`これは`, `ですけど`, `物がある`), and an entry that is a word the dictionary has with a particle before or after it (`何を`, `ゼロから`, `となる`). The entry credits its page on edrdg.org (`entries.pages` holds the URL), and `/v1/get-meta` lists JMdict for `ja_en`
- which JMdict senses a word shows, for a language with `languages/<lang>/senses.tsv`: one line per word with 5 or more senses in use (上がる has 26), listing the senses not simply kept, decided once by a model (`bun run senses`, prompt in `senses.prompt.md`) or by hand: fold into an earlier sense a reader understands it from (`3>1`), drop (`4-`), or leave to phrase entries (`14=電池が上がる`) or a grammar line (`25@あがる`) that have it. Each line keeps a hash of the word's senses, so a JMdict update that changes a word voids its decisions and keeps all its senses; a decision whose phrase, grammar line or fold target is missing keeps its sense, and a line that is no decisions is skipped. The import never fails on the file and counts what it did in its summary (`senseDecisions`). `bun run senses` asks only for words without decisions that hold, saves every answer with its reason as it comes (`data/senses/<lang>.answers.jsonl`), and stops on a usage limit or 5 failed calls in a row; a rerun goes on where it stopped. `--dry-run` says what it would ask; `--show <word>` prints a word's senses, decisions and reasons
- how common a Japanese word is, from JMdict's priority tags (`source/jmdictPriority.ts`, `output/jmdictRanking.ts`), for a language with JMdict and no word counts. A spelling the general lists tag (`ichi`, `spec`, `gai`) gives its entries a `frequency` (2 for the first part of a list, 1 for the next), only for the reading the tags hold for (海路 is common read かいろ, not うなじ); the newspaper tags don't count (they put 同市 before 動詞). A common kanji word JMdict writes in kana as a rule (`uk`) has its kana spelling ranked as the word itself (a `Redirect`, not an `Inflection`), so かかる reaches 掛かる before 斯かる; a word's own entries keep their order
- word counts, for a language whose `supplements` name `frequencywords`: Hermit Dave's [FrequencyWords](https://github.com/hermitdave/FrequencyWords) `<lang>_full.txt` (from OpenSubtitles 2018, CC BY-SA 4.0; read from `--frequency`, `data/raw/FrequencyWords-<lang>.txt.gz` by default; download it from `https://raw.githubusercontent.com/hermitdave/FrequencyWords/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/<lang>/<lang>_full.txt` and gzip it). After the rest of the import, each entry gets a `frequency` estimated from its forms (see `spec/dictionary/README.md`); the tokens counted are kept in the file's `meta` as `word_counts`. Lookups rank by them (`docs/lookups.md`). Japanese, Korean and Chinese have none: their lists count kanji stems, whole eojeols and words without inflection, which say nothing about the entries a form reaches. `/v1/get-meta` lists FrequencyWords for the languages that use it
- form-of / alt-of senses that are grammar or spelling ("domu: genitive singular of dom") never become entries; they add `form -> lemma` rows when the lemma exists and the form was missing from its table. A word with no entry also passes on its own table, following chains, so `tańsi` (from the table of `tańszy`, comparative of `tani`) returns `tani` (turn all of this off with `--no-form-of-fallback`)
- derived words and abbreviations get their own entry, recognised by the gloss opening (`isOwnEntryGloss` in `rules.ts`). A gloss that only names its base stays one sense, with up to three of the base's short meanings ("diminutive of bal: dance; log"): same part of speech first, following chains, skipping `synonym of` senses, and every etymology when the base has several. Short meanings are the parts of a gloss between commas and semicolons, brackets left out, of at most five words, read from the start of each part between semicolons; the first of each meaning comes before the second of any, and the base's first gloss stays when nothing in it is short, a long one up to its first comma (`briefMeanings`). An agent noun says its opening alone. The base is a link (`see`) only where the opening names it, and is then written as its headword, with its article, reflexive particle or stress marks (`diminutive of das Feuer`, `verbal noun of uwziąć się`), since a client underlines the words that spell the link and the whole sense when none do (`nameBase`). If nothing is found, the bare gloss stays. The entry then credits the base pages the meanings were read from as well as its own
- a word whose only senses are historical keeps them, if it has no other entry
- obsolete and archaic senses that are part of no other entry keep one of their own (`судья` "judge", tagged archaic in the dump), found only by the forms no other entry has, so `na` stays the preposition without the obsolete interjection. A reflexive verb only where the bare verb has no entry; no archaic phrase or reflexive, and in a language with an analyzer no archaic senses. A phrase's obsolete senses are kept like any other
- spellings with a usage label (obsolete, dialectal, poetic, ...), from alt-of senses or the headword line, only point at their standard word when they reach nothing else, so obsolete `für` ("alternative form of vor") doesn't add `vor` to `für`
- table rows that aren't forms of the word are dropped: German verb tables list the perfect auxiliary (`haben`, `sein`)
- an abbreviation is also found without its period (`bzw` -> `bzw.`), which tokenizers drop, when that spelling reaches nothing else
- with `[import] reflexive` (Polish), senses Wiktionary labels "reflexive with się" (or `sobie`) become an entry of their own, `bawić się` "to play" next to `bawić` "to amuse", found by the verb's forms; a sentence with `się` near the verb puts it first (`[context] reflexiveParticles`)

## The file format

The format is described in `spec/dictionary/README.md`. Bump `SCHEMA_VERSION` (in `packages/core/src/schema.ts` and `spec/dictionary/format.json`) when the schema changes; it is stored as `PRAGMA user_version`, and `openDictionary` refuses files built for another version.
