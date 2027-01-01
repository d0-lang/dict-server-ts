import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { cell, imported } from "../testing/imported.ts";

const noun = (
  word: string,
  canonical: string,
  gloss: string,
  forms: ReadonlyArray<object>,
  etymology_number?: number,
) => ({
  word,
  pos: "noun",
  tags: ["inanimate"],
  ...(etymology_number === undefined ? {} : { etymology_number }),
  senses: [{ glosses: [gloss] }],
  forms: [{ form: canonical, tags: ["canonical"] }, ...forms],
});

const LINES = [
  noun("рука", "рука́", "hand", [
    cell("рука́", "nominative", "singular"),
    cell("руки́", "genitive", "singular"),
    cell("руке́", "dative", "singular"),
    cell("ру́ки", "nominative", "plural"),
    cell("ру́ки", "accusative", "inanimate", "plural"),
  ]),
  noun("сад", "сад", "garden", [
    cell("са́ду", "dative", "singular"),
    cell("в саду́", "locative", "singular"),
  ]),
  noun("замок", "за́мок", "castle", [
    cell("за́мок", "nominative", "singular"),
    cell("за́мки", "nominative", "plural"),
  ]),
  noun(
    "замок",
    "замо́к",
    "lock",
    [
      cell("замо́к", "nominative", "singular"),
      cell("замки́", "nominative", "plural"),
    ],
    2,
  ),
  noun("ёлка", "ёлка", "fir tree", [cell("ёлки", "genitive", "singular")]),
  noun("час", "час", "hour", [cell("ча́са", "genitive", "singular")]),
  noun("Иваново", "Иваново", "a city", []),
  noun("труба", "труба́", "pipe", [
    cell("трубы́", "genitive", "singular"),
    cell("тру́бы", "nominative", "plural"),
  ]),
  noun("дерево", "де́рево", "tree", [
    cell("де́рева", "genitive", "singular"),
    cell("дерева́", "accusative", "plural"),
  ]),
  noun("север", "се́вер", "north", [cell("се́вера", "genitive", "singular")]),
  {
    ...noun("Север", "Севе́р", "a male given name", [
      cell("Севе́ра", "genitive", "singular"),
    ]),
    pos: "name",
  },
  noun("орёл", "орёл", "eagle", [cell("орла́", "genitive", "singular")]),
  {
    ...noun("Орла", "О́рла", "a river", []),
    pos: "name",
  },
  noun("кнут", "кнут", "whip", [cell("кнута́", "genitive", "singular")]),
  {
    ...noun("творог", "тво́рог", "curd cheese", []),
    forms: [
      { form: "тво́рог", tags: ["canonical", "masculine"] },
      { form: "творо́г", tags: ["canonical"] },
    ],
  },
  {
    word: "пожарный",
    pos: "adj",
    senses: [{ glosses: ["of a fire"] }],
    forms: [cell("пожа́рные", "nominative", "plural")],
  },
  {
    word: "какой",
    pos: "adj",
    senses: [{ glosses: ["what kind of"] }],
    forms: [{ form: "како́й", tags: ["canonical"] }],
  },
  {
    word: "какой-то",
    pos: "adj",
    senses: [{ glosses: ["some"] }],
    forms: [{ form: "ка́кой-то", tags: ["canonical"] }],
  },
  {
    word: "хороший",
    pos: "adj",
    senses: [{ glosses: ["good"] }],
    forms: [
      { form: "хоро́ший", tags: ["canonical"] },
      cell("лу́чший", "superlative"),
      cell("лучше", "comparative"),
    ],
  },
  {
    word: "лучший",
    pos: "adj",
    senses: [{ glosses: ["finest, choice"] }],
    forms: [{ form: "лу́чший", tags: ["canonical"] }],
  },
  {
    word: "лучший",
    pos: "adj",
    etymology_number: 2,
    senses: [{ glosses: ["superlative degree of хороший"] }],
    forms: [
      { form: "лу́чший", tags: ["canonical"] },
      cell("лу́чшему", "dative", "masculine", "singular"),
    ],
  },
  noun("нога", "нога́", "leg", [
    cell("ноги́", "genitive", "singular"),
    cell("ноги", "nominative", "plural"),
  ]),
  noun("жена", "жена́", "wife", [
    cell("жены", "genitive", "singular"),
    cell("жёны", "nominative", "plural"),
  ]),
  noun("сестра", "сестра́", "sister", [
    cell("сестры́", "genitive", "singular"),
    cell("сёстры", "nominative", "plural"),
  ]),
  {
    ...noun("берёста", "берёста", "birch bark", []),
    forms: [
      { form: "берёста", tags: ["canonical"] },
      { form: "береста́", tags: ["alternative"] },
    ],
  },
  {
    word: "кто-нибудь",
    pos: "pron",
    senses: [{ glosses: ["anybody"] }],
    forms: [{ form: "кто́-нибудь", tags: ["canonical"] }],
  },
  {
    word: "высокий",
    pos: "adj",
    senses: [{ glosses: ["high"] }],
    forms: [cell("высо́кие", "nominative", "plural")],
  },
  { word: "очень", pos: "adv", senses: [{ glosses: ["very"] }] },
  { word: "без", pos: "prep", senses: [{ glosses: ["without"] }] },
  { word: "в", pos: "prep", senses: [{ glosses: ["in"] }] },
  {
    word: "мой",
    pos: "adj",
    senses: [{ glosses: ["my"] }],
    forms: [cell("моему́", "dative", "masculine", "singular")],
  },
  {
    word: "по-моему",
    pos: "adv",
    senses: [{ glosses: ["in my opinion"] }],
    forms: [{ form: "по-мо́ему", tags: ["canonical"] }],
  },
];

/** `marked` of `word`, alone or in `context`. */
const marks = (cases: ReadonlyArray<readonly [string, string?]>) =>
  Effect.gen(function* () {
    const db = yield* imported("ru", LINES);
    return cases.map(
      ([word, context]) =>
        lookupWord(db, languageOf("ru_en"), word, context).marked,
    );
  });

describe("how a Russian word is said", () => {
  it.effect("is marked where one way is possible", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["руке"],
          ["Руке"],
          ["руки"],
          ["руки", "без руки"],
          ["замок"],
          ["замки", "замки"],
        ]),
        ["руке́", "Руке́", undefined, "руки́", undefined, undefined],
      );
    }),
  );

  it.effect("knows a locative the table writes with its preposition", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* marks([["саду"], ["саду", "в саду"]]), [
        undefined,
        "саду́",
      ]);
    }),
  );

  it.effect("writes the dots of ё, and nothing on a word written in full", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([["елки"], ["Елки"], ["ёлки"], ["сад"], ["руке́"]]),
        ["ёлки", "Ёлки", undefined, undefined, undefined],
      );
    }),
  );

  it.effect("takes a part of a hyphen-joined word from the whole word", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["моему"],
          ["моему", "к моему саду"],
          ["моему", "По-моему, да."],
          ["по-моему"],
        ]),
        ["моему́", "моему́", "мо́ему", "по-мо́ему"],
      );
    }),
  );

  it.effect(
    "is left out where the dictionary doesn't say, or texts differ",
    () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* marks([["Иваново"], ["часа"]]), [
          undefined,
          undefined,
        ]);
      }),
  );

  it.effect("is left out where its page writes it in two ways", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* marks([["творог"]]), [undefined]);
    }),
  );

  it.effect("is left out where one case of the form has no stress", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["ноги"],
          ["ноги", "без ноги"],
          ["жены"],
          ["жены", "без жены"],
          ["сестры"],
          ["сестры", "без сестры"],
          ["береста"],
        ]),
        [
          undefined,
          "ноги́",
          undefined,
          undefined,
          undefined,
          "сестры́",
          undefined,
        ],
      );
    }),
  );

  it.effect("needs none on a part of one vowel", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([["кто", "кто-нибудь"], ["кто-нибудь"]]),
        [undefined, "кто́-нибудь"],
      );
    }),
  );

  it.effect("keeps the stress of forms another entry takes over", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* marks([["лучшему"]]), ["лу́чшему"]);
    }),
  );

  it.effect("has every copy of the word in the sentence say how", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["какой", "какой-то сад"],
          ["какой", "какой-то сад, какой сад?"],
          ["моему", "По-моему, к моему саду."],
        ]),
        ["ка́кой", undefined, undefined],
      );
    }),
  );

  it.effect("takes a capital inside a sentence for a name, if it is one", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["севера", "без севера"],
          ["Севера", "без Севера"],
          ["Кнута", "без Кнута"],
          ["Орла", "без Орла"],
        ]),
        ["се́вера", undefined, undefined, "О́рла"],
      );
    }),
  );

  it.effect("takes the case a preposition and a number leave open", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["дерева", "без дерева"],
          ["дерева", "из-за дерева"],
          ["трубы", "пожарные трубы"],
          ["трубы", "две пожарные трубы"],
          ["трубы", "22 пожарные трубы"],
          ["трубы", "12 пожарные трубы"],
          ["трубы", "очень высокие трубы"],
          ["трубы", "две очень высокие трубы"],
          ["трубы", "две очень высокие пожарные трубы"],
          ["трубы", "две очень высокие высокие пожарные трубы"],
          ["трубы", "две высокие, пожарные трубы"],
          ["трубы", "за две трубы"],
          ["трубы", "две неведомо построенные пожарные трубы"],
          ["трубы", "две с половиной пожарные трубы"],
          ["трубы", "Их две. Пожарные трубы"],
          ["трубы", "за две пожарные трубы"],
        ]),
        [
          "де́рева",
          "де́рева",
          "тру́бы",
          undefined,
          undefined,
          "тру́бы",
          "тру́бы",
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          "тру́бы",
          undefined,
        ],
      );
    }),
  );
});
