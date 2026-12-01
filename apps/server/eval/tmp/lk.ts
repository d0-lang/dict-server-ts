import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { readPairLanguage } from "@dict/core/language";
import { schema } from "@dict/core/schema";
import { loadAnalyzer } from "../../src/lookup/common/analyzer.ts";
import { lookupWord } from "../../src/lookup/lookup.ts";
const db = drizzle({ client: new Database(process.env.DB ?? "data/ja_en.sqlite", { readonly: true }), schema }) as DictionaryDb;
const language = readPairLanguage("ja_en");
await loadAnalyzer(language);
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 2) {
  const [word, context] = [args[i]!, args[i + 1]!];
  const r = lookupWord(db, language, word, context, 1);
  console.log(`## ${word} | ${context}`);
  if (r.segments) console.log("   segs: " + r.segments.map((s) => `${s.text}:${(s.entries ?? []).join(",")}`).join(" | "));
  r.entries.slice(0, 4).forEach((e, k) => console.log(`   ${k} ${e.lemma} ${e.pos}${e.labels ? " [" + e.labels.join(",") + "]" : ""} ${e.match ? JSON.stringify(e.match) : ""} — ${e.senses.map((s) => s.glosses.join("; ")).join(" | ").slice(0, 80)}`));
}
