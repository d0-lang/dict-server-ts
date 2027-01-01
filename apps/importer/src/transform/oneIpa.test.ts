import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import { pickPronunciations } from "./readings.ts";

type Sound = Parameters<typeof pickPronunciations>[2][number];

const ipaOf = (lang: string, word: string, sounds: ReadonlyArray<Sound>) =>
  pickPronunciations(importRules(readLanguage(lang)), word, sounds)
    .filter(({ kind }) => kind === "ipa")
    .map(({ value }) => value);

describe("the one IPA of an entry", () => {
  it("is the first", () => {
    assert.deepStrictEqual(
      ipaOf("de", "lösen", [{ ipa: "[ˈløːzn̩]" }, { ipa: "/ˈløːsɛn/" }]),
      ["[ˈløːzn̩]"],
    );
    assert.deepStrictEqual(
      ipaOf("ko", "해", [
        { ipa: "[hɛ]", tags: ["SK-Standard", "Seoul"] },
        { ipa: "[he̞]", tags: ["SK-Standard", "Seoul"] },
      ]),
      ["[hɛ]"],
    );
  });

  it("is the taught accent's where every one names a region", () => {
    const november = [
      { ipa: "/noˈfɛmbɐ/", tags: ["Austria"] },
      { ipa: "/noˈvɛmbɐ/", tags: ["Germany"] },
    ];
    assert.deepStrictEqual(ipaOf("de", "November", november), ["/noˈvɛmbɐ/"]);
    assert.deepStrictEqual(
      ipaOf("de", "November", [...november, { ipa: "/noˈvɛmbər/" }]),
      ["/noˈvɛmbər/"],
    );
    // France's is the informal one: the first stays.
    assert.deepStrictEqual(
      ipaOf("fr", "ils", [
        { ipa: "/il/", note: "standard and higher registers" },
        { ipa: "/i/", tags: ["France"], note: "familiar registers, France" },
      ]),
      ["/il/"],
    );
  });

  it("is standard Mandarin, or none", () => {
    const mandarin = ["Mandarin", "Standard-Chinese"];
    const cantonese = {
      ipa: "/mɪŋ²¹ t͡siː²²/",
      tags: ["Cantonese", "Guangzhou"],
    };
    assert.deepStrictEqual(
      ipaOf("zh", "名字", [
        cantonese,
        { ipa: "/miŋ³⁵ d͡z̥ɹ̩³/", tags: [...mandarin, "variant"] },
        { ipa: "/miŋ³⁵ t͡sɹ̩⁵¹/", tags: [...mandarin, "variant"] },
      ]),
      ["/miŋ³⁵ d͡z̥ɹ̩³/"],
    );
    assert.deepStrictEqual(ipaOf("zh", "嘅", [cantonese]), []);
    // No tags at all are none of the standard's.
    assert.deepStrictEqual(
      ipaOf("zh", "名字", [
        { ipa: "/miŋ³⁵ d͡z̥ɹ̩³/", tags: [...mandarin, "variant"] },
        { ipa: "/x/", tags: [] },
      ]),
      ["/miŋ³⁵ d͡z̥ɹ̩³/"],
    );
  });
});
