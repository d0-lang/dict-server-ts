# Latvian (lv_en)

Tier: **Model only, partly reviewed.** A reader answered a few questions on the newest grammar lines and word-spelling rules; no one who reads Latvian has checked the whole grammar file or a sample. No context benchmark, no tier-2 work.

Gates (tier 1, run `r13`, 2026-11-29): grammar 98.9%, content 96.2%, **random 65.9%, fails** (91.1% without missing words). The failure is data: English Wiktionary's Latvian is thin (16k entries in the plain import, Ukrainian 38k). The judge stays Haiku: Gemini knew Latvian better but passed real faults, and Haiku errs towards failing.

Corpus: `../corpus/lv`, videos (repaired auto-captions), lv.wikipedia and LSM.lv. No government guides (the sites timed out), and everyday vlogs stand in for blogs.

## Spelling, headword and tokens

- **Marks:** texts write long vowels and softened consonants as the dump does, so `lookupKey` is unchanged.
- **`stressedLemmas` is off:** tone marks (`laĩva`) are on 2% of lemmas, and texts never write them.
- **Abbreviations** are dotted (`u.c.`, `t.i.`) and the browser splits them, so they have grammar lines. Hyphens and apostrophes are too rare to matter.

## Import

English Wiktionary has few pages for forms and derived words, so they are spelled by rules, only where the dump has none. `language.toml` comments each rule.

- **Pronoun headings** in verb tables were read as forms (`mēs` "we" reached 907 verbs). Dropped for every language.
- **Reflexives** are suffixed verbs (`sākties`), not a verb with a particle, so `reflexiveSuffix` spells them.
- **Spelled words** get one short sense linking the base and a label per participle; a sense per base meaning read badly. The debitive (`jāstrādā`) shows the verb, labelled `deb`.
- **The verb is hidden beside its spelled form** (`forms.source` `Spelled`). Deleting those rows instead broke phrases (`ņēmis vērā`). `SCHEMA_VERSION` was not bumped for it: only Latvian files have such rows, and a bump would re-import every language.
- **A dump participle page keeps its own meanings** (`esošs` "current"), and a verb that conjugates is never labelled as a participle (`ceļot` "to travel", also `celt`'s -ot form).
- **`gribētos`** is `gribēties` first, then the participle spelled alike (`keepsShared`, and participles rank after a form's other words).
- **No `-dams` for a `-st` verb without a table:** whether the stem takes `z` (`mezdams`) can't be read off the infinitive. Checked against the tables there are, `-ot`, `-ts` and `-is` are nearly always right.
- **`ēdams` "edible"** is a word of its own, with no participle label.
- **Negation** is a prefix (`nepatīk`), so `negationPrefix` shows `ne` and the rest. `context.negation` stays off: negation doesn't change case in everyday Latvian.

## Grammar file

- The second half is common words Wiktionary lacks, with their forms after `/`.
- **`ja` "yeah" and `šit` have no lines:** they are caption errors for `jā` and a clipped `šito`. The captions keep them.
- **No `ir` conjunction** ("also, even"): everyday Latvian doesn't use it.
- **No "is done" sense for the `-ts` passive** on `būt`: the participle says it. The dative "have" is given on the other forms of `būt` alike.
- **`vidēji`** is only "on average".
- A line's `/` spellings take those forms from a participle that would have them (`nākošais` "next" over `nākošs` "coming").

## Known limits

- English Wiktionary lacks many ordinary words (`pieņemšana`, `pētnieks`, `atļauties`, `testēt`).
- A line with `/` spellings for a word Wiktionary has shows it twice (`spēle`): issue #129.
- A derived sense repeats its opening for each of the base's meanings: issue #122.
- Some short senses end in a stray bracket, from brackets inside Wiktionary's brackets ("to be about to)").
- Not spelled: `-ējs` agent nouns of first-conjugation verbs (`nesējs`), diminutives in other suffixes (`māmiņa`).
- Compounds (`rupjmaize`) are mostly missing and not split.
- Phrases with a negated verb (`neņēma vērā`) don't match.
- Data errors: `svērt`'s table lists bare endings; `tikt` lacks the passive auxiliary; `izmaksa` lacks "costs".
