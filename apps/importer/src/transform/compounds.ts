import { lookupKey } from "@dict/core/lookupKey";
import type { WiktextractEntry } from "../source/wiktextract.ts";

/**
 * A compound's first part as the compound writes it, and the word its
 * etymology says that part is (`Rechtsform` = `Recht` + `-s-` + `Form`:
 * `rechts` is `Recht`). See `modifiers` in `spec/dictionary/README.md`.
 */
export type CompoundModifier = {
  /** `lookupKey` of the first part as written, linker included. */
  readonly form: string;
  /** `lookupKey` of the compound. */
  readonly word: string;
  /** The first part's word, as the etymology spells it (`Recht`, `ober-`). */
  readonly base: string;
};

const TEMPLATES = new Set(["af", "affix", "compound", "com"]);
const isLinker = (part: string) => /^-\p{L}{1,3}-$/u.test(part);
const isWord = (part: string) =>
  part !== "" && !part.startsWith("-") && !part.endsWith("-");
/** A word, or a prefix (`ober-`), whose entry may explain the modifier. */
const isFirst = (part: string) => part !== "" && !part.startsWith("-");

/** A template's arguments, when they are all strings. */
const stringArgs = (
  args: unknown,
): Readonly<Record<string, string>> | undefined =>
  typeof args === "object" &&
  args !== null &&
  Object.values(args).every((v) => typeof v === "string")
    ? (args as Record<string, string>)
    : undefined;

/**
 * The modifier of a two-part compound from its etymology template, when the
 * compound ends in its second part as written (`Sperrzäune` from `Zaun`
 * doesn't). Undefined for anything else.
 */
export const compoundModifier = (
  raw: WiktextractEntry,
): CompoundModifier | undefined => {
  if (/[\s-]/.test(raw.word)) return undefined;
  const template = raw.etymology_templates?.find((t) => TEMPLATES.has(t.name));
  const args = stringArgs(template?.args);
  if (args === undefined || args["1"] !== raw.lang_code) return undefined;
  // Shortened or respelled parts (`alt3`) don't spell what the word contains.
  if (Object.keys(args).some((k) => /^alt\d+$/.test(k))) return undefined;
  const written = Object.entries(args)
    .filter(([k]) => /^\d+$/.test(k) && k !== "1")
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, v]) => v.trim());
  if (written.some((v) => v.includes("<alt:"))) return undefined;
  const parts = written.map((v) => v.replace(/<.*$/s, "").trim());
  // One word of this language each: not shortened (`жоп(а)`), alternatives
  // (`spiel/spielen`), several, or another language's (`fr:national`).
  if (parts.some((p) => /[\s()[\]/]|^[a-z-]+:/.test(p))) return undefined;
  const [first, ...rest] = parts;
  const second = rest.at(-1);
  if (
    first === undefined ||
    second === undefined ||
    !isFirst(first) ||
    !isWord(second) ||
    rest.length > 2 ||
    (rest.length === 2 && !isLinker(rest[0]!))
  ) {
    return undefined;
  }
  const word = lookupKey(raw.word);
  const head = lookupKey(second);
  const base = lookupKey(first.replace(/-$/, ""));
  if (!word.endsWith(head) || word.length <= head.length) return undefined;
  const form = word.slice(0, word.length - head.length);
  // The first part as written starts as its word does (`Rechts|form`, not a
  // respelled or shortened one).
  if ([...form][0] !== [...base][0]) return undefined;
  return { form, word, base: first };
};
