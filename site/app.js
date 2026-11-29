"use strict";(()=>{var u={1:"Trivial",2:"Small",3:"Meaningful",4:"Significant",5:"Foundational"},f={1:"typo, bump, flag flip, test/snapshot only",2:"minor fix or tweak, limited blast radius",3:"user-visible feature increment, customer-affecting fix",4:"new capability, major reliability/perf win, incident/data-correctness fix",5:"new product/system, architecture others build on"},v=["shipped","enablement","breadth"],m=[1,2,3,4,5],n,c,h,r=e=>document.getElementById(e),o=e=>String(e).replace(/[&<>"]/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[s]),$=e=>`var(--t${e})`,p=(e,s="")=>`<span class="tb" style="background:${$(e)};${e<3?"color:#333":""}"${s?` title="${s}"`:""}>${e}</span>`,g=e=>(e.tiers[4]??0)+(e.tiers[5]??0),w=e=>v.reduce((s,i)=>s+c[i]*e[`${i}_n`],0);async function y(){n=await(await fetch("data.json")).json(),c={...n.weights};for(let s of v){let i=r(`w_${s}`);i.value=String(Math.round(c[s]*100)),i.addEventListener("input",R)}let e=n.totals;r("sub").textContent=`${n.repo} \xB7 merged PRs ${n.from} \u2192 ${n.to} \xB7 ${e.prs.toLocaleString()} PRs analyzed (${e.bot_prs.toLocaleString()} bot PRs excluded) \xB7 ${e.authors} human authors`,r("foot").textContent=`${e.rated.toLocaleString()} PRs individually LLM-rated across the ${e.candidates} shortlisted engineers \xB7 data fetched ${n.fetchedAt.slice(0,16).replace("T"," ")} UTC`,document.addEventListener("click",s=>{let i=s.target.closest("[data-login]");i&&(h=i.dataset.login,b())}),r("openM").addEventListener("click",()=>r("m").classList.add("open")),r("m").addEventListener("click",s=>{(s.target===r("m")||s.target.id==="closeM")&&r("m").classList.remove("open")}),document.addEventListener("keydown",s=>{s.key==="Escape"&&r("m").classList.remove("open")}),b(),k()}function R(){let e=v.map(i=>Number(r(`w_${i}`).value)),s=e.reduce((i,l)=>i+l,0);v.forEach((i,l)=>c[i]=s?e[l]/s:1/3),b()}function P(e){let s=e.areas[0]?.[0]??"\u2014";return`${g(e)} significant PRs (of ${e.prs}), mostly in ${s} \xB7 ${e.reviews} reviews given (${e.substantive_reviews} substantive) \xB7 ${e.breadth} areas`}function b(){for(let t of v)r(`v_${t}`).textContent=`${Math.round(c[t]*100)}%`;let e=n.people.map(t=>({...t,s:w(t)})).sort((t,a)=>a.s-t.s),s=e.slice(0,5);(!h||!e.some(t=>t.login===h))&&(h=s[0].login);let i=[...n.people].sort((t,a)=>a.score-t.score).slice(0,5).map(t=>t.login).join(),l=v.map(t=>Math.round(n.weights[t]*100)).join(" / ");r("wnote").textContent=s.map(t=>t.login).join()===i?`Drag to test how robust the ranking is. Default weights: ${l}.`:`Ranking changed vs. default weights (${l}).`,r("list").innerHTML=s.map((t,a)=>`
    <div class="row ${t.login===h?"sel":""}" data-login="${o(t.login)}">
      <div class="rank">${a+1}</div>
      <img src="https://github.com/${o(t.login)}.png?size=68" alt="" loading="lazy">
      <div>
        <div class="name">${o(t.login)}</div>
        <div class="why">${o(P(t))}</div>
        <div class="bar" title="Contribution of each pillar to the score">
          <span style="width:${c.shipped*t.shipped_n}%;background:var(--ship)"></span>
          <span style="width:${c.enablement*t.enablement_n}%;background:var(--enable)"></span>
          <span style="width:${c.breadth*t.breadth_n}%;background:var(--breadth)"></span>
        </div>
      </div>
      <div class="score">${t.s.toFixed(0)}<small>/ 100</small></div>
    </div>`).join(""),r("table").innerHTML=`<table class="cmp"><thead><tr><th>#</th><th>All ${e.length} shortlisted</th>
    <th style="color:var(--ship)">Shipped</th><th style="color:var(--enable)">Enable</th><th style="color:var(--breadth)">Breadth</th>
    <th>T4+ PRs</th><th>PRs</th><th>Score</th></tr></thead><tbody>${e.map((t,a)=>`
    <tr data-login="${o(t.login)}" class="${a<5?"top5":""} ${a===5?"cut":""} ${t.login===h?"sel":""}">
      <td>${a+1}</td><td>${o(t.login)}</td><td>${t.shipped_n.toFixed(0)}</td><td>${t.enablement_n.toFixed(0)}</td>
      <td>${t.breadth_n.toFixed(0)}</td><td>${g(t)}</td><td>${t.prs.toLocaleString()}</td><td>${t.s.toFixed(1)}</td></tr>`).join("")}
    </tbody></table>`;let d=e.findIndex(t=>t.login===h);L(e[d],d+1)}function L(e,s){let i=m.reduce((t,a)=>t+(e.tiers[a]??0),0)||1,l=[...m].reverse().map(t=>{let a=e.tiers[t]??0;return a?`<span style="width:${100*a/i}%;background:${$(t)};${t<3?"color:#333":""}" title="Tier ${t} ${u[t]}: ${a} PRs">${a/i>.06?`T${t}: ${a}`:""}</span>`:""}).join(""),d=`https://github.com/PostHog/posthog/pulls?q=is%3Apr+is%3Amerged+author%3A${encodeURIComponent(e.login)}`;r("detail").innerHTML=`
    <h2>#${s} ${o(e.login)}: the evidence <a href="${d}" target="_blank" rel="noopener" style="font-weight:400;text-transform:none;letter-spacing:0">all PRs on GitHub \u2197</a></h2>
    <div class="dhead">
      <div class="stat"><div class="k" style="color:var(--ship)">Shipped</div><div class="v">${e.shipped_n.toFixed(0)}</div>
        <div class="e">${e.major_pts.toFixed(0)} pts from tier 3+ \xB7 ${e.prs} PRs total</div></div>
      <div class="stat"><div class="k" style="color:var(--enable)">Enablement</div><div class="v">${e.enablement_n.toFixed(0)}</div>
        <div class="e">${e.reviews} reviews, ${e.substantive_reviews} substantive${e.bot_pr_reviews?` \xB7 ${e.bot_pr_reviews} on AI-agent PRs`:""}</div></div>
      <div class="stat"><div class="k" style="color:var(--breadth)">Breadth</div><div class="v">${e.breadth_n.toFixed(0)}</div>
        <div class="e">${e.breadth} areas with a tier 3+ PR</div></div>
      <div class="stat"><div class="k">Significant PRs</div><div class="v">${g(e)}</div>
        <div class="e">tier 4\u20135 by rubric${e.tiers.reverted?` \xB7 ${e.tiers.reverted} reverted`:""}</div></div>
    </div>
    <div class="sec">PR mix by impact tier (${e.prs-e.unrated} LLM-rated, ${e.unrated} heuristic)</div>
    <div class="tiers">${l}</div>
    <div class="chips">${e.areas.map(([t,a])=>`<span class="chip" title="${a} shipped points">${o(t)} \xB7 ${a}</span>`).join("")}</div>
    <div class="scroll">
      <div class="sec">Highest-impact PRs shipped (LLM's reason)</div>
      <table>${e.top_prs.slice(0,8).map(t=>`<tr>
        <td>${p(t.tier,u[t.tier])}</td>
        <td class="prt"><a href="${o(t.u)}" target="_blank" rel="noopener">${o(t.t)}</a><div class="r">${o(t.why)}</div></td>
        <td class="meta">#${t.n}<br>${t.d}</td></tr>`).join("")}</table>
      <div class="sec" style="margin-top:6px">Most important reviews given</div>
      <table>${e.top_reviews.slice(0,5).map(t=>`<tr>
        <td>${p(t.tier)}</td>
        <td class="prt"><a href="${o(t.u)}" target="_blank" rel="noopener">${o(t.t)}</a><div class="r">by ${o(t.author)}${t.subst?" \xB7 substantive review (changes requested or detailed comment)":""}</div></td>
        <td class="meta">#${t.n}</td></tr>`).join("")}</table>
    </div>`}function k(){let e=n.tier_points,s=n.weights,i=n.totals,l=Math.max(...n.people.map(d=>d.prs));r("mcard").innerHTML=`<button class="link x" id="closeM">Close</button>
  <h3>What "impact" means here</h3>
  <p>An impactful engineer <b>ships changes that matter to users or the org</b>, <b>makes teammates' important work better</b> through review,
  and <b>isn't confined to one corner</b> of the codebase. Raw counts (lines, commits, PRs) are deliberately <i>not</i> the score:
  one engineer here merged ${l.toLocaleString()} PRs in 90 days, mostly templated connector work.</p>
  <h3>Pipeline</h3>
  <ul>
    <li><b>Data:</b> every merged PR in ${n.repo}, ${n.from} \u2192 ${n.to} (${i.prs.toLocaleString()} PRs), with files, reviews, linked issues. Bot authors (incl. PostHog's AI-agent account) are excluded as authors; humans still get credit for reviewing those PRs. AI review bots get no review credit.</li>
    <li><b>Shortlist (cheap):</b> a heuristic tier for every PR (conventional-commit type, real-code churn excluding snapshots/lockfiles/migrations, linked issues; reverted PRs = 0) plus review credit picks the top ${i.candidates} candidates.</li>
    <li><b>Judge (expensive):</b> ${i.rated.toLocaleString()} PRs (each candidate's 80 most substantial non-trivial ones) are rated 1\u20135 by an LLM against a fixed rubric using title, description, area and paths, each with a one-line reason you can check against the PR.</li>
  </ul>
  <h3>Rubric \u2192 points (superlinear on purpose)</h3>
  <table>${m.map(d=>`<tr><td>${p(d)}</td><td><b>${u[d]}</b>: ${f[d]}</td><td class="meta">${e[d]} pts</td></tr>`).join("")}</table>
  <h3>Score (0\u2013100)</h3>
  <p><code>Score = ${s.shipped*100}% \xD7 Shipped + ${s.enablement*100}% \xD7 Enablement + ${s.breadth*100}% \xD7 Breadth</code>, each pillar scaled 0\u2013100 against the best candidate:</p>
  <ul>
    <li><b>Shipped</b> = (<i>major</i> + ${n.small_k}\xB7log\u2082(1 + <i>small</i>)) / max, where <i>major</i> = \u03A3 points of own tier 3\u20135 PRs and <i>small</i> = \u03A3 points of tier 1\u20132 PRs. Small work counts with diminishing returns, so 1,000 tweaks can't outweigh a handful of significant changes.</li>
    <li><b>Enablement</b> = \u221A(\u03A3 tier points of <i>others'</i> PRs they reviewed, \xD71.5 if substantive: changes requested or \u2265150-char review) / \u221A(max). The square root keeps one very prolific reviewer from flattening everyone else.</li>
    <li><b>Breadth</b> = # product areas (dominant product directory, e.g. <code>products/surveys</code>, <code>rust/feature-flags</code>, <code>posthog/hogql</code>) where they shipped at least one tier 3+ PR / max.</li>
  </ul>
  <h3>Limits</h3>
  <ul>
    <li>Only what's on GitHub: incidents, design, mentoring, customer calls and non-code work are invisible.</li>
    <li>The LLM sees PR text, not the diff, so a well-described PR may be rated higher than a terse one. Spot-check the reasons; every PR links to GitHub.</li>
    <li>PRs beyond each candidate's 80 LLM-rated ones are capped at tier 2 (conservative: un-judged PRs can't earn big points). Engineers outside the top ${i.candidates} of the heuristic aren't scored.</li>
    <li>Reviews of PostHog's AI-agent PRs count as enablement (a human has to vet them) and are shown separately.</li>
  </ul>`}y().catch(e=>{r("sub").textContent=`Failed to load data: ${e}`});})();
