import { assert, describe, it } from "@effect/vitest";
import { romanizeHangul } from "./hangul.ts";

describe("romanizeHangul", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["학교", "hakgyo"],
    // Sounds that meet change, as they are said.
    ["합니다", "hamnida"],
    ["신라", "silla"],
    ["독립", "dongnip"],
    ["좋다", "jota"],
    ["같이", "gachi"],
    ["읽어요", "ilgeoyo"],
    ["심각하다", "simgakhada"],
    // Where the letters would run together.
    ["관계", "gwan'gye"],
    ["강아지", "gang'aji"],
    // Lines of the grammar file, with letters that close no syllable.
    ["-ㄹ 거예요", "-l geoyeyo"],
    ["-ㅂ니다", "-mnida"],
    ["-에", "-e"],
    ["KTX", "KTX"],
  ];
  for (const [hangul, latin] of cases) {
    it(`${hangul} is ${latin}`, () => {
      assert.strictEqual(romanizeHangul(hangul), latin);
    });
  }
});
