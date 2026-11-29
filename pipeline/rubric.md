# PR impact rubric (used by score.py and by the rating agents)

Rate each merged PR 1–5 on **how much it matters to PostHog's users or engineering org**, NOT on size.
Judge from the title, description excerpt, product area and file paths.

| Tier | Label | Typical examples |
|---|---|---|
| 1 | Trivial | typo/copy, version bump, flag flip, config tweak, snapshot/test-only, lint, small revert |
| 2 | Small | minor bug fix or UI tweak with limited blast radius, small internal refactor |
| 3 | Meaningful | user-visible feature increment, customer-affecting bug fix, notable refactor/perf tweak |
| 4 | Significant | new capability or product surface, important reliability/perf/cost win, incident or data-correctness fix, infra many teams rely on |
| 5 | Foundational | new product or system, architecture change others build on, large measurable perf/cost win |

Rules:
- Big diffs are not automatically high tier (generated code, migrations, snapshots, vendored files).
- Small diffs can be tier 4–5 (e.g. a one-line fix to a data-loss bug in ingestion).
- Templated / repetitive work (e.g. the Nth data-warehouse connector or 'add N tables to X source' following an
  established pattern) is rated on its own merit but capped at tier 3 unless it introduces something new.
- When unsure between two tiers, pick the lower one.

Output per PR: `{"number": <int>, "tier": <1-5>, "reason": "<= 15 words, concrete: what it changed and why it matters"}`
