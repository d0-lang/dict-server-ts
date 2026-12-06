import type { ContextRules } from "./contextRules.ts";
import type { TokenInfo } from "./forms.ts";
import { endsClause, type Token } from "./tokenize.ts";

type Info = (key: string) => TokenInfo;

type Rules = Pick<
  ContextRules,
  | "conjunctions"
  | "reflexiveSubjects"
  | "imperativeReflexives"
  | "imperativeStem"
>;

/**
 * The first and last context word of the part of its clause the word at `i`
 * stands in: up to a clause break or one of `conjunctions`, which opens the
 * next part (`ich mache das | und das freut mich`).
 */
export const partOf = (
  tokens: ReadonlyArray<Token>,
  conjunctions: ReadonlySet<string>,
  i: number,
): readonly [number, number] => {
  let start = i;
  while (
    start > 0 &&
    !tokens[start]!.breakBefore &&
    !conjunctions.has(tokens[start]!.key)
  ) {
    start--;
  }
  let end = i;
  while (!endsClause(tokens, end, conjunctions)) end++;
  return [start, end];
};

/**
 * Where the subject of the word at `i` may stand: its part of the clause
 * (`partOf`), and where that part opens with a conjunction and its verb, the
 * part before it too, whose subject it shares (`ich stehe auf und freue
 * mich`, not `ich mache das und das freut mich`).
 */
const subjectPart = (
  tokens: ReadonlyArray<Token>,
  info: Info,
  conjunctions: ReadonlySet<string>,
  i: number,
): readonly [number, number] => {
  let [start, end] = partOf(tokens, conjunctions, i);
  while (
    start > 0 &&
    !tokens[start]!.breakBefore &&
    conjunctions.has(tokens[start]!.key) &&
    tokens[start + 1] !== undefined &&
    info(tokens[start + 1]!.key).verb
  ) {
    [start] = partOf(tokens, conjunctions, start - 1);
  }
  return [start, end];
};

/**
 * The verb `verb` opening a clause with `pronoun` after it is its stem + one
 * of `imperativeStem.notEndings`, so a question or statement, not the
 * imperative (`Freut dich das?`, `Freut er dich?`; `Freu dich!`, `Halt dich
 * fest!`).
 */
const notImperative = (
  rules: Rules,
  info: Info,
  verb: string,
  pronoun: string,
): boolean => {
  const stem = rules.imperativeStem;
  if (stem === undefined || !stem.pronouns.has(pronoun)) return false;
  return [...info(verb).lemmas].some((lemma) => {
    const ending = stem.infinitiveEndings.find((e) => lemma.endsWith(e));
    if (ending === undefined) return false;
    const base = lemma.slice(0, lemma.length - ending.length);
    return stem.notEndings.some((e) => verb === base + e);
  });
};

/**
 * The reflexive pronoun at `at` is one: `sich`, or one that is also a plain
 * object with its subject where the subject may stand (`subjectPart`: `ich
 * freue mich`, not `das freut mich`), or one an imperative takes, with the
 * imperative opening its part of the clause (`Freu dich!`, not `Freut dich
 * das?`).
 */
export const reflexiveAgrees = (
  tokens: ReadonlyArray<Token>,
  info: Info,
  rules: Rules,
  at: number,
): boolean => {
  const { key } = tokens[at]!;
  const subjects = rules.reflexiveSubjects.get(key);
  if (subjects === undefined) return true;
  const [start, end] = subjectPart(tokens, info, rules.conjunctions, at);
  for (let i = start; i <= end; i++) {
    if (subjects.has(tokens[i]!.key)) return true;
  }
  if (!rules.imperativeReflexives.has(key)) return false;
  const [own] = partOf(tokens, rules.conjunctions, at);
  const first = rules.conjunctions.has(tokens[own]!.key) ? own + 1 : own;
  const verb = tokens[first];
  return (
    first < at &&
    verb !== undefined &&
    info(verb.key).verb &&
    !notImperative(rules, info, verb.key, key)
  );
};
