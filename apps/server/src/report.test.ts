import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit } from "effect";
import { reportUrl } from "./report.ts";

describe("reportUrl", () => {
  it.effect("keeps an https URL as written", () =>
    Effect.gen(function* () {
      const url =
        "https://github.com/d0-lang/dict-server-ts/issues/new?template=word.yml";
      assert.strictEqual(yield* reportUrl(url), url);
    }),
  );

  it.effect("names the server's release as `version`", () =>
    Effect.gen(function* () {
      assert.strictEqual(
        yield* reportUrl(
          "https://report.dadict.com/server/word",
          "v0.3.0-rc.1",
        ),
        "https://report.dadict.com/server/word?version=v0.3.0-rc.1",
      );
      assert.strictEqual(
        yield* reportUrl(
          "https://github.com/d0-lang/dict-server-ts/issues/new?template=word.yml",
          "v0.2.1",
        ),
        "https://github.com/d0-lang/dict-server-ts/issues/new?template=word.yml&version=v0.2.1",
      );
    }),
  );

  it.effect("keeps a `version` the URL already names", () =>
    Effect.gen(function* () {
      const url = "https://report.dadict.com/server/rc?version=v0.3.0-rc.1";
      assert.strictEqual(yield* reportUrl(url, "v0.3.0-rc.2"), url);
    }),
  );

  it.effect("is undefined when unset", () =>
    Effect.gen(function* () {
      assert.isUndefined(yield* reportUrl(undefined));
    }),
  );

  it.effect("fails on anything but an absolute https URL", () =>
    Effect.gen(function* () {
      for (const value of [
        "http://example.org/report",
        "ftp://example.org/report",
        "/issues/new",
        "example.org/report",
        "javascript:alert(1)",
      ]) {
        const exit = yield* Effect.exit(reportUrl(value));
        assert.isTrue(Exit.isFailure(exit), value);
      }
    }),
  );
});
