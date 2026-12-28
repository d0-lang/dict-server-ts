import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import type { WiktextractForm } from "../source/wiktextract.ts";
import { importRules } from "./languages.ts";
import { principalPartsOf } from "./principalParts.ts";

const table = (
  rows: ReadonlyArray<readonly [string, string]>,
): ReadonlyArray<WiktextractForm> => [
  { form: "no-table-tags", tags: ["table-tags"], source: "conjugation" },
  ...rows.map(([form, tags]) => ({
    form,
    tags: tags.split(" "),
    source: "conjugation",
  })),
];

describe("principal parts in Russian", () => {
  const ru = importRules(readLanguage("ru"));
  /** A verb's first and second person and its past, in the tables' order. */
  const verb = (me: string, you: string, past: string) =>
    table([
      [me, "first-person present singular"],
      [you, "present second-person singular"],
      [past, "masculine past singular"],
    ]);
  const parts = (lemma: string, forms: ReadonlyArray<WiktextractForm>) =>
    principalPartsOf(ru, "VERB", lemma, undefined, forms);

  it("shows a stem or a consonant the infinitive doesn't tell", () => {
    assert.deepStrictEqual(parts("писа́ть", verb("пишу́", "пи́шешь", "писа́л")), [
      "пишу́",
      "пи́шешь",
    ]);
    assert.deepStrictEqual(
      parts("прости́ть", verb("прощу́", "прости́шь", "прости́л")),
      ["прощу́", "прости́шь"],
    );
    assert.deepStrictEqual(parts("жать", verb("жму́", "жмёшь", "жа́л")), [
      "жму",
      "жмёшь",
    ]);
  });

  it("shows none that follow from the infinitive", () => {
    for (const [lemma, me, you, past] of [
      ["де́лать", "де́лаю", "де́лаешь", "де́лал"],
      ["говори́ть", "говорю́", "говори́шь", "говори́л"],
      // stress alone doesn't count
      ["получи́ть", "получу́", "полу́чишь", "получи́л"],
      ["тяну́ть", "тяну́", "тя́нешь", "тяну́л"],
      ["реши́ть", "решу́", "реши́шь", "реши́л"],
      ["рисова́ть", "рису́ю", "рису́ешь", "рисова́л"],
      ["верну́ться", "верну́сь", "вернёшься", "верну́лся"],
      // one syllable: no mark on the lemma, one in the table
      ["знать", "зна́ю", "зна́ешь", "зна́л"],
    ] as const) {
      assert.deepStrictEqual(parts(lemma, verb(me, you, past)), [], lemma);
    }
  });

  it("shows no past", () => {
    assert.deepStrictEqual(
      parts("обрести́", verb("обрету́", "обретёшь", "обрёл")),
      ["обрету́", "обретёшь"],
    );
  });

  it("reads a perfective's future, past the empty present", () => {
    assert.deepStrictEqual(
      parts(
        "взять",
        table([
          ["-", "first-person present singular"],
          ["возьму́", "first-person future singular"],
          ["-", "present second-person singular"],
          ["возьмёшь", "future second-person singular"],
          ["взя́л", "masculine past singular"],
        ]),
      ),
      ["возьму́", "возьмёшь"],
    );
  });

  it("gives none for a verb without a person, or listed", () => {
    assert.isUndefined(parts("победи́ть", verb("-", "победи́шь", "победи́л")));
    assert.isUndefined(parts("быть", verb("есть", "есть", "бы́л")));
  });
});

describe("principal parts in Ukrainian", () => {
  const uk = importRules(readLanguage("uk"));
  const parts = (lemma: string, me: string, you: string, past: string) =>
    principalPartsOf(
      uk,
      "VERB",
      lemma,
      undefined,
      table([
        [me, "first-person present singular"],
        [you, "present second-person singular"],
        [past, "masculine past singular"],
      ]),
    );

  it("shows a stem or a consonant, not a moved stress", () => {
    assert.deepStrictEqual(
      parts("говори́ти", "говорю́", "гово́риш", "говори́в"),
      [],
    );
    assert.deepStrictEqual(parts("зна́ти", "зна́ю", "зна́єш", "знав"), []);
    assert.deepStrictEqual(parts("взя́ти", "візьму́", "ві́зьмеш", "взяв"), [
      "візьму́",
      "ві́зьмеш",
    ]);
  });
});

describe("principal parts in Polish", () => {
  const pl = importRules(readLanguage("pl"));
  // Wiktextract doesn't say which person a form of the table is.
  const parts = (lemma: string, me: string, you: string, past: string) =>
    principalPartsOf(
      pl,
      "VERB",
      lemma,
      undefined,
      table([
        [lemma, "infinitive"],
        [me, "present singular"],
        [you, "present singular"],
        [`${past}em`, "masculine past singular"],
        [past, "masculine past singular third-person"],
      ]),
    );

  it("tells the persons by their endings", () => {
    assert.deepStrictEqual(parts("pisać", "piszę", "piszesz", "pisał"), [
      "piszę",
      "piszesz",
    ]);
    assert.deepStrictEqual(parts("chodzić", "chodzę", "chodzisz", "chodził"), [
      "chodzę",
      "chodzisz",
    ]);
    assert.deepStrictEqual(parts("iść", "idę", "idziesz", "szedł"), [
      "idę",
      "idziesz",
    ]);
  });

  it("shows none that follow from the infinitive, nor `być`'s", () => {
    assert.deepStrictEqual(parts("czytać", "czytam", "czytasz", "czytał"), []);
    assert.deepStrictEqual(parts("robić", "robię", "robisz", "robił"), []);
    assert.deepStrictEqual(
      parts("pokazywać", "pokazuję", "pokazujesz", "pokazywał"),
      [],
    );
    assert.isUndefined(parts("być", "jestem", "będziesz", "był"));
  });
});

describe("principal parts in Latvian", () => {
  const lv = importRules(readLanguage("lv"));
  const parts = (lemma: string, verbClass: string, forms: string) => {
    const [me, meThen, they, theyThen] = forms.split(" ") as [
      string,
      string,
      string,
      string,
    ];
    return principalPartsOf(
      lv,
      "VERB",
      lemma,
      `VerbClass=${verbClass}`,
      table([
        [me, "first-person indicative present singular"],
        [meThen, "first-person indicative past singular"],
        [they, "indicative present third-person"],
        [theyThen, "indicative past third-person"],
      ]),
    );
  };

  it("shows the third person", () => {
    assert.deepStrictEqual(parts("likt", "Conj1", "lieku liku liek lika"), [
      "liek",
      "lika",
    ]);
    assert.deepStrictEqual(parts("būt", "Irreg", "esmu biju ir bija"), [
      "ir",
      "bija",
    ]);
    // no first person
    assert.deepStrictEqual(parts("snigt", "Conj1", "- - snieg sniga"), [
      "snieg",
      "sniga",
    ]);
  });

  it("shows the first where the third is the infinitive", () => {
    assert.deepStrictEqual(parts("iet", "Irreg", "eju gāju iet gāja"), [
      "eju",
      "gāju",
    ]);
    assert.deepStrictEqual(
      parts("skriet", "Conj1", "skrienu skrēju skrien skrēja"),
      ["skrien", "skrēja"],
    );
  });
});
