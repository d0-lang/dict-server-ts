import { assert, describe, it } from "@effect/vitest";
import { pairLabels } from "./labels.ts";
import { languageOf } from "./testing/dictionary.ts";
import { polish } from "./testing/polish.ts";

describe("pairLabels", () => {
  it("explains each Polish case label, the vocative too", () => {
    const labels = pairLabels(polish, languageOf("pl_en"));
    assert.strictEqual(labels["loc sg"]!.name, "locative singular");
    assert.include(labels["loc sg"]!.text!, "w domu");
    assert.strictEqual(labels["voc sg"]!.name, "vocative singular");
    assert.include(labels["voc sg"]!.text!, "mamo!");
    assert.isUndefined(labels["+gen"]);
  });

  it("names merged case labels by their parts, and each case alone", () => {
    const labels = pairLabels(polish, languageOf("pl_en"));
    // kobiety
    assert.deepStrictEqual(labels["nom/acc pl"], {
      name: "nominative or accusative plural",
    });
    // mnie
    assert.deepStrictEqual(labels["gen/dat/acc/loc"], {
      name: "genitive, dative, accusative or locative",
    });
    // Shown alone after a preposition (`dla kobiety`).
    assert.strictEqual(labels["gen sg"]!.name, "genitive singular");
  });
});
