import type { UdPos } from "@dict/core/schema";
import {
  dictionary,
  grammarLine as line,
  withConstructions,
  type Word,
} from "./dictionary.ts";

/** A person and a thing, with what their forms are. */
const nouns: ReadonlyArray<Word> = [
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
];

export const ukrainian = dictionary([
  line("мені", "PRON", "я:dat, я:loc"),
  line("у", "ADP", "+gen, +acc, +loc"),
  line("для", "ADP", "+gen"),
  line("при", "ADP", "+loc"),
  line("до", "ADP", "+gen"),
  ["новий", "ADJ", ["нового"]],
  ...nouns,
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
    ...nouns,
  ]),
  "uk",
);

/** A grammar-file line with its gloss. */
const says = (lemma: string, pos: UdPos, gloss: string): Word => [
  lemma,
  pos,
  [],
  [gloss],
  "grammar",
];

/**
 * Words spelled alike, with the stress marks headwords have, for the rules of
 * `context.nextWord` and for `usualWords`.
 */
export const ukrainianReadings = dictionary([
  says("що", "SCONJ", "that"),
  says("що", "PRON", "what"),
  says("щоб", "SCONJ", "in order to"),
  says("щоб", "CCONJ", "that, for"),
  says("його́", "PRON", "him"),
  says("його́", "DET", "his"),
  says("сюди́", "ADV", "here"),
  says("тут", "ADV", "here"),
  says("це", "PRON", "this"),
  ["брат", "NOUN", [], ["brother"]],
  ["хво́рий", "ADJ", [], ["ill"]],
  says("мо́же", "AUX", "can, may"),
  says("мо́же", "PART", "maybe, perhaps"),
  ["ма́ти", "NOUN", [], ["mother"]],
  ["ма́ти", "VERB", [], ["to have"]],
  [
    "роби́ти",
    "VERB",
    ["робила"],
    ["to do"],
    "verb",
    undefined,
    undefined,
    { робити: "=inf" },
  ],
  ["хоті́ти", "VERB", ["хочеш", "хочу"], ["to want"]],
  says("чи", "CCONJ", "or"),
  says("чи", "PART", "opens a question"),
  says("чи", "SCONJ", "whether"),
  says("їх", "PRON", "them"),
  says("їх", "DET", "their"),
  ["тро́є", "NUM", [], ["three"]],
  ["ра́дий", "ADJ", ["рада"], ["glad"]],
  ["ра́да", "NOUN", [], ["council"]],
  ["жи́ла", "NOUN", [], ["vein"]],
  ["жи́ти", "VERB", ["жила"], ["to live"]],
  ["ро́бот", "NOUN", ["роботу"], ["robot"]],
  ["робо́та", "NOUN", ["роботу"], ["work"]],
  ["сі́м'я", "NOUN", [], ["seed"]],
  ["сім'я", "NOUN", [], ["family"]],
]);

/** Words for what is split or respelled when nothing has it as written. */
export const ukrainianVerbs = dictionary([
  [
    "чита́ти",
    "VERB",
    ["читаю", "читав"],
    ["to read"],
    "verb",
    "Aspect=Imp",
    undefined,
    { читати: "=inf", читаю: "=1st person", читав: "=past" },
  ],
  [
    "ходи́ти",
    "VERB",
    ["ходжу"],
    ["to go"],
    "verb",
    "Aspect=Imp",
    undefined,
    { ходити: "=inf", ходжу: "=1st person" },
  ],
  ["па́дати", "VERB", ["падав"], ["to fall"]],
  ["поба́чити", "VERB", ["побачив"], ["to see"]],
  ["ба́чити", "VERB", ["бачив"], ["to see (often)"]],
  ["спів", "NOUN", ["співи"], ["singing"]],
  ["по-", "X", [], ["for a while"], "prefix"],
  ["вве́чері", "ADV", [], ["in the evening"]],
  ["прогуля́тися", "VERB", ["прогулялася"], ["to go for a walk"]],
  ["відповісти́", "VERB", [], ["to answer"]],
  ["від", "ADP", [], ["from"]],
]);
