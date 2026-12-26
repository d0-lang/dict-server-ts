import { assert, describe, it } from "@effect/vitest";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONSTRUCTION_LABEL, readConstructions } from "./constructions.ts";
import { FEATURE_LABELS } from "./features.ts";
import {
  explainFormLabel,
  explainLabel,
  joinedLabels,
  languageLabelsFile,
  readLabels,
} from "./labels.ts";
import {
  decodeLanguage,
  languageCodes,
  readLanguage,
  readPairLanguage,
} from "./language.ts";

const SINGLE = new Set(Object.values(FEATURE_LABELS));

describe("label explanations", () => {
  it("name every label for English glosses", () => {
    const labels = readLabels(
      decodeLanguage({ code: "xx", name: "X", target: "en" }),
    );
    for (const label of SINGLE) {
      assert.isDefined(labels[label]?.name, label);
    }
  });

  it("read every language's file, which lists only labels that exist", () => {
    for (const code of languageCodes()) {
      const language = readLanguage(code);
      // Labels the lookup adds to a form (`て form`, `ば form`).
      const forms = new Set([
        ...(language.context.analyzer?.formEndings ?? []).map(
          (ending) => ending.label,
        ),
        ...(language.context.analyzer?.formLabels ?? []).map(
          (rule) => rule.label,
        ),
        ...(language.context.analyzer?.derivedLabels ?? []).map(
          (rule) => rule.label,
        ),
        // And to a plain verb whose reflexive's form opens with `se`.
        ...(language.context.impersonal === undefined
          ? []
          : [language.context.impersonal.label]),
        // And to a construction card's entry.
        ...(readConstructions(code) !== undefined ? [CONSTRUCTION_LABEL] : []),
      ]);
      const labels = readLabels(language);
      // A language's own spellings of feature labels (`-ot`).
      const spelled = new Set(Object.values(language.headword.labelSpellings));
      // The parts a form's case label is named by (`form:gen`).
      const formParts = new Set(
        [
          ...Object.values(language.formGrammar?.cases ?? {}),
          ...Object.values(language.formGrammar?.numbers ?? {}),
          // And its labels with no case (`plural`).
          ...(language.formGrammar?.tagged ?? []).flatMap((set) => [
            ...Object.values(set.tags).flatMap((label) =>
              set.joined
                ? label.split("/")
                : [label, `${set.partly ?? ""}${label}`],
            ),
            ...(set.lemma === undefined ? [] : [set.lemma]),
          ]),
        ].map((part) => `form:${part}`),
      );
      for (const label of Object.keys(labels)) {
        assert.isTrue(
          forms.has(label) ||
            spelled.has(label) ||
            formParts.has(label) ||
            // Names every language may use, in the shared file.
            (label.startsWith("form:") && labels[label]!.text === undefined) ||
            label.split("/").every((part) => SINGLE.has(part)),
          `${code}: ${label}`,
        );
      }
    }
    // A language's own text, under the shared name.
    assert.deepStrictEqual(readLabels(readLanguage("ru")).pf, {
      name: "perfective",
      text: 'The action is seen as a whole, usually completed. Most verbs come in pairs: писать (impf) and написать (pf). Its present-tense forms speak of the future: сделаю "I will do".',
    });
  });

  it("names a form's case label by its parts", () => {
    const labels = readLabels(readLanguage("ru"));
    assert.strictEqual(
      explainFormLabel(labels, "gen sg")?.name,
      "genitive singular",
    );
    assert.match(explainFormLabel(labels, "gen sg")!.text!, /^Whose/);
    assert.strictEqual(explainFormLabel(labels, "dat")?.name, "dative");
    assert.isUndefined(explainFormLabel(labels, "abl sg"));
    // A label with no case, named whole.
    assert.strictEqual(
      explainFormLabel(readLabels(readLanguage("es")), "past ptcp")?.name,
      "past participle",
    );
    // A name past the protocol's 60 characters is the label itself.
    assert.strictEqual(
      explainFormLabel(
        {
          "form:gen": { name: "g".repeat(55) },
          "form:sg": { name: "singular" },
        },
        "gen sg",
      )?.name,
      "gen sg",
    );
  });

  it("names a combined label by its parts", () => {
    const labels = readLabels(readLanguage("ru"));
    assert.deepStrictEqual(explainLabel(labels, "m/f"), {
      name: "masculine or feminine",
    });
    assert.strictEqual(
      explainLabel(labels, "m/f/n")?.name,
      "masculine, feminine or neuter",
    );
    assert.strictEqual(
      explainLabel(labels, "impf/pf")?.name,
      "imperfective and perfective",
    );
    assert.isUndefined(explainLabel(labels, "m/xyz"));
    assert.isUndefined(explainLabel(labels, "xyz"));
  });

  it("read a pair's own file in its target, which explains what the record's own does", () => {
    const own = readLabels(readLanguage("lv"));
    const pair = readPairLanguage("lv_lv");
    const latvian = readLabels(pair);
    assert.strictEqual(latvian["v."]?.name, "vīriešu dzimte");
    assert.strictEqual(
      latvian["-ošs"]?.name,
      "darāmās kārtas tagadnes divdabis",
    );
    assert.match(latvian["jā-"]?.text ?? "", /^Vajadzības izteiksme/);
    // Each label lv_en explains, as lv_lv spells it, has a Latvian text.
    const { labelSpellings } = pair.headword;
    const valueOf = new Map(
      Object.entries({
        ...FEATURE_LABELS,
        ...readLanguage("lv").headword.labelSpellings,
      }).map(([value, label]) => [label, value]),
    );
    const file = Bun.TOML.parse(
      readFileSync(languageLabelsFile("lv"), "utf8"),
    ) as Record<string, unknown>;
    for (const label of Object.keys(file)) {
      assert.isDefined(own[label], label);
      const value = valueOf.get(label);
      const spelled = (value && labelSpellings[value]) ?? label;
      assert.isDefined(latvian[spelled]?.text, `${label} (${spelled})`);
    }
  });

  it("read labels.toml for a record's own pair that has settings, and need a file for any other", () => {
    assert.match(readLabels(readPairLanguage("ar_en")).m?.text ?? "", /بيت/);
    assert.isDefined(
      readLabels(readPairLanguage("en_en"))[CONSTRUCTION_LABEL]?.text,
    );
    for (const code of languageCodes()) {
      const { pairs, target } = readLanguage(code);
      for (const other of Object.keys(pairs)) {
        if (other === target) continue;
        assert.isTrue(
          existsSync(languageLabelsFile(code, undefined, other)),
          `${code}_${other}`,
        );
      }
    }
  });

  it("rejects texts longer than the protocol allows, and labels with no name", () => {
    const dir = mkdtempSync(join(tmpdir(), "dict-labels-"));
    try {
      const language = decodeLanguage({ code: "xx", name: "X", target: "en" });
      mkdirSync(join(dir, "xx"));
      writeFileSync(join(dir, "labels.en.toml"), `[m]\nname = "masculine"\n`);
      writeFileSync(
        join(dir, "xx", "labels.toml"),
        `[m]\ntext = "${"a".repeat(1001)}"\n`,
      );
      assert.throws(() => readLabels(language, dir));
      writeFileSync(join(dir, "xx", "labels.toml"), `[f]\ntext = "x"\n`);
      assert.throws(() => readLabels(language, dir), /no name/);
      writeFileSync(
        join(dir, "labels.en.toml"),
        `[m]\nname = "${"a".repeat(61)}"\n`,
      );
      writeFileSync(join(dir, "xx", "labels.toml"), "");
      assert.throws(() => readLabels(language, dir));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names and explains a joined label by its parts", () => {
    const labels = readLabels(readLanguage("es"));
    const joined = joinedLabels(readLanguage("es"));
    const label = explainFormLabel(labels, "1st person/3rd person", joined)!;
    assert.strictEqual(
      label.name,
      "1st person (I) or 3rd person (he, she, it)",
    );
    assert.strictEqual(
      explainFormLabel(labels, "2nd person plural", joined)!.name,
      "2nd person plural (you all)",
    );
    assert.include(label.text!, "tengo");
    assert.include(label.text!, "usted");
  });
});
