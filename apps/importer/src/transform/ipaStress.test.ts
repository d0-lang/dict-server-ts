import { assert, describe, it } from "@effect/vitest";
import { stressedAs } from "./ipaStress.ts";

describe("the IPA stressed as the word is written", () => {
  it("is taken before one stressed elsewhere", () => {
    const listed = ["[ˈsaməvə]", "[səmɐˈvo]"];
    assert.deepStrictEqual(stressedAs("самого́", listed), ["[səmɐˈvo]"]);
    assert.deepStrictEqual(stressedAs("са́мого", listed), ["[ˈsaməvə]"]);
  });

  it("is any for a word written without its stress, or when none fits", () => {
    const listed = ["[ˈsaməvə]", "[səmɐˈvo]"];
    assert.deepStrictEqual(stressedAs("самого", listed), listed);
    assert.deepStrictEqual(stressedAs("само́го", listed), listed);
  });

  it("counts syllables, and hears the stress of ё", () => {
    assert.deepStrictEqual(stressedAs("далеко́", ["[dɐˈɫɛkɔ]", "[dɐɫeˈkɔ]"]), [
      "[dɐɫeˈkɔ]",
    ]);
    assert.deepStrictEqual(stressedAs("трёхле́тний", ["[a]", "[b]"]), [
      "[a]",
      "[b]",
    ]);
    assert.deepStrictEqual(
      stressedAs("зелёный", ["[ˈzʲelʲɵnɨj]", "[zʲɪˈlʲɵnɨj]"]),
      ["[zʲɪˈlʲɵnɨj]"],
    );
    assert.deepStrictEqual(stressedAs("да́вній", ["[dɐu̯ˈnʲij]", "[ˈdau̯nʲij]"]), [
      "[ˈdau̯nʲij]",
    ]);
  });
});
