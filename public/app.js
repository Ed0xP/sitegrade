'use strict';
// Core helpers, routing, branding and the single-page audit view.
(() => {
const SG = window.SG = { config: null, views: {} };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kb = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const ICON = { pass: '✓', warn: '!', fail: '✕', info: 'i' };
const WORD = { pass: 'Passed', warn: 'Warning', fail: 'Failed', info: 'Info' };
const colorFor = s => (s >= 80 ? 'var(--green)' : s >= 55 ? 'var(--amber)' : 'var(--red)');
const fmtDate = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDateTime = iso => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const params = new URLSearchParams(location.search);
const PDF = params.get('pdf') === '1';
let token = ''; try { token = sessionStorage.getItem('sg-token') || ''; } catch { /* storage unavailable */ }

async function api(path, opt = {}) {
  const headers = {}; if (token) headers['x-admin-token'] = token; if (opt.body) headers['content-type'] = 'application/json';
  let res;
  try { res = await fetch(path, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers, body: opt.body ? JSON.stringify(opt.body) : undefined }); }
  catch { throw new Error('Could not reach the scanner server. Is it still running?'); }
  if (opt.blob && res.ok) return res.blob();
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable response.' }));
  if (!res.ok || data.error) { const e = new Error(data.error || `Error ${res.status}`); e.status = res.status; throw e; }
  return data;
}
function download(name, content, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const toCsv = rows => rows.map(r => r.map(v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

// ---------- charts ----------
function lineChart(fig, pts) {
  const svg = $('svg', fig);
  let tip = $('.tip', fig); if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; fig.appendChild(tip); }
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !pts.length) return;
    const L = 34, R = 46, T = 12, B = 26;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const x = t => (t1 === t0 ? L + (W - L - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
    const y = v => T + ((100 - v) / 100) * (H - T - B);
    const last = pts[pts.length - 1];
    svg.innerHTML = [0, 25, 50, 75, 100].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${v}</text>`).join('')
      + `<line id="cross" y1="${T}" y2="${H - B}" stroke="var(--mute)" visibility="hidden"/>`
      + `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('')}" fill="none" stroke="var(--series)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
      + (pts.length <= 30 ? pts.map(p => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4" fill="var(--series)" stroke="var(--panel)" stroke-width="2"/>`).join('') : `<circle cx="${x(last.t)}" cy="${y(last.v)}" r="4" fill="var(--series)" stroke="var(--panel)" stroke-width="2"/>`)
      + `<text x="${x(last.t) + 10}" y="${y(last.v) + 5}" font-size="14" font-weight="600" fill="var(--ink)">${last.v}</text>`
      + `<text x="${L}" y="${H - 6}" font-size="12" fill="var(--mute)">${esc(fmtDate(t0))}</text>` + (t1 !== t0 ? `<text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="12" fill="var(--mute)">${esc(fmtDate(t1))}</text>` : '');
    const cross = $('#cross', svg);
    svg.onpointermove = e => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      const p = pts.reduce((a, b) => (Math.abs(x(b.t) - px) < Math.abs(x(a.t) - px) ? b : a));
      cross.setAttribute('x1', x(p.t)); cross.setAttribute('x2', x(p.t)); cross.setAttribute('visibility', 'visible');
      tip.hidden = false; tip.textContent = `${fmtDateTime(p.t)} · score ${p.v}`;
      tip.style.left = Math.min(W - 70, Math.max(70, x(p.t))) + 'px'; tip.style.top = y(p.v) + 'px';
    };
    svg.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  };
  fig._ro?.disconnect(); fig._ro = new ResizeObserver(draw); fig._ro.observe(svg); draw();
}
function sparkline(values) {
  if (!values || values.length < 2) return '<span class="muted small">One scan</span>';
  const W = 110, H = 28, x = i => 4 + (i / (values.length - 1)) * (W - 10), y = v => 3 + ((100 - v) / 100) * (H - 6);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scores: ${values.join(', ')}"><polyline points="${values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-linejoin="round"/><circle cx="${x(values.length - 1)}" cy="${y(values[values.length - 1])}" r="3" fill="var(--series)"/></svg>`;
}
function bars(obj, order) {
  const keys = order ? order.filter(k => obj[k]) : Object.keys(obj); const max = Math.max(1, ...keys.map(k => obj[k]));
  return `<div class="bars">${keys.map(k => `<div class="barrow" title="${esc(k)}: ${obj[k]}"><span>${esc(k)}</span><div class="b"><i style="width:${Math.max(1, (obj[k] / max) * 82)}%"></i><span>${obj[k]}</span></div></div>`).join('')}</div>`;
}
function checkRow(c, open) {
  return `<details class="check"${open ?? c.status === 'fail' ? ' open' : ''}><summary><span class="ico ${c.status}" role="img" aria-label="${WORD[c.status]}" title="${WORD[c.status]}">${ICON[c.status]}</span><b>${esc(c.title)}</b><span class="v">${esc(c.value)}</span></summary>
    <div class="body"><p>${esc(c.detail)}</p>${c.fix ? `<p class="how"><b>How to fix:</b> ${esc(c.fix)}</p>` : ''}${c.items ? `<ol class="items">${c.items.map(i => `<li>${esc(i)}</li>`).join('')}</ol>` : ''}</div></details>`;
}
Object.assign(SG, { $, $$, esc, kb, api, download, toCsv, store, lineChart, sparkline, bars, checkRow, colorFor, fmtDate, fmtDateTime, ICON, WORD });

// ---------- branding, routing ----------
function applyBrand() {
  const s = SG.config.settings;
  document.documentElement.style.setProperty('--brand', s.accent);
  $('#brandName').textContent = s.brandName; $('#covBrand').textContent = s.brandName; $('#covContact').textContent = s.contact || '';
  for (const id of ['#brandLogo', '#covLogo']) { const img = $(id); img.hidden = !s.logo; if (s.logo) img.src = s.logo; }
  $('#brandMark').style.display = s.logo ? 'none' : '';
  $('#brandFooter').textContent = s.footer ? s.footer + ' ' : '';
  document.title = `${s.brandName} — SEO audit`;
}
SG.applyBrand = applyBrand;
SG.setToken = t => { token = t; try { sessionStorage.setItem('sg-token', t); } catch { /* ignore */ } };
SG.loadConfig = async () => {
  try { SG.config = await api('/api/config'); }
  catch { SG.config = { admin: false, maxCrawl: 50, settings: { brandName: 'SiteGrade', accent: '#4a7dff', logo: '' } }; }
  applyBrand();
  $('#optRenderWrap').hidden = !SG.config.render;
  $('#crawlRenderWrap').hidden = !(SG.config.render && SG.config.admin);
  $$('[data-lh]').forEach(b => { b.hidden = !(SG.config.lighthouse && SG.config.admin); });
};
const VIEWS = ['audit', 'crawl', 'bulk', 'compare', 'keywords', 'rank', 'backlinks', 'content', 'aivis', 'insights', 'index', 'fixes', 'logs', 'monitor', 'clients', 'leads', 'settings'];
function route() {
  const name = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'audit';
  for (const v of VIEWS) $('#v-' + v).hidden = v !== name;
  for (const a of $$('#tabs a')) a.getAttribute('href') === '#' + name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  const cur = $('#tabs a[aria-current]'); if (cur) $('#topTitle').textContent = cur.textContent;
  SG.views[name]?.();
  window.scrollTo({ top: 0 });
}
// Give every form control the design system's classes, wherever a view creates it.
const dress = () => {
  for (const el of document.querySelectorAll('input:not(.input):not([type=file]):not([type=hidden]):not([type=color]), select:not(.select), textarea:not(.textarea)')) {
    if (el.tagName === 'SELECT') el.classList.add('select'); else if (el.tagName === 'TEXTAREA') el.classList.add('textarea'); else { if (!el.getAttribute('type')) el.type = 'text'; el.classList.add('input'); }
    for (const p of ['height', 'border', 'border-radius', 'background', 'padding', 'font-size', 'color']) el.style.removeProperty(p);
  }
};
let dressQueued = false;
new MutationObserver(() => { if (!dressQueued) { dressQueued = true; requestAnimationFrame(() => { dressQueued = false; dress(); }); } }).observe(document.body, { childList: true, subtree: true });
dress();
$('#themeBtn').addEventListener('click', () => { const dark = document.documentElement.classList.toggle('dark'); try { localStorage.setItem('sg-theme', dark ? 'dark' : 'light'); } catch { /* ignore */ } });
document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { const box = document.querySelector('main > section:not([hidden]) .sub input'); if (box) { e.preventDefault(); box.focus(); } } });

// ---------- page audit ----------
let report = null, timer = null, showAllFixes = false;
const view = id => { for (const v of ['empty', 'loading', 'error', 'report']) $('#' + v).hidden = v !== id; };
function renderRecent() {
  $('#recent').innerHTML = store.get('sg-recent', []).map(u => `<button type="button" data-ex="${esc(u)}">${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</button>`).join('');
}

async function runAudit(url, fresh = false) {
  url = url.trim(); if (!url) return;
  const o = { keyword: $('#kw').value.trim(), local: $('#optLocal').checked, render: $('#optRender').checked && SG.config.render };
  $('#url').value = url; $('#go').disabled = true;
  $('#ldUrl').textContent = url.replace(/^https?:\/\//, '');
  view('loading');
  const t0 = Date.now(); clearInterval(timer);
  timer = setInterval(() => { $('#ldTime').textContent = Math.round((Date.now() - t0) / 1000); }, 500);
  const q = new URLSearchParams({ url }); if (o.keyword) q.set('keyword', o.keyword); if (o.local) q.set('local', '1'); if (o.render) q.set('render', '1');
  try {
    report = await api('/api/scan?' + q + (fresh ? '&fresh=1' : '')); SG.lastReport = report;
    showAllFixes = false;
    renderAudit(report);
    store.set('sg-recent', [report.finalUrl, ...store.get('sg-recent', []).filter(x => x !== report.finalUrl)].slice(0, 6)); renderRecent();
    if (!PDF) history.replaceState(null, '', '?' + q + '#audit');
    window.__reportReady = true;
  } catch (e) {
    $('#errMsg').textContent = e.message; view('error'); window.__reportReady = 'error';
  } finally { clearInterval(timer); $('#go').disabled = false; }
}
SG.runAudit = (url, keyword) => { if (keyword != null) $('#kw').value = keyword; location.hash = '#audit'; return runAudit(url); };

function renderAudit(r) {
  view('report');
  const u = new URL(r.finalUrl); const host = u.hostname.replace(/^www\./, ''); const p = r.page; const x = r.extras || {};
  $('#siteHost').textContent = host; $('#siteUrl').textContent = r.finalUrl;
  $('#siteOpts').textContent = [r.options.keyword ? `Keyword: “${r.options.keyword}”` : '', r.options.local !== 'off' ? `Local business checks ${r.options.local === 'auto' ? 'added automatically' : 'on'}` : '', r.options.rendered ? 'Rendered with Chrome' : r.render?.error ? `Chrome rendering failed: ${r.render.error}` : ''].filter(Boolean).join(' · ');
  $('#covSite').textContent = r.finalUrl; $('#covDate').textContent = fmtDate(r.scannedAt);
  $('#score').textContent = r.score; $('#grade').textContent = 'Grade ' + r.grade;
  const arc = $('#arc'); arc.style.stroke = colorFor(r.score);
  if (PDF) { arc.style.transition = 'none'; arc.style.strokeDashoffset = 527.8 * (1 - r.score / 100); }
  else requestAnimationFrame(() => { arc.style.strokeDashoffset = 527.8 * (1 - r.score / 100); });
  $('#facts').innerHTML = [[r.http.status, 'HTTP status'], [r.http.ttfb + ' ms', 'Response'], [kb(r.http.bytes), 'HTML size'], [p.wordCount.toLocaleString(), 'Words']].map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  const cats = r.categories.filter(c => c.score != null);
  $('#strips').innerHTML = cats.map(c => `<button class="panel strip" data-jump="${esc(c.id)}"><span><b>${esc(c.label)}</b><small>${c.fail} failed · ${c.warn} ${c.warn === 1 ? 'warning' : 'warnings'} · ${c.pass} passed</small></span>
    <span class="track"><i style="background:${colorFor(c.score)};${PDF ? `width:${c.score}%;transition:none` : ''}" data-w="${c.score}"></i></span><span class="sc">${c.score}</span><span class="gr">${esc(c.grade)}</span></button>`).join('');
  if (!PDF) requestAnimationFrame(() => $$('#strips .track i').forEach(i => { i.style.width = i.dataset.w + '%'; }));
  renderFixes(r);

  const shots = r.render?.screenshots;
  $('#shotsBand').hidden = !shots;
  if (shots) $('#shots').innerHTML = `<div><img src="${esc(shots.desktop)}" alt="Desktop screenshot of the page"><div class="small muted">Desktop, 1366px</div></div><div class="m"><img src="${esc(shots.mobile)}" alt="Phone screenshot of the page"><div class="small muted">Phone, 390px</div></div>`;

  const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
  $('#serp').innerHTML = `<div class="crumb">${esc(u.hostname)}${u.pathname.split('/').filter(Boolean).map(s => { try { s = decodeURIComponent(s); } catch { /* keep raw */ } return ' › ' + esc(s); }).join('')}</div><div class="t">${esc(cut(p.title, 60) || host)}</div><div class="d">${p.description ? esc(cut(p.description, 158)) : '<em>No meta description — Google will choose text from the page.</em>'}</div>`;
  $('#ogCard').innerHTML = `<div class="img">${p.og.image && /^https?:/i.test(p.og.image) ? `<img src="${esc(p.og.image)}" alt="" referrerpolicy="no-referrer">` : 'No og:image set'}</div><div class="txt"><span class="small muted">${esc(u.hostname.toUpperCase())}</span><b>${esc(cut(p.og.title || p.title, 80) || '(no title)')}</b><span class="small muted">${esc(cut(p.og.description || p.description, 120) || '')}</span></div>`;
  const ogImg = $('#ogCard img'); if (ogImg) ogImg.onerror = () => { ogImg.replaceWith('Image could not be loaded'); };

  $('#cats').innerHTML = cats.map(c => {
    const rank = { fail: 0, warn: 1, pass: 2, info: 3 };
    const checks = r.checks.filter(k => k.cat === c.id).sort((a, b) => rank[a.status] - rank[b.status]);
    return `<div class="cat" id="cat-${esc(c.id)}"><div class="sec-h"><h2>${esc(c.label)}</h2><span class="muted">${c.score}/100 · grade ${esc(c.grade)}</span></div><div class="panel">${checks.map(k => checkRow(k, PDF ? k.status === 'fail' || k.status === 'warn' : undefined)).join('')}${extras(c.id, r)}</div></div>`;
  }).join('');
  $('#psi').innerHTML = ''; $('#gsc').innerHTML = '';
  $('#when').textContent = new Date(r.scannedAt).toLocaleString() + (r.cached ? ' (cached — use Rescan for fresh data)' : '') + ` in ${(r.durationMs / 1000).toFixed(1)}s`;
  $('#toCrawl').onclick = () => { $('#crawlUrl').value = u.origin; };
  $('#watch').hidden = !SG.config.admin; $('#watch').disabled = false; $('#watch').textContent = 'Monitor this page';
  $('#gscBand').hidden = !(SG.config.admin && SG.config.gsc);
  $('#histBand').hidden = true;
  if (SG.config.admin && !PDF) api('/api/history?url=' + encodeURIComponent(r.finalUrl)).then(h => {
    if (report !== r || h.entries.length < 2) return;
    $('#histBand').hidden = false; $('#histNote').textContent = `${h.entries.length} scans since ${fmtDate(h.entries[0].at)}`;
    lineChart($('#histFig'), h.entries.map(e => ({ t: Date.parse(e.at), v: e.score })));
  }).catch(() => {});
  if (!PDF) window.scrollTo({ top: 0 });
}

function renderFixes(r) {
  const label = Object.fromEntries(r.categories.map(c => [c.id, c.label]));
  const list = showAllFixes || PDF ? r.recommendations : r.recommendations.slice(0, 8);
  $('#fixCount').textContent = `${r.recommendations.length} issues · ${r.recommendations.filter(f => f.priority === 'high').length} high priority`;
  $('#fixes').innerHTML = list.length ? list.map(f => `<div class="fix"><span class="pill ${f.priority}">${f.priority[0].toUpperCase() + f.priority.slice(1)}</span><div><b>${esc(f.title)}</b> <span class="tag">· ${esc(label[f.cat])}</span><p>${esc(f.fix)}</p></div></div>`).join('')
    : '<div class="fix"><span class="pill low">None</span><div><b>Nothing to fix.</b><p>Every scored check passed.</p></div></div>';
  $('#moreFixes').hidden = PDF || r.recommendations.length <= 8;
  $('#moreFixes').textContent = showAllFixes ? 'Show top 8' : `Show all ${r.recommendations.length}`;
}

function extras(cat, r) {
  const x = r.extras || {}; const yes = b => (b ? '<span class="yes" title="Yes">✓</span>' : '<span class="no" title="No">–</span>');
  if (cat === 'onpage') {
    const kw = [...r.page.keywords.single, ...r.page.keywords.phrases].sort((a, b) => b.count - a.count).slice(0, 15);
    return `<div class="subsec"><h3>Top keywords on the page</h3>${kw.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Keyword</th><th class="n">Uses</th><th class="n">Density</th><th>Title</th><th>Description</th><th>Headings</th></tr></thead><tbody>${kw.map(k => `<tr><td>${esc(k.term)}</td><td class="n">${k.count}</td><td class="n">${k.density}%</td><td>${yes(k.inTitle)}</td><td>${yes(k.inDescription)}</td><td>${yes(k.inHeadings)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Not enough text to analyse.</p>'}</div>
      <div class="subsec"><h3>Heading outline</h3>${r.page.headings.length ? `<div class="outline">${r.page.headings.map(h => `<div style="padding-left:${(h.level - 1) * 18}px"><em>H${h.level}</em>${esc(h.text || '(empty)')}</div>`).join('')}</div>` : '<p class="muted">No headings found.</p>'}</div>`;
  }
  if (cat === 'technical') {
    return `<div class="subsec"><h3>Response headers</h3><div class="scroll"><table><tbody>${Object.entries(r.http.headers).map(([k, v]) => `<tr><th>${esc(k)}</th><td><code>${esc(v)}</code></td></tr>`).join('')}</tbody></table></div></div>`;
  }
  if (cat === 'performance') {
    const img = (x.images || []).slice(0, 10); const tp = (x.thirdParty || []).slice(0, 15);
    return (img.length ? `<div class="subsec"><h3>Largest images</h3><div class="scroll"><table><thead><tr><th>Image</th><th>Format</th><th class="n">Size</th></tr></thead><tbody>${img.map(i => `<tr><td class="u">${esc(i.url)}</td><td>${esc((i.type || '').replace('image/', '').toUpperCase() || '–')}</td><td class="n">${kb(i.bytes)}</td></tr>`).join('')}</tbody></table></div></div>` : '')
      + (tp.length ? `<div class="subsec"><h3>Third-party services</h3><div class="scroll"><table><thead><tr><th>Service</th><th>Type</th><th>Domain</th><th class="n">Files</th></tr></thead><tbody>${tp.map(t => `<tr><td>${esc(t.vendor || 'Unknown')}</td><td>${esc(t.category)}</td><td class="u">${esc(t.host)}</td><td class="n">${t.count}</td></tr>`).join('')}</tbody></table></div></div>` : '');
  }
  if (cat === 'ai' && x.aiBots) {
    return `<div class="subsec"><h3>AI crawler access (from robots.txt)</h3><div class="scroll"><table class="stack"><thead><tr><th>Crawler</th><th>Company</th><th>Used for</th><th>Access</th></tr></thead><tbody>${x.aiBots.map(b => `<tr><td>${esc(b.agent)}</td><td>${esc(b.owner)}</td><td>${esc(b.note)}</td><td>${b.allowed ? '<span class="yes">✓ Allowed</span>' : '<b style="color:var(--red)">✕ Blocked</b>'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  return '';
}

async function runPsi(strategy, local) {
  if (!report) return;
  const box = $('#psi');
  box.innerHTML = `<div class="state" style="padding:28px 0"><div class="spin"></div><p class="muted">Running Lighthouse on ${strategy}… this can take up to a minute.</p></div>`;
  $$('[data-psi]').forEach(b => { b.disabled = true; });
  try {
    const d = await api(`/api/${local ? 'lighthouse' : 'pagespeed'}?url=${encodeURIComponent(report.finalUrl)}&strategy=${strategy}`);
    const name = { performance: 'Performance', seo: 'SEO', accessibility: 'Accessibility', 'best-practices': 'Best practices' };
    const fieldCol = c => (c === 'FAST' ? 'var(--green)' : c === 'AVERAGE' ? 'var(--amber)' : 'var(--red)');
    const fieldWord = c => (c === 'FAST' ? 'good' : c === 'AVERAGE' ? 'needs work' : 'poor');
    const labWord = s => (s >= 0.9 ? 'good' : s >= 0.5 ? 'needs work' : 'poor');
    box.innerHTML = `<div class="rings">${Object.entries(d.scores).map(([k, v]) => `<div class="ring"><b style="border-color:${colorFor(v)}">${v}</b><span class="small">${esc(name[k] || k)}</span></div>`).join('')}</div>
      <div class="grid2"><div><h3>Lab metrics (${esc(d.strategy)})</h3>${d.lab.map(m => `<div class="mrow"><span>${esc(m.title)}</span><b>${esc(m.value)} <span class="small muted">${labWord(m.score)}</span></b></div>`).join('')}
        ${d.local ? '' : '<h3 style="margin-top:18px">Real-user data (last 28 days)</h3>'}${d.local ? '<p class="muted small" style="margin-top:12px">Measured on this computer. Real-user data only comes from Google’s test.</p>' : d.field.length ? d.field.map(m => `<div class="mrow"><span>${esc(m.title)}</span><b>${esc(m.value)} <span class="small" style="color:${fieldCol(m.category)}">${fieldWord(m.category)}</span></b></div>`).join('') : '<p class="muted small">Google has no real-user data for this page — it needs more traffic.</p>'}</div>
      <div><h3>Biggest speed opportunities</h3>${d.opportunities.length ? d.opportunities.map(o => `<div class="mrow"><span>${esc(o.title)}</span><b>${esc(o.savings)}</b></div>`).join('') : '<p class="muted small">No major opportunities found.</p>'}</div></div>`;
  } catch (e) { box.innerHTML = `<p style="color:var(--red);margin:16px 0 0">${esc(e.message)}</p>`; }
  finally { $$('[data-psi]').forEach(b => { b.disabled = false; }); }
}

async function runGsc() {
  const box = $('#gsc'); box.innerHTML = '<p class="muted" style="margin:14px 0 0">Loading…</p>';
  try {
    const d = await api('/api/gsc?url=' + encodeURIComponent(report.finalUrl));
    const tbl = (rows, head) => (rows.length ? `<div class="scroll"><table><thead><tr><th>${head}</th><th class="n">Clicks</th><th class="n">Impressions</th><th class="n">CTR</th><th class="n">Position</th></tr></thead><tbody>${rows.map(q => `<tr><td class="u">${esc(q.key)}</td><td class="n">${q.clicks}</td><td class="n">${q.impressions}</td><td class="n">${q.ctr}%</td><td class="n">${q.position}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No data yet.</p>');
    box.innerHTML = `<div class="tiles" style="margin:16px 0"><div class="tile"><b>${d.totals.clicks.toLocaleString()}</b><span>Clicks</span></div><div class="tile"><b>${d.totals.impressions.toLocaleString()}</b><span>Impressions</span></div><div class="tile"><b>${d.totals.ctr}%</b><span>Click-through rate</span></div><div class="tile"><b>${d.totals.position}</b><span>Average position</span></div></div>
      <p class="small muted">${esc(d.site)} · ${esc(d.startDate)} to ${esc(d.endDate)}</p>
      <h3 style="margin:16px 0 8px">Keywords just off page one (positions 8–20)</h3><p class="small muted">Small improvements to the pages ranking for these bring the quickest traffic gains.</p>${tbl(d.opportunities, 'Search query')}
      <h3 style="margin:20px 0 8px">Searches that find this page</h3>${tbl(d.pageQueries, 'Search query')}
      <h3 style="margin:20px 0 8px">Top searches for the whole site</h3>${tbl(d.topQueries, 'Search query')}
      <h3 style="margin:20px 0 8px">Top pages</h3>${tbl(d.topPages, 'Page')}`;
  } catch (e) { box.innerHTML = `<p style="color:var(--red);margin:14px 0 0">${esc(e.message)}</p>`; }
}

const openForPrint = () => $$('#cats details').forEach(d => { d.open = !!d.querySelector('.ico.fail,.ico.warn'); });
window.addEventListener('beforeprint', openForPrint);
$('#form').addEventListener('submit', e => { e.preventDefault(); runAudit($('#url').value); });
document.addEventListener('click', e => {
  const ex = e.target.closest('[data-ex]'); if (ex) return runAudit(ex.dataset.ex);
  const j = e.target.closest('[data-jump]'); if (j) return document.getElementById('cat-' + j.dataset.jump)?.scrollIntoView({ behavior: 'smooth' });
  const ps = e.target.closest('[data-psi]'); if (ps) return runPsi(ps.dataset.psi);
  const lh = e.target.closest('[data-lh]'); if (lh) return runPsi(lh.dataset.lh, true);
  const au = e.target.closest('[data-audit]'); if (au) { e.preventDefault(); return SG.runAudit(au.dataset.audit); }
});
$('#moreFixes').addEventListener('click', () => { showAllFixes = !showAllFixes; renderFixes(report); });
$('#rescan').addEventListener('click', () => report && runAudit(report.url, true));
$('#gscGo').addEventListener('click', runGsc);
$('#dl').addEventListener('click', () => { const copy = { ...report, render: report.render ? { ...report.render, screenshots: undefined } : null }; download(`seo-report-${new URL(report.finalUrl).hostname}.json`, JSON.stringify(copy, null, 2), 'application/json'); });
$('#pdf').addEventListener('click', async e => {
  if (!SG.config.render) { openForPrint(); return window.print(); }
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Building PDF…';
  try {
    const q = new URLSearchParams({ url: report.url }); if (report.options.keyword) q.set('keyword', report.options.keyword); if (report.options.local === 'on') q.set('local', '1'); if (report.options.rendered) q.set('render', '1');
    download(`seo-report-${new URL(report.finalUrl).hostname}.pdf`, await api('/api/report.pdf?' + q, { blob: true }));
    b.textContent = 'Download PDF';
  } catch (err) { b.textContent = err.message; setTimeout(() => { b.textContent = 'Download PDF'; }, 5000); }
  finally { b.disabled = false; }
});
$('#watch').addEventListener('click', async e => {
  const b = e.currentTarget; b.disabled = true;
  try { await api('/api/monitors', { body: { url: report.finalUrl, frequency: 'weekly', keyword: report.options.keyword || '', local: report.options.local === 'on' } }); b.textContent = 'Monitoring weekly ✓'; }
  catch (err) { b.textContent = err.message; }
});

(async () => {
  await SG.loadConfig();
  renderRecent();
  window.addEventListener('hashchange', route); route();
  const q = params.get('url');
  if (q) { $('#kw').value = params.get('keyword') || ''; $('#optLocal').checked = params.get('local') === '1'; $('#optRender').checked = params.get('render') === '1'; runAudit(q); }
  else view('empty');
})();
})();
