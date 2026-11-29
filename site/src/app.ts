// Dashboard: reads the precomputed site/data.json (no API calls, no keys), renders the top 5 and their evidence.
// Bundled by esbuild to site/app.js (`npm run build:site`).
import type { Dashboard, Person, Pillar, Tier } from "../../pipeline/types.ts";

const TIER_LABEL: Record<Tier, string> = { 1: "Trivial", 2: "Small", 3: "Meaningful", 4: "Significant", 5: "Foundational" };
const TIER_DESC: Record<Tier, string> = {
  1: "typo, bump, flag flip, test/snapshot only",
  2: "minor fix or tweak, limited blast radius",
  3: "user-visible feature increment, customer-affecting fix",
  4: "new capability, major reliability/perf win, incident/data-correctness fix",
  5: "new product/system, architecture others build on",
};
const PILLARS: Pillar[] = ["shipped", "enablement", "breadth"];
const TIERS: Tier[] = [1, 2, 3, 4, 5];

type Ranked = Person & { s: number };

let D: Dashboard;
let W: Record<Pillar, number>;
let sel: string | undefined;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const tierColor = (t: number) => `var(--t${t})`;
const tierBadge = (t: Tier, title = "") =>
  `<span class="tb" style="background:${tierColor(t)};${t < 3 ? "color:#333" : ""}"${title ? ` title="${title}"` : ""}>${t}</span>`;
const sig = (p: Person) => (p.tiers["4"] ?? 0) + (p.tiers["5"] ?? 0);
const score = (p: Person) => PILLARS.reduce((s, k) => s + W[k] * p[`${k}_n`], 0);

async function init() {
  D = (await (await fetch("data.json")).json()) as Dashboard;
  W = { ...D.weights };
  for (const k of PILLARS) {
    const input = $<HTMLInputElement>(`w_${k}`);
    input.value = String(Math.round(W[k] * 100));
    input.addEventListener("input", onWeights);
  }
  const t = D.totals;
  $("sub").textContent = `${D.repo} · merged PRs ${D.from} → ${D.to} · ${t.prs.toLocaleString()} PRs analyzed (${t.bot_prs.toLocaleString()} bot PRs excluded) · ${t.authors} human authors`;
  $("foot").textContent = `${t.rated.toLocaleString()} PRs individually LLM-rated across the ${t.candidates} shortlisted engineers · data fetched ${D.fetchedAt.slice(0, 16).replace("T", " ")} UTC`;

  // Event delegation: any element with data-login selects that engineer.
  document.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-login]");
    if (el) { sel = el.dataset.login; render(); }
  });
  $("openM").addEventListener("click", () => $("m").classList.add("open"));
  $("m").addEventListener("click", (e) => {
    if (e.target === $("m") || (e.target as HTMLElement).id === "closeM") $("m").classList.remove("open");
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("m").classList.remove("open"); });

  render();
  renderModal();
}

function onWeights() {
  const raw = PILLARS.map((k) => Number($<HTMLInputElement>(`w_${k}`).value));
  const tot = raw.reduce((a, b) => a + b, 0);
  PILLARS.forEach((k, i) => (W[k] = tot ? raw[i] / tot : 1 / 3));
  render();
}

function whyLine(p: Person) {
  const area = p.areas[0]?.[0] ?? "—";
  return `${sig(p)} significant PRs (of ${p.prs}), mostly in ${area} · ${p.reviews} reviews given (${p.substantive_reviews} substantive) · ${p.breadth} areas`;
}

function render() {
  for (const k of PILLARS) $(`v_${k}`).textContent = `${Math.round(W[k] * 100)}%`;
  const ranked: Ranked[] = D.people.map((p) => ({ ...p, s: score(p) })).sort((a, b) => b.s - a.s);
  const top = ranked.slice(0, 5);
  if (!sel || !ranked.some((p) => p.login === sel)) sel = top[0].login;

  const defaultTop = [...D.people].sort((a, b) => b.score - a.score).slice(0, 5).map((p) => p.login).join();
  const dw = PILLARS.map((k) => Math.round(D.weights[k] * 100)).join(" / ");
  $("wnote").textContent = top.map((p) => p.login).join() === defaultTop
    ? `Drag to test how robust the ranking is. Default weights: ${dw}.`
    : `Ranking changed vs. default weights (${dw}).`;

  $("list").innerHTML = top.map((p, i) => `
    <div class="row ${p.login === sel ? "sel" : ""}" data-login="${esc(p.login)}">
      <div class="rank">${i + 1}</div>
      <img src="https://github.com/${esc(p.login)}.png?size=68" alt="" loading="lazy">
      <div>
        <div class="name">${esc(p.login)}</div>
        <div class="why">${esc(whyLine(p))}</div>
        <div class="bar" title="Contribution of each pillar to the score">
          <span style="width:${W.shipped * p.shipped_n}%;background:var(--ship)"></span>
          <span style="width:${W.enablement * p.enablement_n}%;background:var(--enable)"></span>
          <span style="width:${W.breadth * p.breadth_n}%;background:var(--breadth)"></span>
        </div>
      </div>
      <div class="score">${p.s.toFixed(0)}<small>/ 100</small></div>
    </div>`).join("");

  $("table").innerHTML = `<table class="cmp"><thead><tr><th>#</th><th>All ${ranked.length} shortlisted</th>
    <th style="color:var(--ship)">Shipped</th><th style="color:var(--enable)">Enable</th><th style="color:var(--breadth)">Breadth</th>
    <th>T4+ PRs</th><th>PRs</th><th>Score</th></tr></thead><tbody>${ranked.map((p, i) => `
    <tr data-login="${esc(p.login)}" class="${i < 5 ? "top5" : ""} ${i === 5 ? "cut" : ""} ${p.login === sel ? "sel" : ""}">
      <td>${i + 1}</td><td>${esc(p.login)}</td><td>${p.shipped_n.toFixed(0)}</td><td>${p.enablement_n.toFixed(0)}</td>
      <td>${p.breadth_n.toFixed(0)}</td><td>${sig(p)}</td><td>${p.prs.toLocaleString()}</td><td>${p.s.toFixed(1)}</td></tr>`).join("")}
    </tbody></table>`;

  const idx = ranked.findIndex((p) => p.login === sel);
  renderDetail(ranked[idx], idx + 1);
}

function renderDetail(p: Ranked, rank: number) {
  const tot = TIERS.reduce((a, t) => a + (p.tiers[t] ?? 0), 0) || 1;
  const tierBar = [...TIERS].reverse().map((t) => {
    const n = p.tiers[t] ?? 0;
    if (!n) return "";
    return `<span style="width:${(100 * n) / tot}%;background:${tierColor(t)};${t < 3 ? "color:#333" : ""}" title="Tier ${t} ${TIER_LABEL[t]}: ${n} PRs">${n / tot > 0.06 ? `T${t}: ${n}` : ""}</span>`;
  }).join("");
  const ghLink = `https://github.com/PostHog/posthog/pulls?q=is%3Apr+is%3Amerged+author%3A${encodeURIComponent(p.login)}`;

  $("detail").innerHTML = `
    <h2>#${rank} ${esc(p.login)}: the evidence <a href="${ghLink}" target="_blank" rel="noopener" style="font-weight:400;text-transform:none;letter-spacing:0">all PRs on GitHub ↗</a></h2>
    <div class="dhead">
      <div class="stat"><div class="k" style="color:var(--ship)">Shipped</div><div class="v">${p.shipped_n.toFixed(0)}</div>
        <div class="e">${p.major_pts.toFixed(0)} pts from tier 3+ · ${p.prs} PRs total</div></div>
      <div class="stat"><div class="k" style="color:var(--enable)">Enablement</div><div class="v">${p.enablement_n.toFixed(0)}</div>
        <div class="e">${p.reviews} reviews, ${p.substantive_reviews} substantive${p.bot_pr_reviews ? ` · ${p.bot_pr_reviews} on AI-agent PRs` : ""}</div></div>
      <div class="stat"><div class="k" style="color:var(--breadth)">Breadth</div><div class="v">${p.breadth_n.toFixed(0)}</div>
        <div class="e">${p.breadth} areas with a tier 3+ PR</div></div>
      <div class="stat"><div class="k">Significant PRs</div><div class="v">${sig(p)}</div>
        <div class="e">tier 4–5 by rubric${p.tiers.reverted ? ` · ${p.tiers.reverted} reverted` : ""}</div></div>
    </div>
    <div class="sec">PR mix by impact tier (${p.prs - p.unrated} LLM-rated, ${p.unrated} heuristic)</div>
    <div class="tiers">${tierBar}</div>
    <div class="chips">${p.areas.map(([a, v]) => `<span class="chip" title="${v} shipped points">${esc(a)} · ${v}</span>`).join("")}</div>
    <div class="scroll">
      <div class="sec">Highest-impact PRs shipped (LLM's reason)</div>
      <table>${p.top_prs.slice(0, 8).map((x) => `<tr>
        <td>${tierBadge(x.tier, TIER_LABEL[x.tier])}</td>
        <td class="prt"><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a><div class="r">${esc(x.why)}</div></td>
        <td class="meta">#${x.n}<br>${x.d}</td></tr>`).join("")}</table>
      <div class="sec" style="margin-top:6px">Most important reviews given</div>
      <table>${p.top_reviews.slice(0, 5).map((x) => `<tr>
        <td>${tierBadge(x.tier)}</td>
        <td class="prt"><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a><div class="r">by ${esc(x.author)}${x.subst ? " · substantive review (changes requested or detailed comment)" : ""}</div></td>
        <td class="meta">#${x.n}</td></tr>`).join("")}</table>
    </div>`;
}

function renderModal() {
  const tp = D.tier_points, w = D.weights, t = D.totals;
  const maxPrs = Math.max(...D.people.map((p) => p.prs));
  $("mcard").innerHTML = `<button class="link x" id="closeM">Close</button>
  <h3>What "impact" means here</h3>
  <p>An impactful engineer <b>ships changes that matter to users or the org</b>, <b>makes teammates' important work better</b> through review,
  and <b>isn't confined to one corner</b> of the codebase. Raw counts (lines, commits, PRs) are deliberately <i>not</i> the score:
  one engineer here merged ${maxPrs.toLocaleString()} PRs in 90 days, mostly templated connector work.</p>
  <h3>Pipeline</h3>
  <ul>
    <li><b>Data:</b> every merged PR in ${D.repo}, ${D.from} → ${D.to} (${t.prs.toLocaleString()} PRs), with files, reviews, linked issues. Bot authors (incl. PostHog's AI-agent account) are excluded as authors; humans still get credit for reviewing those PRs. AI review bots get no review credit.</li>
    <li><b>Shortlist (cheap):</b> a heuristic tier for every PR (conventional-commit type, real-code churn excluding snapshots/lockfiles/migrations, linked issues; reverted PRs = 0) plus review credit picks the top ${t.candidates} candidates.</li>
    <li><b>Judge (expensive):</b> ${t.rated.toLocaleString()} PRs (each candidate's 80 most substantial non-trivial ones) are rated 1–5 by an LLM against a fixed rubric using title, description, area and paths, each with a one-line reason you can check against the PR.</li>
  </ul>
  <h3>Rubric → points (superlinear on purpose)</h3>
  <table>${TIERS.map((k) => `<tr><td>${tierBadge(k)}</td><td><b>${TIER_LABEL[k]}</b>: ${TIER_DESC[k]}</td><td class="meta">${tp[k]} pts</td></tr>`).join("")}</table>
  <h3>Score (0–100)</h3>
  <p><code>Score = ${w.shipped * 100}% × Shipped + ${w.enablement * 100}% × Enablement + ${w.breadth * 100}% × Breadth</code>, each pillar scaled 0–100 against the best candidate:</p>
  <ul>
    <li><b>Shipped</b> = (<i>major</i> + ${D.small_k}·log₂(1 + <i>small</i>)) / max, where <i>major</i> = Σ points of own tier 3–5 PRs and <i>small</i> = Σ points of tier 1–2 PRs. Small work counts with diminishing returns, so 1,000 tweaks can't outweigh a handful of significant changes.</li>
    <li><b>Enablement</b> = √(Σ tier points of <i>others'</i> PRs they reviewed, ×1.5 if substantive: changes requested or ≥150-char review) / √(max). The square root keeps one very prolific reviewer from flattening everyone else.</li>
    <li><b>Breadth</b> = # product areas (dominant product directory, e.g. <code>products/surveys</code>, <code>rust/feature-flags</code>, <code>posthog/hogql</code>) where they shipped at least one tier 3+ PR / max.</li>
  </ul>
  <h3>Limits</h3>
  <ul>
    <li>Only what's on GitHub: incidents, design, mentoring, customer calls and non-code work are invisible.</li>
    <li>The LLM sees PR text, not the diff, so a well-described PR may be rated higher than a terse one. Spot-check the reasons; every PR links to GitHub.</li>
    <li>PRs beyond each candidate's 80 LLM-rated ones are capped at tier 2 (conservative: un-judged PRs can't earn big points). Engineers outside the top ${t.candidates} of the heuristic aren't scored.</li>
    <li>Reviews of PostHog's AI-agent PRs count as enablement (a human has to vet them) and are shown separately.</li>
  </ul>`;
}

init().catch((e) => { $("sub").textContent = `Failed to load data: ${e}`; });
