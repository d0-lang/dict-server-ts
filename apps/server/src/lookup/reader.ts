import type { Language } from "@dict/core/language";
import { analyzedReader } from "./analyzed/reader.ts";
import type { Reader } from "./common/reader.ts";
import { spacedReader } from "./spaced/reader.ts";

/**
 * The reader of a language (`common/reader.ts`). There are two, and the
 * language's `language.toml` picks one:
 *
 * - `analyzed/`, with an analyzer (`context.analyzer`), for a script without
 *   spaces: the analyzer cuts the sentence into morphemes, and steps tried in
 *   order find the word around the clicked piece.
 * - `spaced/`, for every other language: features find the entries the
 *   sentence adds (phrases, cards, separable verbs...), and those go around
 *   the word's own entries.
 *
 * Both start from the word's own entries (`word/`). Neither imports the other
 * (`paths.test.ts`), so a change for one kind of language can't reach the
 * other.
 */
export const readerFor = (language: Language): Reader =>
  language.context.analyzer !== undefined ? analyzedReader : spacedReader;
