# Who drove impact at PostHog? (last 90 days)

**Dashboard:** https://markus802.github.io/posthog-impact/

A one-page dashboard for a busy engineering leader: the top 5 most impactful engineers in `PostHog/posthog`, **why** they rank there, and the evidence (every PR links to GitHub and has the LLM's one-line reason).

## What "impact" means here

Impact = **shipping work that matters** + **making teammates' important work better** + **owning more than one corner of the product**.

Counts (lines, commits, PRs) are deliberately not the score. In this window one engineer merged 3,377 PRs, mostly templated data-warehouse connectors. A count-based metric would just measure throughput.

| Pillar | Weight | How it's computed |
|---|---|---|
| **Shipped** | 60% | Each PR gets a 1–5 tier from an LLM judge against a fixed [rubric](pipeline/rubric.md) (title, description, area, paths; *not* size). Tier points are superlinear (0.25 / 1 / 3 / 8 / 15). `major + 5·log₂(1 + small)`: tier 3+ work counts fully, tier 1–2 work has diminishing returns. |
| **Enablement** | 25% | Reviews on *other people's* merged PRs, weighted by that PR's tier, ×1.5 when substantive (changes requested or a ≥150-char review). Square root so one very prolific reviewer doesn't flatten everyone else. AI review bots are excluded. |
| **Breadth** | 15% | Number of product areas (dominant product directory, e.g. `products/surveys`, `rust/feature-flags`) where they shipped at least one tier 3+ PR. |

Each pillar is scaled 0–100 against the best candidate. The weight sliders on the page let you check how robust the ranking is.

## Pipeline (TypeScript)

```
GitHub GraphQL ──► fetch.ts ──► raw_prs.json (21,940 merged PRs, 92 days)
                                    │
                     analyze.ts shortlist   cheap heuristic tier on ALL PRs → top 15 candidates
                                    │       → each candidate's 80 most substantial PRs → batches
                                    ▼
                     LLM judge (rubric.md)  1,131 PRs → tier + reason → data/ratings/*.json
                                    │
                     analyze.ts build       tiers + reviews + areas → site/data.json
                                    ▼
                     site/ (static HTML + app.ts bundled by esbuild); no API calls at view time
```

This is a **funnel**: an LLM judge on all ~20k PRs doesn't fit the time box, so a cheap heuristic picks the shortlist and the expensive judge runs only where it changes the answer.

```bash
npm install
npm run fetch        # needs `gh auth login`
npm run shortlist
npm run score        # needs ANTHROPIC_API_KEY (env or .env)
npm run build        # data + site
npm run serve
```

In the original run the ratings were produced by Claude Code subagents using the same rubric and output format. `score.ts` reproduces that step with the Anthropic API.

## Known limits

- GitHub only: incidents, design, mentoring and customer work are invisible.
- The judge sees PR text, not diffs. Well-described PRs can be rated higher than terse ones. Spot-check the reasons.
- PRs beyond each candidate's 80 LLM-rated ones are capped at tier 2 (conservative). Engineers outside the heuristic top 15 aren't scored.
- PostHog's AI-agent account (`posthog`) is excluded as an author. Humans who review its PRs get enablement credit (shown separately).
