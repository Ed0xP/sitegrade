'use strict';
// AI visibility and client workspaces.
(() => {
const { $, $$, esc, api, bars, sparkline, fmtDate, fmtDateTime, gate, errBox, busy } = SG;
const btn = (label, attrs = '') => `<button type="button" class="btn" data-variant="outline" data-size="sm" ${attrs}>${label}</button>`;
const sure = (b, fn) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Confirm delete'; return; } fn(); };

// ================= AI VISIBILITY =================
let avTimer = null;
SG.views.aivis = async function show() {
  const out = $('#avOut'); if (!gate(out, show)) return; clearTimeout(avTimer);
  try {
    const d = await api('/api/aivis'); const run = d.run && !d.run.finished ? d.run : null;
    const eng = Object.keys(d.labels).map(k => ({ k, label: d.labels[k], ok: k === 'ollama' ? d.ollama : d.ready[k] }));
    out.innerHTML = `
      <div class="panel notice">Answers come from each assistant’s developer API, which can differ from what people see in the consumer apps, and they vary from one run to the next. Treat the percentages as a trend, not an exact measure.</div>
      <form class="panel pad" id="avForm" style="display:grid;gap:12px;margin-bottom:22px"><input type="hidden" id="avId">
        <div class="formgrid"><label class="field">Brand or business name<input id="avBrand" required maxlength="60" placeholder="Ashby Workshop"></label><label class="field">Website<input id="avDomain" placeholder="ashby.co.uk"></label><label class="field">Competitors to compare (comma separated)<input id="avComp" placeholder="Rival Oak, Bigstore"></label><label class="field">Repeat<select id="avEvery"><option value="off">Only when I press the button</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label></div>
        <label class="field">Questions customers ask, one per line<textarea id="avPrompts" rows="4" required placeholder="Who makes the best handmade oak dining tables in Yorkshire?&#10;Where can I buy a solid oak sideboard made in the UK?"></textarea></label>
        <div class="row opts">Ask: ${eng.map(e => `<label class="ck"><input type="checkbox" name="avEng" value="${e.k}"${e.ok ? ' checked' : ' disabled'}> ${esc(e.label)}${e.ok ? '' : e.k === 'ollama' ? ' (Ollama not running)' : ' (add a key in Settings)'}</label>`).join('')}</div>
        <div class="row"><button class="btn big">Save project</button><span class="small" id="avErr" style="color:var(--bad)"></span></div>
      </form>
      ${run ? `<div class="panel pad" style="margin-bottom:22px"><b>Asking the assistants…</b><div class="meter"><i style="width:${(run.done / run.of) * 100}%"></i></div><span class="small muted">${run.done} of ${run.of} answers</span></div>` : d.run?.errors?.length ? `<div class="panel err" style="margin-bottom:22px"><p style="margin:0">${d.run.errors.map(esc).join('<br>')}</p></div>` : ''}
      ${d.projects.map(p => `<div class="panel" style="margin-bottom:22px" data-p="${esc(p.id)}">
        <div class="pad"><div class="sec-h"><h3 style="font-size:1.25rem">${esc(p.brand)}</h3><div class="row">${btn(`Ask now (${p.requestsPerRun} ${p.requestsPerRun === 1 ? 'request' : 'requests'})`, `data-run="${esc(p.id)}"${run ? ' disabled' : ''}`)}${btn('Edit', `data-ed="${esc(p.id)}"`)}${btn('Delete', `data-rm="${esc(p.id)}"`)}</div></div>
          ${p.lastAt ? `<div class="tiles" style="margin-bottom:14px">${p.engines.map(e => `<div class="tile"><b>${e.mentioned ?? '–'}${e.mentioned == null ? '' : '%'}</b><span>${esc(e.label)}: named in answers${e.cited != null ? `, cited as a source in ${e.cited}%` : ''}</span></div>`).join('')}</div>
          <div class="grid2"><div><h3 style="margin-bottom:10px">Who gets named</h3>${bars(Object.fromEntries(p.share.map(s => [s.you ? s.name + ' (you)' : s.name, s.mentions])))}<p class="small muted" style="margin:10px 0 0">Out of ${p.share[0]?.of || 0} answers on ${esc(fmtDate(p.lastAt))}. ${p.runs > 1 ? `Your share over ${p.runs} runs:` : ''}</p>${p.runs > 1 ? sparkline(p.trend.map(t => t.v ?? 0)) : ''}</div>
            <div><h3 style="margin-bottom:10px">Sites the assistants cite</h3>${p.topSources.length ? `<table><tbody>${p.topSources.slice(0, 10).map(s => `<tr><td class="u">${esc(s.domain)}${s.yours ? ' <span class="pill gain">You</span>' : ''}</td><td class="n">${s.count}</td></tr>`).join('')}</tbody></table>` : '<span class="muted">No sources were returned.</span>'}</div></div>` : '<p class="muted" style="margin:0">Not asked yet. Press “Ask now”.</p>'}
        </div>
        ${p.lastAt ? `<div class="tablewrap" style="border-top:1px solid var(--border)"><table><thead><tr><th>Question</th>${p.engines.map(e => `<th>${esc(e.label)}</th>`).join('')}</tr></thead><tbody>${p.prompts.map(q => `<tr><td class="u">${esc(q.prompt)}</td>${q.results.map(r => `<td>${!r ? '<span class="muted">No answer</span>' : `${r.mentioned ? `<span class="pill gain">Named${r.rank > 1 ? ', ' + r.rank + (r.rank === 2 ? 'nd' : r.rank === 3 ? 'rd' : 'th') : ''}</span>` : '<span class="pill low">Not named</span>'}${r.cited ? ' <span class="pill gain">Cited</span>' : ''}${Object.entries(r.comps || {}).filter(([, v]) => v).length ? `<div class="small muted">Named instead: ${esc(Object.entries(r.comps).filter(([, v]) => v).map(([k]) => k).join(', '))}</div>` : ''}${r.mentioned && r.excerpt ? `<details><summary class="small muted" style="cursor:pointer">What it said</summary><div class="small">${esc(r.excerpt)}…</div></details>` : ''}`}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      </div>`).join('') || '<div class="panel pad muted">No projects yet.</div>'}`;
    const by = id => d.projects.find(p => p.id === id);
    $('#avForm').onsubmit = async e => { e.preventDefault(); $('#avErr').textContent = ''; try { await api('/api/aivis', { body: { id: $('#avId').value || undefined, brand: $('#avBrand').value, domain: $('#avDomain').value, competitors: $('#avComp').value, prompts: $('#avPrompts').value, every: $('#avEvery').value, engines: $$('[name=avEng]:checked').map(x => x.value) } }); show(); } catch (err) { $('#avErr').textContent = err.message; } };
    $$('[data-rm]', out).forEach(b => { b.onclick = () => sure(b, async () => { await api('/api/aivis?id=' + b.dataset.rm, { method: 'DELETE' }).catch(() => {}); show(); }); });
    $$('[data-ed]', out).forEach(b => { b.onclick = () => { const p = by(b.dataset.ed); $('#avId').value = p.id; $('#avBrand').value = p.brand; $('#avDomain').value = p.domain; $('#avComp').value = p.competitors.join(', '); $('#avPrompts').value = p.prompts.map(q => q.prompt).join('\n'); $('#avEvery').value = p.every; $$('[name=avEng]').forEach(x => { if (!x.disabled) x.checked = p.engines.some(e => e.engine === x.value); }); $('#avForm').scrollIntoView({ behavior: 'smooth' }); }; });
    $$('[data-run]', out).forEach(b => { b.onclick = async () => { b.disabled = true; try { await api('/api/aivis/run', { body: { id: b.dataset.run } }); show(); } catch (err) { b.disabled = false; $('#avErr').textContent = err.message; $('#avForm').scrollIntoView(); } }; });
    if (run) avTimer = setTimeout(() => { if (!$('#v-aivis').hidden) show(); }, 2500);
  } catch (err) { out.innerHTML = errBox(err.message); }
};

// ================= CLIENTS =================
SG.views.clients = async function show() {
  const out = $('#clOut'); if (!gate(out, show)) return;
  try {
    const { clients } = await api('/api/clients'); const base = (SG.config.publicUrl || location.origin).replace(/\/$/, '');
    out.innerHTML = `
      <form class="panel pad" id="clForm" style="display:grid;gap:12px;margin-bottom:22px"><input type="hidden" id="clId">
        <div class="formgrid"><label class="field">Client name<input id="clName" required maxlength="80" placeholder="Ashby Workshop"></label><label class="field">Send reports to (optional)<input id="clEmail" type="email" placeholder="owner@client.co.uk"></label><label class="field">Email a report<select id="clEvery"><option value="off">Only when I press the button</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label></div>
        <label class="field">Pages to report on, one per line (up to 10)<textarea id="clUrls" rows="3" required placeholder="https://client.co.uk/&#10;https://client.co.uk/services"></textarea></label>
        <div class="row"><button class="btn big">Save client</button><span class="small" id="clErr" style="color:var(--bad)"></span></div>
        ${SG.config.smtp ? '' : '<p class="small muted" style="margin:0">Emailing reports needs SMTP_URL set when the scanner starts (see the README). Share links work without it.</p>'}
      </form>
      ${clients.map(c => `<div class="panel" style="margin-bottom:20px" data-c="${esc(c.id)}"><div class="pad"><div class="sec-h"><h3 style="font-size:1.25rem">${esc(c.name)}</h3><div class="row">${btn(c.email ? 'Email the report now' : 'Add an email to send reports', `data-send="${esc(c.id)}"${c.email && SG.config.smtp ? '' : ' disabled'}`)}${btn('Edit', `data-ed="${esc(c.id)}"`)}${btn('Delete', `data-rm="${esc(c.id)}"`)}</div></div>
        <div class="row"><input readonly aria-label="Share link" value="${esc(`${base}/share/${c.token}`)}" style="flex:1 1 320px">${btn('Copy link', `data-copy="${esc(`${base}/share/${c.token}`)}"`)}<a class="btn" data-variant="outline" data-size="sm" href="/share/${esc(c.token)}" target="_blank" rel="noopener">Open dashboard</a></div>
        <p class="small muted" style="margin:8px 0 0">${c.email ? `Reports go to ${esc(c.email)}${c.every !== 'off' ? `, ${esc(c.every)}` : ' when you press the button'}.` : 'No report email set.'} <span data-msg></span></p></div>
        <div class="scroll"><table><thead><tr><th>Page</th><th class="n">Score</th><th class="n">Change</th><th>Trend</th><th>Last scanned</th></tr></thead><tbody>${c.pages.map(p => `<tr><td class="u"><a href="#audit" data-audit="${esc(p.url)}">${esc(p.url.replace(/^https?:\/\//, ''))}</a></td><td class="n">${p.score ?? '–'}${p.grade ? ' ' + esc(p.grade) : ''}</td><td class="n">${p.change == null ? '–' : (p.change > 0 ? '+' : '') + p.change}</td><td>${p.trend ? sparkline(p.trend) : '<span class="small muted">Not scanned yet</span>'}</td><td class="nowrap">${p.at ? esc(fmtDateTime(p.at)) : '–'}</td></tr>`).join('')}</tbody></table></div></div>`).join('') || '<div class="panel pad muted">No clients yet.</div>'}`;
    const by = id => clients.find(c => c.id === id);
    $('#clForm').onsubmit = async e => { e.preventDefault(); $('#clErr').textContent = ''; try { await api('/api/clients', { body: { id: $('#clId').value || undefined, name: $('#clName').value, email: $('#clEmail').value, every: $('#clEvery').value, urls: $('#clUrls').value } }); show(); } catch (err) { $('#clErr').textContent = err.message; } };
    $$('[data-rm]', out).forEach(b => { b.onclick = () => sure(b, async () => { await api('/api/clients?id=' + b.dataset.rm, { method: 'DELETE' }).catch(() => {}); show(); }); });
    $$('[data-ed]', out).forEach(b => { b.onclick = () => { const c = by(b.dataset.ed); $('#clId').value = c.id; $('#clName').value = c.name; $('#clEmail').value = c.email; $('#clEvery').value = c.every; $('#clUrls').value = c.urls.join('\n'); $('#clForm').scrollIntoView({ behavior: 'smooth' }); }; });
    $$('[data-copy]', out).forEach(b => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select the link and copy'; } }; });
    $$('[data-send]', out).forEach(b => { b.onclick = async () => { const msg = $('[data-msg]', b.closest('[data-c]')); b.disabled = true; b.textContent = 'Scanning and sending…'; try { const r = await api('/api/clients/report', { body: { id: b.dataset.send } }); msg.style.color = 'var(--ok)'; msg.textContent = `Sent to ${r.sent} with ${r.pdfs} PDF ${r.pdfs === 1 ? 'report' : 'reports'} attached.`; b.textContent = 'Sent'; } catch (err) { msg.style.color = 'var(--bad)'; msg.textContent = err.message; b.disabled = false; b.textContent = 'Email the report now'; } }; });
  } catch (err) { out.innerHTML = errBox(err.message); }
};
})();
