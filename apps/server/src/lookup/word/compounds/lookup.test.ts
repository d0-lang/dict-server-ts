import { assert, describe, it } from "@effect/vitest";
import { surfaceSlices } from "./lookup.ts";

describe("segments", () => {
  it("slices the word as sent, decomposed or not, or gives up when normalizing changed it", () => {
    assert.deepStrictEqual(
      surfaceSlices("Schifffahrtsgeschichte", [
        "schifffahrt",
        "s",
        "geschichte",
      ]),
      ["Schifffahrt", "s", "geschichte"],
    );
    // Sent decomposed (`u` and a combining `¨`): each slice keeps its marks.
    assert.deepStrictEqual(
      surfaceSlices("Brachgela\u0308nde", ["brach", "gelände"]),
      ["Brach", "gela\u0308nde"],
    );
    assert.strictEqual(
      surfaceSlices(" Gemüsefonds", ["gemüse", "fonds"]),
      undefined,
    );
  });
});
