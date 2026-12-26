import { describe, expect, it } from "@effect/vitest";
import {
  briefMeanings,
  leadingDefinitions,
  nameBase,
  noteLast,
  pickLink,
} from "./derived.ts";

describe("leadingDefinitions", () => {
  it("quotes the first definition whole, and the second where both fit", () => {
    expect(
      leadingDefinitions([
        "tāds, kas pārvietojoties spēj veikt lielu attālumu samērā īsā laika sprīdī",
        "tāds, kas darbojas bez traucējumiem, bez kavēšanās (par ierīcēm)",
      ]),
    ).toBe(
      "tāds, kas pārvietojoties spēj veikt lielu attālumu samērā īsā laika sprīdī; tāds, kas darbojas bez traucējumiem, bez kavēšanās (par ierīcēm)",
    );
    expect(
      leadingDefinitions([
        "(pareti) mazliet uztūkt, rodoties zemādas sastrutojumam.",
        "Celtne dzīvošanai, kurā ir vairāki stāvi, dzīvokļi, telpas, kāpnes un pagrabs un kas paredzēta ilgstošai uzturēšanās vietai cilvēkiem",
      ]),
    ).toBe("mazliet uztūkt, rodoties zemādas sastrutojumam");
  });
});

describe("briefMeanings", () => {
  it("takes up to three short meanings", () => {
    expect(briefMeanings(["to use, to utilise, to employ, to apply"])).toBe(
      "to use, to utilise, to employ",
    );
  });

  it("takes the first of each meaning before the second of any", () => {
    expect(briefMeanings(["coarse, rough, thick", "large", "major"])).toBe(
      "coarse; large; major",
    );
    expect(briefMeanings(["castle; lock"])).toBe("castle; lock");
  });

  it("leaves brackets out, nested ones too", () => {
    expect(
      briefMeanings([
        "to appeal (to a court (of law)) [with do (+ genitive) ‘to whom’]",
      ]),
    ).toBe("to appeal");
  });

  it("reads no meaning out of the rest of a description", () => {
    expect(
      briefMeanings(["unkempt woman, one who is lazy in grooming, slut"]),
    ).toBe("unkempt woman");
    expect(briefMeanings(["house, especially a large one, home"])).toBe(
      "house",
    );
    expect(
      briefMeanings(["Specifically, a clear spirit made of grain mash"]),
    ).toBe("Specifically, a clear spirit made of grain mash");
  });

  it("keeps the first gloss when none is short", () => {
    expect(
      briefMeanings([
        "native or inhabitant of the state of Veracruz, Mexico (usually male).",
        "a person who works there for a living, mostly",
      ]),
    ).toBe("native or inhabitant of the state of Veracruz, Mexico");
  });

  it("keeps a long first gloss before the short ones", () => {
    expect(briefMeanings(["to give a cold to somebody", "to overchill"])).toBe(
      "to give a cold to somebody; to overchill",
    );
  });

  it("cuts a long first gloss at its first comma", () => {
    expect(
      briefMeanings([
        "a title or form of address for a woman, formerly for a married woman and now for any",
        "madam",
      ]),
    ).toBe("a title or form of address for a woman; madam");
  });

  it("does not split a number", () => {
    expect(briefMeanings(["1,000 grams"])).toBe("1,000 grams");
    const long = "a unit of mass equal to 1,000 grams used in the old system";
    expect(briefMeanings([long])).toBe(long);
  });
});

describe("nameBase", () => {
  const link = (lemma: string, headword = lemma) => ({ lemma, headword });

  it("writes the base as its headword", () => {
    expect(nameBase("diminutive of Feuer", link("Feuer", "das Feuer"))).toBe(
      "diminutive of das Feuer",
    );
    expect(
      nameBase("abbreviation of Madame", link("madame", "la madame")),
    ).toBe("abbreviation of Madame");
    expect(nameBase("verbal noun of грати (hraty)", link("гра́ти"))).toBe(
      "verbal noun of гра́ти (hraty)",
    );
    expect(nameBase("verbal noun of uwziąć", link("uwziąć się"), ["się"])).toBe(
      "verbal noun of uwziąć się",
    );
  });

  it("leaves a headword already written", () => {
    expect(
      nameBase("diminutive of das Feuer", link("Feuer", "das Feuer")),
    ).toBe("diminutive of das Feuer");
  });

  it("writes a name's own hyphen or period once", () => {
    expect(nameBase("female equivalent of -eur", link("-eur"))).toBe(
      "female equivalent of -eur",
    );
    expect(nameBase("abbreviation of sonder-", link("sonder-"))).toBe(
      "abbreviation of sonder-",
    );
    expect(nameBase("initialism of Dipl.-Ing.", link("Dipl.-Ing."))).toBe(
      "initialism of Dipl.-Ing.",
    );
    expect(nameBase("female equivalent of -ник", link("-ни́к"))).toBe(
      "female equivalent of -ни́к",
    );
  });

  it("keeps the opening's capitals", () => {
    expect(nameBase("abbreviation of Don", link("don"))).toBe(
      "abbreviation of Don",
    );
  });

  it("links the base written with the same capitals", () => {
    const links = [link("anglais"), link("Anglais")];
    expect(pickLink("female equivalent of Anglais", links)?.lemma).toBe(
      "Anglais",
    );
    expect(pickLink("female equivalent of ANGLAIS", links)?.lemma).toBe(
      "anglais",
    );
  });

  it("links the base stressed as the opening writes it", () => {
    expect(
      pickLink("diminutive of вене́ц", [link("ве́нец"), link("вене́ц")])?.lemma,
    ).toBe("вене́ц");
  });

  it("matches capitals through stress marks", () => {
    expect(
      pickLink("diminutive of Ро́за", [link("роза"), link("Роза")])?.lemma,
    ).toBe("Роза");
  });

  it("is undefined for a base the opening doesn't name", () => {
    expect(
      nameBase("abbreviation of Mesdames", link("madame")),
    ).toBeUndefined();
    expect(
      nameBase("female equivalent of maniaco", link("maníaco")),
    ).toBeUndefined();
  });
});

describe("noteLast", () => {
  it("compares what the other word opens on, not the first sense the note quotes", () => {
    const opensOn = (word: string) =>
      new Map([
        ["розу́мний", "clever, smart"],
        ["га́рний", "beautiful"],
      ]).get(word);
    const smarter = "comparative degree of розу́мний (rozúmnyj): reasonable";
    expect(noteLast([smarter], opensOn)).toEqual([
      "cleverer, smarter",
      smarter,
    ]);
    // The note says itself what the word means.
    const best = "superlative degree of га́рний (hárnyj): best";
    expect(noteLast([best], opensOn)[0]).toBe("best");
  });

  it("says what a word is made from after what it means", () => {
    expect(
      noteLast(["elative degree of فَضِيل (faḍīl)", "better; best"]),
    ).toEqual(["better; best", "elative degree of فَضِيل (faḍīl)"]);
    expect(noteLast(["singulative of تُفَّاح (tuffāḥ): apple"])).toEqual([
      "apple",
      "singulative of تُفَّاح (tuffāḥ)",
    ]);
  });

  it("says first what the other word means, where the note alone says it", () => {
    const note = "singulative of بُرْتُقَال (burtuqāl, “orange”)";
    expect(noteLast([note])).toEqual(["orange", note]);
    // Only a female equivalent drops the "male" of the word it quotes.
    const brother = "diminutive of брат (brat, “male sibling”)";
    expect(noteLast([brother])).toEqual(["male sibling", brother]);
    const thief = "female equivalent of سَارِق (sāriq, “male thief”)";
    expect(noteLast([thief])).toEqual(["thief", thief]);
    const better = "elative degree of جَيِّد (jayyid, “good”)";
    expect(noteLast([better])).toEqual([better]);
  });

  it("says what a comparative, a passive or a participle means itself", () => {
    const passive = "passive of використо́вувати impf (vykorystóvuvaty): to use";
    expect(noteLast([passive])).toEqual(["to be used", passive]);
    const newer = "comparative degree of нови́й (novýj): new, recent";
    expect(noteLast([newer])).toEqual(["newer, more recent", newer]);
    const found =
      "impersonal past passive participle of знайти́ pf (znajtý): to find";
    expect(noteLast([found])).toEqual(["was found", found]);
    const verbal = "verbal noun of ви́пробувати pf (výprobuvaty)";
    expect(noteLast([`${verbal}: to test, to use, to stop`])).toEqual([
      "testing, using, stopping",
      `${verbal}: to test, to use, to stop`,
    ]);
    // Wiktionary's own words for the noun stay as they are.
    expect(noteLast([`${verbal}: test, trial`])).toEqual([
      "test, trial",
      verbal,
    ]);
  });

  it("keeps a sense with nothing else, and any other", () => {
    for (const glosses of [
      ["female equivalent of مُدَرِّس (mudarris)"],
      ["to do", "to act"],
    ])
      expect(noteLast(glosses)).toBe(glosses);
  });
});
