import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  ["うちに", "SCONJ", [], ["while"], "grammar"],
  ["にとって", "ADP", [], ["for, to"], "grammar"],
  ["内", "NOUN", ["うち"], ["inside"]],
  ["家", "NOUN", ["うち"], ["home"]],
  ["に", "PART", [], ["to, at"]],
  ["若い", "ADJ", [], ["young"]],
  ["今日", "NOUN", [], ["today"]],
  ["の", "PART", [], ["of"]],
  ["帰る", "VERB", [], ["to go home"]],
  ["私", "PRON", [], ["I"]],
  ["取る", "VERB", ["とって"], ["to take"]],
  ["大切", "ADJ", [], ["important"]],
]);

/** The first entry's lemma and gloss, for the piece `word` in `context`. */
const first = (word: string, context: string) => {
  const entry = lookupWord(db, languageOf("ja_en"), word, context, 1)
    .entries[0]!;
  return `${entry.lemma}: ${entry.senses[0]!.glosses[0]}`;
};

describe("grammar-file phrases only after what their rules ask for", () => {
  it("shows うちに 'while' after an adjective or の", () => {
    assert.strictEqual(first("うち", "若いうちに。"), "うちに: while");
    assert.strictEqual(first("うち", "今日のうちに。"), "うちに: while");
    assert.strictEqual(first("うちに", "若いうちに。"), "うちに: while");
  });

  it("shows うち 'home' and に at the start of a clause (うちに帰る)", () => {
    assert.notStrictEqual(first("うち", "うちに帰る。"), "うちに: while");
    assert.notStrictEqual(first("うちに", "うちに帰る。"), "うちに: while");
  });

  it("finds a phrase with no rule after anything (にとって)", () => {
    assert.strictEqual(first("に", "私にとって大切だ。"), "にとって: for, to");
    assert.strictEqual(
      first("とって", "私にとって大切だ。"),
      "にとって: for, to",
    );
  });
});
