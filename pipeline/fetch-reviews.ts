/**
 * Extra review signals for the Multiplier lens: when each review was submitted and how many inline
 * comments it carried. Lighter query than fetch.ts, cached per day in data/cache_reviews/.
 * Output: data/reviews_extra.json  { [prNumber]: { createdAt, reviews: [{author, state, at, comments}] } }
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REPO, dayWindows, pool, searchAll } from "./github.ts";
import type { ReviewsExtra } from "./types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "data", "cache_reviews");
const OUT = join(ROOT, "data", "reviews_extra.json");

const QUERY = `
query($q: String!, $cursor: String) {
  search(query: $q, type: ISSUE, first: 50, after: $cursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest {
      number createdAt
      reviews(first: 40) { nodes { author { login } state submittedAt comments { totalCount } } }
    } }
  }
}`;

interface Node {
  number: number; createdAt: string;
  reviews: { nodes: { author: { login: string } | null; state: string; submittedAt: string | null; comments: { totalCount: number } }[] };
}

async function day(d: string): Promise<[number, ReviewsExtra[number]][]> {
  const cf = join(CACHE, `${d}.json`);
  if (existsSync(cf)) return JSON.parse(readFileSync(cf, "utf8"));
  const nodes = await searchAll<Node>(QUERY, `repo:${REPO} is:pr is:merged merged:${d}..${d}`);
  const rows: [number, ReviewsExtra[number]][] = nodes.map((n) => [n.number, {
    createdAt: n.createdAt,
    reviews: n.reviews.nodes.map((r) => ({ author: r.author?.login ?? null, state: r.state, at: r.submittedAt, comments: r.comments.totalCount })),
  }]);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cf, JSON.stringify(rows));
  console.error(`${d}: ${rows.length}`);
  return rows;
}

const all = (await pool(dayWindows(92), 8, day)).flat();
writeFileSync(OUT, JSON.stringify(Object.fromEntries(all)));
console.error(`TOTAL ${all.length} PRs -> ${OUT}`);
