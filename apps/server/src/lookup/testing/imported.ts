/** Dictionaries for the lookup tests imported from a few lines of a dump. */
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDictionary } from "@dict/core/DictionaryDb";
import { importWiktextract } from "@dict/importer/Importer";

/** A cell of a word's inflection table. */
export const cell = (form: string, ...tags: ReadonlyArray<string>) => ({
  form,
  tags,
  source: "declension",
});

/** The dictionary imported from `lines` of `lang`, with its grammar file. */
export const imported = (lang: string, lines: ReadonlyArray<object>) =>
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
    yield* importWiktextract({
      constructions: [],
      lang,
      input,
      out,
    });
    return yield* openDictionary(out);
  });
