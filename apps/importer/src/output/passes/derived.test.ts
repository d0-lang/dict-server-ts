import { describe, expect, it } from "@effect/vitest";
import { briefMeanings } from "./derived.ts";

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

  it("does not split a number", () => {
    expect(briefMeanings(["1,000 grams"])).toBe("1,000 grams");
  });
});
