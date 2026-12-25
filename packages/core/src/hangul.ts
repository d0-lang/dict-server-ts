/** Hangul in Latin letters, by South Korea's Revised Romanization, as Wiktionary gives it: written as it is said (`합니다` is hamnida). */

const INITIAL = [
  "ㄱ",
  "ㄲ",
  "ㄴ",
  "ㄷ",
  "ㄸ",
  "ㄹ",
  "ㅁ",
  "ㅂ",
  "ㅃ",
  "ㅅ",
  "ㅆ",
  "ㅇ",
  "ㅈ",
  "ㅉ",
  "ㅊ",
  "ㅋ",
  "ㅌ",
  "ㅍ",
  "ㅎ",
];
const VOWEL = [
  "a",
  "ae",
  "ya",
  "yae",
  "eo",
  "e",
  "yeo",
  "ye",
  "o",
  "wa",
  "wae",
  "oe",
  "yo",
  "u",
  "wo",
  "we",
  "wi",
  "yu",
  "eu",
  "ui",
  "i",
];
const FINAL = [
  "",
  "ㄱ",
  "ㄲ",
  "ㄱㅅ",
  "ㄴ",
  "ㄴㅈ",
  "ㄴㅎ",
  "ㄷ",
  "ㄹ",
  "ㄹㄱ",
  "ㄹㅁ",
  "ㄹㅂ",
  "ㄹㅅ",
  "ㄹㅌ",
  "ㄹㅍ",
  "ㄹㅎ",
  "ㅁ",
  "ㅂ",
  "ㅂㅅ",
  "ㅅ",
  "ㅆ",
  "ㅇ",
  "ㅈ",
  "ㅊ",
  "ㅋ",
  "ㅌ",
  "ㅍ",
  "ㅎ",
];

/** A consonant that starts a syllable. */
const ONSET: Readonly<Record<string, string>> = {
  ㄱ: "g",
  ㄲ: "kk",
  ㄴ: "n",
  ㄷ: "d",
  ㄸ: "tt",
  ㄹ: "r",
  ㅁ: "m",
  ㅂ: "b",
  ㅃ: "pp",
  ㅅ: "s",
  ㅆ: "ss",
  ㅇ: "",
  ㅈ: "j",
  ㅉ: "jj",
  ㅊ: "ch",
  ㅋ: "k",
  ㅌ: "t",
  ㅍ: "p",
  ㅎ: "h",
};
/** The sound a closing consonant is reduced to. */
const CLOSED: Readonly<Record<string, string>> = {
  ㄱ: "ㄱ",
  ㄲ: "ㄱ",
  ㅋ: "ㄱ",
  ㄴ: "ㄴ",
  ㄷ: "ㄷ",
  ㅅ: "ㄷ",
  ㅆ: "ㄷ",
  ㅈ: "ㄷ",
  ㅊ: "ㄷ",
  ㅌ: "ㄷ",
  ㅎ: "ㄷ",
  ㄹ: "ㄹ",
  ㅁ: "ㅁ",
  ㅂ: "ㅂ",
  ㅍ: "ㅂ",
  ㅇ: "ㅇ",
};
const CODA: Readonly<Record<string, string>> = {
  "": "",
  ㄱ: "k",
  ㄴ: "n",
  ㄷ: "t",
  ㄹ: "l",
  ㅁ: "m",
  ㅂ: "p",
  ㅇ: "ng",
};
const NASAL: Readonly<Record<string, string>> = {
  ㄱ: "ㅇ",
  ㄷ: "ㄴ",
  ㅂ: "ㅁ",
};
const ASPIRATED: Readonly<Record<string, string>> = {
  ㄱ: "ㅋ",
  ㄷ: "ㅌ",
  ㅈ: "ㅊ",
};

type Syllable = { initial: string; vowel: string; final: string };

/** Which of two closing consonants is said before another consonant. */
const single = (final: string): string =>
  final.length < 2
    ? final
    : ["ㄹㄱ", "ㄹㅁ", "ㄹㅍ"].includes(final)
      ? final[1]!
      : final[0]!;

/** The sounds where one syllable meets the next: what closes `a` moves over, softens or is aspirated. */
const meet = (a: Syllable, b: Syllable): void => {
  let { final } = a;
  // ㅎ before ㄱ, ㄷ, ㅈ, or after what it aspirates, is one sound with it.
  if (final.endsWith("ㅎ")) {
    const rest = final.slice(0, -1);
    if (ASPIRATED[b.initial] !== undefined) {
      b.initial = ASPIRATED[b.initial]!;
      a.final = rest;
      return meet(a, b);
    }
    if (b.initial === "ㅇ" || (b.initial === "ㄴ" && rest !== "")) final = rest;
    else if (b.initial === "ㅅ") {
      b.initial = "ㅆ";
      final = rest;
    }
  }
  if (b.initial === "ㅇ") {
    // The last closing consonant starts the next syllable.
    const last = final.at(-1) ?? "";
    if (last !== "" && last !== "ㅇ") {
      const y = b.vowel === "i";
      b.initial = y && last === "ㄷ" ? "ㅈ" : y && last === "ㅌ" ? "ㅊ" : last;
      a.final = final.slice(0, -1);
      if (a.final !== "") a.final = CLOSED[a.final] ?? a.final;
      return;
    }
    a.final = final;
    return;
  }
  let end = final === "" ? "" : CLOSED[single(final)]!;
  // 심각하다 keeps its h, simgakhada, though 좋다 is jota.
  if (b.initial === "ㄹ" && end !== "" && end !== "ㄹ") {
    if (end === "ㄴ") end = "ㄹ";
    else {
      b.initial = "ㄴ";
      end = NASAL[end] ?? end;
    }
  } else if (b.initial === "ㄴ" && end === "ㄹ") b.initial = "ㄹ";
  else if (["ㄴ", "ㅁ"].includes(b.initial)) end = NASAL[end] ?? end;
  a.final = end;
};

/** `text` in Latin letters; what is no Hangul stays. A letter alone (`-ㄹ 거예요`) is its sound. */
export const romanizeHangul = (text: string): string =>
  text.normalize("NFC").replace(/[가-힣ㄱ-ㅎ]+/gu, (run) => {
    const out: Array<string> = [];
    let word: Array<Syllable> = [];
    const flush = () => {
      word.forEach((syllable, i) => {
        const next = word[i + 1];
        if (next !== undefined) meet(syllable, next);
        else
          syllable.final =
            syllable.final === "" ? "" : CLOSED[single(syllable.final)]!;
      });
      word.forEach(({ initial, vowel, final }, i) => {
        const onset =
          initial === "ㄹ" && word[i - 1]?.final === "ㄹ"
            ? "l"
            : ONSET[initial]!;
        const syllable = onset + vowel + CODA[final]!;
        // Where the letters would be read as others: gwan'gye, gang'aji, sae'u.
        const before = i === 0 ? "" : out.at(-1)!;
        const unclear = /(?:n'g|ng'[aeiouwy]|k'k|[ao]'e|e'[uo])/u.test(
          `${before.slice(-2)}'${syllable}`,
        );
        out.push(unclear ? `'${syllable}` : syllable);
      });
      word = [];
    };
    for (const letter of run) {
      const code = letter.codePointAt(0)! - 0xac00;
      // A letter alone closes a syllable it has no vowel of: ㅂ of -ㅂ니다.
      word.push(
        code < 0
          ? { initial: "ㅇ", vowel: "", final: letter }
          : {
              initial: INITIAL[Math.floor(code / 588)]!,
              vowel: VOWEL[Math.floor((code % 588) / 28)]!,
              final: FINAL[code % 28]!,
            },
      );
    }
    flush();
    return out.join("");
  });
