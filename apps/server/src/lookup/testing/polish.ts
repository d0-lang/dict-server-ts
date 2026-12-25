import type { UdPos } from "@dict/core/schema";
import {
  dictionary,
  grammarLine as line,
  withConstructions,
  type Word,
} from "./dictionary.ts";

/** A grammar-file line with its gloss. */
const says = (
  lemma: string,
  pos: UdPos,
  gloss: string,
  grammar?: string,
): Word => [
  lemma,
  pos,
  [],
  [gloss],
  "grammar",
  undefined,
  undefined,
  grammar === undefined ? {} : { [lemma]: grammar },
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
  // A noun and a rarer one spelled as one of its forms.
  [
    "tata",
    "NOUN",
    [],
    ["dad"],
    "noun",
    "Gender=Masc",
    undefined,
    { tata: "nom sg" },
  ],
  [
    "tato",
    "NOUN",
    ["tata", "tacie"],
    ["dad (dialectal)"],
    "noun",
    "Gender=Masc",
    undefined,
    { tato: "nom sg", tata: "gen sg, acc sg", tacie: "loc sg" },
  ],
  [
    "Stanach",
    "PROPN",
    [],
    ["the States"],
    "name",
    undefined,
    undefined,
    { Stanach: "nom sg" },
  ],
  [
    "stan",
    "NOUN",
    ["stanach"],
    ["state"],
    "noun",
    "Gender=Masc",
    undefined,
    { stan: "nom sg", stanach: "loc pl" },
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
  ["być", "VERB", ["jest", "będę"]],
  line("w", "ADP", "+loc, +acc"),
  line("po", "ADP", "+loc, +acc"),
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
  [
    "bawić",
    "VERB",
    ["bawię", "bawiliśmy"],
    ["to amuse"],
    "verb",
    undefined,
    undefined,
    { bawiliśmy: "=past" },
  ],
  // a reflexive verb, found by the verb's forms, with their tenses (as the
  // importer makes it)
  [
    "bawić się",
    "VERB",
    ["bawić", "bawię", "bawiliśmy"],
    [
      "to play",
      // dropped from the own entry, not from the phrase hit until later
      "Used other than figuratively or idiomatically: see bawić, się.",
    ],
    "verb",
    undefined,
    undefined,
    { bawiliśmy: "=past" },
  ],
  ["się", "PRON", [], ["oneself"]],
  // Only with the particle: the dictionary has no verb `bać`.
  ["bać się", "VERB", ["boję", "bać", "boi"], ["to be afraid"]],
  ["boja", "NOUN", ["boję"], ["buoy"]],
  ["spotkać", "VERB", ["spotkam"], ["to meet"]],
  ["spotkać się", "VERB", ["spotkać", "spotkam"], ["to meet up"]],
  ["miąć się", "VERB", ["mnie"], ["to crumple"]],
  ["chcieć", "VERB", ["chcę", "chciałbym"]],
  ["będę", "AUX", [], ["I will be"]],
  ["z", "ADP"],
  ["nim", "PRON"],
  ["jutro", "ADV"],
  [
    "stół",
    "NOUN",
    ["stole"],
    ["table"],
    "noun",
    undefined,
    undefined,
    { stole: "loc sg" },
  ],
  [
    "stola",
    "NOUN",
    ["stole"],
    ["stola"],
    "noun",
    undefined,
    undefined,
    { stole: "nom pl, acc pl" },
  ],
  says("na", "ADP", "onto", "+acc"),
  says("na", "ADP", "on", "+loc"),
  says("za", "ADP", "behind", "+ins"),
  says("za", "ADP", "for", "+acc"),
  says("to", "DET", "this", "nom, acc"),
  // Read by what stands around them (`context.nextWord`).
  says("czy", "CCONJ", "or"),
  says("czy", "PART", "asks"),
  says("czy", "SCONJ", "whether"),
  says("tak", "ADV", "so"),
  says("tak", "PART", "yes"),
  says("nie", "PART", "not"),
  says("może", "VERB", "can"),
  says("może", "PART", "maybe"),
  ["przyjść", "VERB", ["przyjdzie"], ["to come"]],
  ["uczesany", "ADJ", ["uczesane"], ["combed"]],
  ["dobrze", "ADV"],
  ["bardzo", "ADV"],
  ["dziś", "ADV"],
  ["dziecko", "NOUN", ["dzieci"]],
  ...nouns,
]);

/**
 * The person pronouns in the cases the cards' slots take, as grammar.tsv has
 * them (the short forms first).
 */
const pronouns: ReadonlyArray<Word> = [
  line("mi", "PRON", "ja:dat"),
  line("mnie", "PRON", "ja:gen, ja:acc, ja:dat, ja:loc"),
  line("cię", "PRON", "ty:gen, ty:acc"),
  line("ci", "PRON", "ty:dat, nom"),
  line("go", "PRON", "on:gen, on:acc, ono:gen"),
  line("mu", "PRON", "on:dat, ono:dat"),
  line("jej", "PRON", "ona:gen, ona:dat"),
  line("ją", "PRON", "ona:acc"),
  line("nas", "PRON", "my:gen, my:acc, my:loc"),
  line("nam", "PRON", "my:dat"),
  line("was", "PRON", "wy:gen, wy:acc, wy:loc"),
  line("wam", "PRON", "wy:dat"),
  line("ich", "PRON", "oni:gen, oni:acc, one:gen"),
  line("im", "PRON", "oni:dat, one:dat"),
];

/** The pronouns, with the cards of `languages/pl/constructions.toml`. */
export const polishCards = withConstructions(dictionary(pronouns), "pl");

/** What `[[pattern]]` cards read: without a tagger, by the dictionary's parts of speech (`dictionaryPieces`). */
export const polishPatterns = withConstructions(
  dictionary([
    ...pronouns,
    ["być", "AUX", ["jest"]],
    ["mieć", "VERB", ["mam", "ma"]],
    ["zostać", "VERB", ["został"]],
    ["dom", "NOUN"],
    ["lekarz", "NOUN", ["lekarzem"]],
    [
      "sprzedać",
      "VERB",
      ["sprzedany"],
      ["to sell"],
      "verb",
      undefined,
      undefined,
      { sprzedany: "=pass ptcp" },
    ],
    ["przyjść", "VERB", ["przyjdzie"]],
    ["stać się", "VERB", ["stał", "stało"]],
    ["sławny", "ADJ"],
    ["się", "PRON"],
    ["co", "PRON"],
    ["Tom", "PROPN", ["Tomowi"]],
    ["rok", "NOUN", ["lat", "lata"]],
  ]),
  "pl",
);
