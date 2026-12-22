import { assert, describe, it } from "@effect/vitest";
import { definingWords, isRepeated } from "./repeatedSenses.ts";

const repeats = (lemma: string, a: string, b: string): boolean =>
  isRepeated(definingWords(a, lemma), definingWords(b, lemma));

describe("repeated senses", () => {
  it("finds a meaning said twice", () => {
    assert.isTrue(
      repeats(
        "can",
        "A can is a metal container, usually for holding food or drink.",
        "A sealed metal container for food (or for drinks).",
      ),
    );
    assert.isTrue(
      repeats("just", "When something is just, it is fair.", "Morally fair."),
    );
  });

  it("keeps another meaning", () => {
    assert.isFalse(
      repeats(
        "bank",
        "A bank is a place where people keep their money.",
        "An edge of a river, lake, or other watercourse.",
      ),
    );
    assert.isFalse(
      repeats("get", "Become.", "To become ill with or catch a disease."),
    );
  });

  it("compares nothing with a definition of common words alone", () => {
    assert.isFalse(repeats("thing", "Something.", "Something used."));
  });
});
