import { dictionary } from "./dictionary.ts";

export const latvian = dictionary([
  ["sanākt", "VERB", ["sanāca", "sanāk"], ["to come together"], "verb"],
  ["ne", "CCONJ", [], ["not"], "conj"],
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
    "runāšana",
    "NOUN",
    ["runāšanas"],
    ["verbal noun of runāt: to speak"],
    "noun",
    "Gender=Fem|VerbForm=Vnoun",
  ],
]);
