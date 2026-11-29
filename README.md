# Who creates sustained value at PostHog? (last 90 days)

**Dashboard:** https://markus802.github.io/posthog-impact/

A one-page dashboard for a busy engineering leader: the top 5 engineers by sustained value in `PostHog/posthog`, answers to five questions about *how* they create it, and the evidence behind every number (initiatives expand to their PRs; every PR links to GitHub with the judge's reason).

## The question

**Which engineers show the strongest evidence of creating sustained value for PostHog, through their own technical work *and* by making others more effective?**

PostHog's codebase is heavily AI-assisted: 96% of PR descriptions are templated, an AI agent authors 2,702 PRs, and one engineer merged 3,377 PRs in 90 days. Output volume is cheap, so **nothing counts lines, commits or PRs directly**. Five questions map onto four scored lenses and one callout:

| Question | Lens (weight) | How it's measured |
|---|---|---|
| Who delivers meaningful business and product outcomes? | **Outcomes** (30%) | An LLM groups each engineer's judged PRs into 3–6 **initiatives** and rates reach × significance (1–5 each). Volume inside an initiative adds nothing. |
| Who solves difficult or strategic problems? | **Hard problems** (20%) | The same pass rates difficulty 1–5 (templated work ≤2). Σ difficulty over initiatives rated ≥3. |
| Who makes other engineers more effective? | **Multiplier** (25%) | Review value (reviewed PR's tier × inline-comment depth, **√ per author** so approving one person's 1,000-PR stream ≠ helping 70 people, comment-free AI-agent approvals at 0.5×), distinct teammates helped, own enablement PRs (tooling, CI, shared abstractions), unblocking speed. |
| Who improves long-term health and reliability? | **Health** (25%) | PRs tagged `health` (tests, flaky fixes, perf, incident/data fixes, cleanup, legacy migrations) + sustained activity (weeks of 13 with meaningful work) − reverts. |
| Who contributes in ways conventional metrics overlook? | **★ callout** (not scored) | PR-count rank vs value rank; flags people ≥8 places higher on value, or strong Multiplier/Health on below-median volume. |

Each lens is scaled 0–100 against the best of 30 shortlisted engineers. The sliders re-weight live.

## Pipeline (TypeScript)

```
GitHub GraphQL ──► fetch.ts ─────────► raw_prs.json (21,940 merged PRs, 92 days)
               └─► fetch-reviews.ts ─► reviews_extra.json (review timestamps + inline comment counts)
                                    │
     analyze.ts shortlist      3 pools (shipped / reviews / reliability paths) → 30 candidates
                                    │   → each candidate's 80 most substantial PRs → batches
     LLM judge (rubric.md)     2,185 PRs → tier + kind + reason        → data/ratings/
     analyze.ts initiatives-input → LLM (initiatives.md) → 168 initiatives → data/initiatives/
                                    │   (PR numbers validated against authorship)
     analyze.ts build          4 lenses + overlooked callout → site/data.json
                                    ▼
     site/ (static HTML + app.ts bundled by esbuild); no API calls at view time
```

Two funnels keep the LLM where it changes the answer: a cheap heuristic picks the shortlist, the PR judge tags each PR, and an initiative judge turns PRs into the projects a leader would actually describe.

```bash
npm install
npm run fetch        # needs `gh auth login`
npm run fetch:reviews
npm run shortlist
npm run score        # needs ANTHROPIC_API_KEY (env or .env)
npm run initiatives && npm run score:initiatives
npm run build        # data + site
npm run serve
```

In the original run, ratings and initiatives were produced by Claude Code subagents using the same rubrics and output formats. `score.ts` reproduces both steps with the Anthropic API.

## Known limits

- GitHub only: incidents, design, mentoring, hiring and customer work are invisible.
- The judges read PR text, not diffs. Every initiative expands to its PRs and every PR has the judge's reason. Spot-check them.
- LLM ratings are noisy relative judgments: treat scores within about 3 points as ties, and use the sliders to test whether a conclusion depends on the weights.
- Only the 30 shortlisted engineers are scored. PRs beyond each one's 80 judged PRs count only toward Health and Sustained, via their heuristic tier.
- `self-driving` (agent-generated) PRs credited to humans count at 0.5×.
