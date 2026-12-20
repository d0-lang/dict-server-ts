import { describe, expect, it } from "@effect/vitest";
import { briefMeanings, nameBase, pickLink } from "./derived.ts";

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

  it("takes no part that a relative clause of the pair's words follows", () => {
    const relative = new Set(["kas", "kam"]);
    expect(
      briefMeanings(
        [
          "tāds, kas ir estētiski pievilcīgs",
          "Estētikas kategorija, kas raksturo harmonisku veselumu",
        ],
        relative,
      ),
    ).toBe("tāds, kas ir estētiski pievilcīgs");
    expect(
      briefMeanings(
        [
          "Paust ar valodas līdzekļiem",
          "Deklamēt",
          "būt tādam, kas ir apguvis runu",
        ],
        relative,
      ),
    ).toBe("Paust ar valodas līdzekļiem; Deklamēt");
    // without them, every short part counts
    expect(briefMeanings(["capture", "fight, ko threat, strike"])).toBe(
      "capture; fight, ko threat",
    );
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
