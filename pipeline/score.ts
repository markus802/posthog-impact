/**
 * LLM-as-judge: rate each PR batch in data/batches/ against pipeline/rubric.md.
 *
 * Requires ANTHROPIC_API_KEY (env or .env). Writes data/ratings/<batch>.json, skipping batches already rated.
 * In the original run these files were produced by Claude Code subagents using the same rubric + output format.
 *
 *   npm run score
 */
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BatchPR, Rating } from "./types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BATCHES = join(ROOT, "data", "batches");
const RATINGS = join(ROOT, "data", "ratings");
const RUBRIC = readFileSync(join(ROOT, "pipeline", "rubric.md"), "utf8");
const MODEL = process.env.IMPACT_MODEL ?? "claude-opus-5-5";
const CONCURRENCY = 8;

// Tiny .env loader (no dependency).
const envFile = join(ROOT, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) process.env[line.slice(0, i).trim()] ??= line.slice(i + 1).trim();
  }
}

const client = new Anthropic();

async function rate(file: string) {
  const out = join(RATINGS, file);
  if (existsSync(out)) return;
  const prs: BatchPR[] = JSON.parse(readFileSync(join(BATCHES, file), "utf8"));
  const msg = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: `${RUBRIC}\n\nReturn ONLY a JSON array with one object per input PR, same order.`,
    messages: [{ role: "user", content: JSON.stringify(prs) }],
  });
  if (msg.stop_reason === "refusal") throw new Error(`${file}: refused`);
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error(`${file}: no JSON array in response`);
  const rows: Rating[] = JSON.parse(match[0]);
  const want = new Set(prs.map((p) => p.number));
  if (rows.length !== prs.length || !rows.every((r) => want.has(Number(r.number)))) {
    throw new Error(`${file}: expected ${prs.length} ratings for the batch's PRs, got ${rows.length}`);
  }
  mkdirSync(RATINGS, { recursive: true });
  writeFileSync(out, JSON.stringify(rows));
  console.log(`${file}: ${rows.length} rated`);
}

async function main() {
  const files = readdirSync(BATCHES).filter((f) => f.endsWith(".json")).sort();
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < files.length) await rate(files[next++]);
  }));
}

main().catch((e) => { console.error(e); process.exit(1); });
