import { assert, describe, it } from "@effect/vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * The two readers (`reader.ts`): `analyzed/`, for a script without spaces,
 * and `spaced/`, for a language written with spaces. Each may use `word/`
 * and `common/`, never the other's code, and `word/` and `common/` use
 * neither, so a change for one kind of language can't reach the other. Only
 * `reader.ts` picks a reader, and `Dictionaries.ts` loads what each needs at
 * startup.
 */
const LOOKUP = import.meta.dirname;
const READERS = ["analyzed/", "spaced/"] as const;
const SHARED = ["word/", "common/"];
const PICKERS = ["reader.ts", "Dictionaries.ts"];

const readerOf = (file: string) =>
  READERS.find((reader) => file.startsWith(reader));

const sources = (dir: string): Array<string> =>
  readdirSync(join(LOOKUP, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
      ? [path]
      : [];
  });

const IMPORT = /^(?:import|export)[^"']*from\s+["']([^"']+)["']/gm;

describe("lookup paths", () => {
  it("keeps the two readers apart, and what they share out of either", () => {
    const wrong: Array<string> = [];
    for (const file of sources(".")) {
      if (PICKERS.includes(file)) continue;
      const own = readerOf(file);
      const shared = SHARED.some((dir) => file.startsWith(dir));
      const text = readFileSync(join(LOOKUP, file), "utf8");
      for (const [, spec] of text.matchAll(IMPORT)) {
        if (!spec!.startsWith(".")) continue;
        const target = relative(LOOKUP, resolve(LOOKUP, dirname(file), spec!));
        const other = readerOf(target);
        if (other === undefined) continue;
        if ((shared || own !== undefined) && other !== own) {
          wrong.push(`${file} -> ${target}`);
        }
      }
    }
    assert.deepStrictEqual(wrong, []);
  });
});
