import { assert, describe, it } from "@effect/vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverLanguages } from "./config.ts";

describe("discoverLanguages", () => {
  it("lists the pairs with a dictionary file, sorted", () => {
    const dir = mkdtempSync(join(tmpdir(), "dict-config-"));
    try {
      for (const file of [
        "pl_en.sqlite",
        "de_en.sqlite",
        "de_en.sqlite.tmp",
        "identity.json",
        "notes.sqlite",
      ]) {
        writeFileSync(join(dir, file), "");
      }
      mkdirSync(join(dir, "raw"));
      assert.deepStrictEqual(discoverLanguages(dir), ["de_en", "pl_en"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("is empty when the directory doesn't exist", () => {
    assert.deepStrictEqual(discoverLanguages("/nonexistent/dict-data"), []);
  });
});

describe("EXPLAIN", () => {
  /** What `config.ts`, or a bundle of it, says of a server with this environment. */
  const explain = (file: string, env: Record<string, string>) => {
    const { DICT_RELEASE: _, EXPLAIN: __, ...rest } = process.env;
    const { stdout, stderr } = Bun.spawnSync({
      cmd: [
        "bun",
        "--no-env-file",
        "-e",
        `console.log((await import(${JSON.stringify(file)})).loadConfig().explain)`,
      ],
      env: { ...rest, ...env },
    });
    return `${stdout}${stderr}`.trim();
  };
  const source = join(import.meta.dirname, "config.ts");

  it("prints sentences only where asked, and not where a release is named", () => {
    assert.strictEqual(explain(source, { EXPLAIN: "1" }), "true");
    assert.strictEqual(explain(source, {}), "false");
    for (const release of ["v1.0.0", "", " "]) {
      const env = { EXPLAIN: "1", DICT_RELEASE: release };
      assert.strictEqual(explain(source, env), "false");
    }
  });

  it("can't in the one file a release image runs, whatever its environment", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dict-bundle-"));
    try {
      const { success } = await Bun.build({
        entrypoints: [source],
        target: "bun",
        outdir: dir,
      });
      assert.isTrue(success);
      const bundle = join(dir, "config.js");
      assert.strictEqual(explain(bundle, { EXPLAIN: "1" }), "false");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
