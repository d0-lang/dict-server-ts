import { assert, describe, it } from "@effect/vitest";
import { numberSense } from "./glossNumbers.ts";

describe("numberSense", () => {
  it("tells a sense that is a number from one that mentions one", () => {
    assert.strictEqual(numberSense("en", ["ten minutes"]), 2);
    assert.strictEqual(numberSense("en", ["number one; first"]), 2);
    assert.strictEqual(numberSense("en", ["twenty-one"]), 2);
    assert.strictEqual(numberSense("en", ["5th day of the month"]), 2);
    // each gloss by itself
    assert.strictEqual(
      numberSense("en", ["a millennium; a thousand years"]),
      2,
    );
    // a number joined to another word describes a thing
    assert.strictEqual(numberSense("en", ["one-eyed"]), 1);
    assert.strictEqual(numberSense("en", ["twenty-four-hour"]), 1);
    assert.strictEqual(numberSense("en", ["(staying) one night"]), 1);
    assert.strictEqual(numberSense("en", ["a stick insect"]), 0);
    assert.strictEqual(numberSense("xx", ["ten"]), undefined);
  });
});
