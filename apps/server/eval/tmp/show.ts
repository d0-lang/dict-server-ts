import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { readPairLanguage } from "@dict/core/language";
import { schema } from "@dict/core/schema";
import { loadAnalyzer } from "../../src/lookup/common/analyzer.ts";
import { lookupWord } from "../../src/lookup/lookup.ts";
const db = drizzle({ client: new Database(process.env.DB!, { readonly: true }), schema }) as DictionaryDb;
const language = readPairLanguage("ja_en");
await loadAnalyzer(language);
const cases = JSON.parse(await Bun.file(process.env.CASES!).text()) as [string, string, string][];
const out = cases.map(([, word, context]) => {
  const at = context.indexOf(word);
  const r = lookupWord(db, language, word, context, 1);
  return {
    match: r.entries.find((e) => e.match)?.match ?? null,
    segments: r.segments?.map((s) => ({ text: s.text, entries: s.entries ?? [] })) ?? null,
    entries: r.entries.slice(0, 8).map((e) => ({ lemma: e.lemma, pos: e.pos, gloss: e.senses.map((s) => s.glosses.join("; ")).join(" | ").slice(0, 160), see: e.senses.flatMap((s) => (s as { see?: string[] }).see ?? []) })),
  };
});
console.log(JSON.stringify(out));
