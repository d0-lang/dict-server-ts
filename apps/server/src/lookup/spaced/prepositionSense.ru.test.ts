import { assert, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import {
  dictionary,
  grammarLine,
  languageOf,
  type Word,
} from "../testing/dictionary.ts";

const inCase = (lemma: string, form: string, grammar: string): Word => [
  lemma,
  "NOUN",
  [form],
  undefined,
  "noun",
  undefined,
  undefined,
  { [form]: grammar, [lemma]: grammar },
];

const russian = dictionary([
  [
    "успе́ть",
    "VERB",
    ["успел"],
    ["to manage", "to succeed", { gloss: "to catch", takes: ["на+acc:поезд"] }],
  ],
  grammarLine("на", "ADP", "+acc"),
  inCase("по́езд", "поезд", "nom sg, acc sg"),
  inCase("мост", "мост", "nom sg, acc sg"),
]);

it("finds a noun a line names, whose lemma has a stress mark", () => {
  const second = (context: string) =>
    lookupWord(russian, languageOf("ru_en"), "успел", context).entries[0]!
      .senses[1]!.glosses[0];
  assert.strictEqual(
    second("Он успел на поезд."),
    "to catch (with на + something)",
  );
  assert.strictEqual(second("Он успел на мост."), "to succeed");
});
