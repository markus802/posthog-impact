/**
 * Impact analysis for PostHog engineers.
 *
 *   npm run shortlist   # stage 1: cheap heuristic over ALL PRs -> candidates + LLM batches
 *   (rate batches: `npm run score` with ANTHROPIC_API_KEY, or Claude Code subagents -> data/ratings/*.json)
 *   npm run build:data  # stage 2: combine LLM tiers + reviews + breadth -> site/data.json
 *
 * Funnel design: ~20k PRs is too many to LLM-judge in the time box, so a cheap heuristic shortlists
 * candidates and only their PRs get the rubric (pipeline/rubric.md).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BatchPR, Dashboard, Person, Pillar, RawDump, RawPR, Rating, Tier, TopPR, TopReview } from "./types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data", "raw_prs.json");
const BATCH_DIR = join(ROOT, "data", "batches");
const RATING_DIR = join(ROOT, "data", "ratings");
const SHORTLIST = join(ROOT, "data", "shortlist.json");
const OUT = join(ROOT, "site", "data.json");

const N_CANDIDATES = 15;
const MAX_RATED_PER_PERSON = 80; // LLM budget: each candidate's most substantial non-trivial PRs
const BATCH_SIZE = 120;

// Tier -> points. Superlinear on purpose: one foundational change outweighs a pile of trivia.
const TIER_POINTS: Record<Tier, number> = { 1: 0.25, 2: 1, 3: 3, 4: 8, 5: 15 };
const SMALL_K = 5;
const WEIGHTS: Record<Pillar, number> = { shipped: 0.6, enablement: 0.25, breadth: 0.15 };

const TYPE_TIER: Record<string, number> = {
  feat: 3, perf: 3, fix: 2, refactor: 2, revert: 1, chore: 1, docs: 1, test: 1, tests: 1, ci: 1, build: 1, style: 1,
};
const NOISE_FILE = /(__snapshots__|\.ambr$|\.snap$|pnpm-lock|package-lock|\.lock$|\/migrations\/|schema\.json$|\.png$|generated)/;
const BOT_LOGINS = new Set(["posthog", "posthog-bot", "dependabot", "github-actions", "renovate", "copilot"]);
const TITLE_RE = /^(\w+)(?:\(([^)]*)\))?!?:\s*(.*)/;
const AREA_ALIASES: Record<string, string> = {
  "warehouse-sources": "data-warehouse", "data-warehouse": "data-warehouse", posthog: "posthog-core",
  frontend: "frontend-core", ee: "ee", "plugin-server": "ingestion", nodejs: "ingestion",
};
const CORE_SUBDIRS = new Set(["hogql", "hogql_queries", "temporal", "api", "models", "clickhouse", "cdp"]);

interface PR extends RawPR {
  reverted: boolean;
  area: string;
  htier: number;
  bot: boolean;
}

// ---------- helpers ----------

/** Round half to even (matches the original Python implementation, so tiers are identical). */
function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
const round = (x: number, d: number) => roundHalfEven(x * 10 ** d) / 10 ** d;

/** Counter-style tally preserving first-insertion order for ties (like Python's Counter.most_common). */
class Tally<K> extends Map<K, number> {
  add(k: K, v = 1) { this.set(k, (this.get(k) ?? 0) + v); }
  mostCommon(n?: number): [K, number][] {
    const s = [...this.entries()].sort((a, b) => b[1] - a[1]);
    return n === undefined ? s : s.slice(0, n);
  }
}

const isBot = (login: string | null, typ?: string | null) =>
  !login || typ === "Bot" || BOT_LOGINS.has(login.toLowerCase()) || login.endsWith("[bot]");

function parseTitle(t: string): [string | null, string | null] {
  const m = TITLE_RE.exec(t ?? "");
  if (!m) return [null, null];
  return [m[1].toLowerCase(), (m[2] ?? "").trim().toLowerCase() || null];
}

const realFiles = (pr: RawPR) => pr.files.filter((f) => !NOISE_FILE.test(f));

/** Product area = dominant product directory of real (non-generated) files; commit scope as fallback.
 *  Scopes are too fine (one per connector); directories match how teams own code. */
function areaOf(pr: RawPR): string {
  const c = new Tally<string>();
  for (const f of realFiles(pr)) {
    const parts = f.split("/");
    let key: string;
    if (parts[0] === "products" && parts.length > 2) key = parts[1];
    else if (parts[0] === "rust" && parts.length > 2) key = "rust/" + parts[1];
    else if (parts[0] === "frontend" && parts.length > 3 && parts[2] === "scenes") key = parts[3];
    else if ((parts[0] === "posthog" || parts[0] === "ee") && parts.length > 2) key = CORE_SUBDIRS.has(parts[1]) ? parts[1] : parts[0];
    else if (parts.length > 1) key = parts[0];
    else key = "repo-root";
    c.add(key);
  }
  if (c.size) {
    const a = c.mostCommon(1)[0][0].replaceAll("_", "-");
    return AREA_ALIASES[a] ?? a;
  }
  const [, scope] = parseTitle(pr.title);
  return scope ? AREA_ALIASES[scope] ?? scope : "misc";
}

/** Pre-LLM guess. Used for shortlisting, and as the weight of PRs someone reviewed. */
function heuristicTier(pr: RawPR): number {
  const [typ] = parseTitle(pr.title);
  let base = (typ && TYPE_TIER[typ]) || 2;
  const real = realFiles(pr);
  const churn = pr.additions + pr.deletions;
  if (churn < 15 || real.length === 0) {
    base = Math.min(base, typ === null || ["chore", "docs", "test", "ci"].includes(typ) ? 1 : 2);
  } else if (churn > 400 && real.length >= 8 && ["feat", "perf", "refactor"].includes(typ ?? "")) {
    base += 1;
  }
  if (pr.closesIssues) base += 0.5;
  return Math.min(base, 5);
}

const tierPts = (t: number) => TIER_POINTS[t as Tier];

function load(): { raw: RawDump; prs: PR[] } {
  const raw: RawDump = JSON.parse(readFileSync(RAW, "utf8"));
  // Reverts: zero out the reverted PR (it didn't stick).
  const byTitle = new Map(raw.prs.map((p) => [p.title, p]));
  const reverted = new Set<number>();
  for (const p of raw.prs) {
    const m = /^Revert "(.*)"/.exec(p.title);
    if (m && byTitle.has(m[1])) reverted.add(byTitle.get(m[1])!.number);
  }
  const prs: PR[] = raw.prs.map((p) => {
    const isRev = reverted.has(p.number);
    return { ...p, reverted: isRev, area: areaOf(p), htier: isRev ? 0 : heuristicTier(p), bot: isBot(p.author, p.authorType) };
  });
  return { raw, prs };
}

/** Per reviewer: PR number -> (pr, substantive) for reviews on someone else's merged PR.
 *  Review authors carry no Bot type, so AI reviewers (coderabbitai, greptile-apps, stamphog...) are
 *  filtered by requiring the reviewer to also be a human PR author in the window. */
function reviewCredit(prs: PR[]): Map<string, Map<number, { pr: PR; subst: boolean }>> {
  const humans = new Set(prs.filter((p) => !p.bot).map((p) => p.author));
  const out = new Map<string, Map<number, { pr: PR; subst: boolean }>>();
  for (const p of prs) {
    for (const r of p.reviews) {
      const who = r.author;
      if (!who || !humans.has(who) || who === p.author) continue;
      const subst = r.state === "CHANGES_REQUESTED" || r.bodyLen >= 150;
      if (!out.has(who)) out.set(who, new Map());
      const m = out.get(who)!;
      m.set(p.number, { pr: p, subst: (m.get(p.number)?.subst ?? false) || subst });
    }
  }
  return out;
}

// ---------- stage 1: shortlist ----------

function shortlist() {
  const { prs } = load();
  const humans = prs.filter((p) => !p.bot);
  const pts = new Tally<string>();
  for (const p of humans) pts.add(p.author!, p.htier ? tierPts(roundHalfEven(p.htier)) ?? 0 : 0);
  for (const [who, revs] of reviewCredit(prs)) {
    let s = 0;
    for (const { pr } of revs.values()) s += tierPts(Math.max(1, roundHalfEven(pr.htier)));
    pts.add(who, 0.3 * s);
  }
  const cands = pts.mostCommon(N_CANDIDATES).map(([a]) => a);
  const toRate: PR[] = [];
  for (const c of cands) {
    const mine = humans
      .filter((p) => p.author === c && !p.reverted && p.htier >= 2)
      .sort((a, b) => b.htier - a.htier || b.additions + b.deletions - (a.additions + a.deletions));
    toRate.push(...mine.slice(0, MAX_RATED_PER_PERSON));
  }
  mkdirSync(BATCH_DIR, { recursive: true });
  for (const f of readdirSync(BATCH_DIR)) if (f.endsWith(".json")) rmSync(join(BATCH_DIR, f));
  for (let i = 0; i < toRate.length; i += BATCH_SIZE) {
    const chunk: BatchPR[] = toRate.slice(i, i + BATCH_SIZE).map((p) => ({
      number: p.number, title: p.title, area: p.area, churn: p.additions + p.deletions, files: p.files.length,
      sample_paths: realFiles(p).slice(0, 5), body: Array.from(p.body.replace(/\s+/g, " ")).slice(0, 400).join(""), // code points, not UTF-16 units
    }));
    writeFileSync(join(BATCH_DIR, `batch_${String(i / BATCH_SIZE).padStart(3, "0")}.json`), JSON.stringify(chunk));
  }
  writeFileSync(SHORTLIST, JSON.stringify({ candidates: cands, prelim: Object.fromEntries(pts.mostCommon(40)) }, null, 1));
  console.log(`${prs.length} PRs, ${humans.length} human-authored, ${new Set(humans.map((p) => p.author)).size} authors`);
  console.log(`candidates: ${cands.join(", ")}`);
  console.log(`${toRate.length} PRs to rate in ${Math.ceil(toRate.length / BATCH_SIZE)} batches -> ${BATCH_DIR}`);
}

// ---------- stage 2: build ----------

function build() {
  const { raw, prs } = load();
  const ratings = new Map<number, Rating>();
  if (existsSync(RATING_DIR)) {
    for (const f of readdirSync(RATING_DIR).filter((f) => f.endsWith(".json")).sort()) {
      for (const r of JSON.parse(readFileSync(join(RATING_DIR, f), "utf8")) as Rating[]) ratings.set(Number(r.number), r);
    }
  }
  const cands: string[] = JSON.parse(readFileSync(SHORTLIST, "utf8")).candidates;
  const rc = reviewCredit(prs);
  const people: Person[] = [];

  for (const who of cands) {
    const mine = prs.filter((p) => p.author === who && !p.bot);
    const tiers = new Tally<number>();
    let revertedN = 0;
    const areaPts = new Tally<string>();
    const areaMajor = new Tally<string>();
    const top: TopPR[] = [];
    let missing = 0;
    for (const p of mine) {
      if (p.reverted) { revertedN++; continue; }
      const r = ratings.get(p.number);
      let tier: Tier, reason: string;
      if (!r) {
        missing++;
        tier = Math.min(2, Math.max(1, roundHalfEven(p.htier))) as Tier;
        reason = "(heuristic tier; not LLM-rated)";
      } else {
        tier = Number(r.tier) as Tier;
        reason = r.reason;
      }
      const pts = TIER_POINTS[tier];
      tiers.add(tier);
      areaPts.add(p.area, pts);
      if (tier >= 3) areaMajor.add(p.area);
      top.push({ n: p.number, t: p.title, u: p.url, tier, why: reason, area: p.area, d: p.mergedAt.slice(0, 10), churn: p.additions + p.deletions });
    }
    // Diminishing returns on small work: maintenance counts, but volume alone can't dominate.
    let major = 0, small = 0;
    for (const [t, n] of tiers) (t >= 3 ? (major += tierPts(t) * n) : (small += tierPts(t) * n));
    const shipped = major + SMALL_K * Math.log2(1 + small);
    top.sort((a, b) => b.tier - a.tier || b.churn - a.churn);

    const revs = rc.get(who) ?? new Map();
    let enable = 0, substN = 0, botRev = 0;
    const revList: TopReview[] = [];
    for (const { pr, subst } of revs.values()) {
      if (pr.bot) botRev++;
      const rt = ratings.get(pr.number);
      const tier = (rt ? Number(rt.tier) : Math.max(1, roundHalfEven(pr.htier))) as Tier;
      enable += TIER_POINTS[tier] * (subst ? 1.5 : 1);
      substN += subst ? 1 : 0;
      revList.push({ n: pr.number, t: pr.title, u: pr.url, tier, author: pr.author, subst });
    }
    revList.sort((a, b) => b.tier - a.tier || Number(b.subst) - Number(a.subst));

    // Breadth: product areas where they shipped at least one meaningful (tier 3+) PR.
    const areas = areaPts.mostCommon().map(([a]) => a).filter((a) => (areaMajor.get(a) ?? 0) >= 1);
    const tierObj: Record<string, number> = Object.fromEntries([...tiers].map(([k, v]) => [String(k), v]));
    if (revertedN) tierObj.reverted = revertedN;
    people.push({
      login: who, prs: mine.length, tiers: tierObj,
      shipped: round(shipped, 2), major_pts: round(major, 1), small_pts: round(small, 1), enablement: round(enable, 2),
      breadth: areas.length, areas: areas.slice(0, 8).map((a) => [a, round(areaPts.get(a)!, 1)]),
      reviews: revs.size, substantive_reviews: substN, bot_pr_reviews: botRev, unrated: missing,
      top_prs: top.slice(0, 12), top_reviews: revList.slice(0, 8),
      shipped_n: 0, enablement_n: 0, breadth_n: 0, score: 0,
    });
  }

  // Normalize each pillar to 0-100 vs. the best candidate (sqrt on enablement dampens one outlier reviewer).
  const norm = (key: Pillar, f: (x: number) => number = (x) => x) => {
    const mx = Math.max(...people.map((p) => f(p[key]))) || 1;
    for (const p of people) p[`${key}_n`] = round((100 * f(p[key])) / mx, 1);
  };
  norm("shipped");
  norm("enablement", Math.sqrt);
  norm("breadth");
  for (const p of people) p.score = round((Object.keys(WEIGHTS) as Pillar[]).reduce((s, k) => s + WEIGHTS[k] * p[`${k}_n`], 0), 1);
  people.sort((a, b) => b.score - a.score);

  const humans = prs.filter((p) => !p.bot);
  const out: Dashboard = {
    repo: raw.repo, from: raw.from, to: raw.to, fetchedAt: raw.fetchedAt,
    totals: {
      prs: prs.length, human_prs: humans.length, bot_prs: prs.length - humans.length,
      authors: new Set(humans.map((p) => p.author)).size, rated: ratings.size, candidates: cands.length,
    },
    weights: WEIGHTS, tier_points: TIER_POINTS, small_k: SMALL_K, people,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out));
  for (const p of people.slice(0, 10)) {
    console.log(`${p.score.toFixed(1).padStart(5)}  ${p.login.padEnd(20)} ship=${p.shipped.toFixed(1).padStart(6)} (${p.shipped_n}) ` +
      `enable=${p.enablement.toFixed(1).padStart(6)} (${p.enablement_n}) breadth=${p.breadth} prs=${p.prs} unrated=${p.unrated}`);
  }
}

const cmd = process.argv[2];
if (cmd === "shortlist") shortlist();
else if (cmd === "build") build();
else { console.error("usage: tsx pipeline/analyze.ts <shortlist|build>"); process.exit(1); }
