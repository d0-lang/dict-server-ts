/** A vowel with a stress mark, followed by another letter of its word. */
const INNER_STRESS = /[àèéìíòóùú](?=\p{L})/gu;

/**
 * The spelling without the stress marks before a word's last letter
 * (`bisógna` -> `bisogna`, `abbandonerèbbe` -> `abbandonerebbe`), for
 * `unmarkedStressForms`; a final accent is spelling (`città`, `perché`).
 */
export const withoutInnerStress = (word: string): string =>
  word.replace(INNER_STRESS, (vowel) => vowel.normalize("NFD").charAt(0));
