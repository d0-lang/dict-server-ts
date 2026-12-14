import { hiragana, inRow, kanaRow } from "@dict/core/kana";
import { inNumerals } from "./numbers.ts";
import type { Settings } from "./words.ts";

/**
 * How a number and the counter after it are read when the dictionary has no
 * entry for the two (`3匹` さんびき, `2026年`, `1センチ`), by the language's
 * `counterReadings`.
 */

type Numerals = NonNullable<Settings["numerals"]>;
type Readings = NonNullable<Settings["counterReadings"]>;

/**
 * The value of a number written in digits or numerals (`1998`, `三百`,
 * `2万`, `二〇二六`), or undefined when it is not one.
 */
export const numberValue = (
  text: string,
  numerals: Numerals,
): number | undefined => {
  const written = inNumerals(text, numerals) ?? text;
  const digits = [...numerals.digits];
  const letters = [...written];
  if (letters.length === 0) return undefined;
  // Written digit by digit (`二〇二六`).
  if (letters.length > 1 && letters.every((l) => digits.includes(l))) {
    return Number(letters.map((l) => digits.indexOf(l)).join(""));
  }
  let total = 0;
  let group = 0;
  let digit: number | undefined;
  let before = "";
  for (const letter of letters) {
    // Two myriads in a row are no number (`億万`, "zillions").
    if (
      numerals.myriads.includes(letter) &&
      numerals.myriads.includes(before)
    ) {
      return undefined;
    }
    before = letter;
    const d = digits.indexOf(letter);
    const unit = numerals.units.indexOf(letter);
    const myriad = numerals.myriads.indexOf(letter);
    if (d >= 0) {
      if (digit !== undefined) return undefined;
      digit = d;
    } else if (unit >= 0) {
      group += (digit ?? 1) * 10 ** (unit + 1);
      digit = undefined;
    } else if (myriad >= 0) {
      group += digit ?? 0;
      total += (group === 0 ? 1 : group) * 10 ** (4 * (myriad + 1));
      group = 0;
      digit = undefined;
    } else {
      return undefined;
    }
  }
  return total + group + (digit ?? 0);
};

/** A numeral of a number as it is read (`三百` as さんびゃく), and the numeral it ends in (`百`). */
type Spoken = { readonly numeral: string; readonly reading: string };

/** How `value` is said, numeral by numeral (`2026`: に|せん|に|じゅう|ろく). */
const spoken = (
  value: number,
  numerals: Numerals,
  readings: Readings,
): ReadonlyArray<Spoken> => {
  const digits = [...numerals.digits];
  if (value === 0)
    return [{ numeral: digits[0]!, reading: readings.digits[0]! }];
  const said: Array<Spoken> = [];
  const groups: Array<number> = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 10000)) {
    groups.push(rest % 10000);
  }
  for (let k = groups.length - 1; k >= 0; k--) {
    const group = groups[k]!;
    if (group === 0) continue;
    for (let p = 3; p >= 1; p--) {
      const d = Math.floor(group / 10 ** p) % 10;
      if (d === 0) continue;
      const unit = numerals.units[p - 1]!;
      const written = (d === 1 ? "" : digits[d]!) + unit;
      said.push({
        numeral: unit,
        reading:
          readings.fused[written] ??
          (d === 1 ? "" : readings.digits[d]!) + readings.units[p - 1]!,
      });
    }
    const ones = group % 10;
    if (ones > 0) {
      said.push({ numeral: digits[ones]!, reading: readings.digits[ones]! });
    }
    if (k > 0) {
      said.push({
        numeral: numerals.myriads[k - 1]!,
        reading: readings.myriads[k - 1]!,
      });
    }
  }
  return said;
};

const KATAKANA = /^[\p{Script=Katakana}ー]+$/u;

/**
 * The readings `exceptions` gives `number` and `counter` (`4時`: よじ,
 * `14時`: じゅうよじ), or undefined when it gives none.
 */
export const exceptionReadings = (
  number: string,
  counter: string,
  numerals: Numerals,
  readings: Readings,
): ReadonlyArray<string> | undefined => {
  const value = numberValue(number, numerals);
  if (value === undefined || !Number.isSafeInteger(value) || value === 0) {
    return undefined;
  }
  const said = spoken(value, numerals, readings);
  const last = said.at(-1)!;
  const exception = readings.exceptions[last.numeral + counter];
  if (exception === undefined) return undefined;
  const before = said
    .slice(0, -1)
    .map((s) => s.reading)
    .join("");
  return exception.map((r) => before + r);
};

/**
 * The readings of `number` and the counter after it, said most first:
 * the number by its numerals, then the counter's reading (`reading`, in
 * either kana), changed where they meet (`joins`, or the pair's own
 * `exceptions`). A counter written in katakana keeps its own sound and is
 * also read after the number unchanged (`1センチ`: いっセンチ, いちセンチ).
 * None when the number is too big or not one.
 */
export const counterReadings = (
  number: string,
  counter: string,
  reading: string,
  numerals: Numerals,
  readings: Readings,
): ReadonlyArray<string> => {
  const value = numberValue(number, numerals);
  if (
    value === undefined ||
    !Number.isSafeInteger(value) ||
    value >= 10 ** (4 * (readings.myriads.length + 1))
  ) {
    return [];
  }
  // A myriad written alone is said alone (`万年` まんねん), with a one
  // only after a digit (`1万`: 一万, いちまん).
  const alone = numerals.myriads.some((m) => number.startsWith(m));
  const said = spoken(value, numerals, readings).map((s, i) =>
    alone && i === 0 && s.reading.startsWith(readings.digits[1]!)
      ? { ...s, reading: s.reading.slice(readings.digits[1]!.length) }
      : s,
  );
  const before = said
    .slice(0, -1)
    .map((s) => s.reading)
    .join("");
  const last = said.at(-1)!;
  const exception = readings.exceptions[last.numeral + counter];
  if (exception !== undefined) return exception.map((r) => before + r);
  // A loanword, or a symbol (`％`), keeps its own sound, and is written in
  // katakana: as it is, or as the analyzer reads it (`キロメートル毎時`).
  const loanword = KATAKANA.test(counter[0] ?? "") || !/[\p{L}]/u.test(counter);
  const written = KATAKANA.test(counter) ? counter : reading;
  const sound = hiragana(reading);
  const row = kanaRow(sound[0] ?? "");
  const plain = last.reading + (loanword ? written : sound);
  for (const [key, become] of Object.entries(readings.joins)) {
    const [end, from] = key.split("|");
    if (
      end === undefined ||
      from === undefined ||
      from !== row ||
      !last.reading.endsWith(end)
    ) {
      continue;
    }
    const joined = become.flatMap((value) => {
      const [newEnd, to] = value.split("|");
      const head = last.reading.slice(0, -end.length) + (newEnd ?? "");
      if (to === from) return [head + (loanword ? written : sound)];
      // A loanword keeps its first sound (`1ヘクタール`: いちヘクタール).
      if (loanword) return [];
      const first = inRow(sound[0]!, to ?? "");
      return first === undefined ? [] : [head + first + sound.slice(1)];
    });
    const all = !loanword
      ? joined
      : readings.loanwordsPlainFirst.includes(from)
        ? [plain, ...joined]
        : [...joined, plain];
    return [...new Set(all.length > 0 ? all : [plain])].map((r) => before + r);
  }
  return [before + plain];
};
