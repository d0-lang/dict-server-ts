import { assert, describe, it } from "@effect/vitest";
import { positionsOf, tokenize } from "./tokenize.ts";

describe("tokenize", () => {
  it("ends no clause at the period of an ordinal", () => {
    const periods = {
      ordinals: { after: ["am", "der"], before: ["mai"] },
      abbreviations: [],
    };
    const clauses = (text: string) =>
      tokenize(text, "de", periods).at(-1)!.clause + 1;
    assert.strictEqual(clauses("am 17. Oktober"), 1);
    assert.strictEqual(clauses("am 17.\u00a0Oktober"), 1);
    assert.strictEqual(clauses("am 3. und 4. Oktober"), 1);
    assert.strictEqual(clauses("Köln, 5. Mai"), 2);
    assert.strictEqual(clauses("Er wird 18. Gäste kamen"), 2);
    assert.strictEqual(clauses("bis 1866. Danach"), 2);
    assert.strictEqual(tokenize("am 17. Oktober", "de").at(-1)!.clause, 1);
  });

  it("ends no clause at the period of an abbreviation", () => {
    const abbreviations = ["art", "ca", "vgl", "z", "z. b"];
    const clauses = (text: string) =>
      tokenize(text, "de", {
        ordinals: { after: ["der"], before: [] },
        abbreviations,
      }).at(-1)!.clause + 1;
    assert.strictEqual(clauses("nach Art. 5 wird"), 1);
    assert.strictEqual(clauses("sind z. B. Kräuter"), 1);
    assert.strictEqual(clauses("sind z.\u00a0B. Kräuter"), 1);
    assert.strictEqual(clauses("sind z.B. Kräuter"), 1);
    // `b` alone is not one
    assert.strictEqual(clauses("die Atome A und B. Jetzt"), 2);
    // nor is the number after one an ordinal
    assert.strictEqual(clauses("vgl. Art. 5. Dann"), 2);
    assert.strictEqual(clauses("ca., und"), 2);
  });

  it("splits a word at a period between letters, as browsers do", () => {
    const tokens = tokenize("груши и т.д. лежали", "ru");
    assert.deepStrictEqual(
      tokens.map((token) => [token.key, token.dottedBefore]),
      [
        ["груши", false],
        ["и", false],
        ["т", false],
        ["д", true],
        // a period and a space, as after any abbreviation: the lookup decides
        ["лежали", true],
      ],
    );
  });

  it("splits clauses at Arabic punctuation", () => {
    const tokens = tokenize("نعم، من هنا؟ لا", "ar");
    assert.deepStrictEqual(
      tokens.map((token) => [token.clause, token.commaBefore]),
      [
        [0, false],
        [1, true],
        [1, false],
        [2, false],
      ],
    );
  });

  it("normalizes words and splits clauses at punctuation", () => {
    const tokens = tokenize("Er ruft an, weil es eilt.", "de");
    assert.deepStrictEqual(
      tokens.map((token) => [token.key, token.clause]),
      [
        ["er", 0],
        ["ruft", 0],
        ["an", 0],
        ["weil", 1],
        ["es", 1],
        ["eilt", 1],
      ],
    );
  });

  it("records where each word is in the text", () => {
    const text = "Er fand gestern statt.";
    assert.deepStrictEqual(
      tokenize(text, "de").map((t) => text.slice(t.start, t.end)),
      ["Er", "fand", "gestern", "statt"],
    );
  });

  it("finds the clicked copy, counting copies inside other words too", () => {
    const context = "Этот который кот, и кот.";
    const tokens = tokenize(context, "ru");
    // the 1st copy of `кот` is inside `который`, the 2nd and 3rd are words
    assert.deepStrictEqual(
      positionsOf(tokens, "кот", "ru", { context, at: 2 }),
      [2],
    );
    assert.deepStrictEqual(
      positionsOf(tokens, "кот", "ru", { context, at: 3 }),
      [4],
    );
    // a copy inside another word is no click on `кот`: every occurrence counts
    assert.deepStrictEqual(
      positionsOf(tokens, "кот", "ru", { context, at: 1 }),
      [2, 4],
    );
    assert.deepStrictEqual(positionsOf(tokens, "кот", "ru"), [2, 4]);
  });
});
