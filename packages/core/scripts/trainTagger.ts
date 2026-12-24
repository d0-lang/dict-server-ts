/**
 * Learns `languages/<code>/partOfSpeech.model` (see `src/partOfSpeech.ts`)
 * from Universal Dependencies treebanks, and says how often it is right on
 * their test sentences.
 *
 *   bun run train:tagger --lang fr --dictionary data/fr_en.sqlite
 *
 * The dictionary gives each word's parts of speech, as a lookup does.
 */
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { lookupKey } from "../src/lookupKey.ts";
import {
  features,
  MAX_FEATURES,
  type Model,
  ROWS,
  scoreInto,
  tagWords,
  WEIGHT_SCALE,
  type Words,
  wordsOf,
  writeModel,
} from "../src/partOfSpeech.ts";

/** Release 2.16 of the treebanks, all CC BY-SA 4.0 but AnCora and MarkIT (CC BY 4.0); credited in README.md. */
const RELEASE = "r2.16";
const TREEBANKS: Record<
  string,
  ReadonlyArray<
    readonly [
      repo: string,
      file: string,
      /** The training files, where there are several. */
      training?: ReadonlyArray<string>,
    ]
  >
> = {
  fr: [
    ["UD_French-GSD", "fr_gsd"],
    ["UD_French-ParisStories", "fr_parisstories"],
    ["UD_French-Rhapsodie", "fr_rhapsodie"],
  ],
  es: [
    ["UD_Spanish-AnCora", "es_ancora"],
    ["UD_Spanish-GSD", "es_gsd"],
  ],
  it: [
    ["UD_Italian-MarkIT", "it_markit"],
    ["UD_Italian-ParlaMint", "it_parlamint"],
    ["UD_Italian-TWITTIRO", "it_twittiro"],
  ],
  // Not SynTagRus, the largest: non-commercial.
  ru: [
    ["UD_Russian-GSD", "ru_gsd"],
    ["UD_Russian-Taiga", "ru_taiga", ["train-a", "train-d", "train-e"]],
  ],
};
const EPOCHS = 5;

const { values } = parseArgs({
  options: {
    lang: { type: "string" },
    dictionary: { type: "string" },
    treebanks: { type: "string", default: "data/raw/treebanks" },
  },
});
const { lang, dictionary, treebanks } = values;
if (!lang || !dictionary || TREEBANKS[lang] === undefined) {
  throw new Error(
    `Usage: train:tagger --lang <${Object.keys(TREEBANKS).join("|")}> --dictionary <file> [--treebanks <dir>]`,
  );
}

const treebankFile = async (repo: string, file: string, part: string) => {
  const path = join(treebanks, `${file}-ud-${part}.conllu`);
  if (!existsSync(path)) {
    const url = `https://raw.githubusercontent.com/UniversalDependencies/${repo}/${RELEASE}/${file}-ud-${part}.conllu`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    mkdirSync(treebanks, { recursive: true });
    writeFileSync(path, await response.text());
  }
  return readFileSync(path, "utf8");
};

type Sentence = { readonly words: Array<string>; readonly tags: Array<string> };

/** A treebank's sentences. A merged word (`du`, cut into `de` + `le`) stays one, tagged as its first part. */
const sentencesOf = (text: string): ReadonlyArray<Sentence> =>
  text.split("\n\n").flatMap((block) => {
    const words: Array<string> = [];
    const tags: Array<string> = [];
    let merged: string | undefined;
    let mergedUntil = 0;
    for (const line of block.split("\n")) {
      if (line === "" || line.startsWith("#")) continue;
      const [id = "", form = "", , pos = "", , morphology = ""] =
        line.split("\t");
      if (id.includes(".")) continue;
      if (id.includes("-")) {
        merged = form;
        mergedUntil = Number(id.split("-")[1]);
        continue;
      }
      if (Number(id) <= mergedUntil && merged === undefined) continue;
      const verbForm =
        pos !== "VERB" && pos !== "AUX"
          ? ""
          : morphology.includes("VerbForm=Inf")
            ? ":Inf"
            : morphology.includes("VerbForm=Part")
              ? ":Part"
              : morphology.includes("VerbForm=Ger")
                ? ":Ger"
                : "";
      // `-il`, `-t-il` of `va-t-il` are `il`, as a lookup reads them.
      words.push(
        (merged ?? form).replace(/’/gu, "'").replace(/^-(?:t-)?(?=\p{L})/u, ""),
      );
      tags.push(pos + verbForm);
      merged = undefined;
    }
    return words.length === 0 ? [] : [{ words, tags }];
  });

const db = new Database(dictionary, { readonly: true });
const posOf = db.query<{ pos: string }, [string]>(
  "SELECT DISTINCT e.pos AS pos FROM forms f JOIN entries e ON e.id = f.entry_id WHERE f.form = ? ORDER BY e.pos",
);
const known = new Map<string, string>();
const dictionaryTags = (word: string): string => {
  let tags = known.get(word);
  if (tags === undefined) {
    tags = posOf
      .all(lookupKey(word))
      .map((row) => row.pos)
      .join("/");
    known.set(word, tags);
  }
  return tags;
};

const parts = async (part: "train" | "test") =>
  Promise.all(
    TREEBANKS[lang]!.flatMap(([repo, file, training = ["train"]]) =>
      (part === "train" ? training : [part]).map(async (name) => ({
        file,
        sentences: sentencesOf(await treebankFile(repo, file, name)),
      })),
    ),
  );

const training = (await parts("train")).flatMap(({ sentences }) => sentences);
const tags = [...new Set(training.flatMap((sentence) => sentence.tags))].sort();
const weights = new Float32Array(ROWS * tags.length);
const totals = new Float64Array(weights.length);
const model: Model = { tags, weights };
const examples: Array<{ words: Words; gold: ReadonlyArray<number> }> =
  training.map((sentence) => ({
    words: wordsOf(sentence.words, dictionaryTags),
    gold: sentence.tags.map((tag) => tags.indexOf(tag)),
  }));

// The same order every run, so the same treebanks give the same weights.
let seed = 1;
const random = () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const rows = new Int32Array(MAX_FEATURES);
const scores = new Float32Array(tags.length);
let step = 0;
for (let epoch = 0; epoch < EPOCHS; epoch++) {
  for (let i = examples.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [examples[i], examples[j]] = [examples[j]!, examples[i]!];
  }
  for (const { words, gold } of examples) {
    let before = "<s>";
    let before2 = "<s>";
    for (let i = 0; i < gold.length; i++) {
      step++;
      const count = features(words, i, before, before2, rows);
      const best = scoreInto(model, rows, count, scores);
      const right = gold[i]!;
      if (best !== right) {
        for (let f = 0; f < count; f++) {
          const row = rows[f]! * tags.length;
          weights[row + right]! += 1;
          totals[row + right]! += step;
          weights[row + best]! -= 1;
          totals[row + best]! -= step;
        }
      }
      before2 = before;
      before = tags[best]!;
    }
  }
}
for (let i = 0; i < weights.length; i++) weights[i]! -= totals[i]! / step;

// A signed byte a weight, in quarters (`WEIGHT_SCALE`): as exact as the
// weights themselves, and none is past the end by more than a hair.
const small = Int8Array.from(weights, (weight) =>
  Math.max(-127, Math.min(127, Math.round(weight * WEIGHT_SCALE))),
);
const stored: Model = { tags, weights: small };
const path = join(
  import.meta.dir,
  "../../../languages",
  lang,
  "partOfSpeech.model",
);
writeFileSync(path, writeModel(stored));

console.log(`${training.length} sentences, ${tags.length} tags -> ${path}`);
for (const { file, sentences } of await parts("test")) {
  let right = 0;
  let count = 0;
  for (const sentence of sentences) {
    tagWords(stored, wordsOf(sentence.words, dictionaryTags)).forEach(
      ({ tag }, i) => {
        count++;
        if (tag.split(":")[0] === sentence.tags[i]!.split(":")[0]) right++;
      },
    );
  }
  console.log(
    `${file}: ${((100 * right) / count).toFixed(1)}% of ${count} words`,
  );
}
