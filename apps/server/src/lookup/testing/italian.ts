import {
  dictionary,
  grammarLine as line,
  withConstructions,
} from "./dictionary.ts";

export const italian = dictionary([
  // Elided words and the words they are written onto.
  ["dell'", "X", [], ["of the"], "contraction"],
  ["acqua", "NOUN", [], ["water"]],
  ["anno", "NOUN", [], ["year"]],
  // Surnames spelled like an elided word and its host.
  ["Dell'Acqua", "PROPN", [], ["a surname"]],
  ["Dell'Anno", "PROPN", [], ["a surname"]],
  ["quest'", "DET", [], ["this"]],
  ["quest'anno", "ADV", [], ["this year"]],
  // Phrases ending in a preposition that merges with the article.
  ["di", "ADP", [], ["of"]],
  ["a", "ADP", [], ["to"]],
  ["della", "X", [], ["of the"], "contraction"],
  ["al", "X", [], ["to the"], "contraction"],
  ["causa", "NOUN", [], ["cause"]],
  ["a causa di", "ADP", [], ["because of"]],
  ["grazie", "INTJ", [], ["thanks"]],
  ["grazie a", "ADP", [], ["thanks to"]],
  ["all'", "X", [], ["to the"], "contraction"],
  ["aiuto", "NOUN", [], ["help"]],
  ["pioggia", "NOUN", [], ["rain"]],
  // A reflexive verb's page (`alzarsi`), whose table writes the pronoun.
  ["alzare", "VERB", ["alzo", "alza"], ["to lift"]],
  [
    "alzarsi",
    "VERB",
    ["alzati", "mi alzo", "si alza", "mi sono alzato", "mi sono alzata"],
    ["to get up"],
  ],
  ["mi", "PRON", [], ["me"]],
  ["presto", "ADV", [], ["early"]],
  // A reflexive whose third-person form is also impersonal (`si dice che`).
  ["ritenere", "VERB", ["ritiene"], ["to believe"]],
  ["ritenersi", "VERB", ["ritiene", "si ritiene"], ["to consider oneself"]],
  ["pensare", "VERB", ["pensava"], ["to think"]],
  ["pensarsi", "VERB", ["si pensava"], ["to think of oneself"]],
  // A causative, whose pronoun is the infinitive's doer but with si.
  ["fare", "VERB", ["fa", "fece"], ["to do, to make"]],
  ["farsi", "VERB", ["fa", "ti fa", "si fece"], ["to become; to get oneself"]],
  ["ridere", "VERB", [], ["to laugh"]],
  ["sentire", "VERB", [], ["to hear"]],
  ["che", "SCONJ", [], ["that"]],
  ["lui", "PRON", [], ["he"]],
]);

/**
 * The dative person pronouns, as grammar.tsv has them, with the cards of
 * `languages/it/constructions.toml`.
 */
export const italianCards = withConstructions(
  dictionary([
    line("mi", "PRON", "io:dat"),
    line("ti", "PRON", "tu:dat"),
    line("gli", "PRON", "lui:dat"),
    line("le", "PRON", "lei:dat"),
    line("ci", "PRON", "noi:dat"),
    line("vi", "PRON", "voi:dat"),
  ]),
  "it",
);
