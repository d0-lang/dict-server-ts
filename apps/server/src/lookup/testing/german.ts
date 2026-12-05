import {
  dictionary,
  grammarLine as line,
  withConstructions,
} from "./dictionary.ts";

export const german = dictionary([
  ["finden", "VERB", ["fand", "findet"]],
  ["stattfinden", "VERB", ["stattfand", "stattfindet", "fand statt"]],
  ["statt", "ADP"],
  ["gehen", "VERB", ["geht"]],
  ["mitgehen", "VERB", ["mitgeht"]],
  ["mit", "ADP"],
  ["vor", "ADP"],
  ["allem", "PRON"],
  ["vor allem", "ADV"],
  ["treten", "VERB", ["tritt", "trat", "getreten"]],
  ["Kraft", "NOUN"],
  ["in", "ADP"],
  ["in Kraft treten", "VERB", ["trat in Kraft"]],
  ["sein", "VERB", ["ist"]],
  ["an", "ADP"],
  ["an sein", "VERB", ["ist an"]],
  ["haben", "VERB", ["hat", "habe"]],
  ["Schwein", "NOUN"],
  ["Schwein haben", "VERB"],
  ["machen", "VERB", ["mache", "macht"]],
  ["Sorge", "NOUN", ["Sorgen"]],
  ["sich", "PRON"],
  ["mir", "PRON"],
  ["sich Sorgen machen", "VERB"],
  ["Gemüse", "NOUN"],
  ["Fonds", "NOUN"],
  ["Dort", "NOUN"],
  ["Mund", "NOUN"],
  ["Dortmund", "PROPN"],
  ["sondern", "VERB", ["sonder"]],
  ["sonder-", "X"],
  ["Ausstellung", "NOUN", ["ausstellungen"]],
  ["heißen", "VERB", ["heißt"]],
  ["wie", "ADV"],
  ["Sie", "PRON"],
  ["eigentlich", "ADV"],
  ["wie heißen Sie", "X", [], ["what is your name?"], "phrase"],
  ["z. B.", "ADV", ["z.B."], ["for example"]],
  ["Obst", "NOUN"],
  ["wirken", "VERB", ["wirkt"]],
  ["mitwirken", "VERB", ["mitwirkt"]],
  ["kommen", "VERB", ["kommt"]],
  ["mitkommen", "VERB", ["mitkommt"]],
  ["und", "CCONJ"],
  ["lenken", "VERB", ["lenkt"]],
  ["einlenken", "VERB", ["einlenkt"]],
  ["eindeutschen", "VERB", ["eindeutsche"]],
  ["spielen", "VERB", ["spiele", "spielt"]],
  ["anspielen", "VERB", ["anspiele", "anspielt"]],
  ["Spiel", "NOUN", ["Spiele"]],
  ["handhaben", "VERB", ["handhabe"]],
  ["Hand", "NOUN"],
  ["tagen", "VERB", ["tagen", "tagt"]],
  ["lassen", "VERB", ["lasse", "lässt"]],
  ["niederlassen", "VERB", ["lassen nieder", "lässt nieder"]],
  ["nieder", "ADV"],
  ["isoliert", "ADJ", ["isolierten"]],
  ["isolieren", "VERB", ["isolierten", "isoliert"]],
  ["befestigen", "VERB", ["befestigt", "befestigten"]],
  ["Außenposten", "NOUN"],
  ["laden", "VERB", ["lud"]],
  ["einladen", "VERB", ["lud ein"]],
  ["Freund", "NOUN", ["Freunde"]],
  ["Nachbar", "NOUN", ["Nachbarn"]],
  ["räumen", "VERB", ["räumt", "räumten"]],
  ["einräumen", "VERB", ["räumten ein"]],
  ["kaufen", "VERB", ["kauft", "kauften"]],
  ["einkaufen", "VERB", ["kauften ein"]],
  ["zusammenkommen", "VERB", ["kamen zusammen"]],
  ["zusammen", "ADV"],
  ["stehen", "VERB", ["stand", "standen"]],
  ["beieinander", "ADV"],
  ["hängen", "VERB", ["hänge"]],
  ["aufhängen", "VERB", ["hänge auf"]],
  ["auf", "ADP"],
  ["frisch", "ADJ", ["frischen"]],
  ["frischen", "VERB", ["frischt", "frischen"]],
  ["auffrischen", "VERB", ["frischen auf"]],
  ["klein", "ADJ", ["kleinen"]],
  ["Kranz", "NOUN"],
  ["Tag", "NOUN", ["Tage", "Tagen"]],
  // With their gender, so the headword has its article (`der Hund`).
  ["Hund", "NOUN", ["Hunde", "Hundes"], ["dog"], "noun", "Gender=Masc"],
  ["Mutter", "NOUN", ["Mütter"], ["mother"], "noun", "Gender=Fem"],
  ["Mutter", "NOUN", ["Muttern"], ["nut (for a bolt)"], "noun", "Gender=Fem"],
]);

// `Mutter` "mother" with its page and a recording, as the import stores
// them: the lookup links the page and the recording's file page.
{
  const { id } = german.$client
    .query<{ id: number }, []>(
      "SELECT min(id) AS id FROM entries WHERE lemma = 'Mutter'",
    )
    .get()!;
  german.$client.run("UPDATE entries SET pages = ? WHERE id = ?", [
    JSON.stringify(["Mutter"]),
    id,
  ]);
  german.$client.run(
    "INSERT INTO pronunciations VALUES (?, 0, 'ipa', '/ˈmʊtɐ/'), (?, 1, 'audio', ?)",
    [
      id,
      id,
      "https://upload.wikimedia.org/wikipedia/commons/0/03/De-Mutter.ogg",
    ],
  );
}

/**
 * The dative person pronouns, as grammar.tsv has them, with the cards of
 * `languages/de/constructions.toml`.
 */
export const germanCards = withConstructions(
  dictionary([
    line("mir", "PRON", "ich:dat"),
    line("dir", "PRON", "du:dat"),
    line("ihm", "PRON", "er:dat"),
    line("ihr", "PRON", "sie:dat"),
    line("uns", "PRON", "wir:dat"),
    line("euch", "PRON", "ihr:dat"),
    line("Ihnen", "PRON", "Sie:dat"),
    line("ihnen", "PRON", "Sie:dat"),
  ]),
  "de",
);
