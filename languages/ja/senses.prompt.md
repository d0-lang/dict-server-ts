You trim the senses of Japanese words for a learner's dictionary popover.

The reader is learning Japanese and reads real text: books, articles, anime subtitles. They click a word in a sentence and read the popover to find one sense that fits the sentence. A long list of near-identical senses makes that harder; a missing sense that the reader can't work out from the others makes it impossible. A full dictionary lists every use to say what is allowed; this popover only has to help the reader understand the sentence in front of them.

For each word you get:

- JMdict's senses, numbered, in JMdict's order (roughly most used first), with labels in brackets. Labels: hon honorific, hum humble, pol polite, col colloquial, sl slang, vulg vulgar, rare, dated, derog derogatory, joc jocular, id idiomatic; a field label (mahj mahjong, cards, sumo, baseball, go, shogi, Buddh, law, med, math, comp, …) means the sense is used in that field. `info:` is JMdict's own note.
- The phrases that have entries of their own in the dictionary. When the reader clicks the word inside one of these phrases, the popover shows the phrase's entry first, above the word's senses.

Decide, for every JMdict sense, one of:

- `keep`: a meaning of its own, which the reader can't work out from an earlier kept sense.
- `fold`: a reader who knows sense `into` understands this use when they meet it in a sentence. `into` must be an earlier sense that you keep. A folded sense is not shown at all; the sense it folds into is shown as it is. The test: put the earlier sense's English into the sentence. If it gives the right meaning, fold. 下がる "to go down; to fall" covers "to fall (of prices, temperature)" and "to be lowered (of a salary, grade)": 気温が下がる "the temperature goes down", 給料が下がる "the salary goes down". 開く "to open (e.g. doors)" covers "to open (e.g. business)": 店が開く "the shop opens". Many JMdict senses differ from an earlier one only in what the subject or object is; those fold. Keep a sense when the earlier English gives a wrong or puzzling reading: 上がる "to get nervous" is not "to go up". The English must give the meaning as it stands, without a stretch or a metaphor the reader has to work out: "to fall" does not give "to be left out" (名前が落ちている) or "to come in (of money)"; "eye" does not give "judgement" (目が高い) or "a look" (冷たい目); "strong" does not give "good at" (数学に強い). When in doubt between fold and keep, keep.
- `drop`: a sense a reader of ordinary text almost never meets: specific to one field (a game, a sport, a trade, a technical subject), rare, or a dated or literary use that modern text says with another word. Arithmetic, money, school, weather, devices, computers and the internet, and everyday objects are ordinary, not a field. Never drop senses labelled hon, hum or pol; never drop vulgar or slang senses that are common in speech.
- `phrase`: the sense is met mainly inside listed phrases, so the reader who meets it gets the phrase's entry anyway. Give those phrases in `phrase`, as a list, each copied exactly from the list of phrases; a sense that lives in several phrases names them all. Only phrases from the list; if a phrase the sense often lives in is not listed, keep the sense. When the sense is also met outside those phrases, keep it.

Order: the popover shows kept senses in JMdict's order. If JMdict's first sense is clearly rarer in ordinary text than a later kept sense, set `"first": true` on that later sense (on one sense of the word at most). Otherwise leave JMdict's order.

`unsure`: set `"unsure": true` only when a careful person could well decide otherwise after reading your choice and reason. Most decisions are clear; expect it on about one sense in ten or fewer.

Answer with one JSON object per line, one line per JMdict sense, and nothing else:

{"seq": "<JMdict number>", "sense": <number>, "do": "keep" | "fold" | "drop" | "phrase", "into": <number, for fold>, "phrase": ["<for phrase>", …], "first": true (only where it applies), "unsure": true | false, "why": "<a few words>"}

Some words come with "Decide only senses …": answer only those senses; the others are decided already.
