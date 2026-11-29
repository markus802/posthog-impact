/**
 * Fetch all merged PRs in PostHog/posthog for the last N days via GitHub GraphQL (uses `gh` CLI auth).
 *
 * The search API caps at 1000 results/query and PostHog merges ~250 PRs/day, so we query 1-day windows
 * and paginate within each. Every finished day is cached in data/cache/ so reruns resume.
 * Output: data/raw_prs.json
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { RawDump, RawPR } from "./types.ts";

const run = promisify(execFile);
const REPO = "PostHog/posthog";
const DAYS = 92; // >= 90 days, small buffer
const CONCURRENCY = 8;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "raw_prs.json");
const CACHE = join(ROOT, "data", "cache");

const QUERY = `
query($q: String!, $cursor: String) {
  search(query: $q, type: ISSUE, first: 40, after: $cursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title url createdAt mergedAt additions deletions changedFiles
        bodyText
        author { login __typename }
        labels(first: 10) { nodes { name } }
        files(first: 60) { nodes { path } }
        reviews(first: 40) { nodes { author { login } state body } }
        closingIssuesReferences(first: 5) { totalCount }
        comments { totalCount }
      }
    }
  }
}`;

// Minimal shape of the GraphQL node we read.
interface GqlPR {
  number: number; title: string; url: string; createdAt: string; mergedAt: string;
  additions: number; deletions: number; changedFiles: number; bodyText: string | null;
  author: { login: string; __typename: string } | null;
  labels: { nodes: { name: string }[] };
  files: { nodes: { path: string }[] } | null;
  reviews: { nodes: { author: { login: string } | null; state: string; body: string | null }[] };
  closingIssuesReferences: { totalCount: number };
  comments: { totalCount: number };
}
interface SearchPage { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: (GqlPR | null)[] }

async function gql(q: string, cursor?: string): Promise<SearchPage> {
  const args = ["api", "graphql", "-f", `query=${QUERY}`, "-f", `q=${q}`];
  if (cursor) args.push("-f", `cursor=${cursor}`);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const { stdout } = await run("gh", args, { maxBuffer: 64 * 1024 * 1024 });
      return JSON.parse(stdout).data.search;
    } catch (e) {
      lastErr = e;
      console.error(`retry ${attempt} ${q}: ${String(e).slice(0, 200)}`);
    }
  }
  throw lastErr;
}

const slim = (pr: GqlPR): RawPR => ({
  number: pr.number, title: pr.title, url: pr.url, createdAt: pr.createdAt, mergedAt: pr.mergedAt,
  additions: pr.additions, deletions: pr.deletions, changedFiles: pr.changedFiles,
  body: Array.from(pr.bodyText ?? "").slice(0, 1200).join(""),
  author: pr.author?.login ?? null, authorType: pr.author?.__typename ?? null,
  labels: pr.labels.nodes.map((l) => l.name),
  files: (pr.files?.nodes ?? []).map((f) => f.path),
  reviews: pr.reviews.nodes.map((r) => ({ author: r.author?.login ?? null, state: r.state, bodyLen: (r.body ?? "").length })),
  closesIssues: pr.closingIssuesReferences.totalCount,
  comments: pr.comments.totalCount,
});

async function fetchDay(day: string): Promise<RawPR[]> {
  const cf = join(CACHE, `${day}_${day}.json`);
  if (existsSync(cf)) return JSON.parse(readFileSync(cf, "utf8"));
  const q = `repo:${REPO} is:pr is:merged merged:${day}..${day}`;
  const out: RawPR[] = [];
  let cursor: string | undefined;
  for (;;) {
    const s = await gql(q, cursor);
    if (s.issueCount > 1000) throw new Error(`window too large: ${q} (${s.issueCount})`);
    for (const n of s.nodes) if (n) out.push(slim(n));
    if (!s.pageInfo.hasNextPage) break;
    cursor = s.pageInfo.endCursor;
  }
  console.error(`${day}: ${out.length} PRs`);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cf, JSON.stringify(out));
  return out;
}

async function main() {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const today = new Date();
  const start = new Date(today.getTime() - DAYS * 86_400_000);
  const days: string[] = [];
  for (let d = new Date(start); iso(d) <= iso(today); d = new Date(d.getTime() + 86_400_000)) days.push(iso(d));

  // Simple worker pool.
  const results: RawPR[][] = new Array(days.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < days.length) { const i = next++; results[i] = await fetchDay(days[i]); }
  }));

  const byNumber = new Map<number, RawPR>();
  for (const chunk of results) for (const p of chunk) byNumber.set(p.number, p);
  const prs = [...byNumber.values()].sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
  const dump: RawDump = { repo: REPO, from: iso(start), to: iso(today), fetchedAt: new Date().toISOString(), prs };
  writeFileSync(OUT, JSON.stringify(dump));
  console.error(`TOTAL ${prs.length} PRs -> ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
