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

// ---------- v2 ----------

/** data/reviews_extra.json: review timing + inline comment counts per PR. */
export type ReviewsExtra = Record<number, {
  createdAt: string;
  reviews: { author: string | null; state: string; at: string | null; comments: number }[];
}>;

export type Kind = "feature" | "fix" | "health" | "enablement" | "chore";

/** Rating v2 adds a kind tag. */
export interface RatingV2 extends Rating { kind: Kind }

/** LLM-grouped delivered initiative (data/initiatives/<login>.json). */
export interface Initiative {
  name: string;
  prs: number[];
  outcome: string;
  reach: number;        // 1-5: internal only ... all customers
  significance: number; // 1-5: incremental ... new capability
  difficulty: number;   // 1-5: routine ... hard/strategic
}

export type Lens = "outcomes" | "hard" | "multiplier" | "health";

export interface TopPR {
  n: number; t: string; u: string; tier: Tier; kind: Kind | "unrated"; why: string; area: string; d: string; churn: number; sd: boolean;
}

export interface TopReview {
  n: number; t: string; u: string; tier: Tier; author: string | null; comments: number;
}

export interface ScoredInitiative extends Initiative {
  value: number;            // reach x significance (x self-driving factor)
  links: { n: number; t: string; u: string }[];
}

export interface Person {
  login: string;
  prs: number;
  rated: number;
  tiers: Record<string, number>;
  kinds: Record<string, number>;
  areas: [string, number][];
  initiatives: ScoredInitiative[];
  // Multiplier evidence
  reviews: number;              // distinct PRs reviewed (others')
  review_comments: number;      // inline comments left on others' PRs
  authors_helped: number;
  agent_pr_reviews: number;
  median_unblock_h: number | null;
  top_author: string | null;     // whose PRs they review most
  top_author_share: number;      // share of their reviews on that one author
  enablement_prs: number;
  // Health evidence
  health_prs: number;
  weeks_active: number;         // of WEEKS
  reverted: number;
  self_driving: number;
  // Sub-scores and lenses (0-100)
  sub: Record<string, number>;
  lenses: Record<Lens, number>;
  score: number;
  value_rank: number;
  count_rank: number;
  overlooked: string | null;
  top_prs: TopPR[];
  top_reviews: TopReview[];
}

/** site/data.json */
export interface Dashboard {
  repo: string;
  from: string;
  to: string;
  fetchedAt: string;
  weeks: number;
  totals: { prs: number; human_prs: number; bot_prs: number; authors: number; rated: number; candidates: number; initiatives: number };
  weights: Record<Lens, number>;
  tier_points: Record<Tier, number>;
  people: Person[];
}
