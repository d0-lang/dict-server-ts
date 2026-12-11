import { assert, describe, it } from "@effect/vitest";
import type { JmdictEntry, JmdictSense } from "./jmdict.ts";
import {
  addKanaUsual,
  addPriorities,
  countOf,
  priorityCount,
  type Priority,
} from "./jmdictPriority.ts";

const sense = (misc: Array<string> = []): JmdictSense => ({
  pos: ["n"],
  misc,
  field: [],
  dial: [],
  info: [],
  glosses: ["x"],
  stagk: [],
  stagr: [],
});

const kanji = (text: string, pri: Array<string> = []) => ({
  text,
  info: [],
  pri,
});
const reading = (
  text: string,
  pri: Array<string> = [],
  restr: Array<string> = [],
) => ({ text, noKanji: false, restr, info: [], pri });

describe("priorityCount", () => {
  it("counts the general word lists, not the newspaper's", () => {
    assert.strictEqual(priorityCount(["ichi1", "news2", "nf47"]), 2);
    assert.strictEqual(priorityCount(["spec2"]), 1);
    assert.strictEqual(priorityCount(["news1", "nf01"]), undefined);
    assert.strictEqual(priorityCount([]), undefined);
  });
});

describe("addPriorities", () => {
  it("counts a kanji spelling only as a reading with tags too", () => {
    // 海路 is common read かいろ, not read うなじ.
    const into = new Map<string, Array<Priority>>();
    addPriorities(
      {
        seq: "1",
        kanji: [kanji("海路", ["ichi1"])],
        readings: [reading("かいろ", ["ichi1"]), reading("うなじ")],
        senses: [sense()],
      },
      into,
    );
    assert.strictEqual(countOf(into, "海路", "かいろ"), 2);
    assert.strictEqual(countOf(into, "海路", "うなじ"), undefined);
    assert.strictEqual(countOf(into, "かいろ", "かいろ"), 2);
  });

  it("counts a spelling as the reading it is read", () => {
    // 上手: common read じょうず, its own entry read うわて.
    const into = new Map<string, Array<Priority>>();
    addPriorities(
      {
        seq: "1",
        kanji: [kanji("上手", ["ichi1"])],
        readings: [reading("じょうず", ["ichi1"])],
        senses: [sense()],
      },
      into,
    );
    addPriorities(
      {
        seq: "2",
        kanji: [kanji("上手", ["spec2"])],
        readings: [reading("うわて", ["spec2"])],
        senses: [sense()],
      },
      into,
    );
    assert.strictEqual(countOf(into, "上手", "じょうず"), 2);
    assert.strictEqual(countOf(into, "上手", "うわて"), 1);
    assert.strictEqual(countOf(into, "上手", undefined), 2);
  });
});

describe("addKanaUsual", () => {
  it("says a word is written in kana when most of its senses are", () => {
    const into = new Map<string, boolean>();
    const entry = (
      text: string,
      read: string,
      misc: Array<Array<string>>,
    ): JmdictEntry => ({
      seq: text,
      kanji: [kanji(text)],
      readings: [reading(read)],
      senses: misc.map((m) => sense(m)),
    });
    addKanaUsual(entry("掛かる", "かかる", [["uk"], ["uk"], []]), into);
    addKanaUsual(entry("辞意", "じい", [[]]), into);
    assert.strictEqual(into.get("掛かる\tかかる"), true);
    assert.strictEqual(into.get("辞意\tじい"), false);
  });
});
