// Dashboard v2: 5 questions -> 4 scored lenses + an "overlooked" callout. Reads the precomputed
// site/data.json (no API calls, no keys). Bundled by esbuild to site/app.js (`npm run build:site`).
import type { Dashboard, Lens, Person, Tier } from "../../pipeline/types.ts";

const LENSES: Lens[] = ["outcomes", "hard", "multiplier", "health"];
const LENS_LABEL: Record<Lens, string> = { outcomes: "Outcomes", hard: "Hard problems", multiplier: "Multiplier", health: "Health" };
const TIER_LABEL: Record<Tier, string> = { 1: "Trivial", 2: "Small", 3: "Meaningful", 4: "Significant", 5: "Foundational" };

type Ranked = Person & { s: number; r: number };

let D: Dashboard;
let W: Record<Lens, number>;
let sel: string | undefined;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const tierBadge = (t: Tier) =>
  `<span class="tb" style="background:var(--t${t});${t < 3 ? "color:#333" : ""}" title="${TIER_LABEL[t]}">${t}</span>`;
const score = (p: Person) => LENSES.reduce((s, k) => s + W[k] * p.lenses[k], 0);
const fmtH = (h: number | null) => (h === null ? "n/a" : h < 1 ? `${Math.round(h * 60)}m` : `${h.toFixed(1)}h`);

function rankAll(): Ranked[] {
  return D.people.map((p) => ({ ...p, s: score(p), r: 0 })).sort((a, b) => b.s - a.s).map((p, i) => ({ ...p, r: i + 1 }));
}

async function init() {
  D = (await (await fetch("data.json")).json()) as Dashboard;
  W = { ...D.weights };
  for (const k of LENSES) {
    const input = $<HTMLInputElement>(`w_${k}`);
    input.value = String(Math.round(W[k] * 100));
    input.addEventListener("input", onWeights);
  }
  const t = D.totals;
  $("sub").textContent = `${D.repo} · merged PRs ${D.from} → ${D.to} · ${t.prs.toLocaleString()} PRs (${t.bot_prs.toLocaleString()} bot PRs excluded) · ${t.authors} human authors · ${t.candidates} shortlisted, ${t.rated.toLocaleString()} PRs LLM-judged, ${t.initiatives} initiatives`;
  $("foot").textContent = `Data fetched ${D.fetchedAt.slice(0, 16).replace("T", " ")} UTC · scores are relative to the ${t.candidates} shortlisted engineers (best = 100)`;

  document.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-login]");
    if (el && !(e.target as HTMLElement).closest("a, summary")) { sel = el.dataset.login; render(); }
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
  const raw = LENSES.map((k) => Number($<HTMLInputElement>(`w_${k}`).value));
  const tot = raw.reduce((a, b) => a + b, 0);
  LENSES.forEach((k, i) => (W[k] = tot ? raw[i] / tot : 0.25));
  render();
}

// ---------- the 5 questions ----------
function renderQuestions(ranked: Ranked[]) {
  const best = (k: Lens) => [...ranked].sort((a, b) => b.lenses[k] - a.lenses[k])[0];
  const o = best("outcomes"), h = best("hard"), m = best("multiplier"), he = best("health");
  const over = ranked.filter((p) => p.overlooked).sort((a, b) => a.r - b.r)[0];
  const hardest = [...h.initiatives].sort((a, b) => b.difficulty - a.difficulty)[0];
  const cards = [
    { c: "outcomes", q: "Who is delivering meaningful business and product outcomes?", p: o, v: o.lenses.outcomes,
      ev: o.initiatives[0] ? `${o.initiatives[0].name}` : "" },
    { c: "multiplier", q: "Who is making other engineers more effective?", p: m, v: m.lenses.multiplier,
      ev: `${m.reviews} reviews for ${m.authors_helped} teammates · ${m.enablement_prs} enablement PRs` },
    { c: "hard", q: "Who is solving difficult or strategically important problems?", p: h, v: h.lenses.hard,
      ev: hardest ? `${hardest.name} (difficulty ${hardest.difficulty}/5)` : "" },
    { c: "health", q: "Who is improving long-term health and reliability?", p: he, v: he.lenses.health,
      ev: `${he.health_prs} health PRs · active ${he.weeks_active}/${D.weeks} weeks` },
    { c: "star", q: "Who contributes in ways conventional metrics overlook?", p: over, v: null,
      ev: over?.overlooked ?? "none flagged" },
  ];
  $("qs").innerHTML = cards.map((c) => c.p ? `
    <div class="q" style="--c:var(--${c.c})" data-login="${esc(c.p.login)}">
      <div class="qq">${esc(c.q)}</div>
      <div class="who">${esc(c.p.login)}${c.v !== null ? `<span>${c.v.toFixed(0)}</span>` : `<span>#${c.p.r} value</span>`}</div>
      <div class="ev" title="${esc(c.ev)}">${esc(c.ev)}</div>
    </div>` : "").join("");
}

function whyLine(p: Person) {
  const top = p.initiatives[0];
  return `${top ? top.name : "no initiatives"} · ${p.reviews} reviews for ${p.authors_helped} people · ${p.health_prs} health PRs`;
}

function render() {
  for (const k of LENSES) $(`v_${k}`).textContent = `${Math.round(W[k] * 100)}%`;
  const ranked = rankAll();
  if (!sel || !ranked.some((p) => p.login === sel)) sel = ranked[0].login;
  renderQuestions(ranked);

  const defaultTop = [...D.people].sort((a, b) => b.score - a.score).slice(0, 5).map((p) => p.login).join();
  const dw = LENSES.map((k) => Math.round(D.weights[k] * 100)).join("/");
  $("wnote").textContent = ranked.slice(0, 5).map((p) => p.login).join() === defaultTop ? `default ${dw}` : `top 5 changed vs default ${dw}`;

  $("list").innerHTML = ranked.slice(0, 5).map((p) => `
    <div class="row ${p.login === sel ? "sel" : ""}" data-login="${esc(p.login)}">
      <div class="rank">${p.r}</div>
      <img src="https://github.com/${esc(p.login)}.png?size=60" alt="" loading="lazy">
      <div style="min-width:0">
        <div class="name">${esc(p.login)}${p.overlooked ? `<span class="star" title="${esc(p.overlooked)}">★ overlooked by counts</span>` : ""}</div>
        <div class="why">${esc(whyLine(p))}</div>
        <div class="bar" title="Weighted contribution of each lens">${LENSES.map((k) => `<span style="width:${W[k] * p.lenses[k]}%;background:var(--${k})"></span>`).join("")}</div>
      </div>
      <div class="score">${p.s.toFixed(0)}<small>/ 100</small></div>
    </div>`).join("");

  $("table").innerHTML = `<table class="cmp"><thead><tr><th>#</th><th>All ${ranked.length} shortlisted</th>
    ${LENSES.map((k) => `<th style="color:var(--${k})">${k === "hard" ? "Hard" : LENS_LABEL[k]}</th>`).join("")}
    <th title="Rank by raw PR count">PRs (rank)</th><th title="Value rank vs PR-count rank">Δ</th><th>Score</th></tr></thead><tbody>${ranked.map((p, i) => {
      const d = p.count_rank - p.r;
      return `<tr data-login="${esc(p.login)}" class="${i === 5 ? "cut" : ""} ${p.login === sel ? "sel" : ""}">
      <td>${p.r}</td><td>${esc(p.login)}${p.overlooked ? ` <span class="star" title="${esc(p.overlooked)}">★</span>` : ""}</td>
      ${LENSES.map((k) => `<td>${p.lenses[k].toFixed(0)}</td>`).join("")}
      <td>${p.prs.toLocaleString()} (#${p.count_rank})</td><td class="${d > 0 ? "up" : d < 0 ? "down" : ""}">${d > 0 ? "▲" + d : d < 0 ? "▼" + -d : "·"}</td>
      <td><b>${p.s.toFixed(1)}</b></td></tr>`;
    }).join("")}</tbody></table>`;

  renderDetail(ranked.find((p) => p.login === sel)!);
}

function renderDetail(p: Ranked) {
  const gh = `https://github.com/PostHog/posthog/pulls?q=is%3Apr+is%3Amerged+author%3A${encodeURIComponent(p.login)}`;
  const tile = (k: Lens, ev: string) =>
    `<div class="stat" style="--c:var(--${k})"><div class="k">${LENS_LABEL[k]}</div><div class="v">${p.lenses[k].toFixed(0)}</div><div class="e">${ev}</div></div>`;
  const hardN = p.initiatives.filter((i) => i.difficulty >= 3).length;
  $("detail").innerHTML = `
    <h2>#${p.r} ${esc(p.login)}: the evidence <a href="${gh}" target="_blank" rel="noopener" style="font-weight:400;text-transform:none;letter-spacing:0">all ${p.prs.toLocaleString()} PRs on GitHub ↗</a></h2>
    <div class="lenses">
      ${tile("outcomes", `${p.initiatives.length} initiatives, Σ reach×significance ${p.sub.outcomes_raw.toFixed(0)}`)}
      ${tile("hard", `${hardN} initiative${hardN === 1 ? "" : "s"} rated difficulty ≥3`)}
      ${tile("multiplier", `${p.reviews} reviews · ${p.authors_helped} people · ${p.review_comments} inline comments · unblocks in ${fmtH(p.median_unblock_h)} · ${p.enablement_prs} enablement PRs`)}
      ${tile("health", `${p.health_prs} health PRs · active ${p.weeks_active}/${D.weeks} weeks${p.reverted ? ` · ${p.reverted} reverted` : ""}`)}
    </div>
    ${p.overlooked ? `<div class="flag">★ Overlooked by conventional metrics: ${esc(p.overlooked)}</div>` : ""}
    ${p.top_author_share >= 0.5 ? `<div class="flag" style="background:#f3f2ee;color:#555">${Math.round(p.top_author_share * 100)}% of their reviews are on ${esc(p.top_author)}'s PRs; review credit has diminishing returns per author.</div>` : ""}
    <div class="scroll">
      <div class="sec">Initiatives delivered (LLM-grouped from their PRs; expand to check)</div>
      ${p.initiatives.map((it) => `
        <div class="init">
          <div class="top"><span class="nm">${esc(it.name)}</span><span class="val" title="reach × significance${it.value < it.reach * it.significance ? " (self-driving discount applied)" : ""}">${it.value}</span></div>
          <div class="oc">${esc(it.outcome)}</div>
          <div class="chips">
            <span class="chip r">reach ${it.reach}/5</span><span class="chip s">significance ${it.significance}/5</span><span class="chip d">difficulty ${it.difficulty}/5</span>
            <details><summary>${it.prs.length} PR${it.prs.length === 1 ? "" : "s"} ▸</summary>
              <ul>${it.links.map((l) => `<li><a href="${esc(l.u)}" target="_blank" rel="noopener">#${l.n} ${esc(l.t)}</a></li>`).join("")}${it.prs.length > it.links.length ? `<li>+${it.prs.length - it.links.length} more</li>` : ""}</ul>
            </details>
          </div>
        </div>`).join("")}
      <div class="sec">Highest-tier PRs</div>
      <table class="list">${p.top_prs.slice(0, 6).map((x) => `<tr>
        <td>${tierBadge(x.tier)}</td>
        <td class="prt"><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a><span class="kind">${x.kind}${x.sd ? " · self-driving" : ""}</span><div class="r">${esc(x.why)}</div></td>
        <td class="meta">#${x.n}<br>${x.d}</td></tr>`).join("")}</table>
      <div class="sec">Most important reviews given</div>
      <table class="list">${p.top_reviews.slice(0, 4).map((x) => `<tr>
        <td>${tierBadge(x.tier)}</td>
        <td class="prt"><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a><div class="r">by ${esc(x.author)} · ${x.comments} inline comment${x.comments === 1 ? "" : "s"}</div></td>
        <td class="meta">#${x.n}</td></tr>`).join("")}</table>
    </div>`;
}

function renderModal() {
  const w = D.weights, t = D.totals;
  const pct = (k: Lens) => `${Math.round(w[k] * 100)}%`;
  $("mcard").innerHTML = `<button class="link x" id="closeM">Close</button>
  <h3>The question</h3>
  <p>Which engineers show the strongest evidence of <b>sustained value</b>, through their own work <i>and</i> by making others more effective?
  PostHog's codebase is heavily AI-assisted: 96% of PR descriptions are templated and an AI agent authors ${t.bot_prs.toLocaleString()} PRs.
  Output volume is cheap, so <b>nothing here counts lines, commits or PRs directly</b>. One engineer merged 3,377 PRs in 90 days.</p>
  <h3>Five questions → four scored lenses + one callout</h3>
  <table>
    <tr><td><b style="color:var(--outcomes)">Outcomes</b> ${pct("outcomes")}</td><td><i>Who delivers meaningful business and product outcomes?</i> An LLM groups each engineer's judged PRs into 3–6 <b>initiatives</b> and rates <b>reach</b> (internal team → all customers) and <b>significance</b> (polish → new product), 1–5 each. Score = Σ reach × significance. Many PRs in one initiative add nothing extra.</td></tr>
    <tr><td><b style="color:var(--hard)">Hard problems</b> ${pct("hard")}</td><td><i>Who solves difficult or strategic problems?</i> The same pass rates <b>difficulty</b> 1–5 (templated work ≤2). Score = Σ difficulty over initiatives rated ≥3.</td></tr>
    <tr><td><b style="color:var(--multiplier)">Multiplier</b> ${pct("multiplier")}</td><td><i>Who makes other engineers more effective?</i> 50% review value: tier points of each reviewed PR × (1 + inline comments/10, max 2×), with <b>diminishing returns per author</b> (√ per author, then summed; approving one person's 1,000-PR stream ≠ helping 70 people), and a comment-free approval of an AI-agent PR at 0.5×. 20% distinct teammates helped. 20% own <b>enablement</b> PRs (dev tooling, CI, shared abstractions). 10% unblocking speed (median time from PR opened to their first review, teammates' PRs only).</td></tr>
    <tr><td><b style="color:var(--health)">Health</b> ${pct("health")}</td><td><i>Who improves long-term health and reliability?</i> 60% PRs the judge tagged <b>health</b> (tests, flaky fixes, perf, incident/data-integrity, cleanup, legacy migrations), tier-weighted. 40% <b>sustained</b>: weeks (of ${D.weeks}) with meaningful or health work. Reverted PRs reduce it.</td></tr>
    <tr><td><b style="color:var(--star)">★ Overlooked</b></td><td><i>Who contributes in ways conventional metrics overlook?</i> Not scored (that would double-count). It compares the <b>PR-count rank</b> with the <b>value rank</b> and flags anyone ≥8 places higher on value, or with Multiplier/Health ≥70 on below-median PR volume.</td></tr>
  </table>
  <p>Each lens is scaled 0–100 against the best of the ${t.candidates} shortlisted engineers. Sustained value = weighted sum (sliders on the page).</p>
  <h3>Pipeline</h3>
  <ul>
    <li>All ${t.prs.toLocaleString()} merged PRs (${D.from} → ${D.to}) plus every review's timestamp and inline-comment count, via GitHub GraphQL. Bot authors are excluded; AI review bots get no review credit.</li>
    <li><b>Shortlist</b> of ${t.candidates}: the union of the top engineers by heuristic shipped work, by review credit, and by reliability-path PRs, so multipliers aren't filtered out by volume.</li>
    <li><b>PR judge:</b> ${t.rated.toLocaleString()} PRs (each candidate's 80 most substantial) get a tier 1–5, a kind (feature, fix, health, enablement, chore) and a one-line reason. <b>Initiative judge:</b> groups them into ${t.initiatives} initiatives. Invented PR numbers are dropped automatically.</li>
    <li><code>self-driving</code> (agent-generated) PRs credited to a human count at 0.5×.</li>
  </ul>
  <h3>Limits: how to challenge this</h3>
  <ul>
    <li>GitHub only: incidents, design, mentoring, hiring and customer work are invisible.</li>
    <li>The judges read PR text, not diffs. Every initiative expands to its PRs, and every PR has the judge's reason: spot-check them.</li>
    <li>LLM ratings are relative judgments with noise. Treat close scores (within about 3 points) as ties. Use the sliders to see whether a conclusion depends on the weighting.</li>
    <li>Engineers outside the ${t.candidates}-person shortlist aren't scored. PRs beyond the 80 judged per person count only toward Health and Sustained, via their heuristic tier.</li>
  </ul>`;
}

init().catch((e) => { $("sub").textContent = `Failed to load data: ${e}`; });
