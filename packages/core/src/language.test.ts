import { assert, describe, it } from "@effect/vitest";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decodeLanguage,
  languageCodes,
  languageFile,
  pairSettings,
  readLanguage,
  readPairLanguage,
} from "./language.ts";

describe("language records", () => {
  it("reads every language.toml", () => {
    const codes = languageCodes();
    assert.deepStrictEqual(codes, [
      "ar",
      "de",
      "en",
      "es",
      "fr",
      "it",
      "ja",
      "ko",
      "lv",
      "pl",
      "ru",
      "uk",
      "zh",
    ]);
    for (const code of codes) assert.strictEqual(readLanguage(code).code, code);
  });

  it("fills in defaults for keys left out", () => {
    const language = decodeLanguage({ code: "xx", name: "X", target: "en" });
    assert.deepStrictEqual(language.optionalLetters, []);
    assert.deepStrictEqual(language.import, {
      historicalStages: [],
      standardPronNotes: [],
      homePronTags: [],
      ipaAlsoReplacing: [],
      ipaAccents: [],
      derivedWords: [],
      principalParts: [],
      declensions: [],
      untrustedFormTags: [],
      ownEntryForms: [],
      pointerWords: [],
      formGlosses: [],
      reflexiveIntransitive: false,
      readingTags: [],
      otherScriptTags: [],
      markedAlternatives: false,
      readingSounds: [],
      standardPronTags: [],
      glossLabels: [],
      shortForMeanings: false,
      meaningsFirst: false,
      stressedLemmas: false,
      markedForms: false,
      formLines: false,
      headwordGenders: false,
      unmarkedStressForms: false,
      headwordInflections: false,
      verbChainsThroughEntries: false,
      dropMistakenLinks: false,
      supplements: [],
      supplementFirst: false,
      supplementSenses: false,
      skippedPos: [],
      formlessPos: [],
      historicalTables: [],
      featureTags: {},
      untaggedPlurals: false,
      featureCategories: {},
      lemmaSuffixes: {},
    });
    assert.deepStrictEqual(language.context, {
      verbBracket: false,
      apartParticles: [],
      abbreviations: [],
      hyphenWords: false,
      reflexives: [],
      reflexiveSubjects: {},
      cliticClimbing: [],
      causatives: [],
      imperativeReflexives: [],
      preverbalNegation: [],
      maxGap: 1,
      phrasePlaceholders: [],
      possessivePlaceholders: [],
      possessives: [],
      possessiveEndings: [],
      literalPhrases: [],
      clausePhrases: [],
      startPhrases: [],
      orderedPhrases: [],
      interjectionsInside: false,
      headwordAfter: [],
      nameArticles: [],
      separableVerbs: false,
      infinitiveMarkers: [],
      clauseConjunctions: [],
      participleStemEndings: [],
      timeNouns: [],
      prepositionPronouns: {},
      contractions: {},
      verbAfter: [],
      afterOpeningVerb: [],
      verbBeforeJoined: [],
      noVerbAfter: [],
      sets: {},
      wordRule: [],
      determiners: [],
      onlyAtEnd: [],
      noVerbAfterAdjectiveEndings: [],
      participleEndings: [],
      partOfSpeech: false,
      phrasesAfterWord: [],
      markedAfterPreposition: [],
      leftUnmarked: [],
      abbreviationLeads: [],
      phrasalParticles: [],
      reflexiveParticles: [],
      capitalNouns: false,
      nominalizers: [],
    });
    assert.isUndefined(language.compounds);
    assert.strictEqual(language.elision, false);
    assert.deepStrictEqual(language.headword, {
      labels: ["Gender", "Animacy", "Aspect", "Number", "Style"],
      labelSpellings: {},
      implied: [],
      romanized: false,
      otherSpellings: false,
      articlesBefore: [],
      otherArticles: [],
    });
  });

  it("rejects unknown keys", () => {
    assert.throws(() =>
      decodeLanguage({
        code: "xx",
        name: "X",
        target: "en",
        context: { maxgap: 2 },
      }),
    );
  });

  // `every` is true on an empty list, so an empty stage would match all data.
  it("has no empty historical stage", () => {
    for (const code of languageCodes()) {
      for (const stage of readLanguage(code).import.historicalStages) {
        assert.isAbove(stage.length, 0, code);
      }
    }
  });

  it("names the file and the known codes when a record is missing", () => {
    assert.throws(
      () => readLanguage("xx"),
      /known: ar, de, en, es, fr, it, ja, ko, lv, pl, ru/,
    );
  });

  it("reads a pair in another target with its settings, and the record's own with the defaults", () => {
    const lvLv = readPairLanguage("lv_lv");
    assert.strictEqual(lvLv.target, "lv");
    assert.strictEqual(pairSettings(lvLv).source, "tezaurs");
    assert.strictEqual(pairSettings(lvLv).grammarFiles, false);
    // the pair's label spellings over the record's
    assert.strictEqual(lvLv.headword.labelSpellings.Masc, "v.");
    assert.strictEqual(lvLv.headword.labelSpellings.PresAct, "-ošs");
    const lvEn = readPairLanguage("lv_en");
    assert.strictEqual(lvEn.target, "en");
    assert.strictEqual(pairSettings(lvEn).source, "wiktionary");
    assert.strictEqual(pairSettings(lvEn).grammarFiles, true);
    assert.isUndefined(lvEn.headword.labelSpellings.Masc);
    assert.strictEqual(readPairLanguage("xx_de").target, "de");
  });

  it("reads a bare code as the record's own pair, whatever its target", () => {
    const dir = mkdtempSync(join(tmpdir(), "dict-pairs-"));
    try {
      mkdirSync(join(dir, "xx"));
      writeFileSync(
        languageFile("xx", dir),
        'code = "xx"\nname = "Xx"\ntarget = "de"\n',
      );
      assert.strictEqual(readPairLanguage("xx", dir).target, "de");
      assert.strictEqual(readPairLanguage("xx_de", dir).target, "de");
      assert.throws(() => readPairLanguage("xx_en", dir), /no pair xx_en/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a pair the record doesn't list, and one without the importer's glosses in its language", () => {
    assert.throws(() => readPairLanguage("lv_de"), /no pair lv_de/);
    const dir = mkdtempSync(join(tmpdir(), "dict-pairs-"));
    try {
      mkdirSync(join(dir, "lv"));
      const record = readFileSync(languageFile("lv"), "utf8");
      const at = record.indexOf("[pairs.lv.glosses]");
      assert.isAbove(at, 0);
      writeFileSync(languageFile("lv", dir), record.slice(0, at));
      assert.throws(
        () => readPairLanguage("lv_lv", dir),
        /pairs\.lv\.glosses has no text for "verbal noun of"/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
