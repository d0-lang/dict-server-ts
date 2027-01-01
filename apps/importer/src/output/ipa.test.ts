import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "../Importer.ts";

/** `lemma: IPA` of every entry imported from `lines` of `lang`. */
const ipaOf = (lang: string, lines: ReadonlyArray<object>) =>
  Effect.gen(function* () {
    const dir = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "dict-import-"))),
      (path) =>
        Effect.promise(() => rm(path, { recursive: true, force: true })),
    );
    const input = join(dir, `${lang}.jsonl`);
    const out = join(dir, `${lang}_en.sqlite`);
    const text = lines.map((line) =>
      JSON.stringify({ lang_code: lang, ...line }),
    );
    yield* Effect.promise(() => writeFile(input, `${text.join("\n")}\n`));
    yield* importWiktextract({ constructions: [], lang, input, out });
    const db = new Database(out, { readonly: true });
    const rows = db
      .query<{ lemma: string; value: string }, []>(
        `SELECT e.lemma, p.value FROM entries e JOIN pronunciations p ON p.entry_id = e.id
         WHERE p.kind = 'ipa' ORDER BY e.id, p.idx`,
      )
      .all();
    db.close();
    return rows.map(({ lemma, value }) => `${lemma}: ${value}`);
  });

describe("an entry of several lines", () => {
  const mandarin = ["Mandarin", "Standard-Chinese"];
  const character = (gloss: string, ipa: string) => ({
    word: "招",
    pos: "character",
    senses: [{ glosses: [gloss] }],
    sounds: [{ ipa, tags: mandarin }],
  });

  it.effect("has the first line's IPA", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* ipaOf("zh", [
          character("to beckon", "/ʈ͡ʂɑʊ̯⁵⁵/"),
          character("to lift up", "/t͡ɕʰi̯ɑʊ̯³⁵/"),
        ]),
        ["招: /ʈ͡ʂɑʊ̯⁵⁵/"],
      );
    }),
  );

  it.effect("has its own page's, not its verb's, as a reflexive", () =>
    Effect.gen(function* () {
      const page = (
        word: string,
        ipa: string,
        senses: ReadonlyArray<object>,
      ) => ({ word, pos: "verb", senses, sounds: [{ ipa }] });
      const ipa = yield* ipaOf("it", [
        page("rompere", "/ˈrom.pe.re/", [
          { glosses: ["to break"], tags: ["transitive"] },
          {
            glosses: ["to break down"],
            raw_glosses: ["(reflexive) to break down"],
            tags: ["reflexive"],
          },
        ]),
        page("rompersi", "/ˈrom.per.si/", [{ glosses: ["to be fed up"] }]),
      ]);
      assert.deepStrictEqual(ipa, [
        "rompere: /ˈrom.pe.re/",
        "rompersi: /ˈrom.per.si/",
      ]);
    }),
  );
});
