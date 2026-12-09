'use strict';
// Site crawl, competitor comparison, monitoring, leads and settings views.
(() => {
const { $, $$, esc, kb, api, download, toCsv, lineChart, sparkline, bars, colorFor, fmtDate, fmtDateTime, ICON, WORD } = SG;
const errBox = m => `<div class="panel err"><h2 style="font-size:22px;margin-bottom:6px">That didn’t work</h2><p style="margin:0">${esc(m)}</p></div>`;
const busy = t => `<div class="state"><div class="spin"></div><p class="muted">${esc(t)}</p></div>`;
const short = (u, origin) => (origin && u.startsWith(origin) ? u.slice(origin.length) || '/' : u.replace(/^https?:\/\//, ''));
const ago = iso => { if (!iso) return 'Never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmtDate(iso); };

// ================= SITE CRAWL =================
let crawlData = null, crawlTimer = null, sortKey = 'score', sortDir = 1, pageFilter = '';
async function crawlSaved() {
  const box = $('#crawlSaved'); if (!box || !SG.config.admin) return;
  try {
    const { schedules } = await api('/api/crawl/last?site=');
    box.innerHTML = `<div class="row" style="margin-bottom:12px"><button class="btn" data-variant="outline" id="crawlOpen">Open the last saved crawl of this site</button><span class="small" id="crawlOpenMsg" style="color:var(--bad)"></span></div>${schedules.length ? `<div class="small muted" style="margin-bottom:12px">Scheduled crawls: ${schedules.map(s => `${esc(s.site.replace(/^https?:\/\//, ''))} (${esc(s.every)}, up to ${s.max} pages) <a href="#crawl" data-unsched="${esc(s.id)}">remove</a>`).join(' · ')}</div>` : ''}`;
    $('#crawlOpen').onclick = async () => { const site = $('#crawlUrl').value.trim(); if (!site) { $('#crawlOpenMsg').textContent = 'Type the site in the box above first.'; return; } try { const { result } = await api('/api/crawl/last?site=' + encodeURIComponent(site)); if (!result) { $('#crawlOpenMsg').textContent = 'No saved crawl for that site yet.'; return; } crawlData = result; SG.lastCrawl = result; sortKey = 'score'; sortDir = 1; pageFilter = ''; renderCrawl(); } catch (e) { $('#crawlOpenMsg').textContent = e.message; } };
    $$('[data-unsched]', box).forEach(a => { a.onclick = async e => { e.preventDefault(); await api('/api/crawl/schedule?id=' + a.dataset.unsched, { method: 'DELETE' }).catch(() => {}); crawlSaved(); }; });
  } catch { /* not available */ }
}
SG.views.crawl = () => {
  crawlSaved();
  const sel = $('#crawlMax'); if (sel.options.length) return;
  const max = SG.config.maxCrawl || 50;
  sel.innerHTML = [25, 50, 100, 250, 500, 1000].filter(n => n <= max).concat(max < 25 ? [max] : []).map(n => `<option value="${n}"${n === Math.min(100, max) ? ' selected' : ''}>Up to ${n} pages</option>`).join('');
};
$('#crawlForm').addEventListener('submit', async e => {
  e.preventDefault(); clearInterval(crawlTimer);
  const out = $('#crawlOut'); const btn = $('#crawlGo'); btn.disabled = true;
  try {
    const { id, max } = await api('/api/crawl', { body: { url: $('#crawlUrl').value, max: Number($('#crawlMax').value), render: $('#crawlRender').checked } });
    out.innerHTML = `<div class="panel pad"><h2 style="font-size:24px">Crawling…</h2><div class="meter"><i id="cpBar"></i></div><div class="row" style="justify-content:space-between"><span class="muted" id="cpText">Starting…</span><button class="btn" data-variant="outline" data-size="sm" id="cpCancel">Stop and show results</button></div></div>`;
    $('#cpCancel').onclick = () => api('/api/crawl/cancel', { body: { id } }).catch(() => {});
    const poll = async () => {
      try {
        const j = await api('/api/crawl?id=' + id);
        if (j.status === 'running') { $('#cpBar').style.width = Math.min(100, (j.progress.crawled / max) * 100) + '%'; $('#cpText').textContent = `${j.progress.crawled} of up to ${max} pages · ${j.progress.current || ''}`; return; }
        clearInterval(crawlTimer); btn.disabled = false;
        if (j.status === 'error') { out.innerHTML = errBox(j.error); return; }
        crawlData = j.result; SG.lastCrawl = j.result; sortKey = 'score'; sortDir = 1; pageFilter = ''; renderCrawl();
      } catch (err) { clearInterval(crawlTimer); btn.disabled = false; out.innerHTML = errBox(err.message); }
    };
    crawlTimer = setInterval(poll, 900);
  } catch (err) { out.innerHTML = errBox(err.message); btn.disabled = false; }
});

function renderCrawl() {
  const r = crawlData; const o = r.origin; const sevWord = { error: 'Error', warning: 'Warning', notice: 'Notice' };
  $('#crawlOut').innerHTML = `
    <div class="readout" style="margin-bottom:20px">
      <div class="panel dial">
        <div class="gauge"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="84" fill="none" stroke="var(--panel2)" stroke-width="16"/><circle class="arc" cx="100" cy="100" r="84" fill="none" stroke="${colorFor(r.score)}" stroke-width="16" stroke-linecap="round" stroke-dasharray="527.8" stroke-dashoffset="${527.8 * (1 - r.score / 100)}"/></svg><div class="num"><b>${r.score}</b><span>Site health ${esc(r.grade)}</span></div></div>
        <div class="site"><h2>${esc(new URL(o).hostname.replace(/^www\./, ''))}</h2><div class="small muted">${r.counts.fetched} URLs crawled in ${(r.durationMs / 1000).toFixed(0)}s${r.capped ? ` · stopped at the ${r.maxPages}-page limit` : ''}${r.cancelled ? ' · stopped early' : ''}</div></div>
        ${r.history?.length > 1 ? `<div style="display:grid;justify-items:center;gap:2px"><span class="small muted">Health over the last ${r.history.length} crawls</span>${sparkline(r.history.map(h => h.score))}</div>` : ''}<div class="acts">${SG.config.admin ? '<button class="btn" data-variant="outline" id="cxSched">Re-crawl weekly</button>' : ''}<button class="btn" data-variant="outline" id="cxPages">Export pages (CSV)</button><button class="btn" data-variant="outline" id="cxIssues">Export issues (CSV)</button></div>
      </div>
      <div style="display:grid;gap:14px;align-content:start">
        <div class="tiles six"><div class="tile"><b>${r.counts.html}</b><span>Pages</span></div><div class="tile"><b>${r.counts.indexable}</b><span>Indexable</span></div><div class="tile"><b>${r.totals.errors}</b><span>Errors</span></div><div class="tile"><b>${r.totals.warnings}</b><span>Warnings</span></div><div class="tile"><b>${r.totals.notices}</b><span>Notices</span></div><div class="tile"><b>${r.averages.ttfb} ms</b><span>Avg response</span></div></div>
        <div class="grid2">
          <div class="panel pad"><h3 style="margin-bottom:12px">URLs by status</h3>${bars(r.statusDist, ['OK (200)', 'Redirect (3xx)', 'Not found (4xx)', 'Server error (5xx)', 'No response', 'Blocked'])}</div>
          <div class="panel pad"><h3 style="margin-bottom:12px">Pages by clicks from home</h3>${bars(r.depthDist)}</div>
        </div>
        <p class="small muted" style="margin:0">Sitemap: ${r.sitemap.found ? `${r.sitemap.urls} URLs listed` : 'not found'} · robots.txt: ${r.robots.exists ? 'found' : 'not found'} · average ${r.averages.words} words and ${r.averages.inlinks} internal links per page</p>
      </div>
    </div>
    ${r.diff ? `<div class="sec-h"><h2>Since the last crawl</h2><span class="muted small">${esc(fmtDate(r.diff.since))} · health ${r.diff.scoreBefore} then, ${r.score} now</span></div>
    <div class="tiles" style="margin-bottom:12px"><div class="tile"><b>${r.diff.newCount}</b><span>New issues</span></div><div class="tile"><b>${r.diff.fixedCount}</b><span>Fixed issues</span></div><div class="tile"><b>${r.score - r.diff.scoreBefore > 0 ? '+' : ''}${r.score - r.diff.scoreBefore}</b><span>Health change</span></div><div class="tile"><b>${r.counts.html - r.diff.pagesBefore > 0 ? '+' : ''}${r.counts.html - r.diff.pagesBefore}</b><span>Pages</span></div></div>
    ${r.diff.added.length || r.diff.fixed.length ? `<div class="grid2" style="margin-bottom:26px">${[['New since last time', r.diff.added], ['Fixed since last time', r.diff.fixed]].map(([t, list]) => `<div class="panel"><div class="pad" style="padding-bottom:8px"><h3>${t}</h3></div><div class="tablewrap" style="max-height:260px"><table><tbody>${list.map(x => `<tr><td><span class="pill ${x.severity}">${sevWord[x.severity]}</span></td><td>${esc(x.title)}</td><td class="u">${esc(short(x.url, o))}</td></tr>`).join('') || '<tr><td class="muted">Nothing.</td></tr>'}</tbody></table></div></div>`).join('')}</div>` : '<p class="muted" style="margin-bottom:26px">Nothing has changed.</p>'}` : ''}
    <div class="sec-h"><h2>Issues</h2><span class="muted small">${r.issues.length} types · health = 100 minus 15 per error, 6 per warning and 1.5 per notice on each page, averaged</span></div>
    <div class="panel" style="margin-bottom:28px">${r.issues.length ? r.issues.map((i, n) => `<details class="check"><summary><span class="pill ${i.severity}">${sevWord[i.severity]}</span><b>${esc(i.title)}</b><span class="v">${i.count} ${i.count === 1 ? 'URL' : 'URLs'}</span></summary>
      <div class="body" style="padding-left:20px"><p>${esc(i.why)}</p><p class="how"><b>How to fix:</b> ${esc(i.fix)}</p>
      <div class="tablewrap" style="max-height:320px"><table><tbody>${i.rows.map(x => `<tr><td class="u"><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(short(x.url, o))}</a></td><td>${esc(x.note)}</td><td class="n"><a href="#audit" data-audit="${esc(x.url)}">Audit</a></td></tr>`).join('')}</tbody></table></div>
      ${i.count > i.rows.length ? `<p class="small muted">Showing the first ${i.rows.length}.</p>` : ''}<button class="btn" data-variant="outline" data-size="sm" data-issue="${n}" style="margin-top:8px">Export this list</button></div></details>`).join('') : '<div class="pad">No issues found.</div>'}</div>
    ${r.linkSuggestions?.length ? `<div class="sec-h"><h2>Internal links to add</h2><button class="btn" data-variant="outline" data-size="sm" id="cxLinks">Export CSV</button></div><p class="muted" style="max-width:80ch">These pages mention another page’s topic in their text but do not link to it. Linking the phrase passes ranking strength to the target, weakest-linked pages first.</p>
    <div class="panel tablewrap" style="max-height:360px;margin-bottom:28px"><table><thead><tr><th>On this page</th><th>Link the words</th><th>To this page</th><th class="n">Links it has now</th></tr></thead><tbody>${r.linkSuggestions.slice(0, 200).map(x => `<tr><td class="u">${esc(short(x.from, o))}</td><td>“${esc(x.phrase)}”</td><td class="u">${esc(short(x.to, o))}</td><td class="n">${x.inlinks}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="sec-h"><h2>All URLs</h2><input id="pgFilter" aria-label="Filter URLs" placeholder="Filter by URL or title" style="height:40px;border-radius:9px;border:1px solid var(--line);background:var(--panel);padding:0 12px;flex:0 1 280px"></div>
    <div class="panel tablewrap"><table id="pgTable"><thead><tr><th data-sort="url">URL</th><th data-sort="status" class="n">Status</th><th data-sort="score" class="n">Health</th><th data-sort="depth" class="n">Depth</th><th data-sort="words" class="n">Words</th><th data-sort="inlinks" class="n">Links in</th><th data-sort="strength" class="n" title="Share of your own internal link strength this page collects, 0 to 100">Link strength</th><th data-sort="ttfb" class="n">Response</th><th data-sort="title">Title</th></tr></thead><tbody></tbody></table></div>`;
  $$('#crawlOut .check summary').forEach(s => { s.style.gridTemplateColumns = '6em minmax(0,1fr) auto'; });
  drawPages();
  if ($('#cxLinks')) $('#cxLinks').onclick = () => download(`internal-links-${new URL(o).hostname}.csv`, toCsv([['On this page', 'Link the words', 'To this page', 'Links it has now'], ...r.linkSuggestions.map(x => [x.from, x.phrase, x.to, x.inlinks])]), 'text/csv');
  if ($('#cxSched')) $('#cxSched').onclick = async e => { try { await api('/api/crawl/schedule', { body: { site: o, max: r.maxPages, every: 'weekly' } }); e.target.textContent = 'Scheduled weekly ✓'; e.target.disabled = true; } catch (err) { e.target.textContent = err.message; } };
  $('#pgFilter').oninput = e => { pageFilter = e.target.value.toLowerCase(); drawPages(); };
  $$('#pgTable th').forEach(th => { th.onclick = () => { const k = th.dataset.sort; sortDir = sortKey === k ? -sortDir : 1; sortKey = k; drawPages(); }; });
  $('#cxPages').onclick = () => download(`crawl-pages-${new URL(o).hostname}.csv`, toCsv([['URL', 'Type', 'Status', 'Health', 'Errors', 'Warnings', 'Notices', 'Depth', 'Indexable', 'In sitemap', 'Words', 'Links in', 'Link strength', 'Links out', 'Response ms', 'HTML bytes', 'Title', 'Meta description', 'H1', 'Redirects to'], ...r.pages.map(p => [p.url, p.type, p.status, p.score, p.errors, p.warnings, p.notices, p.depth, p.indexable, p.inSitemap, p.words, p.inlinks, p.strength, p.outlinks, p.ttfb, p.bytes, p.title, p.description, p.h1, p.redirectTo])]), 'text/csv');
  $('#cxIssues').onclick = () => download(`crawl-issues-${new URL(o).hostname}.csv`, toCsv([['Severity', 'Issue', 'URL', 'Detail', 'How to fix'], ...r.issues.flatMap(i => i.rows.map(x => [i.severity, i.title, x.url, x.note, i.fix]))]), 'text/csv');
  $$('[data-issue]').forEach(b => { b.onclick = () => { const i = r.issues[b.dataset.issue]; download(`${i.id}-${new URL(o).hostname}.csv`, toCsv([['URL', 'Detail'], ...i.rows.map(x => [x.url, x.note])]), 'text/csv'); }; });
}
function drawPages() {
  const r = crawlData; const o = r.origin;
  const val = p => { const v = p[sortKey]; return v == null ? (typeof r.pages.find(q => q[sortKey] != null)?.[sortKey] === 'string' ? '' : Infinity) : v; };
  const list = r.pages.filter(p => !pageFilter || p.url.toLowerCase().includes(pageFilter) || (p.title || '').toLowerCase().includes(pageFilter))
    .sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * sortDir; }).slice(0, 600);
  const type = p => (p.type === 'html' ? p.status : p.type === 'redirect' ? `${p.status} →` : p.type === 'blocked' ? 'Blocked' : p.status || 'Failed');
  $('#pgTable tbody').innerHTML = list.map(p => `<tr><td class="u"><a href="#audit" data-audit="${esc(p.url)}" title="Audit this page">${esc(short(p.url, o))}</a>${p.redirectTo ? `<div class="small muted">→ ${esc(short(p.redirectTo, o))}</div>` : ''}</td><td class="n">${esc(type(p))}</td><td class="n">${p.score ?? '–'}</td><td class="n">${p.depth ?? '–'}</td><td class="n">${p.words ?? '–'}</td><td class="n">${p.inlinks ?? '–'}</td><td class="n">${p.strength ?? '–'}</td><td class="n">${p.ttfb != null ? p.ttfb + ' ms' : '–'}</td><td class="u">${esc(p.title || '')}</td></tr>`).join('');
}

// ================= COMPARE =================
$('#cmpForm').addEventListener('submit', async e => {
  e.preventDefault();
  const urls = [0, 1, 2].map(i => $('#cmp' + i).value.trim()).filter(Boolean); const kw = $('#cmpKw').value.trim();
  const out = $('#cmpOut'); const btn = $('#cmpGo'); btn.disabled = true;
  out.innerHTML = busy(`Scanning ${urls.length} pages…`);
  const res = await Promise.all(urls.map(u => api('/api/scan?' + new URLSearchParams(kw ? { url: u, keyword: kw } : { url: u })).then(r => ({ ok: true, r }), err => ({ ok: false, error: err.message, url: u }))));
  btn.disabled = false;
  const good = res.filter(x => x.ok).map(x => x.r);
  if (good.length < 2) { out.innerHTML = errBox(res.filter(x => !x.ok).map(x => `${x.url}: ${x.error}`).join(' ') || 'Enter at least two sites.'); return; }
  const sameHost = new Set(good.map(r => new URL(r.finalUrl).hostname)).size < good.length;
  const name = r => { const u = new URL(r.finalUrl); return u.hostname.replace(/^www\./, '') + (sameHost && u.pathname !== '/' ? u.pathname : ''); };
  const cols = res.map(x => (x.ok ? x.r : null));
  const head = `<tr><th></th>${res.map((x, i) => `<th>${esc(x.ok ? name(x.r) : x.url)}${i === 0 ? '<div class="small muted">Your site</div>' : ''}</th>`).join('')}</tr>`;
  const line = (label, get, opts = {}) => {
    const vals = cols.map(r => (r ? get(r) : null)); const nums = vals.filter(v => typeof v === 'number');
    const best = nums.length > 1 && new Set(nums).size > 1 ? (opts.low ? Math.min(...nums) : Math.max(...nums)) : null;
    return `<tr><td>${esc(label)}</td>${vals.map(v => `<td class="${opts.big ? 'big ' : ''}${v != null && v === best && !opts.neutral ? 'best' : ''}">${v == null ? '–' : esc((opts.fmt || String)(v))}</td>`).join('')}</tr>`;
  };
  const catIds = [...new Set(good.flatMap(r => r.categories.filter(c => c.score != null).map(c => c.id)))];
  const catLabel = id => good.map(r => r.categories.find(c => c.id === id)).find(Boolean).label;
  const me = cols[0]; const rank = { pass: 2, info: 2, warn: 1, fail: 0 };
  const behind = !me ? [] : me.checks.filter(c => c.status === 'fail' || c.status === 'warn').map(c => ({ c, others: cols.map(r => r?.checks.find(k => k.id === c.id) || null) })).filter(x => x.others.slice(1).some(k => k && rank[k.status] > rank[x.c.status]));
  const ahead = !me ? [] : me.checks.filter(c => c.status === 'pass').filter(c => cols.slice(1).some(r => { const k = r?.checks.find(z => z.id === c.id); return k && rank[k.status] < 2; }));
  const icon = k => (k ? `<span class="ico ${k.status}" role="img" aria-label="${WORD[k.status]}" title="${WORD[k.status]}: ${esc(k.value)}">${ICON[k.status]}</span>` : '–');
  out.innerHTML = `${res.some(x => !x.ok) ? `<div class="panel notice">${res.filter(x => !x.ok).map(x => `${esc(x.url)} could not be scanned: ${esc(x.error)}`).join('<br>')}</div>` : ''}
    <div class="panel scroll" style="margin-bottom:24px"><table class="cmp"><thead>${head}</thead><tbody>
      ${line('Overall score', r => r.score, { big: true })}${line('Grade', r => r.grade, { neutral: true })}
      ${catIds.map(id => line(catLabel(id), r => r.categories.find(c => c.id === id)?.score ?? null)).join('')}
      ${line('Server response', r => r.http.ttfb, { low: true, fmt: v => v + ' ms' })}${line('HTML size', r => r.http.bytes, { low: true, fmt: kb })}${line('Words on page', r => r.page.wordCount)}
      ${line('Title length', r => (r.page.title || '').length, { neutral: true, fmt: v => v + ' chars' })}${line('Internal links', r => r.page.links.internal, { neutral: true })}${line('Images', r => r.page.images, { neutral: true })}
      ${line('Third-party domains', r => new Set((r.extras?.thirdParty || []).map(t => t.host)).size, { low: true })}${line('Failed checks', r => r.checks.filter(c => c.status === 'fail').length, { low: true })}
    </tbody></table></div>
    <div class="sec-h"><h2>Where you’re behind</h2><span class="muted small">${behind.length} checks a competitor does better</span></div>
    <div class="panel scroll" style="margin-bottom:24px">${behind.length ? `<table class="cmp"><thead>${head}</thead><tbody>${behind.map(x => `<tr><td><b>${esc(x.c.title)}</b><div class="small muted">${esc(x.c.fix || x.c.detail)}</div></td>${x.others.map(icon).map(h => `<td>${h}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="pad">No competitor beats you on any check you fail.</div>'}</div>
    <div class="sec-h"><h2>Where you’re ahead</h2><span class="muted small">${ahead.length} checks you pass that a competitor doesn’t</span></div>
    <div class="panel pad">${ahead.length ? ahead.map(c => esc(c.title)).join(' · ') : 'Nothing yet.'}</div>
    <div class="row" style="margin-top:16px">${good.map(r => `<a class="btn" data-variant="outline" href="#audit" data-audit="${esc(r.finalUrl)}">Full audit: ${esc(name(r))}</a>`).join('')}</div>`;
});

// ================= ADMIN GATE =================
function gate(out, then) {
  if (SG.config.admin) return true;
  out.innerHTML = SG.config.tokenRequired
    ? `<div class="panel pad" style="max-width:520px"><h2 style="font-size:24px;margin-bottom:8px">Admin sign-in</h2><p class="muted">Enter the admin token you set in ADMIN_TOKEN.</p><form id="gateForm" class="row"><input type="password" id="gateTok" aria-label="Admin token" autocomplete="current-password" style="flex:1;height:44px;border-radius:9px;border:1px solid var(--line);background:var(--panel);padding:0 12px"><button class="btn big">Sign in</button></form><p id="gateErr" style="color:var(--red);margin:10px 0 0"></p></div>`
    : `<div class="panel pad" style="max-width:640px"><h2 style="font-size:24px;margin-bottom:8px">Available on the computer running the scanner</h2><p class="muted" style="margin:0">Leads, monitoring and settings are private. Open the scanner at http://localhost on the machine it runs on, or set an ADMIN_TOKEN environment variable and restart to sign in from anywhere.</p></div>`;
  const f = $('#gateForm');
  if (f) f.onsubmit = async e => { e.preventDefault(); SG.setToken($('#gateTok').value); await SG.loadConfig(); if (SG.config.admin) then(); else $('#gateErr').textContent = 'That token was not accepted.'; };
  return false;
}

SG.gate = gate; SG.errBox = errBox; SG.busy = busy;

// ================= MONITORING =================
SG.views.monitor = async function show() {
  const out = $('#monOut'); if (!gate(out, show)) return;
  out.innerHTML = busy('Loading…');
  try {
    const [{ monitors, alerts }, { sites }] = await Promise.all([api('/api/monitors'), api('/api/history')]);
    out.innerHTML = `
      <div class="sec-h"><span class="muted small">Re-scans on your schedule and an uptime check every five minutes, while the scanner is running${SG.config.emailAlerts ? ' · alerts are emailed' : ''}${SG.config.alertWebhook ? ' · alerts also go to your webhook' : ''}</span></div>
      <form class="panel pad formgrid" id="monForm" style="margin-bottom:24px"><label class="field">Page to monitor<input id="monUrl" required placeholder="yourbusiness.co.uk"></label><label class="field">Target keyword (optional)<input id="monKw" maxlength="80"></label><label class="field">How often<select id="monFreq"><option value="daily">Daily</option><option value="weekly" selected>Weekly</option><option value="monthly">Monthly</option></select></label><button class="btn big">Add monitor</button><p id="monErr" style="color:var(--red);margin:0;grid-column:1/-1" hidden></p></form>
      <div class="panel scroll" style="margin-bottom:28px">${monitors.length ? `<table class="stack"><thead><tr><th>Page</th><th>Every</th><th class="n">Score</th><th>Last run</th><th class="n">Uptime</th><th>Next run</th><th></th></tr></thead><tbody>${monitors.map(m => `<tr><td class="u"><a href="#audit" data-audit="${esc(m.url)}">${esc(short(m.url))}</a>${m.keyword ? `<div class="small muted">Keyword: ${esc(m.keyword)}</div>` : ''}${m.lastError ? `<div class="small" style="color:var(--red)">${esc(m.lastError)}</div>` : ''}</td><td>${esc(m.frequency)}</td><td class="n">${m.lastScore ?? '–'}${m.lastGrade ? ' · ' + esc(m.lastGrade) : ''}</td><td>${esc(ago(m.lastRun))}</td><td class="n">${m.downSince ? '<span class="pill high">Down</span>' : m.pings ? (100 * (1 - (m.pingFails || 0) / m.pings)).toFixed(m.pingFails ? 1 : 0) + '%' : '–'}</td><td>${m.nextRun ? esc(fmtDateTime(m.nextRun)) : '–'}</td><td class="n"><button class="btn" data-variant="outline" data-size="sm" data-run="${esc(m.id)}">Run now</button> <button class="btn" data-variant="outline" data-size="sm" data-del="${esc(m.id)}">Remove</button></td></tr>`).join('')}</tbody></table>` : '<div class="pad muted">No monitors yet. Add a page above, or press “Monitor this page” on any audit.</div>'}</div>
      <div class="grid2">
        <div><div class="sec-h"><h3 style="font-size:22px">Alerts</h3></div><div class="panel">${alerts.length ? alerts.slice(0, 30).map(a => `<div class="fix"><span class="pill ${esc(a.type)}">${a.type === 'critical' ? 'Critical' : a.type === 'drop' ? 'Dropped' : a.type === 'change' ? 'Changed' : 'Improved'}</span><div><b>${esc(short(a.url))}</b> <span class="tag">· ${esc(ago(a.at))}</span><p>${esc(a.message)}</p></div></div>`).join('') : '<div class="pad muted">No alerts. You’ll see one here when a monitored page drops 5 points or more, or something critical breaks (for example the page becomes noindex or the certificate is about to expire).</div>'}</div></div>
        <div><div class="sec-h"><h3 style="font-size:22px">Score history</h3><span class="muted small">Every page you have scanned</span></div><div class="panel tablewrap" style="max-height:420px">${sites.length ? `<table><thead><tr><th>Page</th><th>Trend</th><th class="n">Score</th><th class="n">Scans</th></tr></thead><tbody>${sites.slice(0, 200).map(s => `<tr><td class="u"><a href="#monitor" data-hist="${esc(s.url)}">${esc(short(s.url))}</a><div class="small muted">${esc(ago(s.at))}</div></td><td>${sparkline(s.trend)}</td><td class="n">${s.score} · ${esc(s.grade)}</td><td class="n">${s.scans}</td></tr>`).join('')}</tbody></table>` : '<div class="pad muted">Scan a page and its score is recorded here.</div>'}</div></div>
      </div>
      <div id="histDetail" style="margin-top:24px"></div>`;
    $('#monForm').onsubmit = async e => { e.preventDefault(); const er = $('#monErr'); er.hidden = true; try { await api('/api/monitors', { body: { url: $('#monUrl').value, keyword: $('#monKw').value, frequency: $('#monFreq').value } }); setTimeout(show, 600); } catch (err) { er.hidden = false; er.textContent = err.message; } };
    $$('[data-del]', out).forEach(b => { b.onclick = async () => { await api('/api/monitors?id=' + b.dataset.del, { method: 'DELETE' }).catch(() => {}); show(); }; });
    $$('[data-run]', out).forEach(b => { b.onclick = async () => { b.disabled = true; b.textContent = 'Scanning…'; await api('/api/monitors/run', { body: { id: b.dataset.run } }).catch(() => {}); show(); }; });
    $$('[data-hist]', out).forEach(a => { a.onclick = async e => {
      e.preventDefault(); const box = $('#histDetail');
      const { entries } = await api('/api/history?url=' + encodeURIComponent(a.dataset.hist));
      box.innerHTML = `<div class="panel pad"><div class="sec-h" style="margin-bottom:6px"><h3>${esc(short(a.dataset.hist))}</h3><a class="btn" data-variant="outline" data-size="sm" href="#audit" data-audit="${esc(a.dataset.hist)}">Audit now</a></div><div class="fig"><svg role="img" aria-label="Score over time"></svg></div>
        <div class="tablewrap" style="max-height:260px;margin-top:10px"><table><thead><tr><th>Date</th><th class="n">Score</th><th>Grade</th><th>Source</th><th>Failed checks</th></tr></thead><tbody>${entries.slice().reverse().map(x => `<tr><td class="nowrap">${esc(fmtDateTime(x.at))}</td><td class="n">${x.score}</td><td>${esc(x.grade)}</td><td>${esc(x.source)}</td><td class="u small">${esc((x.failNames || x.fails).join(', ') || 'None')}</td></tr>`).join('')}</tbody></table></div></div>`;
      lineChart($('.fig', box), entries.map(x => ({ t: Date.parse(x.at), v: x.score })));
      box.scrollIntoView({ behavior: 'smooth' });
    }; });
  } catch (err) { out.innerHTML = errBox(err.message); }
};

// ================= LEADS =================
SG.views.leads = async function show() {
  const out = $('#leadsOut'); if (!gate(out, show)) return;
  out.innerHTML = busy('Loading…');
  try {
    const { leads } = await api('/api/leads');
    const snippet = `<script src="${location.origin}/embed.js" async><\/script>`;
    out.innerHTML = `
      <div class="sec-h"><span class="muted small">${leads.length} captured</span></div>
      <div class="grid2" style="margin-bottom:24px">
        <div class="panel pad"><h3 style="margin-bottom:8px">Put the audit form on your website</h3><p class="muted">Paste this where the form should appear. Visitors scan their site, see their score, then enter their email to open the full report. Each one lands in the list below.</p><div class="codebox" id="snip">${esc(snippet)}</div><div class="row" style="margin-top:10px"><button class="btn" data-variant="outline" data-size="sm" id="snipCopy">Copy code</button><a class="btn" data-variant="outline" data-size="sm" href="/widget" target="_blank" rel="noopener">Preview the form</a></div>
          ${/^https?:\/\/(localhost|127\.|\[::1\])/.test(location.origin) ? '<p class="small muted" style="margin:12px 0 0">This address only works on your own computer. Host the scanner online first so visitors’ browsers can reach it.</p>' : ''}</div>
        <div class="panel pad"><h3 style="margin-bottom:8px">Before you collect emails</h3><p class="muted" style="margin:0">You are responsible for the personal data this form collects. Link to your privacy policy near the form, only contact people in the way the consent wording describes (edit it in Settings), and delete leads when asked. Set LEAD_WEBHOOK to push each new lead to Slack, Discord, Zapier or your CRM.</p></div>
      </div>
      <div class="row" style="margin-bottom:10px"><button class="btn" data-variant="outline" id="leadCsv"${leads.length ? '' : ' disabled'}>Export CSV</button></div>
      <div class="panel scroll">${leads.length ? `<table class="stack"><thead><tr><th>Date</th><th>Email</th><th>Name</th><th>Website</th><th class="n">Score</th><th></th></tr></thead><tbody>${leads.map(l => `<tr><td class="nowrap">${esc(fmtDateTime(l.at))}</td><td class="u">${esc(l.email)}</td><td>${esc(l.name)}</td><td class="u"><a href="#audit" data-audit="${esc(l.url)}">${esc(short(l.url))}</a></td><td class="n">${l.score ?? '–'}${l.grade ? ' · ' + esc(l.grade) : ''}</td><td class="n"><button class="btn" data-variant="outline" data-size="sm" data-dlead="${esc(l.id)}">Delete</button></td></tr>`).join('')}</tbody></table>` : '<div class="pad muted">No leads yet.</div>'}</div>`;
    $('#snipCopy').onclick = async e => { try { await navigator.clipboard.writeText(snippet); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select and copy the code'; } };
    $('#leadCsv').onclick = async () => download('seo-leads.csv', await api('/api/leads.csv', { blob: true }));
    $$('[data-dlead]', out).forEach(b => { b.onclick = async () => { if (b.dataset.sure) { await api('/api/leads?id=' + b.dataset.dlead, { method: 'DELETE' }).catch(() => {}); show(); } else { b.dataset.sure = '1'; b.textContent = 'Confirm delete'; } }; });
  } catch (err) { out.innerHTML = errBox(err.message); }
};

// ================= SETTINGS =================
SG.views.settings = function show() {
  const out = $('#setOut'); if (!gate(out, show)) return;
  const s = SG.config.settings; const c = SG.config; let logo = s.logo;
  const st = (ok, title, body) => `<div><span class="ico ${ok ? 'pass' : 'info'}" role="img" aria-label="${ok ? 'On' : 'Off'}">${ok ? '✓' : '–'}</span><div><b>${title}</b> <span class="tag">· ${ok ? 'On' : 'Not set up'}</span><div class="muted small" style="margin-top:2px">${body}</div></div></div>`;
  out.innerHTML = `
    <div class="sec-h"></div>
    <div class="grid2">
      <form class="panel pad" id="setForm" style="display:grid;gap:14px">
        <h3>Your branding</h3><p class="muted small" style="margin:-8px 0 0">Shown in the header, on PDF reports and on the lead form.</p>
        <label class="field">Business name<input id="sName" maxlength="60" value="${esc(s.brandName)}"></label>
        <div class="row" style="align-items:end;gap:14px"><label class="field">Accent colour<input id="sAccent" type="color" value="${esc(s.accent)}"></label><label class="field" style="flex:1">Logo (PNG, JPEG or WebP)<input id="sLogo" type="file" accept="image/png,image/jpeg,image/webp" style="padding:9px 12px"></label></div>
        <div class="row" id="sLogoRow"${logo ? '' : ' hidden'}><img id="sLogoPrev" alt="Current logo" style="max-height:44px;max-width:180px;background:#0b0d0f;padding:6px;border-radius:6px"${logo ? ` src="${esc(logo)}"` : ''}><button type="button" class="btn" data-variant="outline" data-size="sm" id="sLogoClear">Remove logo</button></div>
        <label class="field">Contact line on reports<input id="sContact" maxlength="120" value="${esc(s.contact)}" placeholder="hello@youragency.co.uk · 01234 567890"></label>
        <label class="field">Report footer<input id="sFooter" maxlength="300" value="${esc(s.footer)}" placeholder="Prepared by Your Agency."></label>
        <h3 style="margin-top:6px">Lead form</h3>
        <label class="field">Headline<input id="sHead" maxlength="120" value="${esc(s.widgetHeadline)}"></label>
        <label class="field">Consent wording<textarea id="sConsent" maxlength="300">${esc(s.consentText)}</textarea></label>
        <div class="row"><button class="btn big">Save settings</button><span id="setMsg" class="small"></span></div>
      </form>
      <div class="panel pad"><h3 style="margin-bottom:4px">Optional features</h3><div class="statuslist">
        ${st(c.render, 'Chrome rendering', 'Screenshots, JavaScript-rendered content, lab LCP and layout shift, phone-fit checks and one-click PDF files. In the scanner folder run <code>npm run setup-render</code>, then restart.')}
        ${st(c.psiKey, 'PageSpeed Insights key', 'Core Web Vitals work without a key, but Google’s shared quota is small. Create a free key and start with <code>PSI_API_KEY=yourkey npm start</code>.')}
        ${st(c.gsc, 'Google Search Console', c.gsc ? `Connected as <code>${esc(c.gscAccount || '')}</code>. Add that address as a user on each Search Console property you want data for.` : 'Real clicks, impressions and positions. Create a Google Cloud service account, enable the Search Console API, save its JSON key as <code>data/gsc-key.json</code>, then add the service-account email as a user in Search Console. Steps are in the README.')}
        ${st(c.alertWebhook, 'Alert webhook', 'Send monitoring alerts to Slack or Discord: start with <code>ALERT_WEBHOOK=https://…</code>.')}
        ${st(c.tokenRequired, 'Admin token', 'Needed before hosting online, so only you can see leads and settings: start with <code>ADMIN_TOKEN=a-long-random-string</code>.')}
      </div></div>
    </div>`;
  $('#sLogo').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = () => { const h = Math.min(120, img.height), w = Math.round(img.width * (h / img.height)); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h); logo = cv.toDataURL('image/png'); $('#sLogoPrev').src = logo; $('#sLogoRow').hidden = false; URL.revokeObjectURL(url); };
    img.onerror = () => { $('#setMsg').textContent = 'That image could not be read.'; URL.revokeObjectURL(url); };
    img.src = url;
  };
  $('#sLogoClear').onclick = () => { logo = ''; $('#sLogoRow').hidden = true; $('#sLogo').value = ''; };
  $('#setForm').onsubmit = async e => {
    e.preventDefault(); const msg = $('#setMsg');
    try { const { settings } = await api('/api/settings', { body: { brandName: $('#sName').value, accent: $('#sAccent').value, logo, contact: $('#sContact').value, footer: $('#sFooter').value, widgetHeadline: $('#sHead').value, consentText: $('#sConsent').value } }); SG.config.settings = settings; SG.applyBrand(); msg.style.color = 'var(--green)'; msg.textContent = 'Saved.'; }
    catch (err) { msg.style.color = 'var(--red)'; msg.textContent = err.message; }
  };
};
})();
