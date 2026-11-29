// Shared GitHub GraphQL helpers (gh CLI auth): day windows, retrying search, worker pool.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
export const REPO = "PostHog/posthog";

export interface SearchPage<T> {
  issueCount: number;
  pageInfo: { hasNextPage: boolean; endCursor: string };
  nodes: (T | null)[];
}

/** Run a search query (expects `$q` and `$cursor` variables) with retries. */
export async function searchPage<T>(query: string, q: string, cursor?: string): Promise<SearchPage<T>> {
  const args = ["api", "graphql", "-f", `query=${query}`, "-f", `q=${q}`];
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

/** All nodes for one search query, paginated. Throws if the window exceeds the 1000-result search cap. */
export async function searchAll<T>(query: string, q: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (;;) {
    const s = await searchPage<T>(query, q, cursor);
    if (s.issueCount > 1000) throw new Error(`window too large: ${q} (${s.issueCount})`);
    for (const n of s.nodes) if (n) out.push(n);
    if (!s.pageInfo.hasNextPage) return out;
    cursor = s.pageInfo.endCursor;
  }
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Every calendar day (UTC) from `days` ago through today. */
export function dayWindows(days: number): string[] {
  const today = new Date();
  const out: string[] = [];
  for (let d = new Date(today.getTime() - days * 86_400_000); isoDay(d) <= isoDay(today); d = new Date(d.getTime() + 86_400_000)) {
    out.push(isoDay(d));
  }
  return out;
}

/** Map items through an async fn with bounded concurrency, preserving order. */
export async function pool<A, B>(items: A[], concurrency: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const results: B[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i]); }
  }));
  return results;
}
