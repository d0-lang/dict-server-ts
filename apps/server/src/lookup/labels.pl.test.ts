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
});
