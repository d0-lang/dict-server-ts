# Arabic (ar_en)

Tier: **Model only**. Nobody who reads Arabic has checked it: the developer (a model) wrote the settings and the grammar file, a second model proofread the grammar file without seeing the reasons, and two treebanks people annotated check the lookups with no model involved.

Gates (tier 1, 2026-12-24), on 2,200 items nobody had read, all judged: 98.5% of common grammar words, 98.1% of common content words, 92.9% of random words. Three samples whose failures were read and fixed pass too (98.1 / 99.1 / 93.2, 98.5 / 98.3 / 93.3, 98.1 / 99.1 / 91.5). The judge is a model (Haiku); a stronger one (Opus) gave the same verdict on 291 of 300 earlier items, and was no stricter. Fixing only what one sample shows misleads: the first passed with 98.3% of grammar words when an unread one gave 96.6%.

After the rounds for learners (who does it, the usual meaning first, everyday words, a sentence's verb first), on 1,700 items nobody had read: 98.5 / 97.8 / 91.9. The sample before it gave 97.4% of grammar words, just under the gate, against 97.6% for the previous build on the same items; its failures were read and the missing phrases got lines. Five lines (`جعل من السهل` "to make it easy") came after the last sample.

A reader who can't know the language (`../corpus/eval/hidden`), three runs a build on 150 unread sentences: the first two rounds took it from 45% to 57% right, where Spanish gets 72%. The third changes what a word opens on in 11% of sentences. On sentences it changes: 47% → 52% right (95% range of the difference -0.6 to 10.4 points). On random ones, on an unfinished build: 54% → 50% (-8.7 to 0.3), with 3.6 points more read wrong (0.1 to 7.1), though only 21 of those 150 open differently and sentences with the same popovers fell too. Neither proves a difference in what is read right.

Treebanks (`apps/server/eval/treebank-bench.ts`, the entry a lookup opens on is the annotated lemma): PUD 91.7% of content words and 99.5% of grammar words, PADT test 94.5% and 99.3%. PUD is the honest figure: Camel Morph's shares probably come from news text that PADT shares. About a third of the content misses are not misses: the treebank files `اليوم` "today" under "day", `نفسه` "himself" under "self", `بالنسبة` and `الآن` under a noun, `بأنه` under `أَنَّ` and China under `صين`, the grammar file under what they mean.

Learners' sentences: on 7,000 Tatoeba pairs held out from the tuning, the first meaning shown is in the human translation for 81.2% of the words that can be checked so (80.4% before the third round), the first entry for 91.3% (90.7%). The first two rounds took the first meaning from 70.7% to 80.5% on 14,000 pairs.

Corpus: `../corpus/ar`, 56 texts. Written is Wikipedia and Wikinews; spoken (25,000 words, short of the 30,000 target) is videos with subtitles people wrote: most Arabic video is in a dialect, and those were left out.

## What it covers

- **Modern Standard Arabic only.** Dialects are other languages to a dictionary: other words, other grammar. A dialect word gets no entry or a wrong one.

## Spelling and headword

- Texts leave the vowels out, so `lookupKey` drops them on both sides, and the headword shows them (`stressedLemmas`): a reader can't say the word without them. The reading in Latin letters comes with it (`readingTags`).
- Hamza left off an alef and a final ya without dots are letter variants (`optionalLetters`), not dropped marks: `أن` and `إن` stay apart where the text writes them.
- Labels: gender, `plural`, `two` and `past`, since the vowels that tell `كُتُب` "books" from `كَتَبَ` "he wrote" are gone. No cases, which texts don't show. A passive is mostly spelled as its active, so it can't be labelled.
- A verb says who does it (`1st person`), since the pronoun is mostly left out. One spelling is several persons: `كتبت` is `1st person/2nd person/3rd person f`. The headword is one too (`lemma = true`): `كتب` is `3rd person m`.
- `misspellings`: a word nothing finds is tried with a common mistake put right (`إنتظر`, `المكتبه`). On 14,000 Tatoeba sentences it finds a fifth of the words that had no entry.

## Which word it is

- **Order by how common each word is** (`mostCommonFirst`). Every spelling is several words; "the headword spelled so comes first", the rule elsewhere, opened 83% of PUD's content words right, this 92%.
- **Camel Morph's shares, not subtitle counts.** Counts are of spellings and can't tell `عِلْم` "knowledge" from `عَلِمَ` "to know"; Camel Morph's say how often each word was meant. It also adds words and forms Wiktionary lacks. Its data built from the GPL analysers (calima, MLE) isn't used.
- **Marks the text writes decide first** (`مَن` "who", `قدّم` "to present"): a tenth of the corpus's words have some. Before, 128 of 2,058 comparable words opened on a word the marks rule out; now 12, most of them passives spelled as another word. Not used: the last vowel, and a doubling mark left out, which writers often do.
- **Everyday words news hardly has** (`everydayWords.tsv`): `مِلْح` "salt", `نَامَ` "to sleep". Read by the developer from the words whose first entry human translations contradict. A blanket boost for every such word cost the treebanks half a point; the list doesn't. A third column names one word it comes before, for two words both common.
- **The usual meaning first** (`firstSenses.tsv`), found the same way: Wiktionary puts the oldest one first (`سَكَنَ` "to be still" before "to live").
- **The verb first in a sentence** (`context.verbFirst`): Arabic puts it before its subject, and a past is mostly spelled like a noun (`طلب`, "he asked" and "a request"). In the treebanks a word that opens the sentence and is both, its verb not rare, is the verb 86 times of 88 after `و` and 33 of 48 without. Verbs at least 0.09 times as common as the noun count: `طلب` and `وضع` do, `عام` "year" and `عدد` "number" don't. Not over an adjective (`سهل جدا`), nor with an ending written on (`طلبه`, "his request").
- **A participle's own entry before its verb** (`attached.participles`): `مشغول` is "busy", then "to occupy". One without an entry is labelled `active participle` or `passive participle`.
- **One and many** (`import.singleItems`): `تفاحة` "an apple" and `تفاح` "apples" have each other's forms in Wiktionary's tables, so `زجاجة` "a bottle" could open on "glass". 173 pairs; each now has its own.
- **Polite phrases inside a sentence** (`context.interjectionsInside`): `صباح الخير يا أمي` has no comma. Elsewhere an interjection only shows as a clause of its own.
- **The next word decides a few** (`context.nextWord`), or where the word stands: `بعد` ending a clause is "yet", `لما` after `لو` "would not have". `من` is "who" before a verb and "from" elsewhere, `لم` opening a question is "why", `إن` before a verb "if", `أن` before a verb "to". Each rule was counted on translated sentences first (`لم`: right in 64 of about 65). After a word that only comes before verbs (`لم`) the verb opens, after a preposition the noun (`verbAfter`, `noVerbAfter`). `أن` isn't in `verbAfter`: unmarked, it is as often `أَنَّ` before a noun. A tagger would need a treebank whose licence allows it: PADT is non-commercial, PUD is the test set.

## Written-on words

- `[attached]` splits them off and gives each a segment. The shares are estimates tuned on PADT's dev part, checked on PUD.
- A pronoun ending has two lines, DET after a noun (his) and PRON after the rest (him). `أم`, `أو` take none, so `أمي` is "my mother".
- `صديقي` is "my friend", not the dual "the two friends of" (`rarelyWhole`). `معلمي` is "teachers of" before a noun and "my teacher" elsewhere: of 135 such forms in the treebanks, 2 are "my" (before a verb and before punctuation), and 90 of the others come before a noun. `والدي` before a noun (`والدي أحمد`) is still "the parents of".

## Grammar file

- A word listed as written is read whole: `لأن`, `كذلك`, `بالنسبة`. Don't list one that is also a common word with something written on.
- A listed word takes endings, and the longest wins: `لأنه` is `لأن` and `ه`.
- One letter and a pronoun (`له`, `بها`) are lines of their own: one letter is too little to find a word by.
- A noun, verb, adjective or name line without `+` always opens first: list one only where the spelling is mostly that word (`الْمَغْرِب` "Morocco", not "sunset"). `+` lines leave the order alone. A plain line also drops the word's labels, so a verb loses who does it: for a verb use `VERB+`, and `everydayWords.tsv` for the order.
- Two words of a phrase spelled alike share a line: `إلى أن` is "that" and "until". Say both, or the wrong one opens first.
- `لٰكِنَّ` is PART, not CCONJ, because it takes endings and the CCONJ words don't.

- A plain line for a verb's form drops every other verb spelled so: say them in the line (`أَعِدْ`: "repeat", and "he prepared").

## Known limits

- **I, you or she** (`كتبت`): the popover names all three. Of 4,970 such forms in translated sentences no neighbour told them apart safely; even in a question "you" is wrong one time in ten.

- The second reading is often the right one where two words are equally common.
- Names: few have entries, and those that are also words open on the word.
- A passive reads as its active, `يعرف` "is known" as "to know", though the vowels tell them apart where written.
- A participle's entry can be the wrong one of two: `مسجل` "recorded" opens on "registrar".
- A sentence that opens with a noun spelled like a common verb opens on the verb (`خطط طموحة`, "ambitious plans").
- A dual or plural Camel Morph adds has no label.
- Wiktionary's oldest meanings can still come first in words `firstSenses.tsv` doesn't list.
