import { assert, describe, it } from "@effect/vitest";
import { vowelledAs } from "./ipaVowels.ts";

describe("the IPA with the vowels the word is written with", () => {
  it("is taken before another word's", () => {
    for (const [word, listed, own] of [
      ["مَرْكَز", ["/mar.kiz/", "/mar.kaz/"], "/mar.kaz/"],
      ["غَرْب", ["/ɣa.ra.ba/", "/ɣarb/"], "/ɣarb/"],
      ["خُطْوَة", ["/xatˤ.wa/", "/xutˤ.wa/"], "/xutˤ.wa/"],
      ["كِتَاب", ["/kut.taːb/", "/ki.taːb/"], "/ki.taːb/"],
      ["عَمَّرَ", ["/ʕa.ma.ra/", "/ʕam.ma.ra/"], "/ʕam.ma.ra/"],
      ["عَمَرَ", ["/ʕam.ma.ra/", "/ʕa.ma.ra/"], "/ʕa.ma.ra/"],
      ["اللَّٰه", ["[ɫɫɑː]", "[ɑɫˈɫɑː]"], "[ɑɫˈɫɑː]"],
      ["إسْكَنْدَر", ["/skan.dar/", "/ʔis.kan.dar/"], "/ʔis.kan.dar/"],
      ["اِسْم", ["/ʔa.sim/", "/ism/"], "/ism/"],
      ["قُرْآن", ["/qa.raʔ/", "/qur.ʔaːn/"], "/qur.ʔaːn/"],
    ] as const) {
      assert.deepStrictEqual(vowelledAs(word, listed), [own], word);
    }
  });

  it("is any for a word without its vowels, or when none fits", () => {
    const listed = ["/mar.kiz/", "/mar.kaz/"];
    assert.deepStrictEqual(vowelledAs("مركز", listed), listed);
    assert.deepStrictEqual(vowelledAs("مُرْكَز", listed), listed);
    assert.deepStrictEqual(vowelledAs("Haus", listed), listed);
  });
});
