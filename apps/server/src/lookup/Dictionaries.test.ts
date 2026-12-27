import { assert, describe, it, vi } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppConfig, loadConfig } from "../config.ts";
import { PL_SAMPLE } from "@dict/importer/fixtures";
import { importWiktextract } from "@dict/importer/Importer";
import { Dictionaries } from "./Dictionaries.ts";

describe("Dictionaries", () => {
  it.effect("prints what is looked up only when it explains", () =>
    Effect.gen(function* () {
      const dir = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "dict-files-"))),
        (dir) => Effect.promise(() => rm(dir, { recursive: true })),
      );
      yield* importWiktextract({
        lang: "pl",
        input: PL_SAMPLE,
        out: join(dir, "pl_en.sqlite"),
      });
      const printed = (explain: boolean) =>
        Effect.gen(function* () {
          const dictionaries = yield* Dictionaries;
          const log = vi.spyOn(console, "log").mockImplementation(() => {});
          dictionaries.lookup("pl_en", "psa", "Mam psa.");
          const lines = log.mock.calls.flat().join("\n");
          log.mockRestore();
          return lines;
        }).pipe(
          Effect.provide(
            Dictionaries.layer(dir).pipe(
              Layer.provide(
                Layer.succeed(AppConfig, {
                  ...loadConfig(),
                  languages: ["pl_en"],
                  explain,
                }),
              ),
            ),
          ),
        );
      assert.strictEqual(yield* printed(false), "");
      assert.include(yield* printed(true), 'psa in "Mam psa."');
    }).pipe(Effect.scoped),
  );

  it.effect("looks words up in the file of a listed pair", () =>
    Effect.gen(function* () {
      const dir = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "dict-files-"))),
        (dir) => Effect.promise(() => rm(dir, { recursive: true })),
      );
      yield* importWiktextract({
        lang: "pl",
        input: PL_SAMPLE,
        out: join(dir, "pl_en.sqlite"),
      });
      yield* Effect.gen(function* () {
        const dictionaries = yield* Dictionaries;
        assert.deepStrictEqual(
          dictionaries.lookup("pl_en", "PSA").entries.map((e) => e.lemma),
          // the dog (animate) and the chaff stick (inanimate) are two words
          ["pies", "pies"],
        );
        assert.deepStrictEqual(dictionaries.lookup("pl_en", "nope"), {
          entries: [],
        });
      }).pipe(
        Effect.provide(
          Dictionaries.layer(dir).pipe(
            Layer.provide(
              Layer.succeed(AppConfig, {
                ...loadConfig(),
                languages: ["pl_en"],
              }),
            ),
          ),
        ),
      );
    }).pipe(Effect.scoped),
  );
});
