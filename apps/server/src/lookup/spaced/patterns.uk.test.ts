import { assert, describe, it } from "@effect/vitest";
import {
  dictionary,
  firstCard,
  withConstructions,
} from "../testing/dictionary.ts";
import { pronouns } from "../testing/ukrainian.ts";

const db = withConstructions(
  dictionary([
    ...pronouns,
    ["що", "SCONJ"],
    ["це", "PRON"],
    ["за", "ADP"],
    ["цей", "DET", ["цим"]],
    ["нови́й", "ADJ"],
    ["день", "NOUN"],
    ["годи́на", "NOUN", ["годину"]],
    ["до", "ADP"],
    ["кермо́", "NOUN"],
    ["пішо́в", "VERB"],
    ["сі́сти", "VERB", ["сів"]],
    ["трима́тися", "VERB", ["тримався"]],
    [
      "двері",
      "NOUN",
      ["дверима"],
      ["door"],
      "noun",
      undefined,
      undefined,
      { двері: "nom pl, acc pl", дверима: "ins pl" },
    ],
  ]),
  "uk",
);

const card = (context: string) => {
  const found = firstCard(db, "uk_en", "за", context);
  return found && `${found.lemma}: ${found.gloss?.split(",")[0]}`;
};

describe("Ukrainian constructions of за", () => {
  it("tells where one goes, sits down and what one holds", () => {
    assert.strictEqual(card("Він пішов за двері."), "за: behind");
    assert.strictEqual(card("Він сів за кермо."), "за: at");
    assert.strictEqual(card("Він тримався за кермо."), "за: by");
  });

  it("asks what kind of, but not of what is behind something", () => {
    assert.strictEqual(card("Що це за день?"), "що … за: what");
    assert.strictEqual(card("Що за новий день!"), "що … за: what");
    assert.isUndefined(card("Що це за дверима?"));
    assert.isUndefined(card("Знаю, що за цим день."));
    assert.isUndefined(card("Він будь-що за новий."));
  });

  it("says how long before something", () => {
    assert.strictEqual(card("За годину до дверей."), "за … до: before");
  });
});
