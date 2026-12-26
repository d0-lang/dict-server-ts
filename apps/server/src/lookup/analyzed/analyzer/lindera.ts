import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { type AnalyzerSettings, hasPos, type Piece } from "./morpheme.ts";

/**
 * Lindera, compiled to WebAssembly with its dictionary inside (`unidic`,
 * `ipadic`, `ko-dic`, `cc-cedict`): a sentence cut into pieces with Lindera's
 * tags, reading and base forms. Each dictionary is loaded once
 * (`loadLindera`) and stays loaded: UniDic takes about a second and 600 MB.
 */

/** The npm package that holds each Lindera dictionary. Only installed ones load. */
export type LinderaDictionary = Exclude<
  AnalyzerSettings["dictionary"],
  "kiwi" | "words"
>;

const PACKAGES: Record<LinderaDictionary, string> = {
  unidic: "lindera-wasm-unidic",
  ipadic: "lindera-wasm-ipadic",
  "ko-dic": "lindera-wasm-ko-dic",
  "cc-cedict": "lindera-wasm-cc-cedict",
};

type Lindera = {
  readonly initSync: (module: { module: Uint8Array }) => unknown;
  readonly TokenizerBuilder: new () => {
    setDictionary(uri: string): void;
    setMode(mode: string): void;
    build(): {
      tokenize(text: string): Array<{
        readonly surface: string;
        readonly byte_start: number;
        readonly byte_end: number;
        readonly details: ReadonlyArray<string>;
        free(): void;
      }>;
    };
  };
};

const require = createRequire(import.meta.url);
const tokenizers = new Map<
  string,
  ReturnType<InstanceType<Lindera["TokenizerBuilder"]>["build"]>
>();

/** The dictionary's tokenizer, loaded the first time. */
export const loadLindera = (dictionary: LinderaDictionary) => {
  const cached = tokenizers.get(dictionary);
  if (cached !== undefined) return cached;
  const name = PACKAGES[dictionary];
  const lindera = require(name) as Lindera;
  const file = name.replace(/-/g, "_");
  lindera.initSync({
    module: readFileSync(require.resolve(`${name}/${file}_bg.wasm`)),
  });
  const builder = new lindera.TokenizerBuilder();
  builder.setDictionary(`embedded://${dictionary}`);
  builder.setMode("normal");
  const tokenizer = builder.build();
  tokenizers.set(dictionary, tokenizer);
  return tokenizer;
};

/** UTF-16 index of every UTF-8 byte offset of `text` that starts a character, and of its end. */
const utf16At = (text: string): Map<number, number> => {
  const at = new Map<number, number>();
  let bytes = 0;
  let index = 0;
  for (const ch of text) {
    at.set(bytes, index);
    const code = ch.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    index += ch.length;
  }
  at.set(bytes, index);
  return at;
};

/**
 * A Lindera morpheme's base forms, from `baseFields`, each with the part of
 * speech it is the base of. UniDic's lemma may carry a gloss for loanwords
 * (`ダイヤ-diagram`).
 */
const linderaBases = (
  details: ReadonlyArray<string>,
  pos: string,
  settings: AnalyzerSettings,
): ReadonlyArray<{ readonly base: string; readonly pos: string }> =>
  settings.baseFields
    .map((field) => details[field]?.split("-")[0] ?? "")
    .filter((base) => base !== "" && base !== "*")
    .map((base) => ({ base, pos }));

/** Whether the base form is the lemma with its ending changed as the rule says (`読む`, `読める`). */
const isDerived = (
  rule: AnalyzerSettings["derivedLabels"][number],
  details: ReadonlyArray<string>,
): boolean => {
  const lemma = details[rule.lemma] ?? "";
  const base = details[rule.base] ?? "";
  // The lemma may be spelled otherwise (`見付ける`), so only the endings count.
  return rule.endings.some((ending) => {
    const [from, to] = ending.split("|") as [string, string];
    return lemma.endsWith(from) && base.endsWith(to);
  });
};

/** Lindera's tokens of `text` as pieces, placed from `from`, read as `settings` says. */
export const linderaPieces = (
  settings: AnalyzerSettings,
  text: string,
  from: number,
): ReadonlyArray<Piece> => {
  const tokenizer = loadLindera(settings.dictionary as LinderaDictionary);
  const offsets = utf16At(text);
  return tokenizer.tokenize(text).map((token) => {
    const { details } = token;
    const pos = details
      .slice(0, 4)
      .filter((tag) => tag !== "*" && tag !== "")
      .join("-");
    const reading =
      settings.readingField === undefined
        ? undefined
        : details[settings.readingField];
    const labels = [
      ...settings.derivedLabels.flatMap((rule) =>
        isDerived(rule, details) ? [rule.label] : [],
      ),
      ...settings.formLabels.flatMap((rule) =>
        rule.values.includes(details[rule.field] ?? "") &&
        (rule.pos === undefined || hasPos(pos, rule.pos))
          ? [rule.label]
          : [],
      ),
    ];
    const piece: Piece = {
      ...(reading !== undefined && reading !== "" && reading !== "*"
        ? { reading }
        : {}),
      ...(labels.length > 0 ? { labels } : {}),
      surface: token.surface,
      start: from + (offsets.get(token.byte_start) ?? 0),
      end: from + (offsets.get(token.byte_end) ?? text.length),
      pos,
      parts: linderaBases(details, pos, settings),
    };
    token.free();
    return piece;
  });
};
