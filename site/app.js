"use strict";(()=>{var c=["outcomes","hard","multiplier","health"],b={outcomes:"Outcomes",hard:"Hard problems",multiplier:"Multiplier",health:"Health"},y={1:"Trivial",2:"Small",3:"Meaningful",4:"Significant",5:"Foundational"},d,u,h,r=e=>document.getElementById(e),a=e=>String(e).replace(/[&<>"]/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[s]),p=e=>`<span class="tb" style="background:var(--t${e});${e<3?"color:#333":""}" title="${y[e]}">${e}</span>`,k=e=>c.reduce((s,n)=>s+u[n]*e.lenses[n],0),R=e=>e===null?"n/a":e<1?`${Math.round(e*60)}m`:`${e.toFixed(1)}h`;function L(){return d.people.map(e=>({...e,s:k(e),r:0})).sort((e,s)=>s.s-e.s).map((e,s)=>({...e,r:s+1}))}async function P(){d=await(await fetch("data.json")).json(),u={...d.weights};for(let s of c){let n=r(`w_${s}`);n.value=String(Math.round(u[s]*100)),n.addEventListener("input",_)}let e=d.totals;r("sub").textContent=`${d.repo} \xB7 merged PRs ${d.from} \u2192 ${d.to} \xB7 ${e.prs.toLocaleString()} PRs (${e.bot_prs.toLocaleString()} bot PRs excluded) \xB7 ${e.authors} human authors \xB7 ${e.candidates} shortlisted, ${e.rated.toLocaleString()} PRs LLM-judged, ${e.initiatives} initiatives`,r("foot").textContent=`Data fetched ${d.fetchedAt.slice(0,16).replace("T"," ")} UTC \xB7 scores are relative to the ${e.candidates} shortlisted engineers (best = 100)`,document.addEventListener("click",s=>{let n=s.target.closest("[data-login]");n&&!s.target.closest("a, summary")&&(h=n.dataset.login,$())}),r("openM").addEventListener("click",()=>r("m").classList.add("open")),r("m").addEventListener("click",s=>{(s.target===r("m")||s.target.id==="closeM")&&r("m").classList.remove("open")}),document.addEventListener("keydown",s=>{s.key==="Escape"&&r("m").classList.remove("open")}),$(),E()}function _(){let e=c.map(n=>Number(r(`w_${n}`).value)),s=e.reduce((n,t)=>n+t,0);c.forEach((n,t)=>u[n]=s?e[t]/s:.25),$()}function M(e){let s=o=>[...e].sort((v,w)=>w.lenses[o]-v.lenses[o])[0],n=s("outcomes"),t=s("hard"),i=s("multiplier"),l=s("health"),m=e.filter(o=>o.overlooked).sort((o,v)=>o.r-v.r)[0],g=[...t.initiatives].sort((o,v)=>v.difficulty-o.difficulty)[0],f=[{c:"outcomes",q:"Who is delivering meaningful business and product outcomes?",p:n,v:n.lenses.outcomes,ev:n.initiatives[0]?`${n.initiatives[0].name}`:""},{c:"multiplier",q:"Who is making other engineers more effective?",p:i,v:i.lenses.multiplier,ev:`${i.reviews} reviews for ${i.authors_helped} teammates \xB7 ${i.enablement_prs} enablement PRs`},{c:"hard",q:"Who is solving difficult or strategically important problems?",p:t,v:t.lenses.hard,ev:g?`${g.name} (difficulty ${g.difficulty}/5)`:""},{c:"health",q:"Who is improving long-term health and reliability?",p:l,v:l.lenses.health,ev:`${l.health_prs} health PRs \xB7 active ${l.weeks_active}/${d.weeks} weeks`},{c:"star",q:"Who contributes in ways conventional metrics overlook?",p:m,v:null,ev:m?.overlooked??"none flagged"}];r("qs").innerHTML=f.map(o=>o.p?`
    <div class="q" style="--c:var(--${o.c})" data-login="${a(o.p.login)}">
      <div class="qq">${a(o.q)}</div>
      <div class="who">${a(o.p.login)}${o.v!==null?`<span>${o.v.toFixed(0)}</span>`:`<span>#${o.p.r} value</span>`}</div>
      <div class="ev" title="${a(o.ev)}">${a(o.ev)}</div>
    </div>`:"").join("")}function H(e){let s=e.initiatives[0];return`${s?s.name:"no initiatives"} \xB7 ${e.reviews} reviews for ${e.authors_helped} people \xB7 ${e.health_prs} health PRs`}function $(){for(let t of c)r(`v_${t}`).textContent=`${Math.round(u[t]*100)}%`;let e=L();(!h||!e.some(t=>t.login===h))&&(h=e[0].login),M(e);let s=[...d.people].sort((t,i)=>i.score-t.score).slice(0,5).map(t=>t.login).join(),n=c.map(t=>Math.round(d.weights[t]*100)).join("/");r("wnote").textContent=e.slice(0,5).map(t=>t.login).join()===s?`default ${n}`:`top 5 changed vs default ${n}`,r("list").innerHTML=e.slice(0,5).map(t=>`
    <div class="row ${t.login===h?"sel":""}" data-login="${a(t.login)}">
      <div class="rank">${t.r}</div>
      <img src="https://github.com/${a(t.login)}.png?size=60" alt="" loading="lazy">
      <div style="min-width:0">
        <div class="name">${a(t.login)}${t.overlooked?`<span class="star" title="${a(t.overlooked)}">\u2605 overlooked by counts</span>`:""}</div>
        <div class="why">${a(H(t))}</div>
        <div class="bar" title="Weighted contribution of each lens">${c.map(i=>`<span style="width:${u[i]*t.lenses[i]}%;background:var(--${i})"></span>`).join("")}</div>
      </div>
      <div class="score">${t.s.toFixed(0)}<small>/ 100</small></div>
    </div>`).join(""),r("table").innerHTML=`<table class="cmp"><thead><tr><th>#</th><th>All ${e.length} shortlisted</th>
    ${c.map(t=>`<th style="color:var(--${t})">${t==="hard"?"Hard":b[t]}</th>`).join("")}
    <th title="Rank by raw PR count">PRs (rank)</th><th title="Value rank vs PR-count rank">\u0394</th><th>Score</th></tr></thead><tbody>${e.map((t,i)=>{let l=t.count_rank-t.r;return`<tr data-login="${a(t.login)}" class="${i===5?"cut":""} ${t.login===h?"sel":""}">
      <td>${t.r}</td><td>${a(t.login)}${t.overlooked?` <span class="star" title="${a(t.overlooked)}">\u2605</span>`:""}</td>
      ${c.map(m=>`<td>${t.lenses[m].toFixed(0)}</td>`).join("")}
      <td>${t.prs.toLocaleString()} (#${t.count_rank})</td><td class="${l>0?"up":l<0?"down":""}">${l>0?"\u25B2"+l:l<0?"\u25BC"+-l:"\xB7"}</td>
      <td><b>${t.s.toFixed(1)}</b></td></tr>`}).join("")}</tbody></table>`,T(e.find(t=>t.login===h))}function T(e){let s=`https://github.com/PostHog/posthog/pulls?q=is%3Apr+is%3Amerged+author%3A${encodeURIComponent(e.login)}`,n=(i,l)=>`<div class="stat" style="--c:var(--${i})"><div class="k">${b[i]}</div><div class="v">${e.lenses[i].toFixed(0)}</div><div class="e">${l}</div></div>`,t=e.initiatives.filter(i=>i.difficulty>=3).length;r("detail").innerHTML=`
    <h2>#${e.r} ${a(e.login)}: the evidence <a href="${s}" target="_blank" rel="noopener" style="font-weight:400;text-transform:none;letter-spacing:0">all ${e.prs.toLocaleString()} PRs on GitHub \u2197</a></h2>
    <div class="lenses">
      ${n("outcomes",`${e.initiatives.length} initiatives, \u03A3 reach\xD7significance ${e.sub.outcomes_raw.toFixed(0)}`)}
      ${n("hard",`${t} initiative${t===1?"":"s"} rated difficulty \u22653`)}
      ${n("multiplier",`${e.reviews} reviews \xB7 ${e.authors_helped} people \xB7 ${e.review_comments} inline comments \xB7 unblocks in ${R(e.median_unblock_h)} \xB7 ${e.enablement_prs} enablement PRs`)}
      ${n("health",`${e.health_prs} health PRs \xB7 active ${e.weeks_active}/${d.weeks} weeks${e.reverted?` \xB7 ${e.reverted} reverted`:""}`)}
    </div>
    ${e.overlooked?`<div class="flag">\u2605 Overlooked by conventional metrics: ${a(e.overlooked)}</div>`:""}
    ${e.top_author_share>=.5?`<div class="flag" style="background:#f3f2ee;color:#555">${Math.round(e.top_author_share*100)}% of their reviews are on ${a(e.top_author)}'s PRs; review credit has diminishing returns per author.</div>`:""}
    <div class="scroll">
      <div class="sec">Initiatives delivered (LLM-grouped from their PRs; expand to check)</div>
      ${e.initiatives.map(i=>`
        <div class="init">
          <div class="top"><span class="nm">${a(i.name)}</span><span class="val" title="reach \xD7 significance${i.value<i.reach*i.significance?" (self-driving discount applied)":""}">${i.value}</span></div>
          <div class="oc">${a(i.outcome)}</div>
          <div class="chips">
            <span class="chip r">reach ${i.reach}/5</span><span class="chip s">significance ${i.significance}/5</span><span class="chip d">difficulty ${i.difficulty}/5</span>
            <details><summary>${i.prs.length} PR${i.prs.length===1?"":"s"} \u25B8</summary>
              <ul>${i.links.map(l=>`<li><a href="${a(l.u)}" target="_blank" rel="noopener">#${l.n} ${a(l.t)}</a></li>`).join("")}${i.prs.length>i.links.length?`<li>+${i.prs.length-i.links.length} more</li>`:""}</ul>
            </details>
          </div>
        </div>`).join("")}
      <div class="sec">Highest-tier PRs</div>
      <table class="list">${e.top_prs.slice(0,6).map(i=>`<tr>
        <td>${p(i.tier)}</td>
        <td class="prt"><a href="${a(i.u)}" target="_blank" rel="noopener">${a(i.t)}</a><span class="kind">${i.kind}${i.sd?" \xB7 self-driving":""}</span><div class="r">${a(i.why)}</div></td>
        <td class="meta">#${i.n}<br>${i.d}</td></tr>`).join("")}</table>
      <div class="sec">Most important reviews given</div>
      <table class="list">${e.top_reviews.slice(0,4).map(i=>`<tr>
        <td>${p(i.tier)}</td>
        <td class="prt"><a href="${a(i.u)}" target="_blank" rel="noopener">${a(i.t)}</a><div class="r">by ${a(i.author)} \xB7 ${i.comments} inline comment${i.comments===1?"":"s"}</div></td>
        <td class="meta">#${i.n}</td></tr>`).join("")}</table>
    </div>`}function E(){let e=d.weights,s=d.totals,n=t=>`${Math.round(e[t]*100)}%`;r("mcard").innerHTML=`<button class="link x" id="closeM">Close</button>
  <h3>The question</h3>
  <p>Which engineers show the strongest evidence of <b>sustained value</b>, through their own work <i>and</i> by making others more effective?
  PostHog's codebase is heavily AI-assisted: 96% of PR descriptions are templated and an AI agent authors ${s.bot_prs.toLocaleString()} PRs.
  Output volume is cheap, so <b>nothing here counts lines, commits or PRs directly</b>. One engineer merged 3,377 PRs in 90 days.</p>
  <h3>Five questions \u2192 four scored lenses + one callout</h3>
  <table>
    <tr><td><b style="color:var(--outcomes)">Outcomes</b> ${n("outcomes")}</td><td><i>Who delivers meaningful business and product outcomes?</i> An LLM groups each engineer's judged PRs into 3\u20136 <b>initiatives</b> and rates <b>reach</b> (internal team \u2192 all customers) and <b>significance</b> (polish \u2192 new product), 1\u20135 each. Score = \u03A3 reach \xD7 significance. Many PRs in one initiative add nothing extra.</td></tr>
    <tr><td><b style="color:var(--hard)">Hard problems</b> ${n("hard")}</td><td><i>Who solves difficult or strategic problems?</i> The same pass rates <b>difficulty</b> 1\u20135 (templated work \u22642). Score = \u03A3 difficulty over initiatives rated \u22653.</td></tr>
    <tr><td><b style="color:var(--multiplier)">Multiplier</b> ${n("multiplier")}</td><td><i>Who makes other engineers more effective?</i> 50% review value: tier points of each reviewed PR \xD7 (1 + inline comments/10, max 2\xD7), with <b>diminishing returns per author</b> (\u221A per author, then summed; approving one person's 1,000-PR stream \u2260 helping 70 people), and a comment-free approval of an AI-agent PR at 0.5\xD7. 20% distinct teammates helped. 20% own <b>enablement</b> PRs (dev tooling, CI, shared abstractions). 10% unblocking speed (median time from PR opened to their first review, teammates' PRs only).</td></tr>
    <tr><td><b style="color:var(--health)">Health</b> ${n("health")}</td><td><i>Who improves long-term health and reliability?</i> 60% PRs the judge tagged <b>health</b> (tests, flaky fixes, perf, incident/data-integrity, cleanup, legacy migrations), tier-weighted. 40% <b>sustained</b>: weeks (of ${d.weeks}) with meaningful or health work. Reverted PRs reduce it.</td></tr>
    <tr><td><b style="color:var(--star)">\u2605 Overlooked</b></td><td><i>Who contributes in ways conventional metrics overlook?</i> Not scored (that would double-count). It compares the <b>PR-count rank</b> with the <b>value rank</b> and flags anyone \u22658 places higher on value, or with Multiplier/Health \u226570 on below-median PR volume.</td></tr>
  </table>
  <p>Each lens is scaled 0\u2013100 against the best of the ${s.candidates} shortlisted engineers. Sustained value = weighted sum (sliders on the page).</p>
  <h3>Pipeline</h3>
  <ul>
    <li>All ${s.prs.toLocaleString()} merged PRs (${d.from} \u2192 ${d.to}) plus every review's timestamp and inline-comment count, via GitHub GraphQL. Bot authors are excluded; AI review bots get no review credit.</li>
    <li><b>Shortlist</b> of ${s.candidates}: the union of the top engineers by heuristic shipped work, by review credit, and by reliability-path PRs, so multipliers aren't filtered out by volume.</li>
    <li><b>PR judge:</b> ${s.rated.toLocaleString()} PRs (each candidate's 80 most substantial) get a tier 1\u20135, a kind (feature, fix, health, enablement, chore) and a one-line reason. <b>Initiative judge:</b> groups them into ${s.initiatives} initiatives. Invented PR numbers are dropped automatically.</li>
    <li><code>self-driving</code> (agent-generated) PRs credited to a human count at 0.5\xD7.</li>
  </ul>
  <h3>Limits: how to challenge this</h3>
  <ul>
    <li>GitHub only: incidents, design, mentoring, hiring and customer work are invisible.</li>
    <li>The judges read PR text, not diffs. Every initiative expands to its PRs, and every PR has the judge's reason: spot-check them.</li>
    <li>LLM ratings are relative judgments with noise. Treat close scores (within about 3 points) as ties. Use the sliders to see whether a conclusion depends on the weighting.</li>
    <li>Engineers outside the ${s.candidates}-person shortlist aren't scored. PRs beyond the 80 judged per person count only toward Health and Sustained, via their heuristic tier.</li>
  </ul>`}P().catch(e=>{r("sub").textContent=`Failed to load data: ${e}`});})();
