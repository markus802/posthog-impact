/**
 * LLM-as-judge.
 *   default:        rate each PR batch in data/batches/ against pipeline/rubric.md -> data/ratings/
 *   --initiatives:  group each engineer's rated PRs into initiatives (pipeline/initiatives.md)
 *                   from data/initiative_inputs/ -> data/initiatives/<login>.json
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
import type { BatchPR, RatingV2 as Rating } from "./types.ts";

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

const INIT_IN = join(ROOT, "data", "initiative_inputs");
const INIT_DIR = join(ROOT, "data", "initiatives");
const INIT_RUBRIC = readFileSync(join(ROOT, "pipeline", "initiatives.md"), "utf8");

async function synthesize(login: string, prs: unknown[]) {
  const out = join(INIT_DIR, `${login}.json`);
  if (existsSync(out)) return;
  const msg = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: `${INIT_RUBRIC}\n\nReturn ONLY the JSON array.`,
    messages: [{ role: "user", content: JSON.stringify({ engineer: login, prs }) }],
  });
  if (msg.stop_reason === "refusal") throw new Error(`${login}: refused`);
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error(`${login}: no JSON array in response`);
  mkdirSync(INIT_DIR, { recursive: true });
  writeFileSync(out, JSON.stringify(JSON.parse(match[0]))); // PR ownership is validated in analyze.ts build
  console.log(`${login}: initiatives written`);
}

async function runPool(tasks: (() => Promise<void>)[]) {
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < tasks.length) await tasks[next++]();
  }));
}

async function main() {
  if (process.argv.includes("--initiatives")) {
    const tasks: (() => Promise<void>)[] = [];
    for (const f of readdirSync(INIT_IN).filter((f) => f.endsWith(".json")).sort()) {
      const group: Record<string, unknown[]> = JSON.parse(readFileSync(join(INIT_IN, f), "utf8"));
      for (const [login, prs] of Object.entries(group)) tasks.push(() => synthesize(login, prs));
    }
    return runPool(tasks);
  }
  const files = readdirSync(BATCHES).filter((f) => f.endsWith(".json")).sort();
  return runPool(files.map((f) => () => rate(f)));
}

main().catch((e) => { console.error(e); process.exit(1); });
