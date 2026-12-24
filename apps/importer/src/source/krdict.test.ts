import { assert, describe, it } from "@effect/vitest";
import {
  krdictGloss,
  krdictSpellings,
  krdictSupplements,
  plainDefinition,
  readKrdictJson,
  readKrdictZip,
  romanizes,
  type KrdictEntry,
} from "./krdict.ts";
import { krdictJson, makeZip } from "./krdictFixture.ts";

const word = (
  written: string,
  fields: Partial<KrdictEntry> = {},
): KrdictEntry => ({
  id: "1",
  written,
  variants: [],
  unit: "단어",
  pos: "명사",
  counter: false,
  senses: [],
  ...fields,
});

describe("krdictSpellings", () => {
  it("expands what may be left out or replaced", () => {
    assert.deepStrictEqual(krdictSpellings("미역국(을) 먹다"), [
      "미역국을 먹다",
      "미역국 먹다",
    ]);
    assert.deepStrictEqual(krdictSpellings("덜미를 잡다[쥐다]"), [
      "덜미를 잡다",
      "덜미를 쥐다",
    ]);
    assert.deepStrictEqual(krdictSpellings("간이 덜렁[덜컹/철렁]하다"), [
      "간이 덜렁하다",
      "간이 덜컹하다",
      "간이 철렁하다",
    ]);
    assert.deepStrictEqual(krdictSpellings("가려운 곳을[데를] 긁어 주다"), [
      "가려운 곳을 긁어 주다",
      "가려운 데를 긁어 주다",
    ]);
    assert.deepStrictEqual(krdictSpellings("거리에/로 나앉다"), [
      "거리에 나앉다",
      "거리로 나앉다",
    ]);
  });

  it("drops hanja in parentheses and a final full stop", () => {
    assert.deepStrictEqual(krdictSpellings("일각이 삼추(三秋) 같다"), [
      "일각이 삼추 같다",
    ]);
    assert.deepStrictEqual(krdictSpellings("급물살을 타다."), [
      "급물살을 타다",
    ]);
    assert.deepStrictEqual(krdictSpellings("-는데"), ["-는데"]);
  });
});

describe("romanizes", () => {
  it("tells a romanized equivalent from an English one", () => {
    assert.isTrue(romanizes("jeonse", "전세"));
    assert.isTrue(romanizes("kimchi", "김치"));
    assert.isTrue(romanizes("garaetteok; rice cake stick", "가래떡"));
    assert.isFalse(romanizes("charter", "전세"));
    assert.isFalse(romanizes("bus", "버스"));
  });
});

describe("krdictGloss", () => {
  it("gives a word its English, with the definition when the English only spells it", () => {
    assert.strictEqual(
      krdictGloss(word("하숙하다"), "verb", {
        en: "board; lodge",
        definition: "To stay in another's house, paying for a room and meals.",
      }),
      "board; lodge",
    );
    assert.strictEqual(
      krdictGloss(word("전세"), "noun", {
        en: "jeonse",
        definition: "A room or house rented for a fixed period.",
      }),
      "jeonse (A room or house rented for a fixed period)",
    );
  });

  it("gives an ending its definition, not its romanization", () => {
    assert.strictEqual(
      krdictGloss(word("-는데", { pos: "어미" }), "suffix", {
        en: "-neunde",
        definition:
          "A connective ending used to talk in advance about a situation to follow.",
      }),
      "talks in advance about a situation to follow.",
    );
  });

  it("drops what a grammar word's definition only says about itself", () => {
    const cases = [
      [
        "An expression used to indicate that the preceding statement is a guess.",
        "indicates that the statement before it is a guess.",
      ],
      [
        "A bound noun that serves as a unit for counting the number of years.",
        "counter for years.",
      ],
      ["A particle used when asking.", "used when asking."],
      [
        "A room rented for a fixed period.",
        "A room rented for a fixed period.",
      ],
    ] as const;
    for (const [definition, plain] of cases) {
      assert.strictEqual(plainDefinition(definition), plain);
    }
  });

  it("gives an idiom its meaning, then its words' own sense", () => {
    assert.strictEqual(
      krdictGloss(word("미역국(을) 먹다", { unit: "관용구" }), "verb", {
        en: "eat miyeokguk, seaweed soup",
        definition: "To fail an exam.",
      }),
      'To fail an exam (literally "eat miyeokguk, seaweed soup")',
    );
  });
});

describe("krdictSupplements", () => {
  const entries = readKrdictJson(
    krdictJson([
      {
        id: "10",
        written: "이",
        pos: "명사",
        homonym: "1",
        senses: [{ en: "louse" }, { en: "louse" }],
      },
      {
        id: "11",
        written: "이",
        pos: "명사",
        homonym: "3",
        senses: [{ en: "tooth" }],
      },
      {
        id: "12",
        written: "까지",
        pos: "조사",
        senses: [
          {
            en: "kkaji",
            definition: "A postpositional particle marking an end.",
          },
        ],
      },
      {
        id: "13",
        written: "강-",
        pos: "접사",
        senses: [{ en: "gang-", definition: "A prefix." }],
      },
      { id: "14", written: "가까우-", pos: "품사 없음", senses: [] },
      {
        id: "15",
        written: "개",
        pos: "의존 명사",
        category: "개념 > 세는 말",
        senses: [
          { en: "gae", definition: "A bound noun for counting objects." },
        ],
      },
      {
        id: "16",
        written: "에 대한",
        unit: "문법‧표현",
        pos: "품사 없음",
        senses: [
          {
            en: "e daehan",
            definition: "An expression &quot;about&quot; something.",
          },
        ],
      },
      {
        id: "17",
        written: "체스",
        variant: "셰스",
        pos: "명사",
        senses: [{ en: "chess" }],
      },
      {
        id: "18",
        written: "그러면서",
        pos: "품사 없음",
        senses: [
          {
            en: "geureomyeonseo",
            definition:
              "An abbreviated word for '그리하면서' (a conjugated form of '그리하다' (do so)).",
          },
        ],
      },
      {
        id: "19",
        written: "고졸",
        pos: "품사 없음",
        senses: [
          {
            en: "gojol",
            definition: 'An abbreviated word for "high school graduation."',
          },
        ],
      },
      {
        id: "20",
        written: "가정 교사",
        unit: "구",
        pos: "품사 없음",
        senses: [{ en: "tutor" }],
      },
      {
        id: "21",
        written: "강팀",
        pos: "명사",
        senses: [
          {
            en: "(no equivalent expression)",
            definition: "A strong team.",
          },
        ],
      },
    ]),
  ).entries;
  const items = krdictSupplements(entries);
  const shown = items.flatMap((item) =>
    item.entries.map((entry) => ({
      lemma: entry.lemma,
      sourcePos: entry.sourcePos,
      etymology: entry.etymology,
      glosses: entry.senses.map((sense) => sense.glosses[0]),
      forms: entry.forms,
      page: entry.page,
    })),
  );

  it("keeps homonyms apart, one sense for a repeated English", () => {
    assert.deepStrictEqual(
      shown
        .filter((entry) => entry.lemma === "이")
        .map((e) => [e.etymology, e.glosses]),
      [
        [0, ["louse"]],
        [1, ["tooth"]],
      ],
    );
  });

  it("writes a particle with Wiktionary's hyphen, and finds it only so", () => {
    const item = items.find((i) => i.entries[0]!.lemma === "-까지")!;
    assert.deepStrictEqual(item.spellings, ["-까지"]);
    assert.strictEqual(item.entries[0]!.sourcePos, "particle");
  });

  it("finds a grammar expression that starts with a particle with a hyphen too", () => {
    const entry = shown.find((e) => e.lemma === "에 대한")!;
    assert.deepStrictEqual(entry.forms, ["-에 대한"]);
    assert.deepStrictEqual(entry.glosses, ['An expression "about" something.']);
  });

  it("leaves out prefixes and stems, and files counters as counters", () => {
    const lemmas = shown.map((e) => e.lemma);
    assert.notInclude(lemmas, "강-");
    assert.notInclude(lemmas, "가까우-");
    assert.strictEqual(
      shown.find((e) => e.lemma === "개")!.sourcePos,
      "counter",
    );
  });

  it("files a word without a part of speech as a contraction, or a noun it shortens", () => {
    const contraction = shown.find((e) => e.lemma === "그러면서")!;
    assert.strictEqual(contraction.sourcePos, "contraction");
    assert.deepStrictEqual(contraction.glosses, [
      "An abbreviated word for '그리하면서' (a conjugated form of '그리하다' (do so)).",
    ]);
    const noun = shown.find((e) => e.lemma === "고졸")!;
    assert.strictEqual(noun.sourcePos, "noun");
    assert.deepStrictEqual(noun.glosses, [
      'An abbreviated word for "high school graduation."',
    ]);
  });

  it("finds a noun written in two also written as one", () => {
    const item = items.find((i) => i.entries[0]!.lemma === "가정 교사")!;
    assert.deepStrictEqual(item.spellings, ["가정 교사", "가정교사"]);
  });

  it("gives a sense with no English equivalent its definition", () => {
    assert.deepStrictEqual(shown.find((e) => e.lemma === "강팀")!.glosses, [
      "A strong team.",
    ]);
  });

  it("keeps every entry apart, with its part of speech", () => {
    assert.isTrue(items.every((i) => i.apart === true));
    assert.strictEqual(
      items.find((i) => i.entries[0]!.lemma === "체스")!.pos,
      "NOUN",
    );
  });

  it("finds a word by its other spellings, and credits its page", () => {
    const chess = shown.find((e) => e.lemma === "체스")!;
    assert.deepStrictEqual(chess.forms, ["셰스"]);
    assert.strictEqual(
      chess.page,
      "https://krdict.korean.go.kr/eng/dicSearch/SearchView?ParaWordNo=17&nation=eng&nationCode=6",
    );
  });
});

describe("readKrdictZip", () => {
  it("reads the numbered files in order, and the date", () => {
    const zip = makeZip([
      {
        name: "10_1_20261119.json",
        text: JSON.stringify(
          krdictJson([{ id: "2", written: "나중", senses: [{ en: "later" }] }]),
        ),
      },
      {
        name: "9_1_20261119.json",
        text: JSON.stringify(
          krdictJson([{ id: "1", written: "먼저", senses: [{ en: "first" }] }]),
        ),
      },
    ]);
    const read = readKrdictZip(zip);
    assert.deepStrictEqual(
      read.entries.map((entry) => entry.written),
      ["먼저", "나중"],
    );
    assert.strictEqual(read.created, "2026-11-19");
  });
});
