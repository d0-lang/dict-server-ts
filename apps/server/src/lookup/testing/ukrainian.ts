import {
  dictionary,
  grammarLine as line,
  withConstructions,
  type Word,
} from "./dictionary.ts";

export const ukrainian = dictionary([
  line("мені", "PRON", "я:dat, я:loc"),
  line("у", "ADP", "+gen, +acc, +loc"),
  line("для", "ADP", "+gen"),
  line("при", "ADP", "+loc"),
  line("до", "ADP", "+gen"),
  ["новий", "ADJ", ["нового"]],
  [
    "брат",
    "NOUN",
    ["брата", "братові", "брату", "брате", "брати"],
    ["brother"],
    "noun",
    "Animacy=Anim|Gender=Masc",
    undefined,
    {
      брат: "nom sg",
      брата: "gen sg, acc sg",
      братові: "dat sg, loc sg",
      брату: "dat sg, loc sg",
      брате: "voc sg",
      брати: "nom pl",
    },
  ],
  [
    "стіл",
    "NOUN",
    ["столу", "столі"],
    ["table"],
    "noun",
    "Animacy=Inan|Gender=Masc",
    undefined,
    {
      стіл: "nom sg, acc sg",
      столу: "gen sg, dat sg, loc sg",
      столі: "loc sg",
    },
  ],
]);

/** The person pronouns in the cases the cards' slots take, as grammar.tsv has them. */
export const pronouns: ReadonlyArray<Word> = [
  line("мені", "PRON", "я:dat, я:loc"),
  line("тобі", "PRON", "ти:dat, ти:loc"),
  line("йому", "PRON", "він:dat, воно:dat"),
  line("їй", "PRON", "вона:dat"),
  line("нам", "PRON", "ми:dat"),
  line("вам", "PRON", "ви:dat"),
  line("їм", "PRON", "вони:dat"),
  line("мене", "PRON", "я:gen, я:acc"),
  line("тебе", "PRON", "ти:gen, ти:acc"),
  line("його", "PRON", "він:gen, він:acc, воно:gen, воно:acc"),
  line("нього", "PRON", "він:gen after-prep, він:acc after-prep"),
  line("її", "PRON", "вона:gen, вона:acc"),
  line("неї", "PRON", "вона:gen after-prep, вона:acc after-prep"),
  line("нас", "PRON", "ми:gen, ми:acc, ми:loc"),
  line("вас", "PRON", "ви:gen, ви:acc, ви:loc"),
  line("їх", "PRON", "вони:gen, вони:acc"),
  line("них", "PRON", "вони:gen after-prep, вони:acc after-prep"),
];

/** A sentence's words with the cards of `languages/uk/constructions.toml`. */
export const ukrainianCards = withConstructions(
  dictionary([
    ...pronouns,
    line("у", "ADP", "+gen, +acc, +loc"),
    line("в", "ADP", "+gen, +acc, +loc"),
  ]),
  "uk",
);
