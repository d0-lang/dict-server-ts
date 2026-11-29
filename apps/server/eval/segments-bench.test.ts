import { describe, expect, it } from "@effect/vitest";
import { segmentCases } from "./segments-bench.ts";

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
