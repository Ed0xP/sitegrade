'use strict';
// Keyword research, rank tracking, backlinks, content gap and log-file analysis views.
(() => {
const { $, $$, esc, api, download, toCsv, bars, sparkline, fmtDate, fmtDateTime, gate, errBox, busy } = SG;
const COUNTRIES = [['uk', 'United Kingdom'], ['us', 'United States'], ['ie', 'Ireland'], ['au', 'Australia'], ['ca', 'Canada'], ['nz', 'New Zealand'], ['in', 'India'], ['de', 'Germany'], ['fr', 'France'], ['es', 'Spain'], ['it', 'Italy'], ['nl', 'Netherlands']];
const countryOpts = sel => COUNTRIES.map(([c, n]) => `<option value="${c}"${c === sel ? ' selected' : ''}>${n}</option>`).join('');
const num = n => (n == null ? '–' : Number(n).toLocaleString());
const chip = (label, attrs = '') => `<button type="button" class="btn" data-variant="outline" data-size="sm" ${attrs}>${label}</button>`;
const setupHint = what => `<div class="panel notice">${what} <a href="#settings">Open Settings</a></div>`;
let sources = null;
const loadSources = async () => { try { sources = await api('/api/sources'); } catch { sources = null; } return sources; };

// ================= KEYWORDS =================
let kw = null, kwGroup = '', kwTerm = '';
SG.views.keywords = function show() {
  if (!$('#kwGl').options.length) $('#kwGl').innerHTML = countryOpts('uk');
  const out = $('#kwOut'); if (!gate(out, show)) return;
  if (!kw) out.innerHTML = `<div class="panel pad"><h2 style="margin-bottom:8px">Find what people search for</h2><p class="muted" style="max-width:72ch;margin:0">Enter a seed keyword to pull every autocomplete suggestion search engines offer for it, expanded with question words, prepositions, comparisons and the alphabet. Add your site to mix in the searches you already appear for in Google Search Console, with real impressions and positions. Press “Difficulty” on any keyword to see who ranks on page one and how strong they are.</p></div>`;
  loadSources();
};
$('#kwForm').addEventListener('submit', async e => {
  e.preventDefault(); const out = $('#kwOut'); const b = $('#kwGo'); b.disabled = true; out.innerHTML = busy('Collecting suggestions (about 60 lookups)…');
  try { kw = await api('/api/keywords?' + new URLSearchParams({ seed: $('#kwSeed').value, gl: $('#kwGl').value, hl: 'en', site: $('#kwSite').value.trim() })); kwGroup = ''; kwTerm = ''; await loadSources(); drawKw(); }
  catch (err) { out.innerHTML = errBox(err.message); } finally { b.disabled = false; }
});
function drawKw() {
  const list = kw.keywords.filter(k => (!kwGroup || k.group === kwGroup) && (!kwTerm || k.keyword.split(/\s+/).includes(kwTerm)));
  $('#kwOut').innerHTML = `
    <div class="tiles" style="margin-bottom:16px"><div class="tile"><b>${kw.total}</b><span>Keyword ideas</span></div>${kw.groups.map(g => `<div class="tile"><b>${g.count}</b><span>${esc(g.group)}</span></div>`).join('')}</div>
    <p class="small muted">Suggestions from ${esc(kw.source)} autocomplete${kw.hasGsc ? ', plus your Search Console queries (last 28 days)' : ''}. Autocomplete shows what people search, in rough order of popularity, but gives no monthly volumes.${sources?.serpapi ? ` Difficulty checks use one Google search each (${sources.serpLeft} left this month).` : ''}</p>
    <div class="row" style="margin:12px 0">${chip('All', `data-g=""${kwGroup ? '' : ' style="border-color:var(--ink)"'}`)}${kw.groups.map(g => chip(esc(g.group), `data-g="${esc(g.group)}"${kwGroup === g.group ? ' style="border-color:var(--ink)"' : ''}`)).join('')}<span style="margin-left:auto"></span>${sources?.dfs ? `<button class="btn" data-variant="outline" data-size="sm" id="kwVol">Add Google volumes (${Math.min(list.length, 1000)} keywords, paid)</button>` : ''}${sources?.bing ? '<button class="btn" data-variant="outline" data-size="sm" id="kwBing">Add Bing demand (first 30, free)</button>' : ''}<span class="small" id="kwVolMsg" style="color:var(--bad)"></span><button class="btn" data-variant="outline" data-size="sm" id="kwCsv">Export CSV</button></div>
    ${kw.clusters.length ? `<div class="row" style="margin-bottom:14px"><span class="small muted">Topics:</span>${kw.clusters.map(c => chip(`${esc(c.term)} · ${c.count}`, `data-t="${esc(c.term)}"${kwTerm === c.term ? ' style="border-color:var(--ink)"' : ''}`)).join('')}</div>` : ''}
    <div class="panel tablewrap"><table><thead><tr><th>Keyword</th><th>Type</th><th>Intent</th>${kw.vol ? '<th class="n">Google volume</th><th class="n">CPC</th>' : ''}${kw.bing ? '<th class="n" title="Bing impressions over the last four weeks, exact match">Bing demand</th>' : ''}${kw.hasGsc ? '<th class="n">Your impressions</th><th class="n">Your position</th>' : ''}<th></th></tr></thead><tbody>
    ${list.slice(0, 800).map(k => `<tr><td class="u">${esc(k.keyword)}</td><td>${esc(k.group)}</td><td>${esc(k.intent)}</td>${kw.vol ? `<td class="n">${num(kw.vol.get(k.keyword)?.volume)}</td><td class="n">${kw.vol.get(k.keyword)?.cpc != null ? kw.vol.get(k.keyword).cpc.toFixed(2) : '–'}</td>` : ''}${kw.bing ? `<td class="n">${num(kw.bing.get(k.keyword)?.bingExact)}</td>` : ''}${kw.hasGsc ? `<td class="n">${k.gsc ? num(k.gsc.impressions) : '–'}</td><td class="n">${k.gsc ? k.gsc.position : '–'}</td>` : ''}<td class="n">${sources?.serpapi ? `<button class="btn" data-variant="outline" data-size="sm" data-kd="${esc(k.keyword)}">Difficulty</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>${sources?.serpapi ? '' : setupHint('Add a free SerpApi key to check difficulty and see who ranks on page one.')}`;
  $$('#kwOut [data-g]').forEach(b => { b.onclick = () => { kwGroup = b.dataset.g; drawKw(); }; });
  $$('#kwOut [data-t]').forEach(b => { b.onclick = () => { kwTerm = kwTerm === b.dataset.t ? '' : b.dataset.t; drawKw(); }; });
  const vols = async (source, btn) => { btn.disabled = true; btn.textContent = 'Fetching…'; try { const d = await api('/api/keywords/volumes', { body: { source, gl: kw.gl, keywords: list.slice(0, source === 'bing' ? 30 : 1000).map(k => k.keyword) } }); const m = new Map(d.rows.map(r => [r.keyword, r])); if (source === 'bing') kw.bing = new Map([...(kw.bing || []), ...m]); else { kw.vol = new Map([...(kw.vol || []), ...m]); kw.keywords.sort((a, b) => (kw.vol.get(b.keyword)?.volume || 0) - (kw.vol.get(a.keyword)?.volume || 0)); } drawKw(); } catch (err) { btn.disabled = false; btn.textContent = 'Try again'; $('#kwVolMsg').textContent = err.message; } };
  if ($('#kwVol')) $('#kwVol').onclick = e => vols('google', e.target);
  if ($('#kwBing')) $('#kwBing').onclick = e => vols('bing', e.target);
  $('#kwCsv').onclick = () => download(`keywords-${kw.seed.replace(/\W+/g, '-')}.csv`, toCsv([['Keyword', 'Type', 'Intent', 'Words', 'Google volume', 'CPC', 'Competition', 'Bing demand', 'Your impressions', 'Your clicks', 'Your position'], ...kw.keywords.map(k => [k.keyword, k.group, k.intent, k.words, kw.vol?.get(k.keyword)?.volume, kw.vol?.get(k.keyword)?.cpc, kw.vol?.get(k.keyword)?.competition, kw.bing?.get(k.keyword)?.bingExact, k.gsc?.impressions, k.gsc?.clicks, k.gsc?.position])]), 'text/csv');
  $$('#kwOut [data-kd]').forEach(b => { b.onclick = async () => {
    const tr = b.closest('tr'); b.disabled = true; b.textContent = 'Checking…';
    try {
      const d = await api('/api/keywords/difficulty?' + new URLSearchParams({ keyword: b.dataset.kd, gl: kw.gl, hl: kw.hl }));
      const row = document.createElement('tr');
      row.innerHTML = `<td colspan="9" style="background:var(--panel2)"><div class="row" style="gap:20px;align-items:flex-start"><div><div class="small muted">Difficulty</div><div style="font-weight:600;font-size:2rem;line-height:1.1;font-stretch:85%">${d.difficulty ?? '–'}${d.difficulty != null ? '<span class="small muted"> /100</span>' : ''}</div><div class="small">${esc(d.label || 'Add an Open PageRank key to score this')}</div>${d.features.length ? `<div class="small muted" style="margin-top:6px">On the page: ${esc(d.features.join(', '))}</div>` : ''}</div>
        <div style="flex:1 1 420px"><table><thead><tr><th class="n">#</th><th>Page one</th><th class="n">Authority /10</th><th class="n">Linking sites</th></tr></thead><tbody>${d.results.map(r => `<tr><td class="n">${r.position}</td><td class="u"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.domain)}</a><div class="small muted">${esc(r.title.slice(0, 90))}</div></td><td class="n">${r.authority ?? '–'}</td><td class="n">${num(r.referringDomains)}</td></tr>`).join('')}</tbody></table></div>
        ${d.peopleAlsoAsk.length ? `<div style="flex:1 1 240px"><div class="small muted">People also ask</div><ul style="margin:4px 0;padding-left:18px">${d.peopleAlsoAsk.map(q => `<li>${esc(q)}</li>`).join('')}</ul></div>` : ''}</div>
        <p class="small muted" style="margin:8px 0 0">Difficulty is the average authority of the sites on page one, scaled to 100. It is this tool’s own estimate, not Semrush’s or Ahrefs’ number.</p></td>`;
      tr.after(row); b.textContent = 'Checked'; loadSources();
    } catch (err) { b.disabled = false; b.textContent = 'Difficulty'; const row = document.createElement('tr'); row.innerHTML = `<td colspan="9" style="color:var(--red)">${esc(err.message)}</td>`; tr.after(row); }
  }; });
}

// ================= RANK TRACKING =================
function posChart(fig, series) {
  const svg = $('svg', fig);
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; const pts = series.filter(p => p.pos != null).map(p => ({ t: Date.parse(p.at), v: p.pos })); if (!W) return;
    if (!pts.length) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--mute)" font-size="14">Not ranking in the checked results yet</text>`; return; }
    const L = 34, R = 46, T = 12, B = 26; const max = Math.max(10, Math.ceil(Math.max(...pts.map(p => p.v)) / 10) * 10);
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t; const x = t => (t1 === t0 ? L + (W - L - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R)); const y = v => T + ((v - 1) / (max - 1)) * (H - T - B);
    const last = pts[pts.length - 1]; const ticks = [1, ...[0.25, 0.5, 0.75, 1].map(f => Math.round(max * f))];
    svg.innerHTML = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${v}</text>`).join('')
      + `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('')}" fill="none" stroke="var(--series)" stroke-width="2" stroke-linejoin="round"/>`
      + pts.slice(-30).map(p => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4" fill="var(--series)" stroke="var(--panel)" stroke-width="2"><title>${esc(fmtDate(p.t))}: position ${p.v}</title></circle>`).join('')
      + `<text x="${x(last.t) + 10}" y="${y(last.v) + 5}" font-size="14" font-weight="600" fill="var(--ink)">${last.v}</text><text x="${L}" y="${H - 6}" font-size="12" fill="var(--mute)">${esc(fmtDate(t0))}</text>${t1 !== t0 ? `<text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="12" fill="var(--mute)">${esc(fmtDate(t1))}</text>` : ''}`;
  };
  fig._ro?.disconnect(); fig._ro = new ResizeObserver(draw); fig._ro.observe(svg); draw();
}
const delta = c => (c == null || c === 0 ? '' : `<span class="small" style="color:${c > 0 ? 'var(--green)' : 'var(--red)'}"> ${c > 0 ? '▲' : '▼'}${Math.abs(c)}</span>`);
SG.views.rank = async function show() {
  const out = $('#rankOut'); if (!gate(out, show)) return;
  out.innerHTML = busy('Loading…');
  try {
    const { projects, sources: s } = await api('/api/rank');
    out.innerHTML = `
      <div class="sec-h"><span class="muted small">Search Console: ${s.gsc ? 'connected' : 'not connected'} · Live Google checks: ${s.serpapi ? `${s.serpLeft} of ${s.serpLimit} searches left this month` : 'no key'}</span></div>
      ${s.gsc || s.serpapi ? '' : setupHint('Connect a data source first. Search Console tracks your own sites for free with no limits; a free SerpApi key adds live Google positions for you and your competitors (250 searches a month).')}
      <form class="panel pad" id="rkForm" style="display:grid;gap:14px;margin-bottom:24px"><input type="hidden" id="rkId">
        <div class="formgrid"><label class="field">Website<input id="rkSite" required placeholder="yourbusiness.co.uk"></label><label class="field">Competitors (optional, up to 5)<input id="rkComp" placeholder="rival.co.uk, other.com"></label><label class="field">Country<select id="rkGl">${countryOpts('uk')}</select></label>
          <label class="field">Live Google checks<select id="rkEvery"><option value="off">Only when I press the button</option><option value="weekly">Weekly</option><option value="daily">Daily</option></select></label><label class="field">Depth<select id="rkPages"><option value="1">Top 10 · 1 search each</option><option value="2">Top 20 · 2 searches each</option><option value="3">Top 30 · 3 searches each</option></select></label></div>
        <label class="field">Keywords, one per line<textarea id="rkKw" rows="4" required placeholder="oak dining table&#10;handmade oak furniture yorkshire"></textarea></label>
        <div class="row"><button class="btn big">Save project</button><span class="small muted" id="rkCost"></span><span id="rkErr" class="small" style="color:var(--red)"></span></div>
      </form>
      ${projects.map(p => `<div class="panel" style="margin-bottom:24px" data-p="${esc(p.id)}">
        <div class="pad" style="padding-bottom:10px"><div class="sec-h" style="margin-bottom:10px"><h3 style="font-size:22px">${esc(p.site)}</h3><div class="row">${s.gsc ? chip('Update from Search Console', `data-chk="${esc(p.id)}"`) : ''}${s.serpapi ? chip(`Check Google now (${p.serpPerRun} ${p.serpPerRun === 1 ? 'search' : 'searches'})`, `data-chk="${esc(p.id)}" data-serp="1"`) : ''}${chip('Edit', `data-ed="${esc(p.id)}"`)}${chip('Export CSV', `data-rx="${esc(p.id)}"`)}${chip('Delete', `data-rm="${esc(p.id)}"`)}</div></div>
          <div class="tiles"><div class="tile"><b>${p.summary.tracked}</b><span>Keywords</span></div><div class="tile"><b>${p.summary.ranking}</b><span>Ranking</span></div><div class="tile"><b>${p.summary.top3}</b><span>In top 3</span></div><div class="tile"><b>${p.summary.top10}</b><span>In top 10</span></div><div class="tile"><b>${p.summary.avg ?? '–'}</b><span>Average position</span></div></div>
          ${p.serpEvery !== 'off' ? `<p class="small muted" style="margin:10px 0 0">Live checks ${esc(p.serpEvery)}: about ${p.serpPerMonth} searches a month.</p>` : ''}<p class="small" data-note style="margin:8px 0 0;color:var(--amber)"></p></div>
        <div class="tablewrap"><table><thead><tr><th>Keyword</th><th class="n">Google live</th>${p.competitors.map(c => `<th class="n">${esc(c)}</th>`).join('')}<th class="n">Search Console avg</th><th class="n">Clicks</th><th class="n">Impressions</th><th class="n">Best</th><th>Trend</th></tr></thead><tbody>
        ${p.keywordsData.map((k, i) => `<tr><td class="u"><a href="#rank" data-kh="${i}">${esc(k.keyword)}</a>${k.serp?.feat?.length ? `<div class="small muted">${esc(k.serp.feat.join(', '))}</div>` : ''}</td><td class="n">${k.serp ? (k.serp.pos ?? `>${k.serp.depth}`) + delta(k.serp.change) : '–'}</td>${p.competitors.map(c => `<td class="n">${k.serp ? k.serp.comp[c] ?? `>${k.serp.depth}` : '–'}</td>`).join('')}<td class="n">${k.gsc ? (k.gsc.pos ?? 'No data') + delta(k.gsc.change) : '–'}</td><td class="n">${k.gsc ? num(k.gsc.clicks) : '–'}</td><td class="n">${k.gsc ? num(k.gsc.imp) : '–'}</td><td class="n">${k.best ?? '–'}</td><td>${(() => { const h = (k.history.serp.length > 1 ? k.history.serp : k.history.gsc).filter(x => x.pos != null).map(x => Math.max(0, 100 - x.pos)); return h.length > 1 ? sparkline(h) : ''; })()}</td></tr>`).join('')}
        </tbody></table></div><div class="pad" data-chart hidden><h3 data-ct style="margin-bottom:8px"></h3><div class="fig"><svg role="img" aria-label="Position over time"></svg></div><p class="small muted" style="margin:6px 0 0">Position 1 is the top of Google. Lower on the chart is worse.</p></div></div>`).join('') || '<div class="panel pad muted">No projects yet. Add a website and its keywords above.</div>'}`;
    const cost = () => { const n = $('#rkKw').value.split('\n').filter(x => x.trim()).length * Number($('#rkPages').value); const runs = { off: 0, weekly: 4.35, daily: 30 }[$('#rkEvery').value]; $('#rkCost').textContent = runs ? `About ${Math.round(n * runs)} Google searches a month (free plan: 250).` : ''; };
    ['#rkKw', '#rkPages', '#rkEvery'].forEach(q => $(q).addEventListener('input', cost));
    $('#rkForm').onsubmit = async e => { e.preventDefault(); $('#rkErr').textContent = ''; try { await api('/api/rank', { body: { id: $('#rkId').value || undefined, site: $('#rkSite').value, competitors: $('#rkComp').value, gl: $('#rkGl').value, hl: 'en', serpEvery: $('#rkEvery').value, pages: Number($('#rkPages').value), keywords: $('#rkKw').value } }); setTimeout(show, 1200); } catch (err) { $('#rkErr').textContent = err.message; } };
    const byId = id => projects.find(p => p.id === id);
    $$('[data-rm]', out).forEach(b => { b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Confirm delete'; return; } await api('/api/rank?id=' + b.dataset.rm, { method: 'DELETE' }).catch(() => {}); show(); }; });
    $$('[data-ed]', out).forEach(b => { b.onclick = () => { const p = byId(b.dataset.ed); $('#rkId').value = p.id; $('#rkSite').value = p.site; $('#rkComp').value = p.competitors.join(', '); $('#rkGl').value = p.gl; $('#rkEvery').value = p.serpEvery; $('#rkPages').value = p.pages; $('#rkKw').value = p.keywords.join('\n'); cost(); $('#rkForm').scrollIntoView({ behavior: 'smooth' }); }; });
    $$('[data-chk]', out).forEach(b => { b.onclick = async () => { const card = b.closest('[data-p]'); b.disabled = true; b.textContent = 'Checking…'; try { const r = await api('/api/rank/check', { body: { id: b.dataset.chk, serp: !!b.dataset.serp } }); if (r.notes.length) { $('[data-note]', card).textContent = r.notes.join(' '); b.textContent = 'Done'; } else show(); } catch (err) { $('[data-note]', card).textContent = err.message; b.disabled = false; } }; });
    $$('[data-rx]', out).forEach(b => { b.onclick = () => { const p = byId(b.dataset.rx); download(`rankings-${p.site}.csv`, toCsv([['Keyword', 'Google live position', 'Ranking URL', ...p.competitors, 'Search Console avg position', 'Clicks', 'Impressions', 'Best', 'Last checked'], ...p.keywordsData.map(k => [k.keyword, k.serp?.pos, k.serp?.url, ...p.competitors.map(c => k.serp?.comp[c]), k.gsc?.pos, k.gsc?.clicks, k.gsc?.imp, k.best, k.serp?.at || k.gsc?.at])]), 'text/csv'); }; });
    $$('[data-kh]', out).forEach(a => { a.onclick = e => { e.preventDefault(); const card = a.closest('[data-p]'); const k = byId(card.dataset.p).keywordsData[a.dataset.kh]; const box = $('[data-chart]', card); box.hidden = false; const live = k.history.serp.length > 0; $('[data-ct]', box).textContent = `${k.keyword} — ${live ? 'live Google position' : 'Search Console average position'}`; posChart($('.fig', box), live ? k.history.serp : k.history.gsc); }; });
  } catch (err) { out.innerHTML = errBox(err.message); }
};

// ================= BACKLINKS =================
let blTimer = null;
SG.views.backlinks = function show() { const out = $('#blOut'); if (!gate(out, show)) return; if (!out.innerHTML) blRender([]); };
$('#blForm').addEventListener('submit', e => { e.preventDefault(); blRender([0, 1, 2].map(i => $('#bl' + i).value.trim()).filter(Boolean)); });
async function blRender(domains) {
  const out = $('#blOut'); clearTimeout(blTimer);
  try {
    const s = await loadSources(); if (!s) throw new Error('Could not load data sources.');
    const [auth, graph] = await Promise.all([
      domains.length && s.opr ? api('/api/backlinks/authority?domains=' + encodeURIComponent(domains.join(','))).catch(e => ({ error: e.message })) : null,
      api('/api/backlinks/graph' + (domains.length ? '?domains=' + encodeURIComponent(domains.join(',')) : '')),
    ]);
    const j = graph.job && !graph.job.finished ? graph.job : null; const pct = j && j.total ? Math.round((j.done / j.total) * 100) : 0;
    const have = (graph.results || []).filter(r => !r.missing);
    out.innerHTML = `
      <div class="sec-h"></div>
      ${!domains.length ? '<div class="panel pad" style="margin-bottom:20px"><p class="muted" style="margin:0;max-width:75ch">Enter your domain and up to two competitors. You get an authority score and the number of sites linking to each, then the list of linking sites and the sites that link to competitors but not to you. All of it comes from Common Crawl’s open map of the web, so it is free, but smaller and a few months older than Ahrefs’ or Semrush’s index.</p></div>' : ''}
      ${domains.length ? (auth && !auth.error ? `<div class="panel scroll" style="margin-bottom:20px"><table><thead><tr><th>Domain</th><th class="n">Authority /10</th><th class="n">Global rank</th><th class="n">Linking sites</th></tr></thead><tbody>${auth.domains.map(d => `<tr><td>${esc(d.domain)}</td><td class="n">${d.score ?? '–'}</td><td class="n">${num(d.rank)}</td><td class="n">${num(d.referringDomains)}</td></tr>`).join('')}</tbody></table></div>` : auth?.error ? errBox(auth.error) : setupHint('Add a free Open PageRank key to see authority scores and linking-site counts instantly (30,000 lookups a month).')) : ''}
      <div class="panel pad" style="margin-bottom:20px"><h3 style="margin-bottom:8px">Linking sites and link gap</h3>
        ${j ? `<p style="margin:0">${esc(j.stage)}…</p><div class="meter"><i style="width:${pct}%"></i></div><p class="small muted" style="margin:0">${j.type === 'download' ? `${(j.done / 1073741824).toFixed(1)} of ${(j.total / 1073741824).toFixed(1)} GB for this file` : `${pct}% of this step`} · you can leave this page; it carries on.</p>`
        : graph.job?.error ? `<p style="color:var(--red)">${esc(graph.job.error)}</p>` : ''}
        ${!j && !graph.ready ? `<p class="muted" style="max-width:75ch">This needs Common Crawl’s domain link graph on this computer: a one-off download of about 13 GB (118 million domains, 2.8 billion links). After that every lookup is free and private.</p><div class="row"><input id="blRel" value="${esc(graph.defaultRelease)}" aria-label="Release name" style="height:40px;border-radius:9px;border:1px solid var(--line);background:var(--panel);padding:0 12px;flex:0 1 300px"><button class="btn" data-variant="outline" id="blDl">Download the link graph</button></div><p class="small muted" style="margin:8px 0 0">Newer releases are listed at commoncrawl.org/web-graphs. An interrupted download resumes where it stopped.</p>` : ''}
        ${!j && graph.ready ? `<p class="muted" style="margin:0 0 10px">Graph ready (${esc(graph.release)}). A lookup reads the whole graph once and takes roughly 10–20 minutes for up to six domains.</p>${domains.length ? `<button class="btn" data-variant="outline" id="blLook">Find linking sites for ${esc(domains.join(', '))}</button>` : ''}` : ''}
      </div>
      ${have.length ? `<div class="tiles" style="margin-bottom:16px">${have.map(r => `<div class="tile"><b>${num(r.referringDomains)}</b><span>${esc(r.domain)} · linking sites${r.found ? '' : ' (not in graph)'}</span></div>`).join('')}</div>
        ${graph.gap?.length ? `<div class="sec-h"><h3 style="font-size:22px">Link gap</h3><button class="btn" data-variant="outline" data-size="sm" id="blGapCsv">Export CSV</button></div><p class="small muted">Sites that link to a competitor but not to ${esc(have[0].domain)}, strongest first. These are your best outreach targets.</p><div class="panel tablewrap" style="margin-bottom:24px"><table><thead><tr><th>Linking site</th><th class="n">Strength /100</th><th>Links to</th></tr></thead><tbody>${graph.gap.slice(0, 300).map(g => `<tr><td class="u"><a href="https://${esc(g.domain)}" target="_blank" rel="noopener noreferrer">${esc(g.domain)}</a></td><td class="n">${g.score}</td><td>${esc(g.linksTo.join(', '))}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="grid2">${have.map(r => `<div><div class="sec-h"><h3>${esc(r.domain)}</h3><span class="small muted">${num(r.strong)} strong · data ${esc(r.release.replace('cc-main-', ''))}</span></div><div class="panel tablewrap" style="max-height:420px"><table><thead><tr><th>Linking site</th><th class="n">Strength /100</th></tr></thead><tbody>${r.sources.slice(0, 300).map(x => `<tr><td class="u">${esc(x.domain)}</td><td class="n">${x.score}</td></tr>`).join('') || '<tr><td class="muted">No linking sites found in this release.</td></tr>'}</tbody></table></div></div>`).join('')}</div>` : ''}`;
    if ($('#blDl')) $('#blDl').onclick = async () => { try { await api('/api/backlinks/download', { body: { release: $('#blRel').value } }); } catch (e) { alertInline(out, e.message); return; } blRender(domains); };
    if ($('#blLook')) $('#blLook').onclick = async () => { try { await api('/api/backlinks/lookup', { body: { domains } }); } catch (e) { alertInline(out, e.message); return; } blRender(domains); };
    if ($('#blGapCsv')) $('#blGapCsv').onclick = () => download(`link-gap-${have[0].domain}.csv`, toCsv([['Linking site', 'Strength', 'Links to'], ...graph.gap.map(g => [g.domain, g.score, g.linksTo.join(' ')])]), 'text/csv');
    if (j) blTimer = setTimeout(() => { if (!$('#v-backlinks').hidden) blRender(j.type === 'lookup' && !domains.length ? j.domains || [] : domains); }, 3000);
  } catch (err) { out.innerHTML = errBox(err.message); }
}
function alertInline(out, msg) { const d = document.createElement('div'); d.innerHTML = errBox(msg); out.prepend(d.firstChild); }

// ================= CONTENT GAP =================
SG.views.content = () => { const out = $('#cgOut'); if (!out.innerHTML) out.innerHTML = `<div class="panel pad"><h2 style="margin-bottom:8px">Find what your page is missing</h2><p class="muted" style="max-width:72ch;margin:0">Paste your page and the pages that outrank it. You get the words and phrases most of them use that yours doesn’t, the subtopics they cover in their headings, and a target length. ${SG.config.admin ? 'Leave the competitor box empty and, with a SerpApi key, the top Google results for your keyword are used automatically (one search).' : ''}</p></div>`; };
$('#cgForm').addEventListener('submit', async e => {
  e.preventDefault(); const out = $('#cgOut'); const b = $('#cgGo'); b.disabled = true; out.innerHTML = busy('Reading the pages…');
  try {
    const d = await api('/api/content', { body: { url: $('#cgUrl').value, keyword: $('#cgKw').value, competitors: $('#cgComp').value.split('\n').map(x => x.trim()).filter(Boolean) } });
    const all = [{ ...d.you, me: true }, ...d.competitors]; const good = all.filter(p => !p.error);
    const row = (label, f) => `<tr><td>${label}</td>${all.map(p => `<td class="n">${p.error ? '–' : esc(f(p))}</td>`).join('')}</tr>`;
    const terms = list => list.map(t => `<span class="pill low" style="margin:0 6px 6px 0;font-weight:500" title="Used by ${t.pages} of ${good.length - 1} competing pages, about ${t.avg} times each. Yours: ${t.yours}.">${esc(t.term)} <span class="muted">${t.pages}/${good.length - 1}</span></span>`).join('');
    out.innerHTML = `${d.competitors.some(c => c.error) ? `<div class="panel notice">${d.competitors.filter(c => c.error).map(c => `${esc(c.url)} could not be read: ${esc(c.error)}`).join('<br>')}</div>` : ''}
      <div class="tiles" style="margin-bottom:16px"><div class="tile"><b>${num(d.you.words)}</b><span>Your words</span></div><div class="tile"><b>${num(d.targetWords)}</b><span>Typical competitor</span></div><div class="tile"><b>${d.missing.length}</b><span>Missing topics</span></div><div class="tile"><b>${d.subtopics.length}</b><span>Subtopics to consider</span></div></div>
      ${d.fromSerp ? `<p class="small muted">Compared with the top Google results for “${esc(d.keyword)}”.</p>` : ''}
      <div class="panel scroll" style="margin-bottom:24px"><table><thead><tr><th></th>${all.map(p => `<th class="n">${esc(p.domain)}${p.me ? ' (you)' : ''}</th>`).join('')}</tr></thead><tbody>${row('Words', p => num(p.words))}${row('H2 sections', p => p.h2)}${row('Images', p => p.images)}${row('Internal links', p => p.internalLinks)}${row('External links', p => p.externalLinks)}${row('Reading ease', p => p.readability ?? '–')}${row('Question headings', p => p.questions)}${row('Schema', p => p.schema.slice(0, 3).join(', ') || 'None')}</tbody></table></div>
      <div class="grid2" style="margin-bottom:24px"><div class="panel pad"><h3 style="margin-bottom:6px">Topics competitors cover that you don’t</h3><p class="small muted">Words and phrases used by at least half the competing pages and absent from yours. Hover for counts.</p><div>${terms(d.missing) || '<span class="muted">None found.</span>'}</div></div>
        <div class="panel pad"><h3 style="margin-bottom:6px">Topics you only touch on</h3><p class="small muted">You use these far less than competitors do.</p><div>${terms(d.underused) || '<span class="muted">None found.</span>'}</div></div></div>
      <div class="grid2"><div class="panel pad"><h3 style="margin-bottom:8px">Subtopics from competitor headings</h3>${d.subtopics.length ? `<div class="outline">${d.subtopics.map(s => `<div>${esc(s.text)} <span class="small muted">· ${esc(s.from)}</span></div>`).join('')}</div>` : '<span class="muted">Your headings already cover theirs.</span>'}</div>
        ${d.peopleAlsoAsk.length ? `<div class="panel pad"><h3 style="margin-bottom:8px">Questions people also ask</h3><ul style="margin:0;padding-left:18px">${d.peopleAlsoAsk.map(q => `<li>${esc(q)}</li>`).join('')}</ul></div>` : ''}</div>`;
  } catch (err) { out.innerHTML = errBox(err.message); } finally { b.disabled = false; }
});

// ================= LOG FILES (read in your browser; nothing is uploaded) =================
const BOTS = [['Googlebot', /Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google/i], ['Bingbot', /bingbot|BingPreview|msnbot/i], ['GPTBot (OpenAI training)', /GPTBot/i], ['OAI-SearchBot (ChatGPT search)', /OAI-SearchBot/i], ['ChatGPT-User', /ChatGPT-User/i], ['ClaudeBot (Anthropic)', /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i], ['PerplexityBot', /Perplexity/i], ['Applebot', /Applebot/i], ['Meta', /meta-externalagent|facebookexternalhit|FacebookBot/i], ['Amazonbot', /Amazonbot/i], ['Bytespider', /Bytespider/i], ['CCBot (Common Crawl)', /CCBot/i], ['YandexBot', /Yandex/i], ['DuckDuckBot', /DuckDuckBot|DuckAssistBot/i], ['Baiduspider', /Baiduspider/i], ['AhrefsBot', /AhrefsBot/i], ['SemrushBot', /SemrushBot/i], ['Other SEO crawlers', /MJ12bot|DotBot|rogerbot|Screaming Frog|SiteAuditBot|DataForSeoBot|serpstatbot/i], ['Other bots', /bot\b|bot\/|crawl|spider|slurp|fetch|monitor|python-requests|curl\/|wget|Go-http-client|okhttp|axios|headless/i]];
const AI = /GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Perplexity|Bytespider|CCBot|Amazonbot|Meta/;
const LINE = /^(\S+) \S+ \S+ \[([^\]]+)\] "(\S+) (\S+)[^"]*" (\d{3}) (\S+)(?: "[^"]*" "([^"]*)")?/;
const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
SG.views.logs = () => { const out = $('#logOut'); if (out.innerHTML) return;
  out.innerHTML = `<div class="sec-h"></div><div class="panel pad" style="margin-bottom:20px"><p class="muted" style="max-width:75ch">Choose a web server access log (Apache or Nginx “combined” format, .log or .txt) to see exactly what Googlebot, Bing and the AI crawlers fetch from your site, which pages they hit most, and where they run into errors. The file is read in your browser and never leaves your computer.</p><input type="file" id="logFile" accept=".log,.txt,text/plain" aria-label="Access log file" style="font-size:16px"><p class="small muted" id="logMsg" style="margin:10px 0 0"></p></div><div id="logRes"></div>`;
  $('#logFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const msg = $('#logMsg'); const res = $('#logRes'); res.innerHTML = '';
    const st = { lines: 0, parsed: 0, bots: {}, status: {}, days: {}, gUrls: new Map(), gErr: new Map(), gStatus: {}, aiUrls: new Map(), gBytes: 0, first: null, last: null };
    const feed = line => {
      st.lines++; const m = LINE.exec(line); if (!m) return; st.parsed++;
      const ua = m[7] || ''; const bot = (BOTS.find(([, re]) => re.test(ua)) || ['People and unidentified'])[0]; const code = m[5]; const url = m[4];
      st.bots[bot] = (st.bots[bot] || 0) + 1; st.status[code[0] + 'xx'] = (st.status[code[0] + 'xx'] || 0) + 1;
      const d = m[2]; const day = `${d.slice(7, 11)}-${MON[d.slice(3, 6)] || '00'}-${d.slice(0, 2)}`; if (!st.first || day < st.first) st.first = day; if (!st.last || day > st.last) st.last = day;
      if (bot === 'Googlebot') { st.days[day] = (st.days[day] || 0) + 1; st.gStatus[code] = (st.gStatus[code] || 0) + 1; st.gBytes += Number(m[6]) || 0; if (st.gUrls.size < 200000 || st.gUrls.has(url)) st.gUrls.set(url, (st.gUrls.get(url) || 0) + 1); if (code[0] === '4' || code[0] === '5') st.gErr.set(code + ' ' + url, (st.gErr.get(code + ' ' + url) || 0) + 1); }
      else if (AI.test(bot) && (st.aiUrls.size < 100000 || st.aiUrls.has(url))) st.aiUrls.set(url, (st.aiUrls.get(url) || 0) + 1);
    };
    try {
      const reader = f.stream().pipeThrough(new TextDecoderStream()).getReader(); let rest = '', read = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; read += value.length; const parts = (rest + value).split('\n'); rest = parts.pop(); parts.forEach(feed); msg.textContent = `Reading… ${Math.min(100, Math.round((read / f.size) * 100))}%`; }
      if (rest) feed(rest);
    } catch (err) { msg.textContent = 'That file could not be read: ' + err.message; return; }
    if (!st.parsed) { msg.textContent = `No lines matched the combined log format (${st.lines} lines read). The log needs to include the user agent.`; return; }
    msg.textContent = `${st.parsed.toLocaleString()} requests read${st.lines > st.parsed ? `, ${(st.lines - st.parsed).toLocaleString()} lines skipped` : ''} · ${st.first} to ${st.last}`;
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n); const g = st.bots.Googlebot || 0; const botTotal = Object.entries(st.bots).filter(([k]) => k !== 'People and unidentified').reduce((a, [, v]) => a + v, 0);
    const gErrs = Object.entries(st.gStatus).filter(([c]) => c[0] === '4' || c[0] === '5').reduce((a, [, v]) => a + v, 0); const gRedir = Object.entries(st.gStatus).filter(([c]) => c[0] === '3' && c !== '304').reduce((a, [, v]) => a + v, 0);
    const params = [...st.gUrls].filter(([u]) => u.includes('?')).reduce((a, [, v]) => a + v, 0); const days = Object.keys(st.days).sort();
    const sorted = o => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
    const tbl = (rows, h1, h2) => (rows.length ? `<div class="tablewrap" style="max-height:380px"><table><thead><tr><th>${h1}</th><th class="n">${h2}</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><td class="u">${esc(k)}</td><td class="n">${v.toLocaleString()}</td></tr>`).join('')}</tbody></table></div>` : '<div class="pad muted">None.</div>');
    res.innerHTML = `<div class="tiles" style="margin-bottom:16px"><div class="tile"><b>${st.parsed.toLocaleString()}</b><span>Requests</span></div><div class="tile"><b>${Math.round((botTotal / st.parsed) * 100)}%</b><span>From bots</span></div><div class="tile"><b>${g.toLocaleString()}</b><span>Googlebot requests</span></div><div class="tile"><b>${st.gUrls.size.toLocaleString()}</b><span>URLs Googlebot fetched</span></div><div class="tile"><b>${g ? Math.round((gErrs / g) * 100) : 0}%</b><span>Googlebot hits on errors</span></div><div class="tile"><b>${g ? Math.round((params / g) * 100) : 0}%</b><span>Googlebot hits on ?parameter URLs</span></div></div>
      ${g ? `<p class="small muted">Googlebot spent ${Math.round(((gErrs + gRedir) / g) * 100)}% of its visits on errors and redirects. User agents can be faked; this report trusts the name in the log.</p>` : '<div class="panel notice">Googlebot does not appear in this log. Check the log covers enough days and that robots.txt is not blocking it.</div>'}
      <div class="grid2" style="margin-bottom:24px"><div class="panel pad"><h3 style="margin-bottom:12px">Requests by crawler</h3>${bars(sorted(st.bots))}</div><div class="panel pad"><h3 style="margin-bottom:12px">Googlebot requests per day</h3>${days.length ? bars(Object.fromEntries(days.slice(-31).map(d => [d, st.days[d]]))) : '<span class="muted">No Googlebot visits.</span>'}<h3 style="margin:18px 0 12px">Googlebot responses</h3>${bars(sorted(st.gStatus))}</div></div>
      <div class="grid2"><div><div class="sec-h"><h3>Pages Googlebot crawls most</h3><button class="btn" data-variant="outline" data-size="sm" id="logCsv">Export CSV</button></div><div class="panel">${tbl(top(st.gUrls, 200), 'URL', 'Hits')}</div></div>
        <div><div class="sec-h"><h3>Errors Googlebot hit</h3></div><div class="panel">${tbl(top(st.gErr, 200), 'Status and URL', 'Hits')}</div><div class="sec-h" style="margin-top:20px"><h3>Pages AI crawlers fetch most</h3></div><div class="panel">${tbl(top(st.aiUrls, 100), 'URL', 'Hits')}</div></div></div>`;
    $('#logCsv').onclick = () => download('googlebot-urls.csv', toCsv([['URL', 'Googlebot hits'], ...top(st.gUrls, 100000)]), 'text/csv');
  };
};

// ================= SETTINGS: data source keys =================
const baseSettings = SG.views.settings;
SG.views.settings = async function () {
  baseSettings(); if (!SG.config.admin) return;
  const s = await loadSources(); if (!s || $('#srcForm')) return;
  const card = document.createElement('form'); card.className = 'panel pad'; card.id = 'srcForm'; card.style.cssText = 'display:grid;gap:14px;margin-top:20px';
  card.innerHTML = `<h3>Free data sources</h3><p class="muted small" style="margin:-8px 0 0">Both have free plans. Keys are stored on this computer in the data folder and are never shown again.</p>
    <label class="field">SerpApi key — live Google results for rank tracking and keyword difficulty (${s.serpapi ? `set · ${s.serpUsed} of ${s.serpLimit} searches used this month` : 'free plan: 250 searches a month, from serpapi.com'})<input id="srcSerp" type="password" autocomplete="off" placeholder="${s.serpapi ? 'Leave blank to keep the current key' : 'Paste key'}"></label>
    <label class="field">Monthly search limit (stops the app going over your plan)<input id="srcLimit" type="number" min="1" value="${s.serpLimit}" style="max-width:160px"></label>
    <label class="field">Open PageRank key — authority scores and linking-site counts (${s.opr ? 'set' : 'free plan: 30,000 domains a month, from keywordseverywhere.com/openpagerank'})<input id="srcOpr" type="password" autocomplete="off" placeholder="${s.opr ? 'Leave blank to keep the current key' : 'Paste key'}"></label>
    <label class="field">Bing Webmaster Tools key — Bing search demand for any keyword, free (${s.bing ? 'set' : 'bing.com/webmasters → Settings → API Access'})<input id="srcBing" type="password" autocomplete="off" placeholder="${s.bing ? 'Leave blank to keep the current key' : 'Paste key'}"></label>
    <label class="field">Gemini API key — AI visibility with Google Search answers (${s.gemini ? 'set' : 'aistudio.google.com; check current free limits'})<input id="srcGemini" type="password" autocomplete="off" placeholder="${s.gemini ? 'Leave blank to keep the current key' : 'Paste key'}"></label>
    <h3 style="margin-top:6px">Paid data (optional)</h3><p class="muted small" style="margin:-8px 0 0">Charged by the provider for what you use. Nothing is spent unless you press a button that says so.</p>
    <label class="field">Perplexity API key — AI visibility on Perplexity (${s.perplexity ? 'set' : 'charged per request'})<input id="srcPplx" type="password" autocomplete="off" placeholder="${s.perplexity ? 'Leave blank to keep the current key' : 'Paste key'}"></label>
    <div class="formgrid"><label class="field">DataForSEO login — Google search volumes (${s.dfs ? 'set' : 'pay as you go'})<input id="srcDfsL" autocomplete="off" placeholder="${s.dfs ? 'Leave blank to keep' : 'API login (email)'}"></label><label class="field">DataForSEO API password<input id="srcDfsP" type="password" autocomplete="off" placeholder="${s.dfs ? 'Leave blank to keep' : 'API password'}"></label></div>
    <div class="row"><button class="btn big">Save keys</button><span id="srcMsg" class="small"></span></div>`;
  $('#setOut').appendChild(card);
  card.onsubmit = async e => { e.preventDefault(); const m = $('#srcMsg'); const body = { serpLimit: Number($('#srcLimit').value) }; if ($('#srcSerp').value.trim()) body.serpapi = $('#srcSerp').value; if ($('#srcOpr').value.trim()) body.opr = $('#srcOpr').value; for (const [id, k] of [['srcBing', 'bing'], ['srcGemini', 'gemini'], ['srcPplx', 'perplexity'], ['srcDfsL', 'dfsLogin'], ['srcDfsP', 'dfsPassword']]) if ($('#' + id).value.trim()) body[k] = $('#' + id).value;
    try { await api('/api/sources', { body }); m.style.color = 'var(--green)'; m.textContent = 'Saved.'; $('#srcSerp').value = ''; $('#srcOpr').value = ''; } catch (err) { m.style.color = 'var(--red)'; m.textContent = err.message; } };
};
})();
