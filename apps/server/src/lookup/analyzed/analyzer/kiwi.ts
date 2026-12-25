import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Piece } from "./morpheme.ts";

/** Kiwi, for Korean (`dictionary = "kiwi"`), compiled to WebAssembly, with its model files. */

const require = createRequire(import.meta.url);

/** A token of Kiwi's analysis: its base form (`듣` for `들`), tag, and UTF-16 span. */
type KiwiToken = {
  readonly str: string;
  readonly tag: string;
  readonly position: number;
  readonly length: number;
};

type Kiwi = { readonly tokenize: (text: string) => ReadonlyArray<KiwiToken> };

/**
 * Where Kiwi's model files are (`bun run kiwi:model` fetches them there):
 * `KIWI_MODEL_DIR`, else `models/kiwi` under the working directory.
 */
const kiwiModelDir = (): string =>
  process.env["KIWI_MODEL_DIR"]?.trim() || "models/kiwi";

const KIWI_FILES = [
  "combiningRule.txt",
  "cong.mdl",
  "contraction.dict",
  "default.dict",
  "dialect.dict",
  "extract.mdl",
  "multi.dict",
  "nounchr.mdl",
  "sj.morph",
  "typo.dict",
];

let kiwi: Kiwi | undefined;
let kiwiLoading: Promise<Kiwi> | undefined;

/** Kiwi with its model, built once. Its WebAssembly loads asynchronously; lookups then tokenize synchronously. */
export const loadKiwi = (): Promise<Kiwi> => {
  kiwiLoading ??= (async () => {
    const { KiwiBuilder } = (await import("kiwi-nlp")) as unknown as {
      readonly KiwiBuilder: {
        create(wasmPath: string): Promise<{
          build(args: Record<string, unknown>): Promise<Kiwi>;
        }>;
      };
    };
    const wasm = join(dirname(require.resolve("kiwi-nlp")), "kiwi-wasm.wasm");
    const builder = await KiwiBuilder.create(wasm);
    const dir = kiwiModelDir();
    const modelFiles = Object.fromEntries(
      KIWI_FILES.map((file) => [
        file,
        new Uint8Array(readFileSync(join(dir, file))),
      ]),
    );
    // No multi-word dictionary: its entries span spaces (백일의 낭군님, a
    // drama's title, as one noun), and a word here ends at a space.
    kiwi = await builder.build({
      modelFiles,
      modelType: "cong",
      loadMultiDict: false,
    });
    return kiwi;
  })();
  return kiwiLoading;
};

/**
 * Kiwi's tokens as pieces of the text: tokens whose spans overlap are one
 * piece, written as the text writes it (`했`: `하` and `었` at one place;
 * `갈`: `가` and `ᆯ`), its tag the parts' joined with `+`.
 */
export const kiwiPieces = (
  text: string,
  from: number,
): ReadonlyArray<Piece> => {
  if (kiwi === undefined) {
    throw new Error("Kiwi is not loaded: call loadAnalyzer first");
  }
  const groups: Array<{ start: number; end: number; tokens: KiwiToken[] }> = [];
  for (const token of kiwi.tokenize(text)) {
    const start = token.position;
    const end = token.position + token.length;
    const last = groups.at(-1);
    // Overlapping tokens are one piece, and so is a token with no span of
    // its own and the one after it: Kiwi gives the copula in 냄새야 as `이`
    // of length 0 before `야`.
    if (
      last !== undefined &&
      (start < last.end || end <= last.start || last.start === last.end)
    ) {
      last.end = Math.max(last.end, end);
      last.tokens.push(token);
    } else {
      groups.push({ start, end, tokens: [token] });
    }
  }
  const piece = (
    start: number,
    end: number,
    tokens: ReadonlyArray<KiwiToken>,
  ): Piece => ({
    surface: text.slice(start, end),
    start: from + start,
    end: from + end,
    pos: tokens.map((token) => token.tag).join("+"),
    parts: tokens.map((token) => ({ base: token.str, pos: token.tag })),
  });
  return groups.map(({ start, end, tokens }) => {
    const whole = piece(start, end, tokens);
    // An ending that shares the stem's last syllable and goes on after it
    // (`만나` + `ᆯ까요`) reads as a piece of its own from there: `만날|까요`.
    const ending = tokens.at(-1)!;
    const stem = tokens.slice(0, -1);
    const at = Math.max(
      ...stem.map((token) => token.position + token.length),
      start,
    );
    return stem.length > 0 &&
      INFLECTED.test(stem.at(-1)!.tag) &&
      ending.tag.startsWith("E") &&
      at > start &&
      ending.position < at &&
      at < end
      ? { ...whole, cut: [piece(start, at, stem), piece(at, end, [ending])] }
      : whole;
  });
};

/**
 * Tags of what an ending is cut from: verbs, adjectives and the endings
 * inside them. Not the copula (`VCP`), which is one word with its ending
 * (`예요`).
 */
const INFLECTED = /^(?:VV|VA|VX|VCN|XSV|XSA|EP)/;
