'use strict';
// Search insights, index status + IndexNow, and fix generators.
(() => {
const { $, $$, esc, api, download, toCsv, bars, fmtDate, gate, errBox, busy } = SG;
const num = n => (n == null ? '–' : Number(n).toLocaleString());
const short = u => String(u).replace(/^https?:\/\/[^/]+/, '') || '/';
const seg = (id, items, cur) => `<div class="seg" id="${id}" role="group">${items.map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${t}</button>`).join('')}</div>`;
const outBtn = (label, attrs = '') => `<button type="button" class="btn" data-variant="outline" data-size="sm" ${attrs}>${label}</button>`;
async function copy(text, btn) { try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select the text and copy'; } setTimeout(() => { btn.textContent = 'Copy'; }, 1600); }

// ================= SEARCH INSIGHTS =================
let ins = null, insTab = 'quick';
SG.views.insights = function show() { const out = $('#insOut'); if (!gate(out, show)) return; if (!ins && !out.innerHTML) out.innerHTML = '<div class="panel pad"><p class="muted" style="margin:0;max-width:74ch">Needs Google Search Console connected (see Settings). It compares the last 28 days with the 28 before and reads up to 25,000 query and page combinations.</p></div>'; };
$('#insForm').addEventListener('submit', async e => {
  e.preventDefault(); const out = $('#insOut'); const b = $('#insGo'); b.disabled = true; out.innerHTML = busy('Reading Search Console…');
  try { ins = await api('/api/insights?site=' + encodeURIComponent($('#insSite').value.trim())); drawIns(); } catch (err) { out.innerHTML = errBox(err.message); } finally { b.disabled = false; }
});
function drawIns() {
  const d = ins; const t = d.totals; const pct = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}% on the previous 28 days` : 'No earlier data');
  const tabs = [['quick', `Quick wins (${d.quickWins.length})`], ['cannibal', `Competing pages (${d.cannibal.length})`], ['ctr', `Weak click-through (${d.lowCtr.length})`], ['decay', `Losing traffic (${d.decay.length})`], ['rising', `Rising (${d.rising.length})`]];
  const qt = (rows, extra) => (rows.length ? `<div class="panel tablewrap"><table><thead><tr><th>Search query</th><th>Page</th><th class="n">Position</th><th class="n">Impressions</th><th class="n">Clicks</th><th class="n">CTR</th>${extra ? '<th class="n">Typical CTR</th>' : ''}</tr></thead><tbody>${rows.map(r => `<tr><td class="u">${esc(r.query)}</td><td class="u"><a href="#audit" data-audit="${esc(r.page)}" data-kw="${esc(r.query)}">${esc(short(r.page))}</a></td><td class="n">${r.position}</td><td class="n">${num(r.impressions)}</td><td class="n">${num(r.clicks)}</td><td class="n">${r.ctr}%</td>${extra ? `<td class="n">${r.expected}%</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<div class="panel pad muted">Nothing found for this report.</div>');
  const pt = rows => (rows.length ? `<div class="panel tablewrap"><table><thead><tr><th>Page</th><th class="n">Clicks now</th><th class="n">Before</th><th class="n">Change</th><th class="n">Position</th></tr></thead><tbody>${rows.map(r => `<tr><td class="u"><a href="#audit" data-audit="${esc(r.page)}">${esc(short(r.page))}</a></td><td class="n">${num(r.clicks)}</td><td class="n">${num(r.prevClicks)}</td><td class="n" style="color:${r.change < 0 ? 'var(--bad)' : 'var(--ok)'}">${r.change > 0 ? '+' : ''}${num(r.change)}</td><td class="n">${r.position ?? '–'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="panel pad muted">Nothing found for this report.</div>');
  const why = { quick: 'Searches where you sit in positions 8–20. A better title, a few internal links or a fuller answer on the page often moves these onto page one. Click a page to audit it against that keyword.', cannibal: 'Searches where two or more of your pages share the impressions. Google is unsure which to rank, so both do worse. Merge them, or make one the clear target and link to it from the other.', ctr: 'You rank in the top five but far fewer people click than is typical for that position. Rewrite the title and meta description to match what the searcher wants.', decay: 'Pages that lost at least a quarter of their clicks compared with the previous 28 days. Check for outdated content, lost rankings or a seasonal dip.', rising: 'Pages gaining clicks. Worth linking to more and keeping fresh.' };
  const body = insTab === 'quick' ? qt(d.quickWins) : insTab === 'ctr' ? qt(d.lowCtr, true) : insTab === 'decay' ? pt(d.decay) : insTab === 'rising' ? pt(d.rising)
    : (d.cannibal.length ? `<div class="panel">${d.cannibal.map(c => `<div class="subsec" style="border-top:0;border-bottom:1px solid var(--border)"><div class="sec-h" style="margin-bottom:6px"><b>${esc(c.query)}</b><span class="small muted">${num(c.impressions)} impressions, average position ${c.position}</span></div><table><tbody>${c.pages.map(p => `<tr><td class="u"><a href="#audit" data-audit="${esc(p.page)}" data-kw="${esc(c.query)}">${esc(short(p.page))}</a></td><td class="n">position ${p.position}</td><td class="n">${num(p.impressions)} impressions</td><td class="n">${num(p.clicks)} clicks</td></tr>`).join('')}</tbody></table></div>`).join('')}</div>` : '<div class="panel pad muted">No searches are split between several pages.</div>');
  $('#insOut').innerHTML = `<div class="tiles" style="margin-bottom:14px"><div class="tile"><b>${num(t.clicks)}</b><span>Clicks · ${pct(t.clicks, t.prevClicks)}</span></div><div class="tile"><b>${num(t.impressions)}</b><span>Impressions · ${pct(t.impressions, t.prevImpressions)}</span></div><div class="tile"><b>${num(t.queries)}</b><span>Search queries seen</span></div></div>
    <div class="row" style="justify-content:space-between;margin-bottom:10px">${seg('insSeg', tabs, insTab)}${outBtn('Export CSV', 'id="insCsv"')}</div><p class="muted" style="max-width:80ch">${why[insTab]}</p>${body}<p class="small muted" style="margin-top:10px">${esc(d.site)}, ${esc(d.now.startDate)} to ${esc(d.now.endDate)}. “Typical CTR” is a rough industry average for that position, not a Google figure.</p>`;
  $$('#insSeg button').forEach(b => { b.onclick = () => { insTab = b.dataset.k; drawIns(); }; });
  $('#insCsv').onclick = () => { const rows = insTab === 'cannibal' ? [['Query', 'Page', 'Position', 'Impressions', 'Clicks'], ...d.cannibal.flatMap(c => c.pages.map(p => [c.query, p.page, p.position, p.impressions, p.clicks]))] : insTab === 'decay' || insTab === 'rising' ? [['Page', 'Clicks now', 'Clicks before', 'Change', 'Position'], ...d[insTab].map(r => [r.page, r.clicks, r.prevClicks, r.change, r.position])] : [['Query', 'Page', 'Position', 'Impressions', 'Clicks', 'CTR %'], ...(insTab === 'quick' ? d.quickWins : d.lowCtr).map(r => [r.query, r.page, r.position, r.impressions, r.clicks, r.ctr])]; download(`search-insights-${insTab}.csv`, toCsv(rows), 'text/csv'); };
}
document.addEventListener('click', e => { const a = e.target.closest('[data-kw][data-audit]'); if (a) $('#kw').value = a.dataset.kw; }, true);

// ================= INDEX STATUS + INDEXNOW =================
let ix = null, ixOnly = 'all', ixTimer = null;
SG.views.index = function show() { const out = $('#ixOut'); if (!gate(out, show)) return; if (!ix && !out.innerHTML) out.innerHTML = '<div class="panel pad"><p class="muted" style="margin:0;max-width:74ch">Uses Google’s URL Inspection service through your Search Console connection, so it only works for sites you have verified. Google allows about 2,000 checks a day per site. After a check you can send the missing pages to Bing and other IndexNow search engines.</p></div>'; };
$('#ixForm').addEventListener('submit', async e => {
  e.preventDefault(); const out = $('#ixOut'); const b = $('#ixGo'); b.disabled = true; clearInterval(ixTimer);
  try {
    const j = await api('/api/index/inspect', { body: { site: $('#ixSite').value.trim(), max: Number($('#ixMax').value), urls: $('#ixUrls').value.split('\n').map(x => x.trim()).filter(Boolean) } });
    out.innerHTML = `<div class="panel pad"><b>Asking Google about ${j.of} ${j.of === 1 ? 'page' : 'pages'} from ${esc(j.from)}${j.total > j.of ? ` (of ${num(j.total)} found)` : ''}</b><div class="meter"><i id="ixBar"></i></div><span class="muted small" id="ixTxt">Starting…</span></div>`;
    ixTimer = setInterval(async () => {
      try { const s = await api('/api/index/inspect?id=' + j.id); if (s.status === 'running') { $('#ixBar').style.width = (s.done / s.of) * 100 + '%'; $('#ixTxt').textContent = `${s.done} of ${s.of} checked`; return; }
        clearInterval(ixTimer); b.disabled = false; if (s.status === 'error') { out.innerHTML = errBox(s.error); return; } ix = s.result; ixOnly = 'all'; drawIx(); }
      catch (err) { clearInterval(ixTimer); b.disabled = false; out.innerHTML = errBox(err.message); }
    }, 1000);
  } catch (err) { out.innerHTML = errBox(err.message); b.disabled = false; }
});
function drawIx() {
  const d = ix; const good = d.rows.filter(r => r.verdict === 'PASS'); const failed = d.rows.filter(r => r.error); const bad = d.rows.filter(r => r.verdict !== 'PASS' && !r.error);
  const states = {}; for (const r of d.rows) if (!r.error) states[r.coverage] = (states[r.coverage] || 0) + 1;
  const list = ixOnly === 'bad' ? bad : ixOnly === 'good' ? good : d.rows;
  const pill = r => (r.error ? '<span class="pill low">Not checked</span>' : r.verdict === 'PASS' ? '<span class="pill gain">Indexed</span>' : r.verdict === 'NEUTRAL' ? '<span class="pill medium">Excluded</span>' : '<span class="pill high">Not indexed</span>');
  $('#ixOut').innerHTML = `<div class="tiles" style="margin-bottom:14px"><div class="tile"><b>${d.rows.length}</b><span>Pages checked</span></div><div class="tile"><b>${good.length}</b><span>In Google’s index</span></div><div class="tile"><b>${bad.length}</b><span>Not indexed</span></div><div class="tile"><b>${d.rows.length ? Math.round((good.length / d.rows.length) * 100) : 0}%</b><span>Index rate</span></div></div>
    <div class="grid2" style="margin-bottom:16px"><div class="panel pad"><h3 style="margin-bottom:10px">What Google says</h3>${Object.keys(states).length ? bars(Object.fromEntries(Object.entries(states).sort((a, b) => b[1] - a[1]))) : '<span class="muted">No results.</span>'}${failed.length ? `<p class="small muted" style="margin:10px 0 0">${failed.length} could not be checked: ${esc(failed[0].error)}</p>` : ''}</div>
      <div class="panel pad" id="inow"><h3 style="margin-bottom:6px">Tell Bing about pages now</h3><p class="muted">IndexNow notifies Bing, Yandex and others the moment a page is new or changed. Google does not use it.</p>${outBtn('Set up IndexNow for this site', 'id="inowGo"')}</div></div>
    <div class="row" style="justify-content:space-between;margin-bottom:10px">${seg('ixSeg', [['all', `All (${d.rows.length})`], ['bad', `Not indexed (${bad.length})`], ['good', `Indexed (${good.length})`]], ixOnly)}${outBtn('Export CSV', 'id="ixCsv"')}</div>
    <div class="panel tablewrap"><table><thead><tr><th>Page</th><th>Status</th><th>Google’s reason</th><th>Last crawled</th><th>Canonical</th></tr></thead><tbody>${list.map(r => `<tr><td class="u"><a href="#audit" data-audit="${esc(r.url)}">${esc(short(r.url))}</a></td><td>${pill(r)}</td><td>${esc(r.coverage)}</td><td class="nowrap">${r.lastCrawl ? esc(fmtDate(r.lastCrawl)) : '–'}</td><td class="u small">${r.googleCanonical && r.googleCanonical !== r.url ? `Google chose ${esc(short(r.googleCanonical))}` : r.error ? '' : 'Matches'}</td></tr>`).join('') || '<tr><td class="muted">Nothing in this view.</td></tr>'}</tbody></table></div>
    <p class="small muted" style="margin-top:10px">Checked ${esc(fmtDate(d.checkedAt))} against ${esc(d.site)}.</p>`;
  $$('#ixSeg button').forEach(b => { b.onclick = () => { ixOnly = b.dataset.k; drawIx(); }; });
  $('#ixCsv').onclick = () => download(`index-status-${d.host}.csv`, toCsv([['URL', 'Verdict', 'Coverage', 'Last crawl', 'Fetch', 'Google canonical', 'Your canonical'], ...d.rows.map(r => [r.url, r.verdict, r.coverage, r.lastCrawl, r.fetch, r.googleCanonical, r.userCanonical])]), 'text/csv');
  $('#inowGo').onclick = () => drawNow(bad.map(r => r.url));
}
async function drawNow(urls) {
  const box = $('#inow'); const site = 'https://' + ix.host;
  try {
    const s = await api('/api/indexnow?site=' + encodeURIComponent(site));
    box.innerHTML = `<h3 style="margin-bottom:6px">Tell Bing about pages now</h3>${s.verified ? '<p><span class="pill gain">Key file found</span></p>' : `<p class="muted">1. Download the key file and upload it to your site’s root folder so it opens at <code>${esc(s.keyUrl)}</code>.<br>2. Press Check.</p><div class="row" style="margin-bottom:10px">${outBtn('Download key file', 'id="inKey"')}${outBtn('Check', 'id="inChk"')}</div>`}
      <textarea id="inUrls" rows="4" aria-label="URLs to submit" placeholder="URLs to submit, one per line" style="width:100%">${esc(urls.join('\n'))}</textarea><div class="row" style="margin-top:8px"><button class="btn" id="inSend"${s.verified ? '' : ' disabled'}>Submit to IndexNow</button><span class="small" id="inMsg"></span></div>`;
    if ($('#inKey')) $('#inKey').onclick = () => download(s.key + '.txt', s.key);
    if ($('#inChk')) $('#inChk').onclick = () => drawNow($('#inUrls').value.split('\n').filter(Boolean));
    $('#inSend').onclick = async e => { const m = $('#inMsg'); e.target.disabled = true; try { const r = await api('/api/indexnow', { body: { site, urls: $('#inUrls').value.split('\n').map(x => x.trim()).filter(Boolean) } }); m.style.color = 'var(--ok)'; m.textContent = `${r.submitted} ${r.submitted === 1 ? 'URL' : 'URLs'} submitted.`; } catch (err) { m.style.color = 'var(--bad)'; m.textContent = err.message; } e.target.disabled = false; };
  } catch (err) { box.innerHTML = errBox(err.message); }
}

// ================= BULK AUDIT =================
let bulkRows = null, bulkTimer = null, bulkSort = 'score', bulkDir = 1;
SG.views.bulk = () => { const out = $('#bulkOut'); if (!out.innerHTML) out.innerHTML = `<div class="panel pad"><p class="muted" style="margin:0;max-width:74ch">Paste up to ${SG.config.admin ? 200 : 20} pages. Each gets the full page audit, two at a time. Sort the results to find your weakest pages, then open any one for its fix list.</p></div>`; };
$('#bulkForm').addEventListener('submit', async e => {
  e.preventDefault(); const out = $('#bulkOut'); const b = $('#bulkGo'); b.disabled = true; clearInterval(bulkTimer);
  try {
    const j = await api('/api/bulk', { body: { urls: $('#bulkUrls').value.split('\n').map(x => x.trim()).filter(Boolean), keyword: $('#bulkKw').value } });
    out.innerHTML = `<div class="panel pad"><div class="row" style="justify-content:space-between"><b>Auditing ${j.of} ${j.of === 1 ? 'page' : 'pages'}</b><button class="btn" data-variant="outline" data-size="sm" id="bulkStop">Stop</button></div><div class="meter"><i id="bulkBar"></i></div><span class="muted small" id="bulkTxt">Starting…</span></div>`;
    $('#bulkStop').onclick = () => api('/api/bulk/cancel', { body: { id: j.id } }).catch(() => {});
    bulkTimer = setInterval(async () => {
      try { const s = await api('/api/bulk?id=' + j.id); if (s.status === 'running') { $('#bulkBar').style.width = (s.done / s.of) * 100 + '%'; $('#bulkTxt').textContent = `${s.done} of ${s.of} done`; return; } clearInterval(bulkTimer); b.disabled = false; bulkRows = s.rows; drawBulk(); }
      catch (err) { clearInterval(bulkTimer); b.disabled = false; out.innerHTML = errBox(err.message); }
    }, 1000);
  } catch (err) { out.innerHTML = errBox(err.message); b.disabled = false; }
});
function drawBulk() {
  const good = bulkRows.filter(r => !r.error); const cats = [...new Set(good.flatMap(r => Object.keys(r.cats)))]; const label = { onpage: 'On-page', keyword: 'Keyword', technical: 'Technical', performance: 'Speed', mobile: 'Mobile', social: 'Social', security: 'Security', ai: 'AI', local: 'Local', a11y: 'Access.' };
  const v = r => (bulkSort in (r.cats || {}) ? r.cats[bulkSort] : r[bulkSort]); const rows = [...bulkRows].sort((a, b) => { const x = v(a) ?? (typeof v(good[0] || {}) === 'string' ? '' : Infinity), y = v(b) ?? (typeof v(good[0] || {}) === 'string' ? '' : Infinity); return (x < y ? -1 : x > y ? 1 : 0) * bulkDir; });
  const avg = good.length ? Math.round(good.reduce((a, r) => a + r.score, 0) / good.length) : 0;
  $('#bulkOut').innerHTML = `<div class="tiles" style="margin-bottom:14px"><div class="tile"><b>${good.length}</b><span>Pages audited</span></div><div class="tile"><b>${avg}</b><span>Average score</span></div><div class="tile"><b>${good.length ? Math.min(...good.map(r => r.score)) : '–'}</b><span>Lowest score</span></div><div class="tile"><b>${good.reduce((a, r) => a + r.fails, 0)}</b><span>Failed checks in total</span></div></div>
    <div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn" data-variant="outline" data-size="sm" id="bulkCsv">Export CSV</button></div>
    <div class="panel tablewrap"><table id="bulkTable"><thead><tr><th data-sort="url">Page</th><th data-sort="score" class="n">Score</th>${cats.map(c => `<th data-sort="${c}" class="n">${label[c] || c}</th>`).join('')}<th data-sort="fails" class="n">Failed</th><th data-sort="ttfb" class="n">Response</th><th>Fix first</th></tr></thead><tbody>${rows.map(r => r.error ? `<tr><td class="u">${esc(r.url)}</td><td colspan="${cats.length + 4}" style="color:var(--bad)">${esc(r.error)}</td></tr>` : `<tr><td class="u"><a href="#audit" data-audit="${esc(r.finalUrl)}">${esc(r.finalUrl.replace(/^https?:\/\//, ''))}</a></td><td class="n"><b>${r.score}</b> ${esc(r.grade)}</td>${cats.map(c => `<td class="n">${r.cats[c] ?? '–'}</td>`).join('')}<td class="n">${r.fails}</td><td class="n">${r.ttfb} ms</td><td class="small">${esc(r.top.join(', '))}</td></tr>`).join('')}</tbody></table></div>`;
  $$('#bulkTable th[data-sort]').forEach(th => { th.onclick = () => { bulkDir = bulkSort === th.dataset.sort ? -bulkDir : 1; bulkSort = th.dataset.sort; drawBulk(); }; });
  $('#bulkCsv').onclick = () => download('bulk-audit.csv', toCsv([['URL', 'Score', 'Grade', ...cats.map(c => label[c] || c), 'Failed checks', 'Warnings', 'Response ms', 'Words', 'Title', 'Fix first', 'Error'], ...bulkRows.map(r => [r.finalUrl || r.url, r.score, r.grade, ...cats.map(c => r.cats?.[c]), r.fails, r.warns, r.ttfb, r.words, r.title, (r.top || []).join('; '), r.error])]), 'text/csv');
}

// ================= FIX GENERATORS (all in the browser) =================
let fx = 'meta';
const F = (id, label, ph = '', val = '', extra = '') => `<label class="field"><span>${label}</span><input id="${id}" value="${esc(val)}" placeholder="${esc(ph)}" ${extra}></label>`;
const TA = (id, label, ph, rows = 4, val = '') => `<label class="field"><span>${label}</span><textarea id="${id}" rows="${rows}" placeholder="${esc(ph)}">${esc(val)}</textarea></label>`;
const SCHEMA = {
  LocalBusiness: [['name', 'Business name'], ['url', 'Website', 'https://'], ['telephone', 'Phone', '+44 1234 567890'], ['image', 'Photo or logo URL'], ['streetAddress', 'Street address'], ['addressLocality', 'Town or city'], ['postalCode', 'Postcode'], ['addressCountry', 'Country code', 'GB'], ['openingHours', 'Opening hours', 'Mo-Fr 09:00-17:00'], ['latitude', 'Latitude'], ['longitude', 'Longitude'], ['priceRange', 'Price range', '££']],
  Organization: [['name', 'Organisation name'], ['url', 'Website', 'https://'], ['logo', 'Logo URL'], ['sameAs', 'Social profile URLs, comma separated']],
  Article: [['headline', 'Headline'], ['author', 'Author name'], ['datePublished', 'Published', '2026-12-08'], ['dateModified', 'Last updated', '2026-12-08'], ['image', 'Image URL'], ['publisher', 'Publisher name']],
  Product: [['name', 'Product name'], ['image', 'Image URL'], ['description', 'Description'], ['brand', 'Brand'], ['sku', 'SKU'], ['price', 'Price', '49.00'], ['priceCurrency', 'Currency', 'GBP'], ['availability', 'Availability', 'InStock'], ['url', 'Product page URL']],
  FAQPage: 'faq', BreadcrumbList: 'crumbs',
};
function schemaJson(type, v) {
  const clean = o => { for (const k of Object.keys(o)) { if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) { clean(o[k]); if (Object.keys(o[k]).length <= 1) delete o[k]; } else if (o[k] === '' || o[k] == null) delete o[k]; } return o; };
  let o = { '@context': 'https://schema.org', '@type': type };
  if (type === 'LocalBusiness') o = { ...o, name: v.name, url: v.url, telephone: v.telephone, image: v.image, priceRange: v.priceRange, address: { '@type': 'PostalAddress', streetAddress: v.streetAddress, addressLocality: v.addressLocality, postalCode: v.postalCode, addressCountry: v.addressCountry }, geo: { '@type': 'GeoCoordinates', latitude: v.latitude, longitude: v.longitude }, openingHours: v.openingHours };
  else if (type === 'Organization') o = { ...o, name: v.name, url: v.url, logo: v.logo, sameAs: v.sameAs ? v.sameAs.split(',').map(x => x.trim()).filter(Boolean) : '' };
  else if (type === 'Article') o = { ...o, headline: v.headline, image: v.image, datePublished: v.datePublished, dateModified: v.dateModified, author: { '@type': 'Person', name: v.author }, publisher: { '@type': 'Organization', name: v.publisher } };
  else if (type === 'Product') o = { ...o, name: v.name, image: v.image, description: v.description, sku: v.sku, brand: { '@type': 'Brand', name: v.brand }, offers: { '@type': 'Offer', url: v.url, price: v.price, priceCurrency: v.priceCurrency, availability: v.availability ? 'https://schema.org/' + v.availability : '' } };
  else if (type === 'FAQPage') o.mainEntity = (v.lines || []).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } }));
  else if (type === 'BreadcrumbList') o.itemListElement = (v.lines || []).map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item }));
  return `<script type="application/ld+json">\n${JSON.stringify(clean(o), null, 2)}\n<\/script>`;
}
const AI_TRAIN = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider', 'meta-externalagent', 'Amazonbot'];
SG.views.fixes = function show() {
  const out = $('#fxOut'); const r = SG.lastReport; const c = SG.lastCrawl; const p = r?.page || {};
  const tabs = [['meta', 'Meta tags'], ['schema', 'Schema markup'], ['redirects', 'Redirects'], ['robots', 'robots.txt'], ['sitemap', 'XML sitemap']];
  const form = {
    meta: () => `${r ? `<p class="small muted">Filled in from your last audit of ${esc(short(r.finalUrl))}.</p>` : ''}${SG.config.ai ? `<div class="row"><button type="button" class="btn" data-variant="outline" id="aiGo">Suggest with local AI (${esc(SG.config.aiModel)})</button><span class="small muted" id="aiMsg"></span></div><div id="aiOut" style="display:grid;gap:6px"></div>` : ''}${F('mUrl', 'Page URL', 'https://yourbusiness.co.uk/page', r?.finalUrl || '')}${F('mTitle', 'Title <span id="mTc" class="small"></span>', 'Main keyword and benefit, then brand', p.title || '')}${TA('mDesc', 'Meta description <span id="mDc" class="small"></span>', 'What the page offers and why to click', 3, p.description || '')}${F('mImg', 'Share image URL (1200×630)', 'https://…', p.og?.image || '')}${F('mSite', 'Site name', '', p.og?.site_name || '')}`,
    schema: () => `<label class="field">Type<select id="sType">${Object.keys(SCHEMA).map(t => `<option>${t}</option>`).join('')}</select></label><div id="sFields" style="display:grid;gap:10px"></div>`,
    redirects: () => `${TA('rPairs', 'Old path and new path on each line, separated by a space', '/old-page /new-page\n/2019/sale /offers', 8, c ? c.issues.filter(i => i.id === 'broken').flatMap(i => i.rows).map(x => short(x.url) + ' ').join('\n') : '')}${c ? '<p class="small muted">Broken URLs from your last crawl are listed. Add the page each one should go to after the space.</p>' : ''}<label class="field">Server<select id="rFmt"><option value="apache">Apache (.htaccess)</option><option value="nginx">Nginx</option><option value="netlify">Netlify or Cloudflare Pages (_redirects)</option><option value="vercel">Vercel (vercel.json)</option></select></label>`,
    robots: () => `${F('bMap', 'Sitemap URL', 'https://yourbusiness.co.uk/sitemap.xml', c ? c.origin + '/sitemap.xml' : r ? new URL(r.finalUrl).origin + '/sitemap.xml' : '')}${TA('bDis', 'Paths to keep out of search, one per line', '/admin/\n/cart/\n/search', 4)}<label class="ck"><input type="checkbox" id="bTrain"> Block AI training crawlers (GPTBot, ClaudeBot, Google-Extended and others)</label><label class="ck"><input type="checkbox" id="bSearch" checked> State that AI search crawlers are welcome (ChatGPT search, Perplexity, Claude)</label>`,
    sitemap: () => (c ? `<p class="muted">Built from your crawl of ${esc(c.origin)}: ${c.pages.filter(x => x.indexable).length} indexable pages. Redirects, errors, noindex pages and canonicalised duplicates are left out.</p>` : '<p class="muted">Run a Site crawl first. The sitemap is built from the indexable pages it finds.</p><a class="btn" data-variant="outline" href="#crawl">Go to Site crawl</a>'),
  };
  out.innerHTML = `<div style="margin-bottom:14px">${seg('fxSeg', tabs, fx)}</div><div class="grid2"><div class="panel pad" id="fxForm" style="display:grid;gap:12px;align-content:start">${form[fx]()}</div><div><div class="sec-h" style="margin-bottom:8px"><h3 id="fxWhere"></h3><div class="row">${outBtn('Copy', 'id="fxCopy"')}${outBtn('Download', 'id="fxDl"')}</div></div><pre class="codebox" id="fxCode" tabindex="0" style="max-height:520px;white-space:pre-wrap;overflow-wrap:anywhere"></pre><p class="small muted" id="fxNote" style="margin-top:8px"></p></div></div>`;
  const val = id => ($('#' + id)?.value || '').trim(); const h = s => esc(s);
  const lines = id => val(id).split('\n').map(x => x.trim()).filter(Boolean);
  const gen = () => {
    let code = '', where = '', note = '', file = 'snippet.txt';
    if (fx === 'meta') {
      const t = val('mTitle'), d = val('mDesc'), u = val('mUrl'), img = val('mImg'), site = val('mSite');
      const tone = (n, lo, hi) => `(${n} characters${n === 0 ? '' : n < lo ? ', short' : n > hi ? ', too long' : ', good'})`; $('#mTc').textContent = tone(t.length, 30, 60); $('#mDc').textContent = tone(d.length, 70, 160);
      code = [`<title>${h(t)}</title>`, `<meta name="description" content="${h(d)}">`, u && `<link rel="canonical" href="${h(u)}">`, `<meta property="og:type" content="website">`, `<meta property="og:title" content="${h(t)}">`, `<meta property="og:description" content="${h(d)}">`, u && `<meta property="og:url" content="${h(u)}">`, img && `<meta property="og:image" content="${h(img)}">`, site && `<meta property="og:site_name" content="${h(site)}">`, `<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}">`].filter(Boolean).join('\n');
      where = 'Paste inside <head>'; note = 'Replace any existing title, description, canonical and og: tags rather than adding a second set.'; file = 'meta-tags.html';
    } else if (fx === 'schema') {
      const type = val('sType'); const def = SCHEMA[type]; const v = {};
      if (Array.isArray(def)) for (const [k] of def) v[k] = val('s_' + k); else v.lines = lines('sLines').map(l => l.split('|').map(x => x.trim())).filter(a => a.length >= 2 && a[0] && a[1]);
      code = schemaJson(type, v); where = 'Paste anywhere in the page’s HTML'; note = 'Only describe what is visible on the page. Test the result with Google’s Rich Results Test before publishing.'; file = 'schema.html';
    } else if (fx === 'redirects') {
      const pairs = lines('rPairs').map(l => l.split(/\s+/)).filter(a => a.length >= 2 && a[0].startsWith('/') && a[1]); const f = val('rFmt');
      const ok = pairs.filter(a => a[0] !== a[1]);
      code = f === 'apache' ? ok.map(([a, b]) => `Redirect 301 ${a} ${b}`).join('\n') : f === 'nginx' ? ok.map(([a, b]) => `location = ${a} { return 301 ${b}; }`).join('\n') : f === 'netlify' ? ok.map(([a, b]) => `${a}  ${b}  301`).join('\n') : JSON.stringify({ redirects: ok.map(([a, b]) => ({ source: a, destination: b, permanent: true })) }, null, 2);
      where = { apache: 'Add to .htaccess in the site root', nginx: 'Add inside the server { } block, then reload Nginx', netlify: 'Save as _redirects in the published folder', vercel: 'Merge into vercel.json' }[f]; file = { apache: 'htaccess.txt', nginx: 'redirects.conf', netlify: '_redirects', vercel: 'vercel.json' }[f];
      note = `${ok.length} ${ok.length === 1 ? 'redirect' : 'redirects'}. Lines without a destination are skipped. Paths with spaces need quoting by hand.`;
    } else if (fx === 'robots') {
      const dis = lines('bDis').filter(x => x.startsWith('/'));
      code = ['User-agent: *', ...(dis.length ? dis.map(x => 'Disallow: ' + x) : ['Disallow:']), '', ...($('#bSearch').checked ? ['# AI search assistants may read and cite this site', ...['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Claude-SearchBot', 'Claude-User'].map(x => 'User-agent: ' + x), ...(dis.length ? dis.map(x => 'Disallow: ' + x) : ['Disallow:']), ''] : []), ...($('#bTrain').checked ? ['# AI model training is not permitted', ...AI_TRAIN.map(x => 'User-agent: ' + x), 'Disallow: /', ''] : []), ...(val('bMap') ? ['Sitemap: ' + val('bMap')] : [])].join('\n').trim() + '\n';
      where = 'Save as robots.txt in the site root'; note = 'robots.txt is a request, not a lock: well-behaved crawlers follow it, others may not. Never list private URLs here.'; file = 'robots.txt';
    } else if (fx === 'sitemap' && c) {
      const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
      code = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${c.pages.filter(pg => pg.indexable).map(pg => `  <url><loc>${x(pg.url)}</loc></url>`).join('\n')}\n</urlset>\n`;
      where = 'Save as sitemap.xml in the site root'; note = 'Then add a “Sitemap:” line to robots.txt and submit it in Google Search Console.'; file = 'sitemap.xml';
    }
    $('#fxCode').textContent = code; $('#fxWhere').textContent = where; $('#fxNote').textContent = note; $('#fxDl').dataset.file = file;
  };
  const schemaFields = () => { const def = SCHEMA[val('sType')]; const org = (p.schemaTypes && r) ? new URL(r.finalUrl).origin : ''; $('#sFields').innerHTML = Array.isArray(def) ? def.map(([k, l, ph]) => F('s_' + k, l, ph || '', k === 'url' ? org : '')).join('') : def === 'faq' ? TA('sLines', 'One question per line, as: Question | Answer', 'Do you deliver? | Yes, across the UK within five days.', 7) : TA('sLines', 'One level per line, as: Name | URL', 'Home | https://yourbusiness.co.uk/\nTables | https://yourbusiness.co.uk/tables/', 5); };
  if (fx === 'schema') { schemaFields(); $('#sType').onchange = () => { schemaFields(); gen(); }; }
  $('#fxForm').addEventListener('input', gen); gen();
  if ($('#aiGo')) $('#aiGo').onclick = async e => {
    const b = e.target; b.disabled = true; $('#aiMsg').textContent = 'Thinking… this can take a minute.';
    try {
      const d = await api('/api/ai/meta', { body: { url: val('mUrl'), title: val('mTitle'), description: val('mDesc'), h1: r?.page?.headings?.find(x => x.level === 1)?.text || '', keyword: r?.options?.keyword || '', excerpt: (r?.page?.headings || []).map(x => x.text).join('. ') } });
      $('#aiMsg').textContent = 'Click a suggestion to use it. Check every claim is true before publishing.';
      $('#aiOut').innerHTML = [...d.titles.map(x => ['mTitle', 'Title', x]), ...d.descriptions.map(x => ['mDesc', 'Description', x])].map(([id, k, x]) => `<button type="button" class="btn" data-variant="outline" data-fill="${id}" style="height:auto;white-space:normal;text-align:left;justify-content:flex-start;padding:6px 10px"><span><span class="muted small">${k} (${x.length})</span><br>${esc(x)}</span></button>`).join('') || '<span class="muted small">No suggestions came back.</span>';
      $$('#aiOut [data-fill]').forEach(x => { x.onclick = () => { $('#' + x.dataset.fill).value = x.querySelector('span').lastChild.textContent; gen(); }; });
    } catch (err) { $('#aiMsg').textContent = err.message; }
    b.disabled = false;
  };
  $$('#fxSeg button').forEach(b => { b.onclick = () => { fx = b.dataset.k; show(); }; });
  $('#fxCopy').onclick = e => copy($('#fxCode').textContent, e.target);
  $('#fxDl').onclick = e => download(e.target.dataset.file, $('#fxCode').textContent);
};
})();
