// Shared data contracts: pipeline writes these, the dashboard reads them.

export type Tier = 1 | 2 | 3 | 4 | 5;

export interface Review {
  author: string | null;
  state: string;
  bodyLen: number;
}

/** One merged PR as stored in data/raw_prs.json (slimmed from GitHub GraphQL). */
export interface RawPR {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  mergedAt: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  body: string;
  author: string | null;
  authorType: string | null;
  labels: string[];
  files: string[];
  reviews: Review[];
  closesIssues: number;
  comments: number;
}

export interface RawDump {
  repo: string;
  from: string;
  to: string;
  fetchedAt: string;
  prs: RawPR[];
}

/** Input row for the LLM judge (data/batches/*.json). */
export interface BatchPR {
  number: number;
  title: string;
  area: string;
  churn: number;
  files: number;
  sample_paths: string[];
  body: string;
}

/** Output row of the LLM judge (data/ratings/*.json). */
export interface Rating {
  number: number;
  tier: Tier;
  reason: string;
}

export type Pillar = "shipped" | "enablement" | "breadth";

export interface TopPR {
  n: number; t: string; u: string; tier: Tier; why: string; area: string; d: string; churn: number;
}

export interface TopReview {
  n: number; t: string; u: string; tier: Tier; author: string | null; subst: boolean;
}

export interface Person {
  login: string;
  prs: number;
  tiers: Record<string, number>;
  shipped: number;
  major_pts: number;
  small_pts: number;
  enablement: number;
  breadth: number;
  areas: [string, number][];
  reviews: number;
  substantive_reviews: number;
  bot_pr_reviews: number;
  unrated: number;
  top_prs: TopPR[];
  top_reviews: TopReview[];
  shipped_n: number;
  enablement_n: number;
  breadth_n: number;
  score: number;
}

/** site/data.json */
export interface Dashboard {
  repo: string;
  from: string;
  to: string;
  fetchedAt: string;
  totals: { prs: number; human_prs: number; bot_prs: number; authors: number; rated: number; candidates: number };
  weights: Record<Pillar, number>;
  tier_points: Record<Tier, number>;
  small_k: number;
  people: Person[];
}
