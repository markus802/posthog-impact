/**
 * Impact analysis for PostHog engineers.
 *
 *   npm run shortlist   # stage 1: cheap heuristic over ALL PRs -> candidates + LLM batches
 *   (rate batches: `npm run score` with ANTHROPIC_API_KEY, or Claude Code subagents -> data/ratings/*.json)
 *   npm run initiatives # stage 2: per-engineer rated PRs -> inputs for initiative synthesis (LLM groups PRs into projects)
 *   npm run build:data  # stage 3: initiatives + tiers + kinds + reviews -> 4 lenses -> site/data.json
 *
 * Funnel design: ~20k PRs is too many to LLM-judge in the time box, so a cheap heuristic shortlists
 * candidates and only their PRs get the rubric (pipeline/rubric.md).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BatchPR, Dashboard, Initiative, Kind, Lens, Person, RatingV2, RawDump, RawPR, ReviewsExtra, ScoredInitiative, Tier, TopPR, TopReview } from "./types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data", "raw_prs.json");
const BATCH_DIR = join(ROOT, "data", "batches");
const RATING_DIR = join(ROOT, "data", "ratings");
const SHORTLIST = join(ROOT, "data", "shortlist.json");
const OUT = join(ROOT, "site", "data.json");

const N_CANDIDATES = 30;
const MAX_RATED_PER_PERSON = 80; // LLM budget: each candidate's most substantial non-trivial PRs
const BATCH_SIZE = 120;

// Tier -> points. Superlinear on purpose: one foundational change outweighs a pile of trivia.
const TIER_POINTS: Record<Tier, number> = { 1: 0.25, 2: 1, 3: 3, 4: 8, 5: 15 };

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

/** Reliability/health signal from paths + type: tests, CI, migrations, perf, fixes in core runtime. */
const HEALTH_DIRS = /^(rust\/|plugin-server\/|nodejs\/|posthog\/(temporal|clickhouse|hogql)|\.github\/)/;
function isHealthPath(pr: RawPR): boolean {
  if (pr.additions + pr.deletions < 15) return false;
  const [typ] = parseTitle(pr.title);
  if (typ === "perf" || typ === "test" || typ === "tests" || typ === "ci") return true;
  const tests = pr.files.filter((f) => /(^|\/)(tests?|__tests__)\/|\.test\.|test_[^/]*\.py$/.test(f)).length;
  if (tests && tests >= pr.files.length / 2) return true;
  return (typ === "fix" || typ === "refactor") && pr.files.some((f) => HEALTH_DIRS.test(f));
}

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
  // Three pools so multipliers and reliability workers aren't filtered out by volume.
  const shipPts = new Tally<string>(), revPts = new Tally<string>(), healthPts = new Tally<string>();
  for (const p of humans) shipPts.add(p.author!, p.htier ? tierPts(roundHalfEven(p.htier)) ?? 0 : 0);
  for (const [who, revs] of reviewCredit(prs)) {
    let s = 0;
    for (const { pr } of revs.values()) s += tierPts(Math.max(1, roundHalfEven(pr.htier)));
    revPts.add(who, s);
  }
  for (const p of humans) if (isHealthPath(p)) healthPts.add(p.author!);
  const pools = [shipPts.mostCommon(), revPts.mostCommon(), healthPts.mostCommon()].map((l) => l.map(([a]) => a));
  const cands: string[] = [];
  for (let i = 0; cands.length < N_CANDIDATES && i < 200; i++) {
    for (const pool of pools) if (pool[i] && !cands.includes(pool[i]) && cands.length < N_CANDIDATES) cands.push(pool[i]);
  }
  const pts = shipPts;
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
  writeFileSync(SHORTLIST, JSON.stringify({ candidates: cands, pools: pools.map((p) => p.slice(0, 15)) }, null, 1));
  console.log(`${prs.length} PRs, ${humans.length} human-authored, ${new Set(humans.map((p) => p.author)).size} authors`);
  console.log(`candidates: ${cands.join(", ")}`);
  console.log(`${toRate.length} PRs to rate in ${Math.ceil(toRate.length / BATCH_SIZE)} batches -> ${BATCH_DIR}`);
}

// ---------- stage 2: initiative inputs ----------

const INIT_IN = join(ROOT, "data", "initiative_inputs");
const INIT_DIR = join(ROOT, "data", "initiatives");
const EXTRA = join(ROOT, "data", "reviews_extra.json");
const PEOPLE_PER_INIT_BATCH = 5;

function loadRatings(): Map<number, RatingV2> {
  const ratings = new Map<number, RatingV2>();
  if (existsSync(RATING_DIR)) {
    for (const f of readdirSync(RATING_DIR).filter((f) => f.endsWith(".json")).sort()) {
      for (const r of JSON.parse(readFileSync(join(RATING_DIR, f), "utf8")) as RatingV2[]) ratings.set(Number(r.number), r);
    }
  }
  return ratings;
}

/** Each candidate's LLM-rated PRs, grouped 5 people per file, for the initiative-synthesis agents. */
function initiativesInput() {
  const { prs } = load();
  const ratings = loadRatings();
  const cands: string[] = JSON.parse(readFileSync(SHORTLIST, "utf8")).candidates;
  mkdirSync(INIT_IN, { recursive: true });
  for (const f of readdirSync(INIT_IN)) rmSync(join(INIT_IN, f));
  for (let i = 0; i < cands.length; i += PEOPLE_PER_INIT_BATCH) {
    const group = Object.fromEntries(cands.slice(i, i + PEOPLE_PER_INIT_BATCH).map((who) => [who,
      prs.filter((p) => p.author === who && ratings.has(p.number)).map((p) => {
        const r = ratings.get(p.number)!;
        return { n: p.number, d: p.mergedAt.slice(0, 10), title: p.title, area: p.area, tier: r.tier, kind: r.kind, reason: r.reason,
                 self_driving: p.labels.includes("self-driving") };
      })]));
    writeFileSync(join(INIT_IN, `group_${String(i / PEOPLE_PER_INIT_BATCH).padStart(2, "0")}.json`), JSON.stringify(group, null, 0));
  }
  console.log(`${Math.ceil(cands.length / PEOPLE_PER_INIT_BATCH)} initiative input groups -> ${INIT_IN}`);
}

// ---------- stage 3: build ----------

const WEEKS = 13;
const LENS_WEIGHTS: Record<Lens, number> = { outcomes: 0.3, hard: 0.2, multiplier: 0.25, health: 0.25 };
const AGENT_STAMP_FACTOR = 0.5; // comment-free approval of an AI-agent PR
const SELF_DRIVING_FACTOR = 0.5; // agent-generated PRs a human directed: half credit
const KIND_FROM_TYPE: Record<string, Kind> = { feat: "feature", fix: "fix", perf: "health", test: "health", tests: "health", ci: "enablement", refactor: "health" };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const hoursBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 3_600_000;

function build() {
  const { raw, prs } = load();
  const ratings = loadRatings();
  const extra: ReviewsExtra = existsSync(EXTRA) ? JSON.parse(readFileSync(EXTRA, "utf8")) : {};
  const cands: string[] = JSON.parse(readFileSync(SHORTLIST, "utf8")).candidates;
  const byNumber = new Map(prs.map((p) => [p.number, p]));
  const rc = reviewCredit(prs);
  const windowStart = Date.parse(raw.to) - WEEKS * 7 * 86_400_000;
  const people: Person[] = [];
  let initiativeCount = 0;

  const tierOf = (p: PR): Tier => ratings.has(p.number) ? Number(ratings.get(p.number)!.tier) as Tier
    : Math.min(2, Math.max(1, roundHalfEven(p.htier))) as Tier;

  for (const who of cands) {
    const mine = prs.filter((p) => p.author === who && !p.bot);
    const tiers = new Tally<number>(), kinds = new Tally<string>(), areaPts = new Tally<string>();
    const weeks = new Set<number>();
    const top: TopPR[] = [];
    let healthPts = 0, enablePts = 0, healthN = 0, enableN = 0, revertedN = 0, sdN = 0;

    for (const p of mine) {
      if (p.reverted) { revertedN++; continue; }
      const r = ratings.get(p.number);
      const tier = tierOf(p);
      const [typ] = parseTitle(p.title);
      const kind: Kind = r?.kind ?? KIND_FROM_TYPE[typ ?? ""] ?? "chore";
      const sd = p.labels.includes("self-driving");
      if (sd) sdN++;
      const pts = TIER_POINTS[tier] * (sd ? SELF_DRIVING_FACTOR : 1);
      tiers.add(tier); kinds.add(kind); areaPts.add(p.area, pts);
      if (kind === "health") { healthPts += pts; healthN++; }
      if (kind === "enablement") { enablePts += pts; enableN++; }
      if (tier >= 3 || kind === "health") weeks.add(Math.floor((Date.parse(p.mergedAt) - windowStart) / (7 * 86_400_000)));
      top.push({ n: p.number, t: p.title, u: p.url, tier, kind: r ? kind : "unrated", why: r?.reason ?? "(heuristic tier; not LLM-rated)",
                 area: p.area, d: p.mergedAt.slice(0, 10), churn: p.additions + p.deletions, sd });
    }
    top.sort((a, b) => b.tier - a.tier || b.churn - a.churn);

    // Initiatives: keep only PR numbers that really belong to this engineer (drops anything invented).
    const initFile = join(INIT_DIR, `${who}.json`);
    const rawInits: Initiative[] = existsSync(initFile) ? JSON.parse(readFileSync(initFile, "utf8")) : [];
    const initiatives: ScoredInitiative[] = rawInits.map((it) => {
      const own = it.prs.map(Number).filter((n) => byNumber.get(n)?.author === who && !byNumber.get(n)!.reverted);
      const sdShare = own.length ? own.filter((n) => byNumber.get(n)!.labels.includes("self-driving")).length / own.length : 0;
      const clamp = (x: number) => Math.min(5, Math.max(1, Math.round(Number(x) || 1)));
      const reach = clamp(it.reach), significance = clamp(it.significance), difficulty = clamp(it.difficulty);
      return { ...it, prs: own, reach, significance, difficulty,
               value: round(reach * significance * (1 - sdShare * (1 - SELF_DRIVING_FACTOR)), 1),
               links: own.slice(0, 12).map((n) => ({ n, t: byNumber.get(n)!.title, u: byNumber.get(n)!.url })) };
    }).filter((it) => it.prs.length > 0).sort((a, b) => b.value - a.value);
    initiativeCount += initiatives.length;

    // Reviews on others' PRs: depth from inline comments, speed from PR open -> first review.
    const revs = rc.get(who) ?? new Map();
    let comments = 0, agentRev = 0;
    const valueByAuthor = new Tally<string>();
    const authors = new Set<string>(), unblock: number[] = [];
    const revList: TopReview[] = [];
    for (const { pr } of revs.values()) {
      const x = extra[pr.number];
      const mineRev = x ? x.reviews.filter((r) => r.author === who) : [];
      const c = mineRev.reduce((s, r) => s + r.comments, 0);
      const first = mineRev.map((r) => r.at).filter(Boolean).sort()[0];
      // Unblocking speed only for teammates' PRs: instant approvals of AI-agent PRs would game it.
      if (x && first && !pr.bot) unblock.push(Math.max(0, hoursBetween(x.createdAt, first)));
      const tier = tierOf(pr);
      // Depth: inline comments raise a review's value up to 2x. A comment-free approval of an agent PR is light oversight: 0.5x.
      const agentRubberStamp = pr.bot && c === 0 ? AGENT_STAMP_FACTOR : 1;
      valueByAuthor.add(pr.author ?? "?", TIER_POINTS[tier] * (1 + Math.min(c, 10) / 10) * agentRubberStamp);
      comments += c;
      if (pr.bot) agentRev++; else authors.add(pr.author!);
      revList.push({ n: pr.number, t: pr.title, u: pr.url, tier, author: pr.bot ? `${pr.author} (AI agent)` : pr.author, comments: c });
    }
    revList.sort((a, b) => b.tier - a.tier || b.comments - a.comments);
    // Diminishing returns per author: approving one teammate's 1,000-PR stream counts less than helping 70 people.
    let reviewValue = 0;
    for (const v of valueByAuthor.values()) reviewValue += Math.sqrt(v);
    const topAuthor = valueByAuthor.mostCommon(1)[0];
    const topAuthorShare = revs.size ? [...revs.values()].filter(({ pr }) => pr.author === topAuthor?.[0]).length / revs.size : 0;

    people.push({
      login: who, prs: mine.length, rated: mine.filter((p) => ratings.has(p.number)).length,
      tiers: Object.fromEntries([...tiers].map(([k, v]) => [String(k), v])), kinds: Object.fromEntries(kinds),
      areas: areaPts.mostCommon(6).map(([a, v]) => [a, round(v, 1)]),
      initiatives,
      reviews: revs.size, review_comments: comments, authors_helped: authors.size, agent_pr_reviews: agentRev,
      median_unblock_h: unblock.length >= 20 ? round(median(unblock) ?? 0, 1) : null,
      top_author_share: round(topAuthorShare, 2), top_author: topAuthor?.[0] ?? null,
      enablement_prs: enableN, health_prs: healthN, weeks_active: weeks.size, reverted: revertedN, self_driving: sdN,
      sub: { review_value: reviewValue, authors_helped: authors.size, enablement: enablePts, health_pts: healthPts,
             outcomes_raw: initiatives.reduce((s, i) => s + i.value, 0),
             hard_raw: initiatives.filter((i) => i.difficulty >= 3).reduce((s, i) => s + i.difficulty, 0) },
      lenses: { outcomes: 0, hard: 0, multiplier: 0, health: 0 }, score: 0, value_rank: 0, count_rank: 0, overlooked: null,
      top_prs: top.slice(0, 10), top_reviews: revList.slice(0, 6),
    });
  }

  // ---- normalize sub-scores to 0-100 vs the best candidate, then combine into lenses ----
  const scale = (key: string, f: (x: number) => number = (x) => x) => {
    const mx = Math.max(...people.map((p) => f(p.sub[key]))) || 1;
    for (const p of people) p.sub[`${key}_n`] = round((100 * f(p.sub[key])) / mx, 1);
  };
  scale("outcomes_raw"); scale("hard_raw"); scale("review_value"); scale("authors_helped");
  scale("enablement", Math.sqrt); scale("health_pts", Math.sqrt);
  const fastest = Math.min(...people.map((p) => p.median_unblock_h ?? Infinity).filter((h) => h > 0));
  for (const p of people) {
    const s = p.sub;
    s.speed_n = p.median_unblock_h ? round(100 * Math.min(1, Math.max(fastest, 0.5) / Math.max(p.median_unblock_h, 0.5)), 1) : 0;
    s.sustained_n = round((100 * p.weeks_active) / WEEKS, 1);
    const revertRate = p.prs ? p.reverted / p.prs : 0;
    s.revert_penalty = round(Math.min(0.5, revertRate * 5), 3);
    p.lenses = {
      outcomes: s.outcomes_raw_n,
      hard: s.hard_raw_n,
      multiplier: round(0.5 * s.review_value_n + 0.2 * s.authors_helped_n + 0.2 * s.enablement_n + 0.1 * s.speed_n, 1),
      health: round((0.6 * s.health_pts_n + 0.4 * s.sustained_n) * (1 - s.revert_penalty), 1),
    };
  }
  for (const k of ["multiplier", "health"] as Lens[]) { // rescale combined lenses so the best = 100
    const mx = Math.max(...people.map((p) => p.lenses[k])) || 1;
    for (const p of people) p.lenses[k] = round((100 * p.lenses[k]) / mx, 1);
  }
  for (const p of people) p.score = round((Object.keys(LENS_WEIGHTS) as Lens[]).reduce((s, k) => s + LENS_WEIGHTS[k] * p.lenses[k], 0), 1);

  // ---- the "overlooked" callout: value rank vs the rank a PR-count metric would give ----
  people.sort((a, b) => b.prs - a.prs).forEach((p, i) => (p.count_rank = i + 1));
  people.sort((a, b) => b.score - a.score).forEach((p, i) => (p.value_rank = i + 1));
  const medPrs = median(people.map((p) => p.prs))!;
  for (const p of people) {
    const gap = p.count_rank - p.value_rank;
    const strong = (["multiplier", "health"] as Lens[]).filter((k) => p.lenses[k] >= 70);
    if (gap >= 8) p.overlooked = `#${p.value_rank} on value but #${p.count_rank} on PR count`;
    else if (strong.length && p.prs <= medPrs) p.overlooked = `${strong.join(" & ")} ≥70 with below-median PR count (${p.prs})`;
  }

  const humans = prs.filter((p) => !p.bot);
  const out: Dashboard = {
    repo: raw.repo, from: raw.from, to: raw.to, fetchedAt: raw.fetchedAt, weeks: WEEKS,
    totals: { prs: prs.length, human_prs: humans.length, bot_prs: prs.length - humans.length,
              authors: new Set(humans.map((p) => p.author)).size, rated: ratings.size, candidates: cands.length, initiatives: initiativeCount },
    weights: LENS_WEIGHTS, tier_points: TIER_POINTS, people,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out));
  for (const p of people.slice(0, 12)) {
    const l = p.lenses;
    console.log(`${String(p.value_rank).padStart(2)} ${p.score.toFixed(1).padStart(5)} ${p.login.padEnd(16)} out=${l.outcomes} hard=${l.hard} mult=${l.multiplier} health=${l.health} prs=${p.prs}(#${p.count_rank}) inits=${p.initiatives.length}${p.overlooked ? "  ★ " + p.overlooked : ""}`);
  }
}

const cmd = process.argv[2];
if (cmd === "shortlist") shortlist();
else if (cmd === "initiatives-input") initiativesInput();
else if (cmd === "build") build();
else { console.error("usage: tsx pipeline/analyze.ts <shortlist|initiatives-input|build>"); process.exit(1); }
