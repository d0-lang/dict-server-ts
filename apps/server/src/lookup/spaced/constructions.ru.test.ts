import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";
import { russian } from "../testing/russian.ts";
import { preparedOf } from "./constructions.ts";

/** The construction card shown first for `word` in `context`, with its gloss and match. */
const card = (word: string, context: string) => {
  const [first] = lookupWord(
    russian,
    languageOf("ru_en"),
    word,
    context,
  ).entries;
  return first?.match === undefined || first.pos !== "X"
    ? undefined
    : {
        lemma: first.lemma,
        gloss: first.senses[0]!.glosses[0],
        match: first.match,
      };
};

const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("construction cards", () => {
  it("shows the card for the pronoun in the slot, from any of its words", () => {
    assert.deepStrictEqual(card("нравится", "Тебе нравится эта песня?"), {
      lemma: "тебе нравится",
      gloss: "you like",
      match: ["Тебе нравится"],
    });
    assert.strictEqual(
      lemma("Тебе", "Тебе нравится эта песня?"),
      "тебе нравится",
    );
    assert.strictEqual(lemma("песня", "Тебе нравится эта песня?"), undefined);
    // Any form the card lists, and a few words between.
    assert.strictEqual(
      lemma("понравился", "Ему очень понравился зоопарк."),
      "ему понравился",
    );
    assert.strictEqual(lemma("пора", "Извини, мне уже пора."), "мне пора");
    assert.strictEqual(
      lemma("удастся", "Тебе обязательно удастся."),
      "тебе удастся",
    );
    // Not a word that isn't one of the file's `between`.
    assert.strictEqual(lemma("пора", "Мне нравится эта пора года."), undefined);
  });

  it("takes the slot after the words only where the card allows it", () => {
    assert.strictEqual(lemma("Нравится", "Нравится тебе?"), "тебе нравится");
    assert.strictEqual(lemma("Есть", "Есть у тебя время?"), "у тебя есть");
    assert.strictEqual(lemma("везёт", "Курьер везёт нам заказ."), undefined);
    // Not where the slot has a card's words after it: this `есть` is `то есть`.
    assert.strictEqual(
      lemma("есть", "Решали вместе, то есть у меня не было контроля."),
      undefined,
    );
    assert.strictEqual(
      lemma("нужно", "Это письмо нужно отдать ему."),
      undefined,
    );
  });

  it("takes the pronoun's form after a preposition, and folds ё", () => {
    assert.deepStrictEqual(card("есть", "У него есть машина."), {
      lemma: "у него есть",
      gloss: "he has",
      match: ["У него есть"],
    });
    // `его` after `у` is "his", not the person: the pronoun would be `него`.
    assert.deepStrictEqual(card("есть", "У его брата есть машина."), {
      lemma: "у брата есть",
      gloss: "брат has",
      match: ["У его брата есть"],
    });
    assert.strictEqual(lemma("нет", "У нее нет времени."), "у неё нет");
  });

  it("prefers the card with more words", () => {
    assert.deepStrictEqual(card("было", "У меня не было денег."), {
      lemma: "у меня не было",
      gloss: "I didn't have",
      match: ["У меня не было"],
    });
    assert.strictEqual(
      lemma("было", "У меня было много денег."),
      "у меня был",
    );
  });

  it("matches only the forms the card lists", () => {
    assert.strictEqual(
      lemma("болит", "У тебя ещё болит горло?"),
      "у тебя болит",
    );
    assert.strictEqual(
      lemma("болеет", "У нас в офисе половина людей болеет."),
      undefined,
    );
  });

  it("gives each word of a card with meanings its own headword and gloss", () => {
    assert.deepStrictEqual(card("холодно", "Закрой окно, мне холодно."), {
      lemma: "мне холодно",
      gloss: "I'm cold",
      match: ["мне холодно"],
    });
    assert.deepStrictEqual(card("плохо", "Ей стало плохо в метро."), {
      lemma: "ей плохо",
      gloss: "she feels unwell",
      match: ["Ей", "плохо"],
    });
    // Each word explains its own literal reading, and names others.
    const [fun] = lookupWord(
      russian,
      languageOf("ru_en"),
      "весело",
      "Нам было очень весело.",
    ).entries;
    assert.strictEqual(
      fun!.senses[1]!.glosses[0],
      "How someone feels, literally “it's fun for someone”. Other feelings work the same way: мне холодно, I'm cold; мне скучно, I'm bored; мне страшно, I'm scared.",
    );
    // A verb after it makes it an adverb: "they answered him well".
    assert.strictEqual(lemma("хорошо", "Ему хорошо ответили."), undefined);
    assert.strictEqual(lemma("равно", "Я тебе всё равно позвоню."), undefined);
    assert.strictEqual(
      lemma("равно", "Я тебе всё равно завтра позвоню."),
      undefined,
    );
    assert.strictEqual(lemma("равно", "Мне всё равно."), "мне всё равно");
    // The card's `notBetween`: "I do care".
    assert.strictEqual(lemma("равно", "Мне не всё равно."), undefined);
  });

  it("stops at the card's exceptions", () => {
    assert.strictEqual(
      lemma("нельзя", "Тебе нельзя поднимать тяжёлое."),
      "тебе нельзя",
    );
    assert.strictEqual(lemma("нельзя", "Ему нельзя не помочь."), undefined);
    // Past words that may stand between: "he had to help".
    assert.strictEqual(
      lemma("нельзя", "Ему нельзя было не помочь."),
      undefined,
    );
    assert.strictEqual(
      lemma("нельзя", "Ему нельзя было поднимать тяжёлое."),
      "ему нельзя",
    );
    assert.deepStrictEqual(card("этого", "Мне сейчас не до этого."), {
      lemma: "мне не до этого",
      gloss: "I'm not up for that",
      match: ["Мне", "не до этого"],
    });
    assert.strictEqual(lemma("до", "Мне не до конца понятно."), undefined);
  });

  it("takes a noun in the slot's case, said of the noun", () => {
    assert.deepStrictEqual(card("нравится", "Брату нравится футбол."), {
      lemma: "брату нравится",
      gloss: "брат likes",
      match: ["Брату нравится"],
    });
    assert.deepStrictEqual(card("есть", "У Анны есть кошка."), {
      lemma: "у Анны есть",
      gloss: "Анна has",
      match: ["У Анны есть"],
    });
    assert.strictEqual(
      card("есть", "У Ивановых есть дача.")?.gloss,
      "Ивановы have",
    );
    assert.deepStrictEqual(card("есть", "У братьев есть машина."), {
      lemma: "у братьев есть",
      gloss: "братья have",
      match: ["У братьев есть"],
    });
    // Past an adjective after the preposition, which the match covers.
    assert.deepStrictEqual(card("есть", "У большого брата есть машина."), {
      lemma: "у брата есть",
      gloss: "брат has",
      match: ["У большого брата есть"],
    });
    // A plural noun is called by its nominative plural: of two, the one
    // like its form in the sentence; a noun with only a plural by its lemma.
    assert.strictEqual(
      card("нравится", "Сыновьям нравится футбол.")?.gloss,
      "сыновья like",
    );
    assert.strictEqual(
      card("нравится", "Сынам нравится футбол.")?.gloss,
      "сыны like",
    );
    assert.strictEqual(
      card("нравится", "Людям нравится футбол.")?.gloss,
      "люди like",
    );
    // A pronoun in the slot's case over a noun that may be in it.
    assert.strictEqual(
      lemma("нравятся", "Мне очень нравятся пустыни."),
      "мне нравится",
    );
    // Without the card's preposition, not a noun another preposition
    // governs, nor one that can be in another case (`пустыни`: also gen sg,
    // nom pl …); a case only a preposition takes doesn't count (`Анне` is
    // dat sg and prep sg).
    assert.strictEqual(lemma("нужно", "К брату нужно зайти."), undefined);
    assert.strictEqual(lemma("пустыни", "Нравятся пустыни."), undefined);
    assert.strictEqual(
      lemma("нравится", "Анне нравится футбол."),
      "Анне нравится",
    );
    assert.strictEqual(lemma("лет", "Сколько брату лет?"), "брату … лет");
    // Not a noun in another case: `брат` is no dative.
    assert.strictEqual(lemma("нравится", "Брат нравится всем."), undefined);
  });

  it("lets numbers stand between the slot and the words of an age", () => {
    assert.deepStrictEqual(card("лет", "Мне двадцать лет."), {
      lemma: "мне … лет",
      gloss: "I'm … years old",
      match: ["Мне двадцать лет"],
    });
    assert.strictEqual(lemma("лет", "Ему 20 лет."), "ему … лет");
    assert.strictEqual(
      lemma("лет", "Мне подарили книгу десять лет назад."),
      undefined,
    );
  });
});

describe("the cards file", () => {
  // As in an image built without the file: no `languages/xx/constructions.toml`.
  const withoutFile = { ...languageOf("ru_en"), code: "xx" };

  it("stops a dictionary imported with cards that has no file for them", () => {
    const db = dictionary([
      ["брат", "NOUN"],
      ["брату нравится", "X", [], ["брат likes"], "construction"],
    ]);
    assert.throws(() => preparedOf(db, withoutFile), /constructions\.toml/);
  });

  it("says when it is the language's form grammar that is missing", () => {
    const db = dictionary([
      ["брату нравится", "X", [], ["брат likes"], "construction"],
    ]);
    const { formGrammar: _, ...withoutGrammar } = languageOf("ru_en");
    assert.throws(() => preparedOf(db, withoutGrammar), /has no formGrammar/);
  });

  it("is not needed by a dictionary without cards", () => {
    assert.strictEqual(
      preparedOf(dictionary([["брат", "NOUN"]]), withoutFile),
      undefined,
    );
  });
});
