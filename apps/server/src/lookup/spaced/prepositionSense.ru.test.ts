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
  [
    "показа́ть",
    "VERB",
    ["показал"],
    ["to show", "to reveal", { gloss: "to point", takes: ["на+acc"] }],
  ],
  ["сле́дующий", "ADJ", ["следующий"]],
  ["он", "PRON"],
  ["у́тро", "NOUN", ["утро"]],
  ["сле́дующее", "NOUN", ["следующее"]],
  ["сле́дующий", "ADJ", ["следующее"]],
  grammarLine("э́то", "DET", "nom, acc"),
  inCase("день", "день", "nom sg, acc sg"),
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

it("isn't one that says when, before the verb", () => {
  const second = (context: string) =>
    lookupWord(russian, languageOf("ru_en"), "показал", context).entries[0]!
      .senses[1]!.glosses[0];
  assert.strictEqual(second("На мост он показал."), "to point (with на)");
  assert.strictEqual(second("На следующий день он показал мост."), "to reveal");
  assert.strictEqual(second("На следующее утро он показал мост."), "to reveal");
});

it("may be with это alone, which the grammar file gives its cases", () => {
  assert.strictEqual(
    lookupWord(russian, languageOf("ru_en"), "показал", "Он показал на это.")
      .entries[0]!.senses[1]!.glosses[0],
    "to point (with на)",
  );
});
