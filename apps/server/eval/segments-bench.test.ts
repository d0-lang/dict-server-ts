import { describe, expect, it } from "@effect/vitest";
import { cutMatches, segmentCases } from "./segments-bench.ts";

const entry = (word: string, ...parts: ReadonlyArray<string>) =>
  JSON.stringify({
    word,
    etymology_templates: [
      {
        name: "af",
        args: Object.fromEntries(
          ["uk", ...parts].map((part, i) => [`${i + 1}`, part]),
        ),
      },
    ],
  });

const cases = (...lines: ReadonlyArray<string>) =>
  segmentCases(lines.join("\n"), "uk");

describe("segmentCases", () => {
  it("drops inline modifiers from the parts", () => {
    expect(
      cases(
        entry(
          "мертвонароджений",
          "мертвий<t:dead>",
          "-о-<id:linker>",
          "народжений<t:born><pos:from <i>народити</i>>",
        ),
      ),
    ).toEqual([
      {
        word: "мертвонароджений",
        first: "мертвий",
        linker: "о",
        second: "народжений",
      },
    ]);
  });

  it("skips prefixes, shortened parts and other languages' words", () => {
    expect(
      cases(
        entry("самоіронія", "само-<t:self->", "іронія<t:irony>"),
        entry("селянознавство", "селянин<alt:селян->", "знавство"),
        entry("євробачення", "fr:Euro", "бачення"),
        entry("панібудьласка", "пані", "будь ласка<t:please>"),
        entry("злонамірений", "зл(о)", "намірений"),
        entry("ігрмайданчик", "ігри/ігор", "майданчик"),
      ),
    ).toEqual([]);
  });
});

describe("cutMatches", () => {
  it("counts letters as the lookup key spells them", () => {
    const decomposed = "Gemu\u0308sefonds";
    const c = {
      word: decomposed,
      first: "gemüse",
      linker: "",
      second: "fonds",
    };
    expect(cutMatches(c, "gemüse|fonds")).toBe(true);
    expect(cutMatches(c, "gemu\u0308se|fonds")).toBe(true);
    expect(cutMatches(c, "gemü|sefonds")).toBe(false);
  });
});
