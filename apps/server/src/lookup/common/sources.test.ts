import { assert, describe, it } from "@effect/vitest";
import {
  languageCodes,
  readLanguage,
  type Supplement,
} from "@dict/core/language";
import {
  CAMEL_MORPH,
  FREQUENCY_WORDS,
  JMDICT,
  KRDICT,
  SIMPLE_WIKTIONARY,
  TEZAURS,
  UNIVERSAL_DEPENDENCIES,
  commonsFilePage,
  pageUrl,
  wiktionaryPageUrl,
} from "./sources.ts";

describe("supplement sources", () => {
  // Every pair of a record that names the supplement, and each pair whose
  // source it is (`lv_lv`, from Tēzaurs).
  const pairs = (supplement: Supplement) =>
    languageCodes()
      .map((code) => readLanguage(code))
      .flatMap((language) =>
        [...new Set([language.target, ...Object.keys(language.pairs)])]
          .filter(
            (target) =>
              language.import.supplements.includes(supplement) ||
              language.pairs[target]?.source === supplement,
          )
          .map((target) => `${language.code}_${target}`),
      );

  it("credit every pair that uses them", () => {
    assert.deepStrictEqual([...(JMDICT.languages ?? [])], pairs("jmdict"));
    assert.deepStrictEqual([...(KRDICT.languages ?? [])], pairs("krdict"));
    assert.deepStrictEqual([...(TEZAURS.languages ?? [])], pairs("tezaurs"));
    assert.deepStrictEqual(
      [...(CAMEL_MORPH.languages ?? [])],
      pairs("camelmorph"),
    );
    assert.deepStrictEqual(
      [...(SIMPLE_WIKTIONARY.languages ?? [])],
      pairs("simplewiktionary"),
    );
    assert.deepStrictEqual(
      [...(FREQUENCY_WORDS.languages ?? [])],
      pairs("frequencywords"),
    );
    assert.deepStrictEqual(
      [...(UNIVERSAL_DEPENDENCIES.languages ?? [])],
      languageCodes()
        .map((code) => readLanguage(code))
        .filter((language) => language.context.partOfSpeech)
        .map((language) => `${language.code}_${language.target}`),
    );
  });
});

describe("commonsFilePage", () => {
  it("reads the file name after the two hash directories", () => {
    assert.strictEqual(
      commonsFilePage(
        "https://upload.wikimedia.org/wikipedia/commons/0/03/De-Mutter.ogg",
      ),
      "https://commons.wikimedia.org/wiki/File:De-Mutter.ogg",
    );
  });

  it("reads the original file of a transcoded one", () => {
    assert.strictEqual(
      commonsFilePage(
        "https://upload.wikimedia.org/wikipedia/commons/transcoded/7/7c/De-Ilsfeld.ogg/De-Ilsfeld.ogg.mp3",
      ),
      "https://commons.wikimedia.org/wiki/File:De-Ilsfeld.ogg",
    );
    // Lingua Libre recordings are .wav files, served transcoded.
    assert.strictEqual(
      commonsFilePage(
        "https://upload.wikimedia.org/wikipedia/commons/transcoded/0/07/LL-Q188_%28deu%29-Frank_C._M%C3%BCller-AM.wav/LL-Q188_%28deu%29-Frank_C._M%C3%BCller-AM.wav.ogg",
      ),
      "https://commons.wikimedia.org/wiki/File:LL-Q188_%28deu%29-Frank_C._M%C3%BCller-AM.wav",
    );
  });

  it("reads a Special:FilePath link, with the name's first letter capital", () => {
    assert.strictEqual(
      commonsFilePage(
        "https://commons.wikimedia.org/wiki/Special:FilePath/zh-zìjǐ.ogg",
      ),
      "https://commons.wikimedia.org/wiki/File:Zh-zìjǐ.ogg",
    );
  });

  it("gives nothing for a URL it can't read", () => {
    for (const url of [
      "https://commons.wikimedia.org/wiki/Special:FilePath/",
      "https://commons.wikimedia.org/wiki/Special:FilePath/a/b.ogg",
      "https://example.org/wikipedia/commons/0/03/De-Mutter.ogg",
      "https://upload.wikimedia.org/wikipedia/en/0/03/De-Mutter.ogg",
      "https://upload.wikimedia.org/wikipedia/commons/0/13/De-Mutter.ogg",
      "https://upload.wikimedia.org/wikipedia/commons/0/03/",
      "https://upload.wikimedia.org/wikipedia/commons/0/03/a/b.ogg",
      "https://upload.wikimedia.org/wikipedia/commons/transcoded/0/03/a.ogg",
    ]) {
      assert.strictEqual(commonsFilePage(url), undefined, url);
    }
  });
});

describe("wiktionaryPageUrl", () => {
  it("links the language's section of the page", () => {
    assert.strictEqual(
      wiktionaryPageUrl("Mutter", "German"),
      "https://en.wiktionary.org/wiki/Mutter#German",
    );
    assert.strictEqual(
      wiktionaryPageUrl("in Kraft treten", "German"),
      "https://en.wiktionary.org/wiki/in_Kraft_treten#German",
    );
    assert.strictEqual(
      wiktionaryPageUrl("собака", "Russian"),
      "https://en.wiktionary.org/wiki/%D1%81%D0%BE%D0%B1%D0%B0%D0%BA%D0%B0#Russian",
    );
    assert.strictEqual(
      wiktionaryPageUrl("Appendix:Polish pronouns", "Old Polish"),
      "https://en.wiktionary.org/wiki/Appendix:Polish_pronouns#Old_Polish",
    );
    assert.strictEqual(
      wiktionaryPageUrl("what?", "English"),
      "https://en.wiktionary.org/wiki/what%3F#English",
    );
  });
});

describe("pageUrl", () => {
  it("links a Wiktionary title to its section, and keeps a JMdict or KRDict page", () => {
    assert.strictEqual(
      pageUrl("滅多", "Japanese"),
      "https://en.wiktionary.org/wiki/%E6%BB%85%E5%A4%9A#Japanese",
    );
    const jmdict = "https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=1533020";
    assert.strictEqual(pageUrl(jmdict, "Japanese"), jmdict);
    const krdict =
      "https://krdict.korean.go.kr/eng/dicSearch/SearchView?ParaWordNo=58272&nation=eng&nationCode=6";
    assert.strictEqual(pageUrl(krdict, "Korean"), krdict);
  });
});
