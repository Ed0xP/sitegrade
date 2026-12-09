// Content gap: compare your page with competing pages for the same keyword and list the topics they cover that you don't.
import { safeFetch, decodeBody, settle, ScanError, friendlyError } from './net.js';
import { extract, STOP, tokenize } from './extract.js';
import { normalizeUrl } from './scanner.js';
import { serp, getKey, hostOf } from './providers.js';
import { readability } from './extra.js';

const stem = w => (w.length > 3 ? w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1') : w);
async function load(url) {
  const r = await safeFetch(url, { timeout: 15000, maxBytes: 3_000_000 });
  if (r.status !== 200) throw new ScanError(`HTTP ${r.status}`);
  const p = extract(decodeBody(r.body, r.headers.get('content-type') || ''), r.url);
  const toks = (p._tokens || []).map(stem); const terms = new Map();
  const ok = w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w);
  toks.forEach((w, i) => { if (!ok(w)) return; terms.set(w, (terms.get(w) || 0) + 1); const n = toks[i + 1]; if (n && ok(n) && n !== w) terms.set(w + ' ' + n, (terms.get(w + ' ' + n) || 0) + 1); });
  return { url: r.url, domain: hostOf(r.url), title: p.title || '', words: p.wordCount, headings: p.headings.filter(h => h.level <= 3).map(h => ({ level: h.level, text: h.text })).slice(0, 80), h2: p.headings.filter(h => h.level === 2).length, images: p.images.length, internalLinks: p.links.filter(l => l.internal).length, externalLinks: p.links.filter(l => !l.internal).length, schema: p.schemaTypes.slice(0, 6), readability: readability(p.prose || '')?.score ?? null, questions: p.questionHeadings, terms };
}

export async function contentGap({ url, keyword = '', competitors = [], gl = 'uk', hl = 'en', allowSerp = false }) {
  const mine = normalizeUrl(url); keyword = String(keyword).toLowerCase().trim().slice(0, 90);
  let urls = [...new Set(competitors.map(c => String(c || '').trim()).filter(Boolean).map(normalizeUrl))].filter(u => u !== mine).slice(0, 8);
  let fromSerp = false; let paa = [];
  if (!urls.length) {
    if (!(allowSerp && keyword && getKey('serpapi'))) throw new ScanError('Add at least one competing page to compare against (the pages that rank for your keyword).');
    const s = await serp(keyword, { gl, hl });
    urls = s.results.filter(r => r.domain !== hostOf(mine)).slice(0, 6).map(r => r.url); paa = s.peopleAlsoAsk; fromSerp = true;
  }
  const [me, ...rest] = await Promise.all([settle(load(mine)), ...urls.map(u => settle(load(u)))]);
  if (!me.ok) throw new ScanError(`Could not load your page: ${me.error}`);
  const comps = rest.map((r, i) => (r.ok ? r.value : { url: urls[i], domain: hostOf(urls[i]), error: r.error }));
  const good = comps.filter(c => !c.error);
  if (!good.length) throw new ScanError('None of the competing pages could be loaded.');
  const need = Math.max(1, Math.ceil(good.length / 2)); const kw = new Set(tokenize(keyword).map(stem));
  const df = new Map();
  for (const c of good) for (const [t, n] of c.terms) { if (n < 2 && t.includes(' ')) continue; const e = df.get(t) || { pages: 0, total: 0 }; e.pages++; e.total += n; df.set(t, e); }
  const cand = [...df].filter(([t, e]) => e.pages >= need && !t.split(' ').every(w => kw.has(w)))
    .map(([term, e]) => ({ term, pages: e.pages, avg: Math.round((e.total / good.length) * 10) / 10, yours: me.value.terms.get(term) || 0 }))
    .filter(x => x.avg >= 1.5 || x.term.includes(' '));
  const rank = (a, b) => b.pages - a.pages || (b.term.includes(' ') - a.term.includes(' ')) || b.avg - a.avg;
  const missing = cand.filter(x => x.yours === 0).sort(rank).slice(0, 40);
  const underused = cand.filter(x => x.yours > 0 && x.yours < x.avg / 3).sort(rank).slice(0, 20);
  const myHeads = me.value.headings.map(h => new Set(tokenize(h.text).map(stem).filter(w => !STOP.has(w))));
  const seen = new Set(); const subtopics = [];
  for (const c of good) for (const h of c.headings) {
    if (h.level === 1) continue;
    const t = tokenize(h.text).map(stem).filter(w => !STOP.has(w)); const key = t.join(' ');
    if (t.length < 2 || t.length > 12 || seen.has(key)) continue; seen.add(key);
    const covered = myHeads.some(s => t.filter(w => s.has(w)).length / t.length >= 0.6);
    if (!covered) subtopics.push({ text: h.text.slice(0, 140), from: c.domain });
  }
  const strip = p => { const { terms, headings, ...x } = p; return x; };
  const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  return { keyword, fromSerp, you: strip(me.value), competitors: comps.map(c => (c.error ? c : strip(c))), targetWords: med(good.map(c => c.words)), missing, underused, subtopics: subtopics.slice(0, 40), peopleAlsoAsk: paa };
}
