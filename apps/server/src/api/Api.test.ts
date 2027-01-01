import { assert, layer } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpApiTest } from "effect/http-api";
import { HttpServer } from "effect/http";
import { Api } from "./Api.ts";
import { dictHandlersMemory } from "../http/testing.ts";

// Without legal texts, as this client names none.
const HandlersLayer = Layer.mergeAll(
  dictHandlersMemory({ includeLegal: false }),
  HttpServer.layerServices,
);
const makeClient = HttpApiTest.groups(Api, ["dict"]);

layer(HandlersLayer)("DictApi", (it) => {
  it.effect("returns the Ed25519 public key", () =>
    Effect.gen(function* () {
      const client = yield* makeClient;
      const key = yield* client.dict.getKey();
      assert.isString(key.key);
      assert.isAbove(key.key.length, 0);
    }),
  );

  it.effect("echoes X-Nonce in metadata", () =>
    Effect.gen(function* () {
      const client = yield* makeClient;
      const meta = yield* client.dict.getMeta({
        headers: { "x-nonce": "startup-1" },
      });
      const body = "body" in meta ? meta.body : meta;
      assert.strictEqual(body.nonce, "startup-1");
      if ("new_source" in body) return assert.fail("answered a move");
      assert.strictEqual(body.name, "dict poc");
      assert.deepStrictEqual(body.languages, ["de_en"]);
    }),
  );

  it.effect("looks up a word in the protocol's shape", () =>
    Effect.gen(function* () {
      const client = yield* makeClient;
      const result = yield* client.dict.lookup({
        payload: { word: "Mutter", lang: "de_en" },
      });
      // One entry per headword, its meanings as senses.
      assert.deepStrictEqual(
        result.entries.map((e) => [e.lemma, e.senses.map((s) => s.glosses)]),
        [["die Mutter", [["mother"], ["nut (for a bolt)"]]]],
      );
    }),
  );
});
