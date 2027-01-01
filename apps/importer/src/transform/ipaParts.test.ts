import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import { pickPronunciations } from "./readings.ts";

const ipaOf = (lang: string, word: string, ...ipa: ReadonlyArray<string>) =>
  pickPronunciations(
    importRules(readLanguage(lang)),
    word,
    ipa.map((one) => ({ ipa: one })),
  ).map(({ value }) => value);

describe("an IPA of a word's beginning or end", () => {
  it("is left out beside the whole word's", () => {
    assert.deepStrictEqual(
      ipaOf("fr", "Volkswagen", "/vɔl(k)s.va.ɡən/", "/-ɡɛn/"),
      ["/vɔl(k)s.va.ɡən/"],
    );
  });

  it("stays where there is no other, and with a suffix", () => {
    assert.deepStrictEqual(ipaOf("ar", "ال", "/al-/"), ["/al-/"]);
    assert.deepStrictEqual(ipaOf("de", "-lich", "/-lɪç/"), ["/-lɪç/"]);
  });
});
