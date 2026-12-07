import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { compoundModifier } from "./compounds.ts";
import { importRules } from "./languages.ts";
import { transformEntry } from "./transform.ts";
import type { WiktextractEntry } from "../source/wiktextract.ts";

const line = (word: string, ...parts: Array<string>): WiktextractEntry => ({
  word,
  pos: "noun",
  lang_code: "de",
  senses: [{ glosses: ["a gloss"] }],
  etymology_templates: [
    {
      name: "compound",
      args: Object.fromEntries([
        ["1", "de"],
        ...parts.map((part, i) => [String(i + 2), part]),
      ]),
    },
  ],
});

describe("compoundModifier", () => {
  it("reads the first part as the compound writes it, linker included", () => {
    assert.deepStrictEqual(
      compoundModifier(line("Rechtsform", "Recht", "-s-", "Form")),
      { form: "rechts", word: "rechtsform", base: "Recht" },
    );
    assert.deepStrictEqual(compoundModifier(line("Elbufer", "Elbe", "Ufer")), {
      form: "elb",
      word: "elbufer",
      base: "Elbe",
    });
    assert.deepStrictEqual(
      compoundModifier(line("Oberfläche", "ober-", "Fläche")),
      { form: "ober", word: "oberfläche", base: "ober-" },
    );
  });

  it("leaves out what the compound doesn't spell as its parts", () => {
    // The head inflected, a suffix, three parts, a shortened part.
    assert.strictEqual(
      compoundModifier(line("Sperrzäune", "sperren", "Zaun")),
      undefined,
    );
    assert.strictEqual(
      compoundModifier(line("Lesung", "lesen", "-ung")),
      undefined,
    );
    assert.strictEqual(
      compoundModifier(
        line("Grundwasserspiegel", "Grund", "Wasser", "Spiegel"),
      ),
      undefined,
    );
    assert.strictEqual(
      compoundModifier(line("Kripo", "Kriminal", "Polizei")),
      undefined,
    );
  });

  it("is kept only for a language that compounds words", () => {
    const rechtsform = line("Rechtsform", "Recht", "-s-", "Form");
    const de = importRules(readLanguage("de"));
    const ru = importRules(readLanguage("ru"));
    assert.strictEqual(transformEntry(de, rechtsform).modifier?.base, "Recht");
    assert.strictEqual(
      transformEntry(ru, { ...rechtsform, lang_code: "ru" }).modifier,
      undefined,
    );
  });
});
