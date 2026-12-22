/**
 * Whether a definition only says again what another one said, by the words
 * they share: a supplement whose senses come before Wiktionary's
 * (`SupplementEntry.before`) would otherwise show most meanings twice.
 * English definitions only: that is what the one such supplement writes.
 */

/** Words definitions are written with, whatever they define. */
const STOP = new Set(
  "a an the of to in on at for with by from as is it be am are was or and that this which who whom used using something someone somebody one person thing things if you your they their them its not especially usually often etc has have had can when than into any some more most very other another do does make makes made way being like such kind sort".split(
    " ",
  ),
);

/** A word without the endings that don't change what it means (`moving`, `moves`, `move`). */
const stem = (word: string): string =>
  word.replace(/(?:ing|ed|es|s|ly|er)$/u, "").replace(/e$/u, "");

/** The words that say what `gloss` means: not its labels in brackets, nor the word it defines. */
export const definingWords = (
  gloss: string,
  lemma: string,
): ReadonlySet<string> => {
  const own = stem(lemma.toLowerCase());
  return new Set(
    (
      gloss
        .toLowerCase()
        .replace(/\([^)]*\)/gu, " ")
        .match(/\p{L}{3,}/gu) ?? []
    )
      .filter((word) => !STOP.has(word))
      .map(stem)
      .filter((word) => word !== own),
  );
};

/** The share of the shorter definition's words the other must have. */
const REPEATED_SHARE = 0.6;

/** A definition of one word repeats only one about as short (`fair` in "just, fair", not in "to become ill"). */
const MAX_FOR_ONE_WORD = 3;

/** The two definitions (`definingWords`) give one meaning. */
export const isRepeated = (
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): boolean => {
  const fewer = Math.min(a.size, b.size);
  if (fewer === 0) return false;
  if (fewer === 1 && Math.max(a.size, b.size) > MAX_FOR_ONE_WORD) return false;
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / fewer >= REPEATED_SHARE;
};
