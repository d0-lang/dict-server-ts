import { MOST_COMMON_FIRST_KEY } from "@dict/core/schema";
import { dictionary, type Word } from "./dictionary.ts";

/** `[word, how often it is met]`, as the importer counts it. */
const counted: ReadonlyArray<readonly [Word, number]> = [
  [["كِتَاب", "NOUN", ["الكتاب", "كتب"], ["book"], "noun"], 5000],
  [["مُدَرِّسَة", "NOUN", ["المدرسة"], ["teacher"], "noun"], 100],
  [["مَدْرَسَة", "NOUN", ["المدرسة"], ["school"], "noun"], 3000],
  [["كَتَبَ", "VERB", ["كتبوا", "يكتب"], ["to write"], "verb"], 2000],
  [["وَجَدَ", "VERB", ["يجد"], ["to find"], "verb"], 4000],
  [["جَدّ", "NOUN", ["الجد"], ["grandfather"], "noun"], 200],
  [["كَبِير", "ADJ", ["كبيرة"], ["big"], "adj"], 6000],
  [["كَبِيرَة", "NOUN", [], ["major sin"], "noun"], 20],
  [
    [
      "صَدِيق",
      "NOUN",
      ["صديقي"],
      ["friend"],
      "noun",
      undefined,
      undefined,
      { صديقي: "=two" },
    ],
    3000,
  ],
  [
    [
      "مُعَلِّم",
      "NOUN",
      ["معلمي"],
      ["teacher"],
      "noun",
      undefined,
      undefined,
      { معلمي: "=two, =plural" },
    ],
    3000,
  ],
  [["يَد", "NOUN", ["يدي"], ["hand"], "noun"], 9000],
  [["قَدَم", "NOUN", [], ["foot"], "noun"], 6000],
  [["قَدَّمَ", "VERB", ["يقدم"], ["to present"], "verb"], 900],
  [["قَدِمَ", "VERB", ["يقدم"], ["to arrive"], "verb"], 90],
  [["شَعْر", "NOUN", [], ["hair"], "noun"], 900],
  [["شَعَرَ", "VERB", ["يشعر"], ["to feel"], "verb"], 800],
  [["اِنْتَظَرَ", "VERB", ["ينتظر"], ["to wait"], "verb"], 800],
  [["لَمْ", "PART", [], ["did not"], "grammar"], 90000],
  [["مِنْ", "ADP", [], ["from"], "grammar"], 90000],
  [["مَنْ", "PRON", [], ["who"], "grammar"], 9000],
  [["كُلّ", "DET", [], ["every, each"], "grammar"], 90000],
  [["لَهُ", "PRON", [], ["to him"], "grammar"], 60000],
  [["أَنَّ", "SCONJ", [], ["that"], "grammar"], 90000],
  [["لِأَنَّ", "SCONJ", [], ["because"], "grammar"], 9000],
  [["عَلَى", "ADP", ["عليه"], ["on"], "grammar"], 90000],
  [["مِثَال", "NOUN", ["المثال"], ["example"], "noun"], 500],
  [["عَلَى سَبِيلِ الْمِثَالِ", "ADV", [], ["for example"], "grammar"], 0],
  [["كَمَا أَنَّ", "SCONJ", [], ["also"], "grammar"], 0],
  [["كَمَا", "SCONJ", [], ["as"], "grammar"], 9000],
  [["خَرَجَ", "VERB", ["الخارج", "خارج"], ["to go out"], "verb"], 8000],
  [["خَارِج", "NOUN", ["الخارج"], ["outside"], "noun"], 900],
  [["اِلْتَقَطَ", "VERB", ["التقطوا", "يلتقط"], ["to pick up"], "verb"], 300],
  [["اِلْتِزَام", "NOUN", [], ["commitment"], "noun"], 300],
  [["كَمّ", "NOUN", ["الكم"], ["amount"], "noun"], 50],
  [["مَـ", "X", [], ["makes nouns of place"], "prefix"], 0],
  [["م", "NOUN", [], ["after a year: AD"], "grammar"], 0],
  [["وَـ", "CCONJ", [], ["and"], "grammar"], 0],
  [["بِـ", "ADP", [], ["with, by"], "grammar"], 0],
  [["لِـ", "ADP", [], ["for, to"], "grammar"], 0],
  [["كَـ", "ADP", [], ["like, as"], "grammar"], 0],
  [["اَلْ", "DET", [], ["the"], "grammar"], 0],
  [["ـكُمْ", "DET", [], ["your"], "grammar"], 0],
  [["ـهُ", "DET", [], ["his"], "grammar"], 0],
  [["ـهُ", "PRON", [], ["him"], "grammar"], 0],
  [["ـِي", "DET", [], ["my"], "grammar"], 0],
];

export const arabic = dictionary(counted.map(([word]) => word));
arabic.$client.run("INSERT INTO meta VALUES (?, '1')", [MOST_COMMON_FIRST_KEY]);
counted.forEach(([, frequency], i) =>
  arabic.$client.run("UPDATE entries SET frequency = ? WHERE id = ?", [
    frequency,
    i + 1,
  ]),
);
