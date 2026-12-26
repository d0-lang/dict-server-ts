import { assert, describe, it } from "@effect/vitest";
import {
  dictionary,
  firstCard,
  useCard,
  withConstructions,
} from "../testing/dictionary.ts";
import { pronouns } from "../testing/ukrainian.ts";

const db = withConstructions(
  dictionary([
    ...pronouns,
    ["у", "ADP"],
    ["в", "ADP"],
    ["ві́рити", "VERB", ["вірю"]],
    ["що", "SCONJ"],
    ["це", "PRON"],
    ["за", "ADP"],
    ["з", "ADP"],
    ["смія́тися", "VERB", ["сміється"]],
    ["цей", "DET", ["цим"]],
    ["нови́й", "ADJ"],
    ["день", "NOUN"],
    ["годи́на", "NOUN", ["годину"]],
    ["кімна́та", "NOUN", ["кімнаті"]],
    [
      "гість",
      "NOUN",
      ["гості", "гостя", "гостем"],
      ["guest"],
      "noun",
      "Animacy=Anim|Gender=Masc",
      undefined,
      { гості: "nom pl, acc pl", гостя: "gen sg, acc sg", гостем: "ins sg" },
    ],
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

const show = (found: ReturnType<typeof firstCard>) =>
  found && `${found.lemma}: ${found.gloss?.split(",")[0]}`;

const card = (context: string) => show(firstCard(db, "uk_en", "за", context));

/** The card after the core meaning of за. */
const use = (context: string) => show(useCard(db, "uk_en", "за", context));

describe("Ukrainian constructions of за", () => {
  it("tells where one goes, sits down and what one holds", () => {
    assert.strictEqual(use("Він пішов за двері."), "за: behind");
    assert.strictEqual(use("Він сів за кермо."), "за: at");
    assert.strictEqual(use("Він тримався за кермо."), "за: by");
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

describe("Ukrainian constructions of з", () => {
  it("tells what one laughs at from who one laughs with", () => {
    const at = (context: string) => show(useCard(db, "uk_en", "з", context));
    assert.strictEqual(at("Він сміється з гостя."), "з: at");
    assert.isUndefined(at("Він сміється з гостем."));
  });
});

describe("Ukrainian constructions of у", () => {
  const gloss = (found: ReturnType<typeof firstCard>) =>
    found?.gloss?.split(",")[0];

  it("opens on whose it is, which is the core meaning before a person", () => {
    assert.strictEqual(
      gloss(firstCard(db, "uk_en", "у", "Це у мене.")),
      "by someone",
    );
  });

  it("reads no one's place in his room, nor on a visit", () => {
    for (const context of ["Це у його кімнаті.", "Він пішов у гості."]) {
      assert.isUndefined(firstCard(db, "uk_en", "у", context));
      assert.isUndefined(useCard(db, "uk_en", "у", context));
    }
  });

  it("shows only the closer of two: believe in, after the core meaning", () => {
    assert.isUndefined(firstCard(db, "uk_en", "в", "Вірю в мене."));
    assert.strictEqual(gloss(useCard(db, "uk_en", "в", "Вірю в мене.")), "in");
  });
});
