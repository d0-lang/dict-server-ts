import type { UdPos } from "@dict/core/schema";
import { dictionary, type Word } from "./dictionary.ts";

/** A grammar-file line that says what the word is (`мені`, `я:dat, я:loc`). */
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
