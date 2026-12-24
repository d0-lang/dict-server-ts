import {
  dictionary,
  grammarLine as line,
  withConstructions,
} from "./dictionary.ts";

export const spanish = dictionary([
  ["el", "DET", [], ["the"]],
  ["de", "ADP", [], ["of"]],
  ["a", "ADP", [], ["to"]],
  ["del", "ADP", [], ["of the"], "grammar"],
  ["al", "ADP", [], ["to the"], "grammar"],
  ["siglo", "NOUN", [], ["century"]],
  ["gobierno", "NOUN", [], ["government"]],
  // Phrases ending in a preposition that merges with the article.
  ["partir", "VERB", [], ["to leave"]],
  ["a partir de", "ADP", [], ["from, starting from"]],
  ["torno", "NOUN", [], ["lathe"]],
  ["en torno a", "ADP", [], ["around"]],
  ["en", "ADP", [], ["in"]],
  // Nouns whose lemma is a form of a common verb, which the neighbouring
  // word tells apart.
  ["trata", "NOUN", [], ["trafficking"]],
  ["tratar", "VERB", ["trata"], ["to treat"]],
  ["se", "PRON", [], ["oneself"]],
  ["como", "ADV", [], ["like, as"]],
  ["comer", "VERB", ["como"], ["to eat"]],
  ["no", "ADV", [], ["not"]],
  // A phrase ending in its verb, and the preposition one of its forms spells.
  ["parar", "VERB", ["para"], ["to stop"]],
  ["para", "ADP", [], ["for, in order to"]],
  ["no parar", "VERB", [], ["to never stop"]],
  ["intentar", "VERB", [], ["to try"]],
  // `se` spells `sé` unaccented, and `puede` has an entry of its own, as a
  // grammar line gives it.
  ["saber", "VERB", ["sé", "se"], ["to know"]],
  ["sé", "VERB", [], ["I know"]],
  ["sé", "INTJ", ["se"], ["I know"]],
  ["no sé", "X", [], ["I don't know"], "phrase"],
  ["puede", "AUX", [], ["can"], "grammar"],
  ["yo", "PRON", [], ["I"]],
  ["uno", "NUM", [], ["one"]],
  ["unir", "VERB", ["uno"], ["to unite"]],
  ["ellos", "PRON", [], ["they, them"]],
  ["entre", "ADP", [], ["between, among"]],
  ["poder", "VERB", [], ["can, to be able to"]],
  ["poder", "NOUN", [], ["power"]],
  ["su", "DET", [], ["his, her, its, their"], "grammar"],
  // Past participles after haber, ser and estar.
  ["he", "AUX", [], ["have"], "grammar"],
  ["estado", "NOUN", [], ["state"]],
  ["estar", "VERB", ["estado"], ["to be"]],
  // A verb with its reflexive senses apart (`levantarse`), as imported: the
  // reflexive's own forms carry the pronoun, and the table's forms with it
  // written on are its alone.
  ["levantar", "VERB", ["levanto", "levanta", "levántame"], ["to lift"]],
  [
    "levantarse",
    "VERB",
    [
      "levantar",
      "levanto",
      "levanta",
      "me levanto",
      "se levanta",
      "levántate",
      "se ha levantado",
    ],
    ["to get up"],
  ],
  ["me", "PRON", [], ["me"]],
  ["él", "PRON", [], ["he"]],
  ["temprano", "ADV", [], ["early"]],
  // A reflexive whose pronoun forms a verb's that an infinitive follows.
  ["poder", "VERB", ["puede", "puedes", "pueden"], ["can"]],
  [
    "poderse",
    "VERB",
    ["poder", "puedes", "te puedes", "se pueden"],
    ["to be familiar with"],
  ],
  ["encontrar", "VERB", [], ["to find"]],
  ["convertir", "VERB", [], ["to convert"]],
  // A reflexive whose third-person form is also impersonal (`se dice que`).
  ["decir", "VERB", ["dice"], ["to say"]],
  ["decirse", "VERB", ["decir", "dice", "se dice"], ["to say to oneself"]],
  ["que", "SCONJ", [], ["that"]],
  ["ella", "PRON", [], ["she"]],
]);

/**
 * The dative person pronouns, as grammar.tsv has them, with the cards of
 * `languages/es/constructions.toml`.
 */
export const spanishCards = withConstructions(
  dictionary([
    line("me", "PRON", "yo:dat"),
    line("te", "PRON", "tú:dat"),
    line("le", "PRON", "él:dat"),
    line("nos", "PRON", "nosotros:dat"),
    line("os", "PRON", "vosotros:dat"),
    line("les", "PRON", "ellos:dat"),
    [
      "ir",
      "VERB",
      ["voy", "va", "vamos"],
      ["to go"],
      "verb",
      undefined,
      undefined,
      { voy: "=1st person", va: "=3rd person", vamos: "=1st person plural" },
    ],
    ["irse", "VERB", ["ir", "vamos", "nos vamos"], ["to leave"]],
    ["lo", "PRON", [], ["him, it"]],
    ["a", "ADP", [], ["to"]],
    ["comer", "VERB", ["comiendo"], ["to eat"]],
    ["casa", "NOUN", [], ["house"]],
    ["estar", "AUX", ["está"], ["to be"]],
    ["llevar", "VERB", ["llevo"], ["to carry"]],
    ["hora", "NOUN", [], ["hour"]],
    ["esperar", "VERB", ["esperando"], ["to wait"]],
    ["ver", "VERB", ["veo"], ["to see"]],
    ["no", "ADV", [], ["not"]],
    ["nada", "PRON", [], ["nothing"]],
  ]),
  "es",
);
