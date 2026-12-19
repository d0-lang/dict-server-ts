import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

const utf8 = new TextEncoder();

/** `value` as JSON, with `X-Signature` over exactly the bytes sent. */
export const signedMetaResponse = Effect.fnUntraced(function* <
  S extends Schema.Codec<unknown, unknown>,
>(
  sign: (body: Uint8Array) => Effect.Effect<string>,
  schema: S,
  value: S["Type"],
) {
  const encoded = yield* Schema.encodeEffect(schema)(value);
  const body = JSON.stringify(encoded);
  const signature = yield* sign(utf8.encode(body));
  return HttpServerResponse.text(body, {
    contentType: "application/json",
    headers: {
      "x-signature": signature,
    },
  });
});
