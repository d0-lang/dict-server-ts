import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import { pickPronunciations } from "./readings.ts";

type Sound = Parameters<typeof pickPronunciations>[2][number];

const ipaOf = (
  lang: string,
  word: string,
  sounds: ReadonlyArray<Sound>,
  reading?: string,
) =>
  pickPronunciations(importRules(readLanguage(lang)), word, sounds, reading)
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

  it("is that of the reading shown", () => {
    const outside = [{ ipa: "[to̞]" }, { ipa: "[so̞to̞]" }, { other: "そと" }];
    assert.deepStrictEqual(ipaOf("ja", "外", outside, "そと"), ["[so̞to̞]"]);
    assert.deepStrictEqual(ipaOf("ja", "外", outside, "ほか"), ["[to̞]"]);
    const rare = [{ ipa: "[kʲi]" }, { ipa: "[ke̞]" }, { other: "き" }];
    assert.deepStrictEqual(ipaOf("ja", "希", rare, "き"), ["[kʲi]"]);
    const power = [
      { ipa: "[d͡ʑĩn̺ɾʲikʲi]" },
      { ipa: "[d͡ʑĩn̺ɾʲo̞kɯ̟]" },
      { other: "じんりき" },
      { other: "じんりょく" },
    ];
    assert.deepStrictEqual(ipaOf("ja", "人力", power, "じんりき"), [
      "[d͡ʑĩn̺ɾʲikʲi]",
    ]);
    assert.deepStrictEqual(ipaOf("ja", "人力", power, "じんりょく"), [
      "[d͡ʑĩn̺ɾʲo̞kɯ̟]",
    ]);
    // Written いう, said ゆう.
    const say = [
      { ipa: "[jɯ̟ː]" },
      { other: "ゆう" },
      { ipa: "[iɯ̟]" },
      { other: "いう" },
    ];
    assert.deepStrictEqual(ipaOf("ja", "言う", say, "いう"), ["[jɯ̟ː]"]);
    // Written こう, which the page writes こー.
    const year = [
      { ipa: "[ka̠ɕːi]" },
      { ipa: "[ko̞ːɕi]" },
      { other: "かっし" },
      { other: "こーし" },
    ];
    assert.deepStrictEqual(ipaOf("ja", "甲子", year, "こうし"), ["[ko̞ːɕi]"]);
    const justice = [
      { ipa: "[se̞ːɡʲi]" },
      { ipa: "[se̞iɡʲi]" },
      { other: "せーぎ" },
      { other: "せいぎ" },
    ];
    assert.deepStrictEqual(ipaOf("ja", "正義", justice, "せいぎ"), [
      "[se̞iɡʲi]",
    ]);
  });

  it("is that of the pinyin shown, which comes before it", () => {
    const pinyin = (zh_pron: string) => ({
      zh_pron,
      tags: ["Mandarin", "Standard-Chinese", "Pinyin"],
    });
    const mandarin = (ipa: string) => ({
      ipa,
      tags: ["Mandarin", "Standard-Chinese", "Sinological-IPA"],
    });
    const pass = [
      pinyin("chuán"),
      mandarin("/ʈ͡ʂʰu̯än³⁵/"),
      pinyin("zhuàn"),
      mandarin("/ʈ͡ʂu̯än⁵¹/"),
    ];
    const of = (reading: string) => ipaOf("zh", "傳", pass, reading);
    assert.deepStrictEqual(of("zhuàn"), ["/ʈ͡ʂu̯än⁵¹/"]);
    assert.deepStrictEqual(of("chuán"), ["/ʈ͡ʂʰu̯än³⁵/"]);
    assert.deepStrictEqual(of("chuán, zhuàn"), ["/ʈ͡ʂʰu̯än³⁵/"]);
    assert.deepStrictEqual(of("zhuān"), ["/ʈ͡ʂʰu̯än³⁵/"]);
  });

  it("is that of a reading whose tags say where it is said", () => {
    const row = (one: object, ...tags: ReadonlyArray<string>) => ({
      ...one,
      tags: ["Mandarin", "Standard-Chinese", ...tags],
    });
    const ripe = [
      row({ zh_pron: "shú" }, "Pinyin", "variant"),
      row({ ipa: "/ʂu³⁵/" }, "Sinological-IPA", "variant"),
      row({ zh_pron: "shóu" }, "Pinyin", "Mainland-China", "colloquial"),
      row({ ipa: "/ʂoʊ̯³⁵/" }, "Sinological-IPA"),
    ];
    assert.deepStrictEqual(ipaOf("zh", "熟", ripe, "shú, shóu"), ["/ʂu³⁵/"]);
    assert.deepStrictEqual(ipaOf("zh", "熟", ripe, "shóu"), ["/ʂoʊ̯³⁵/"]);
    // Two in a row, then an IPA of each.
    const geology = [
      row({ zh_pron: "dìzhìxué" }, "Pinyin"),
      row({ zh_pron: "dìzhixué" }, "Pinyin"),
      row({ ipa: "/ʈ͡ʂɻ̩⁵¹/" }, "Sinological-IPA"),
      row({ ipa: "/ɖ͡ʐ̥ɻ̩¹/" }, "Sinological-IPA"),
    ];
    assert.deepStrictEqual(ipaOf("zh", "地質學", geology, "dìzhìxué"), [
      "/ʈ͡ʂɻ̩⁵¹/",
    ]);
    // How suǒyǐ sounds in speech, not a reading of its own.
    const so = [
      row({ zh_pron: "suǒyǐ" }, "Pinyin"),
      row({ zh_pron: "suóyǐ" }, "Pinyin", "phonetic"),
      row({ ipa: "/su̯ɔ²¹⁴⁻³⁵ i²¹⁴⁻²¹⁽⁴⁾/" }, "Sinological-IPA"),
    ];
    assert.deepStrictEqual(ipaOf("zh", "所以", so, "suǒyǐ"), [
      "/su̯ɔ²¹⁴⁻³⁵ i²¹⁴⁻²¹⁽⁴⁾/",
    ]);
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
