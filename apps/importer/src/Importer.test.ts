import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

const tempDir = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-import-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
);

describe("an input without the language", () => {
  const inputs = {
    "is empty": "",
    "has only other languages":
      JSON.stringify({ lang_code: "de", word: "Hund", pos: "noun" }) + "\n",
    "has only broken lines": '{"lang_code": "pl", "word": \n',
  };

  for (const [name, text] of Object.entries(inputs)) {
    it.effect(`fails and keeps the old dictionary when it ${name}`, () =>
      Effect.gen(function* () {
        const dir = yield* tempDir;
        const input = join(dir, "pl.jsonl");
        const out = join(dir, "pl.sqlite");
        yield* Effect.promise(() => writeFile(input, text));
        yield* Effect.promise(() => writeFile(out, "the old dictionary"));

        const error = yield* Effect.flip(
          importWiktextract({ lang: "pl", input, out, force: true }),
        );

        assert.include(error.message, 'no "pl" entry');
        assert.strictEqual(
          yield* Effect.promise(() => readFile(out, "utf8")),
          "the old dictionary",
        );
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );
  }

  it.effect("writes nothing when there was no dictionary", () =>
    Effect.gen(function* () {
      const dir = yield* tempDir;
      const input = join(dir, "pl.jsonl");
      const out = join(dir, "pl.sqlite");
      yield* Effect.promise(() => writeFile(input, ""));

      yield* Effect.flip(importWiktextract({ lang: "pl", input, out }));

      assert.isFalse(existsSync(out));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
