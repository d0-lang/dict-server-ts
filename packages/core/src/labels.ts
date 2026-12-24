import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { LANGUAGES_DIR, type Language } from "./language.ts";

/**
 * What the labels next to a headword mean (`pf` "perfective"), for the
 * protocol's `/v1/get-labels`. Written in the pair's target language, kept
 * with the language data:
 *
 * - `languages/labels.<target>.toml`: a name for each label every language
 *   shares (`m`, `anim`, `pf`), in that target language;
 * - `languages/<code>/labels.toml`: the language's own longer texts, and any
 *   name it says differently, in its record's `target`; a pair in another
 *   target (`pairs`) has them in `labels.<target>.toml` beside it (`lv_lv`:
 *   `languages/lv/labels.lv.toml`). A key there may give only `text`.
 *
 * Each file is a table per label string, as an entry's `labels` shows it
 * (`[pf]`, `["impf/pf"]`).
 */

/** `name` at most 60 characters, `text` at most 1000 (UTF-16 code units), as the protocol allows. */
const MAX_NAME = 60;
const MAX_TEXT = 1000;
const Name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(MAX_NAME),
);
const Text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(MAX_TEXT),
);

export const LabelExplanation = Schema.Struct({
  name: Name,
  text: Schema.optionalKey(Text),
});
export type LabelExplanation = typeof LabelExplanation.Type;

const DefaultsFile = Schema.Record(Schema.String, LabelExplanation);
const LanguageFile = Schema.Record(
  Schema.String,
  Schema.Struct({
    name: Schema.optionalKey(Name),
    text: Schema.optionalKey(Text),
  }),
);

/** Label string -> its explanation. */
export type Labels = Readonly<Record<string, LabelExplanation>>;

export const defaultLabelsFile = (target: string, dir = LANGUAGES_DIR) =>
  join(dir, `labels.${target}.toml`);

/** The language's own labels file for `target`, `undefined` for its record's own (`labels.toml`). */
export const languageLabelsFile = (
  code: string,
  dir = LANGUAGES_DIR,
  target?: string,
) =>
  join(
    dir,
    code,
    target === undefined ? "labels.toml" : `labels.${target}.toml`,
  );

const readToml = <S extends Schema.Top & { readonly DecodingServices: never }>(
  schema: S,
  file: string,
): S["Type"] | undefined => {
  if (!existsSync(file)) return undefined;
  try {
    return Schema.decodeUnknownSync(schema)(
      Bun.TOML.parse(readFileSync(file, "utf8")),
      { onExcessProperty: "error" },
    );
  } catch (cause) {
    throw new Error(
      `${file}: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
};

/**
 * The explanations a language's labels have: the target language's names,
 * with the language's own file over them. Throws when a file is invalid, or
 * when the language's file gives a label no name and the defaults have none.
 */
export const readLabels = (language: Language, dir = LANGUAGES_DIR): Labels => {
  const defaults = readToml(
    DefaultsFile,
    defaultLabelsFile(language.target, dir),
  );
  // `pairs` may also have settings of the record's own pair (`[pairs.en]` of
  // Arabic), whose texts are in `labels.toml`.
  const pairFile = languageLabelsFile(language.code, dir, language.target);
  const ownFile =
    language.target in language.pairs && existsSync(pairFile)
      ? pairFile
      : languageLabelsFile(language.code, dir);
  const own = readToml(LanguageFile, ownFile);
  const labels: Record<string, LabelExplanation> = { ...defaults };
  for (const [label, entry] of Object.entries(own ?? {})) {
    const name = entry.name ?? defaults?.[label]?.name;
    if (name === undefined) {
      throw new Error(
        `${ownFile}: "${label}" has no name, and ${defaultLabelsFile(language.target, dir)} has none either`,
      );
    }
    const text = entry.text ?? defaults?.[label]?.text;
    labels[label] = text === undefined ? { name } : { name, text };
  }
  return labels;
};

/**
 * The explanation of a label string. A combined one the files don't list
 * (`m/f`, several values of one feature) is named by its parts, joined with
 * "or" (`masculine or feminine`, `masculine, feminine or neuter`), when each
 * part has a name and the result fits.
 */
export const explainLabel = (
  labels: Labels,
  label: string,
): LabelExplanation | undefined => {
  const listed = labels[label];
  if (listed !== undefined) return listed;
  const parts = label.split("/");
  if (parts.length < 2) return undefined;
  const names = parts.map((part) => labels[part]?.name);
  if (names.some((name) => name === undefined)) return undefined;
  const name = `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
  return name.length <= 60 ? { name } : undefined;
};

/** The labels a set joins into one (`formGrammar.tagged`): what stands before them, and each. */
export type JoinedLabels = {
  readonly prefix: string;
  readonly parts: ReadonlySet<string>;
};

/** The language's joined labels. */
export const joinedLabels = (language: Language): ReadonlyArray<JoinedLabels> =>
  (language.formGrammar?.tagged ?? []).flatMap((set) =>
    set.joined
      ? [
          {
            prefix: set.prefix,
            parts: new Set(
              Object.values(set.tags).flatMap((label) => label.split("/")),
            ),
          },
        ]
      : [],
  );

/**
 * The explanation of a form's case label (`readingLabels`): `gen sg` is
 * "genitive singular", from the names of `form:gen` and `form:sg`, with the
 * case's text; merged cases are named together, without a text
 * (`gen/dat sg`: "genitive or dative singular"), or, past 60 characters,
 * counted, with their names as the text; a label with no case (`past
 * participle`, `indeclinable`) is `form:` and the label, and one of a
 * set of `joined` labels (`who: I/he/she`, `formGrammar.tagged`) is named and
 * explained by its parts. Undefined when a part has no name.
 */
export const explainFormLabel = (
  labels: Labels,
  label: string,
  joined: ReadonlyArray<JoinedLabels> = [],
): LabelExplanation | undefined => {
  // A label with no case is named whole (`past participle`).
  const whole = labels[`form:${label}`];
  if (whole !== undefined) return whole;
  for (const set of joined) {
    if (!label.startsWith(set.prefix)) continue;
    const parts = label.slice(set.prefix.length).split("/");
    if (!parts.every((part) => set.parts.has(part))) continue;
    const known = parts.flatMap((part) => labels[`form:${part}`] ?? []);
    if (known.length < parts.length) return undefined;
    const names = known.map((part) => part.name);
    const text = [...new Set(known.flatMap((part) => part.text ?? []))].join(
      " ",
    );
    const all = [names.slice(0, -1).join(", "), names.at(-1)]
      .filter((part) => part !== "")
      .join(" or ");
    const name = `${set.prefix}${all}`;
    return {
      name: name.length <= MAX_NAME ? name : label,
      ...(text !== "" && text.length <= MAX_TEXT ? { text } : {}),
    };
  }
  const [kase = "", number] = label.split(" ");
  const cases = kase.split("/");
  const caseNames = cases.map((part) => labels[`form:${part}`]?.name);
  const numberName = number === undefined ? "" : labels[`form:${number}`]?.name;
  if (caseNames.some((name) => name === undefined) || numberName === undefined)
    return undefined;
  const caseName =
    caseNames.length === 1
      ? caseNames[0]!
      : `${caseNames.slice(0, -1).join(", ")} or ${caseNames.at(-1)}`;
  const full = numberName === "" ? caseName : `${caseName} ${numberName}`;
  if (full.length <= 60) {
    const text = cases.length === 1 ? labels[`form:${kase}`]?.text : undefined;
    return text === undefined ? { name: full } : { name: full, text };
  }
  // Past the protocol's limit, many cases are counted and named in the text
  // (`muzeum`: "same form in 6 cases, singular"); one is the label as it is.
  if (cases.length === 1) return { name: label };
  const count = `same form in ${cases.length} cases`;
  return {
    name: numberName === "" ? count : `${count}, ${numberName}`,
    text: `${full[0]!.toUpperCase()}${full.slice(1)}.`,
  };
};
