import { assert, describe, it } from "@effect/vitest";
import { makeCamelReader, vowelKey } from "./camelMorph.ts";

const none = "prc3:0 prc2:0 prc1:0 prc0:0 enc0:0";

/** A small database: يكتب, يكتبون, كتاب, كتابه, and a name no text has. */
const DATABASE = [
  "###PREFIXES###",
  `\tP0\tdiac: gloss: ${none}`,
  `ي\tP1\tdiac:يَ gloss:he ${none}`,
  `وي\tP2\tdiac:وَيَ gloss:and+he ${none.replace("prc2:0", "prc2:wa_conj")}`,
  "###SUFFIXES###",
  `\tS0\tdiac: gloss: ${none}`,
  `ون\tS1\tdiac:ُونَ gloss: ${none}`,
  `ه\tS2\tdiac:هُ gloss:his ${none.replace("enc0:0", "enc0:3ms_poss")}`,
  "###STEMS###",
  `كتب\tV\tdiac:كْتُب lex:كَتَب-ُ gloss:write;be_written pos:verb ${none} pos_lex_logprob:-2.5`,
  `كتاب\tN\tdiac:كِتَاب lex:كِتَاب gloss:book pos:noun ${none} pos_lex_logprob:-3`,
  `زيد\tN\tdiac:زَيْد lex:زَيْد gloss:Zayd pos:noun_prop ${none} pos_lex_logprob:-99`,
  "###TABLE AB###",
  "P0 N",
  "P1 V",
  "P2 V",
  "###TABLE BC###",
  "V S0",
  "V S1",
  "N S0",
  "N S2",
  "###TABLE AC###",
  "P0 S0",
  "P0 S2",
  "P1 S0",
  "P1 S1",
  "P2 S0",
];

describe("makeCamelReader", () => {
  const reader = makeCamelReader();
  DATABASE.forEach(reader.line);
  const words = reader.words();

  it("gives each word its forms, without those another word is written onto", () => {
    assert.deepStrictEqual(
      words.map(({ lemma, pos, forms }) => ({ lemma, pos, forms })),
      [
        { lemma: "كَتَبَ", pos: "VERB", forms: ["كتب", "يكتب", "يكتبون"] },
        { lemma: "كِتَاب", pos: "NOUN", forms: ["كتاب"] },
      ],
    );
  });

  it("reads its meanings and how common it is, and leaves out a name no text has", () => {
    assert.deepStrictEqual(words[0]?.equivalents, ["write", "be written"]);
    assert.strictEqual(words[0]?.logShare, -2.5);
    assert.strictEqual(
      words.some(({ lemma }) => lemma === "زَيْد"),
      false,
    );
  });
});

describe("vowelKey", () => {
  it("is the same for one word written with more vowels or fewer, not for two words", () => {
    assert.strictEqual(vowelKey("كِتَاب"), vowelKey("كِتاب"));
    assert.strictEqual(vowelKey("لٰكِنْ"), vowelKey("لَٰكِن"));
    assert.strictEqual(vowelKey("مُسْتَشْفًى"), vowelKey("مُسْتَشْفَى"));
    assert.notStrictEqual(vowelKey("مُدَرِّسَة"), vowelKey("مَدْرَسَة"));
    assert.notStrictEqual(vowelKey("عِلْم"), vowelKey("عَلَم"));
  });
});
