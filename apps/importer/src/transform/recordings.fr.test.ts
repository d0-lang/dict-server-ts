import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import { pickPronunciations } from "./readings.ts";

const fr = importRules(readLanguage("fr"));

const COMMONS = "https://upload.wikimedia.org/wikipedia/commons/";
const old = (file: string) => ({
  ogg_url: `${COMMONS}a/a1/${file}`,
  mp3_url: `${COMMONS}transcoded/a/a1/${file}/${file}.mp3`,
});
const lingua = (speaker: string, word: string, ...tags: Array<string>) => {
  const file = encodeURIComponent(`LL-Q150_(fra)-${speaker}-${word}.wav`);
  return {
    tags,
    ogg_url: `${COMMONS}transcoded/b/b2/${file}/${file}.ogg`,
    mp3_url: `${COMMONS}transcoded/b/b2/${file}/${file}.mp3`,
  };
};

const played = (
  word: string,
  sounds: Parameters<typeof pickPronunciations>[2],
) => pickPronunciations(fr, word, sounds).map((p) => p.value);

describe("French recordings", () => {
  it("play the word alone before a recording that may say its article", () => {
    const word = lingua("Poslovitch", "après-midi", "France");
    assert.deepStrictEqual(
      played("après-midi", [old("Fr-après-midi.ogg"), word]),
      [word.ogg_url, word.mp3_url],
    );
  });

  it("take a speaker from France first, else any", () => {
    const swiss = lingua("DSwissK", "maison", "Switzerland", "Valais");
    const french = lingua("LoquaxFR", "maison", "France");
    assert.strictEqual(
      played("maison", [old("Fr-maison.ogg"), swiss, french])[0],
      french.ogg_url,
    );
    assert.strictEqual(
      played("maison", [old("Fr-maison.ogg"), swiss])[0],
      swiss.ogg_url,
    );
  });

  it("aren't taken from a longer word that ends with this one", () => {
    const exact = old("Fr-Paris--Laval.ogg");
    const longer = lingua("Benoît Prieur", "hôtel de la Croix-Laval", "France");
    assert.strictEqual(played("Laval", [exact, longer])[0], exact.ogg_url);
    const word = lingua("X-Javier", "tige", "France");
    assert.strictEqual(
      played("tige", [lingua("X-Javier", "légume-tige", "France"), word])[0],
      word.ogg_url,
    );
  });

  it("know a speaker with hyphens in their name", () => {
    const word = lingua("Jérémy-Günther-Heinz Jähnick", "livre", "France");
    assert.strictEqual(
      played("livre", [old("Fr-livre.ogg"), word])[0],
      word.ogg_url,
    );
  });

  it("read a file name with a bare percent sign", () => {
    const first = old("Fr-100%.ogg");
    assert.strictEqual(played("cent", [first])[0], first.ogg_url);
  });

  it("keep the first where none says the word alone", () => {
    const first = old("Fr-jet.ogg");
    assert.strictEqual(
      played("jet", [first, lingua("Pamputt", "geai", "France")])[0],
      first.ogg_url,
    );
  });
});
