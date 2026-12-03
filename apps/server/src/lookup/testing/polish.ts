import type { UdPos } from "@dict/core/schema";
import { dictionary, type Word } from "./dictionary.ts";

/** A grammar-file line that says what the word is (`mnie`, `ja:gen, ja:acc`). */
const line = (lemma: string, pos: UdPos, grammar: string): Word => [
  lemma,
  pos,
  [],
  [`[${lemma}]`],
  "grammar",
  undefined,
  undefined,
  { [lemma]: grammar },
];

/** Nouns with what their forms are (`forms.grammar`), as the importer writes it. */
const nouns: ReadonlyArray<Word> = [
  [
    "dom",
    "NOUN",
    ["domu", "domy"],
    ["house"],
    "noun",
    "Animacy=Inan|Gender=Masc",
    undefined,
    {
      dom: "nom sg, acc sg",
      domu: "gen sg, loc sg, voc sg",
      domy: "nom pl, acc pl",
    },
  ],
  [
    "kobieta",
    "NOUN",
    ["kobiety", "kobieto"],
    ["woman"],
    "noun",
    "Gender=Fem",
    undefined,
    {
      kobieta: "nom sg",
      kobiety: "nom pl, gen sg, acc pl",
      kobieto: "voc sg",
    },
  ],
];

export const polish = dictionary([
  ["mieć", "VERB", ["miało", "ma"]],
  ["miejsce", "NOUN"],
  ["mieć miejsce", "VERB"],
  ["nic", "PRON", ["niczego"]],
  ["to", "PRON"],
  ["to nic", "INTJ"],
  ["po prostu", "PART"],
  ["prosty", "ADJ", ["prostu"]],
  ["być", "VERB", ["jest"]],
  line("w", "ADP", "+loc, +acc"),
  line("do", "ADP", "+gen"),
  line("dla", "ADP", "+gen"),
  line("mnie", "PRON", "ja:gen, ja:acc, ja:dat, ja:loc"),
  ["dupa", "NOUN", ["dupie"]],
  ["być w dupie", "VERB"],
  [
    "w tym",
    "ADP",
    [],
    ["Used other than figuratively or idiomatically: see w, ten.", "including"],
  ],
  ["ten", "DET", ["tym"]],
  ["móc", "VERB", ["może"]],
  ["może być", "INTJ"],
  ["gorzki", "ADJ"],
  ["bawić", "VERB", ["bawię", "bawiliśmy"], ["to amuse"]],
  // a reflexive verb, found by the verb's forms (as the importer makes it)
  ["bawić się", "VERB", ["bawić", "bawię", "bawiliśmy"], ["to play"]],
  ["się", "PRON", [], ["oneself"]],
  ["dobrze", "ADV"],
  ["bardzo", "ADV"],
  ["dziś", "ADV"],
  ["dziecko", "NOUN", ["dzieci"]],
  ...nouns,
]);
