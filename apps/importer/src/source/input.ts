import { stat } from "node:fs/promises";
import { Effect, Stream } from "effect";
import { ImportError, importFailure } from "../errors.ts";

export const isUrl = (input: string) => /^https?:\/\//.test(input);

const isGzipped = (input: string) => /\.gz($|\?)/.test(input);

const gunzip = (body: ReadableStream<Uint8Array>) =>
  body.pipeThrough(
    new DecompressionStream("gzip") as ReadableWritablePair<
      Uint8Array,
      Uint8Array
    >,
  );

const openLocalFile = (path: string) =>
  Effect.tryPromise({
    try: () => stat(path),
    catch: importFailure(`cannot open ${path}`),
  }).pipe(Effect.map(() => Bun.file(path).stream()));

const openUrl = (url: string) =>
  Effect.tryPromise({
    try: () => fetch(url),
    catch: importFailure(`reading ${url}`),
  }).pipe(
    Effect.flatMap((response) =>
      response.ok && response.body !== null
        ? Effect.succeed(response.body)
        : Effect.fail(
            new ImportError({ message: `GET ${url}: HTTP ${response.status}` }),
          ),
    ),
  );

/** All bytes of a local file or URL at once (a zip, which is read from its end). */
export const readInput = (
  input: string,
): Effect.Effect<Uint8Array, ImportError> =>
  Effect.tryPromise({
    try: async () => {
      if (!isUrl(input)) return await Bun.file(input).bytes();
      const response = await fetch(input);
      if (!response.ok)
        throw new Error(`GET ${input}: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    catch: importFailure(`reading ${input}`),
  });

/** Bytes of a local file or URL, gunzipped when the name ends in `.gz`. */
export const openInput = (
  input: string,
): Stream.Stream<Uint8Array, ImportError> =>
  Stream.unwrap(
    (isUrl(input) ? openUrl(input) : openLocalFile(input)).pipe(
      Effect.map((body) =>
        Stream.fromReadableStream({
          evaluate: () => (isGzipped(input) ? gunzip(body) : body),
          onError: importFailure(`reading ${input}`),
        }),
      ),
    ),
  );
