# Dictionary file format

One SQLite file per language pair, `data/<source>_<target>.sqlite` (e.g. `data/ru_en.sqlite`). The importer writes the files and the server only reads them. Any implementation that reads or writes them should work from this folder, not from the TypeScript:

| File | What |
|---|---|
| `schema.sql` | The DDL, run as is on an empty file |
| `format.json` | The schema version, and the codes stored in the integer and text columns |
| `features.json` | The grammar features an entry can have, and the wiktextract tags that give them |
| `lookup-key.jsonl` | Test vectors for the two normalizations every reader and writer must share: `lookupKey` and `caseClass` |

`packages/core` mirrors these files in TypeScript, and its tests fail when the two drift apart.

## Versioning

`PRAGMA user_version` holds `format.json`'s `schemaVersion`. Readers refuse any other version. Files are rebuilt, never migrated. Bump the version when the DDL changes, or when the meaning of a stored value changes, `lookupKey` included: old `forms` rows would silently stop matching.

## Tables

- **`meta`**: key/value pairs about the import, with the keys in `format.json`'s `metaKeys` (pair, source, date, counts), which are informational only. Two optional keys change how lookups rank, and a reader should honour them:
  - `preferredLetters`: for a language written in two scripts, a JSON object from a letter of the other script to the letters whose other-script spelling it mostly is (`"后": ["後"]`); a lookup in that script ranks those letters' entries first. Absent: no letter is preferred.
  - `moreCommonThanSpelled`: a finite number from the pair's `moreCommonThanSpelled` in `language.toml`, written only with word counts. A word whose own count (`frequency` over the square root of `form_count`) is at least this many times that of a word spelled as the form looked up ranks before it (`lv_lv`: `laika` is `laiks` "time" before the dog breed `laika`). Absent: a word spelled as the form always comes first.
  - `mostCommonFirst`: `1` where the pair's `mostCommonFirst` is set in `language.toml` (Arabic), written only with word counts. A form's words are then ordered by `frequency` plus 0.5 over the square root of `form_count` alone (1 for a grammar line; else 12 where it is null), four times that for a word whose lemma, or lemma with `ال` before it, is the form, and a twentieth for a name; neither the spelling nor the grammar file's lines go first by themselves.
- **`entries`**: one row per word + etymology + part of speech. The `id` order is the order lookups return entries in, ties aside.
  - `lemma`: the headword. For Russian it carries stress marks (`соба́ка`).
  - `pos`: a Universal Dependencies tag from `udPos`, `X` when unmapped.
  - `source_pos`: the raw wiktextract part of speech (`noun`, `name`, `phrase`, …), or one of the importer's own values in `sourcePos`: `grammar` marks entries from a language's hand-written `languages/<lang>/grammar.tsv`, `construction` entries from its construction cards (`languages/<lang>/constructions.toml`: one entry per card and person, whose lemma is the card as that person says it, `у тебя есть`; a noun in the slot is shown with the `он` or `они` entry said of it), and `letter-name` marks entries that name a letter.
  - `etymology`: wiktextract's etymology number, 0 when the word has one etymology.
  - `case_class`: `caseClass` of the lemma (see below).
  - `features`: the headword's grammar as a Universal Dependencies feature string, names sorted, several values of one feature joined by a comma (`Animacy=Anim|Gender=Fem`, `Aspect=Imp,Perf`), or null. Nouns and verbs have them, words a language's rules spell from another (`import.derivedWords`: a Latvian participle has `Participle=Conv`, a diminutive `Degree=Dim`), and a word every sense of which is archaic has `Style=Arch` (`tuszyć`), whatever its part of speech; `features.json` lists the names and values. Lines of the source that differ in them are different words (`See` with `Gender=Masc` "lake" and with `Gender=Fem` "sea") and get separate entries.
  - `frequency`: with word counts (`import.supplements` naming `frequencywords`), how often the entry's word occurs, estimated from its forms: a form only that word has counts whole (another entry of the same headword counts as that word, except on the headword's own spelling, which its parts of speech share: the particle `уж` is not the snake `уж`; and so does a sense's `see` pointing at it, `мог` → `мочь`), and a shared form is split by each entry's evidence: the count of its own forms when they occur and are most of its forms, else its headword's (capitalised headwords that a lowercase entry also has get none of it: the counts are lowercased). Null without word counts and for an entry of several words.
  - `form_count`: how many `forms` rows `frequency` is spread over (not `Abbreviation` or `Spelled` rows), so a word of many forms can be weighed against one of few. Null when `frequency` is, and when the word has no form of its own, since its frequency is then only a guess from its headword.
  - `principal_parts`: a JSON array of the forms a learner learns with the lemma, which readers show after it (`likt (liek, lika)`), or null. Only where a language's `import.principalParts` asks for them: where the infinitive doesn't tell them, a Latvian 1st-conjugation or irregular verb's third person present and past, or a Slavic verb's first and second person (`скрести́ (скребу́, скребёшь)`), except the 1,000 commonest verbs.
  - `pages`: a JSON array of the titles of the English Wiktionary pages the entry is built from (wiktextract's `word`, `Mutter`), or null for an entry from the grammar file. Its own page comes first; an entry whose meaning was copied from a base word (`koteczek` "diminutive of kotek: cat") also lists the page the meaning was read from (`kot`). Readers link them to the page's section for the language (`https://en.wiktionary.org/wiki/Mutter#German`).
- **`senses`**: ordered by `idx` within an entry. `glosses` is a JSON array of strings and is never empty. `see` is a JSON array of words that have entries, or null. `examples` is a JSON array of sentences that show the sense in use, `{ "text", "translation"? }` (the protocol's `senses[].examples`: at most three, each string at most 300 characters), never empty: null when the sense has none. `also_pos` is a JSON array of the source parts of speech (as `entries.source_pos` names them) the sense is besides its entry's: a JMdict sense tagged `n` and `n-suf` sits in the noun entry, its `also_pos` `["suffix"]`. Null when it is none other (every Wiktionary sense). `takes` is a JSON array of the prepositions that say the word is meant in that sense, from the language's `firstSenses.tsv`. After the preposition may come `+` and the case of its noun, as `forms.grammar` names cases, with `!` if the form can be no other case the preposition takes, and `:` and the nouns, by lemma, split by commas (`someone` is any person or animal, `verb` an infinitive), or with `-` before them any but these: Polish `wyjść` "to get married" is `["za+acc!:someone"]`, Spanish `tratar` "to try" `["de:verb"]`. `~` before the preposition: the verb's object may stand before it (Spanish `cambiar` "to exchange", `["~por"]`). A lookup shows that sense second, after the entry's first, where the sentence has it, or first with `^` before the preposition (German `vorbeikommen` "to get past", `["^an"]`). Null when there are none.
- **`pronunciations`**: ordered by `idx`, with `kind` from `pronKinds`. `ipa` and `audio` rows become the protocol's `pron.ipa[]` and `pron.audio[]`. An `audio` value is a file URL on `upload.wikimedia.org`; the Commons file page that credits it is read from the URL (the path segment after the two hash directories, also in a `transcoded/` URL). An entry has at most one `reading`.
- **`forms`**: the deinflection index, `lookupKey(surface form) → entry`. The lemma itself is a row too, so a lookup is one primary-key prefix scan; the rows with `grammar` are also indexed by entry (`forms_with_grammar`). `grammar` says what the form is in the entry's grammar, or is null: readings joined by `, `, each its parts joined by spaces: a case label (`gen`), or for a preposition `+` and the case it takes (`+gen`); a number label (`sg`); for a pronoun, the person pronoun it is a form of before a colon (`я:dat`); and tags (`after-prep`: used only after a preposition). A reading that is `=` and a label is a label with no case (`formGrammar.tagged` in `language.toml`): German `Kinder` is `=plural`, Spanish `usó` `=past`. `бра́та` is `gen sg, acc sg`, `мне` `я:dat, я:prep`, `него` `он:gen after-prep, он:acc after-prep`. The labels are the language's (`formGrammar` in `language.toml`). `source` is a code from `formSource`:
  - `Lemma`: the entry's own headword.
  - `Inflection`: a form from the lemma's inflection table or head forms.
  - `FormOf`: a separate "X is a form of Y" entry pointing at the lemma.
  - `Abbreviation`: an abbreviation without its period (`bzw` → `bzw.`).
  - `LetterVariant`: a form spelled another common way: an optional letter written plainly (`все` for `всё`), or an abbreviation without its spaces (`z.B.`).
  - `Degree`: a declined comparative or superlative that isn't its base plus an ending (`größte`, `beste`, `jüngeren`), on the entry for that degree (`größten`, `besten`, `jünger`). The form is also an `Inflection` of the base, which ranks first.
  - `Redirect`: a kana spelling whose Wiktionary page only points at its lemmas in kanji (a Japanese soft redirect: `つまり` → `詰まり`), for a word with no entry of its own. It is the word itself, so lookups rank it with `Lemma`.
  - `Spelled`: a form of the entry that another entry shows instead: a word spelled from it (`import.derivedWords`: `izmantojot` is a form of `izmantot`, and an entry of its own), or, for an entry of only out-of-use senses, any other entry with the form. A lookup of the form skips this row; phrase matching counts it, so `ņēmis vērā` finds `ņemt vērā`.
- **`archaic_forms`**: forms an archaic entry (`features` with `Style=Arch`, every sense of the word labelled archaic) shares with a word in use, kept apart from `forms` so that only a lookup of the form reads them, after every entry in use: `tuszę` is `tusza` "carcass" (`forms`), then `tuszyć` "to hope" (`archaic_forms`). Matching a sentence (phrases, separable verbs, constructions) leaves them out. `grammar` as in `forms`. Only for languages written with spaces; empty for any other. The entry is reached by a form of its own in `forms` too.
- **`modifiers`**: how the dictionary's compounds read their first part, from their Wiktionary etymologies, for a language that compounds words (`compounds` in `language.toml`, without `stemEndings`); empty for any other. One row per compound and reading: `form` is the `lookupKey` of the first part as the compound writes it, linker included, `word` the compound's `lookupKey`, and `entry_id` an entry of the word the etymology names (`Rechtsform` = `Recht` + `-s-` + `Form`: `rechts`, `rechtsform`, the entry `Recht`; `Oberfläche` = `ober-` + `Fläche`: `ober`, the prefix entry). Only two-part etymologies whose compound ends in its second part as written count. A reader orders a modifier's readings by how many compounds read it so, leaving out the word it splits.
- **`old_senses`**: senses an entry no longer has as a word of its own (Wiktionary's `archaic` and `obsolete`), which compounds still use (`Wehr` "defence" in `Gegenwehr`), for a language that compounds words; empty for any other. Each is on the living entry of its Wiktionary line, or else on the word's first living entry of that part of speech; a word with no living entry has its out-of-use entry in `entries` instead. Ordered by `idx` within an entry; `glosses` as in `senses`. A lookup of the word leaves them out; a reader shows them on a compound's part, after the part's `senses`.

## Normalization

**`lookupKey(word)`** is the spelling words are indexed and searched by:
1. NFC.
2. Trim.
3. Lowercase.
4. Replace the typographic apostrophes U+2018, U+2019 and U+02BC with `'` (U+0027): texts write `п’ять` and `пʼять` where the dump writes `п'ять`.
5. For a word that contains a Cyrillic letter, drop the combining acute and grave (U+0301, U+0300): decompose to NFD, remove them, recompose to NFC. `й` and `ё` keep their marks.
6. For a word that contains an Arabic letter, drop the vowel points, the small alef above and the tatweel (U+064B–U+0652, U+0656–U+065F, U+0670, U+0640), and write alef wasla (U+0671) as alef (U+0627): `كَتَبَ` is `كتب`. The hamza and madda are spelling and stay (`أ`, `آ`).

All other diacritics are kept (Polish `łza` and `lza` are different words).

**`caseClass(word)`** looks at the letters only:
- `AllCaps` (2): two or more letters, all uppercase (`EU`).
- `Lower` (0): the first letter is lowercase.
- `Capitalised` (1): anything else, words without letters included.

`lookup-key.jsonl` holds one `{ word, key, caseClass }` per line. An implementation passes when it gives `key` and `caseClass` for every `word`.
