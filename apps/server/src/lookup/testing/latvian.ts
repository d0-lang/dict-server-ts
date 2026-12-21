import { dictionary } from "./dictionary.ts";

export const latvian = dictionary([
  ["sanākt", "VERB", ["sanāca", "sanāk"], ["to come together"], "verb"],
  ["ne", "CCONJ", [], ["not"], "conj"],
  ["ne-", "X", [], ["negates the word it is written onto"], "prefix"],
  // A word of its own that starts with `ne`, and one Wiktionary gives a page.
  ["nekas", "PRON", ["neko"], ["nothing"], "pron"],
  ["kas", "PRON", ["ko"], ["what"], "pron"],
  ["nevarēt", "VERB", ["nevarēja"], ["to not be able to"], "verb"],
  ["varēt", "VERB", ["varēja"], ["to be able to"], "verb"],
  ["to", "PRON", [], ["that"], "pron"],
  // Spelled by `derivedWords`, with their labels.
  [
    "zupiņa",
    "NOUN",
    ["zupiņu"],
    ["diminutive (small or dear) of zupa: soup"],
    "noun",
    "Degree=Dim|Gender=Fem",
  ],
  [
    "palicis",
    "ADJ",
    ["palikušas"],
    ["past active participle (having done) of palikt: to remain"],
    "adj",
    "Participle=PastAct",
  ],
  [
    "mazgājies",
    "ADJ",
    [],
    ["-is form of mazgāties: to wash oneself"],
    "adj",
    "Participle=PastAct",
  ],
  // Participles, stored in their dictionary form only (`declinedEndings`).
  [
    "runāts",
    "ADJ",
    [],
    ["past passive participle (done) of runāt: to speak"],
    "adj",
    "Participle=PastPass",
  ],
  [
    "paredzams",
    "ADJ",
    [],
    ["present passive participle of paredzēt: to foresee"],
    "adj",
    "Participle=PresPass",
  ],
  // A participle whose declined form is a noun's form too, and a noun spelled
  // like a participle's lemma.
  [
    "sēts",
    "ADJ",
    [],
    ["past passive participle (done) of sēt: to sow"],
    "adj",
    "Participle=PastPass",
  ],
  [
    "likdams",
    "VERB",
    [],
    ["-dams form of likt: to put"],
    "verb",
    "Participle=Semi",
  ],
  ["sēta", "NOUN", ["sētā"], ["fence"], "noun", "Gender=Fem"],
  // Phrases Tēzaurs writes with a placeholder (`context.phrasePlaceholders`).
  ["iet", "VERB", ["gāja", "iet"], ["to go"], "verb"],
  ["tēvs", "NOUN", ["tēva"], ["father"], "noun", "Gender=Masc"],
  ["pēda", "NOUN", ["pēdās"], ["footprint"], "noun", "Gender=Fem"],
  ["iet kāda pēdās", "X", [], ["to follow someone's example"], "phrase"],
  ["ēst kāda maizi", "X", [], ["to live at someone's expense"], "phrase"],
  ["ēst", "VERB", ["ēda"], ["to eat"], "verb"],
  ["maize", "NOUN", ["maizi"], ["bread"], "noun", "Gender=Fem"],
  ["pakratīt roku kādam", "X", [], ["to shake someone's hand"], "phrase"],
  // One word besides the placeholder: `kāds` is itself.
  ["kāds tur", "X", [], ["some kind of"], "phrase"],
  ["tur", "ADV", [], ["there"], "adv"],
  ["kāds", "PRON", [], ["some"], "pron"],
  ["viņa", "PRON", [], ["she"], "pron"],
  // No part of speech in Tēzaurs (a yoga mark), and the verb it is a form of.
  ["tika", "X", [], ["a mark on the forehead"], "unknown"],
  ["tikt", "VERB", ["tika"], ["to get"], "verb"],
  ["pakratīt", "VERB", ["pakratīja"], ["to shake"], "verb"],
  ["roka", "NOUN", ["roku"], ["hand"], "noun", "Gender=Fem"],
  ["kasts", "NOUN", [], ["[a noun]"], "noun", "Gender=Masc"],
  [
    "runāšana",
    "NOUN",
    ["runāšanas"],
    ["verbal noun of runāt: to speak"],
    "noun",
    "Gender=Fem|VerbForm=Vnoun",
  ],
]);
