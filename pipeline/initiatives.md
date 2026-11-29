# Initiative synthesis rubric (used by score.ts --initiatives and by the initiative agents)

You get one engineer's LLM-rated merged PRs from PostHog/posthog over the last 90 days
(number, date, title, area, tier 1–5, kind, one-line reason, self_driving flag).

Group them into **3–6 initiatives**: the projects this engineer actually delivered, the way an engineering leader
would describe their quarter ("Built the MCP server registry", "Migrated logs metrics off the legacy cluster").
- An initiative is a coherent outcome: several related PRs, or one PR of tier 4+.
- Use only PR numbers from the input. Every PR may appear in at most one initiative. Leave trivial leftovers out.
- Name: ≤ 8 words, outcome-oriented. Outcome: ≤ 20 words, what users or engineers can now do, or what got better.

Rate each initiative 1–5 on three axes. Be calibrated: 3 is solid, 5 is rare.

| | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| **reach**: who benefits | one internal team | a niche feature's users | users of one product | many customers or several products, or the whole eng org | essentially all PostHog customers / platform-wide |
| **significance**: how much it changes things | polish | incremental | meaningful improvement | new capability or major reliability/perf win | new product or step change |
| **difficulty**: technical depth or strategic weight | routine | moderate | complex (multi-system, data correctness) | hard (scale, distributed systems, migrations, core infra) | core architecture or strategically critical |

Rules:
- Templated or repetitive work (the Nth connector following a pattern) has difficulty ≤ 2, however many PRs it has.
- Many PRs ≠ high ratings. Rate the outcome, not the volume.
- If most of an initiative's PRs are `self_driving` (agent-generated), still rate the outcome; scoring discounts it separately.

Output: a JSON array
`[{"name": "...", "prs": [123, 456], "outcome": "...", "reach": 3, "significance": 4, "difficulty": 3}]`
