// Keyword research from free sources: autocomplete expansion, your own Search Console data, and optional live-SERP difficulty.
import { suggest, serp, authority, getKey } from './providers.js';
import { gscConfigured, gscQueries } from './gsc.js';
import { STOP, tokenize } from './extract.js';
import { ScanError, settle } from './net.js';

const Q = ['how', 'what', 'why', 'when', 'where', 'which', 'who', 'can', 'is', 'are', 'does', 'do', 'will', 'should'];
const PREP = ['for', 'with', 'without', 'near', 'to', 'in'];
const COMPARE = ['vs', 'versus', 'or', 'and', 'like', 'alternative'];
const BUY = ['best', 'cheap', 'top', 'review', 'price', 'cost', 'buy'];
export function intentOf(k) {
  if (/\b(buy|price|prices|cost|cheap|cheapest|deal|deals|discount|order|hire|quote|for sale|near me|delivery|shop)\b/.test(k)) return 'Transactional';
  if (/\b(best|top|review|reviews|vs|versus|compare|comparison|alternative|alternatives)\b/.test(k)) return 'Commercial';
  if (/^(how|what|why|when|where|which|who|can|is|are|does|do|will|should)\b|\b(guide|tutorial|ideas|tips|examples|meaning|definition)\b/.test(k)) return 'Informational';
  return 'General';
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { await fn(items[i++]); await new Promise(r => setTimeout(r, 60)); } })); }

export async function keywordIdeas(seedRaw, { gl = 'uk', hl = 'en', site = '' } = {}) {
  const seed = String(seedRaw || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 80);
  if (seed.length < 2) throw new ScanError('Enter a keyword to research.');
  const first = await suggest(seed, { gl, hl });   // fails fast if no suggestion source is reachable
  const jobs = [...Q.map(m => [`${m} ${seed}`, 'Questions']), ...PREP.map(m => [`${seed} ${m}`, 'Prepositions']), ...COMPARE.map(m => [`${seed} ${m}`, 'Comparisons']), ...BUY.map(m => [`${m} ${seed}`, 'Buying']), ...'abcdefghijklmnopqrstuvwxyz'.split('').map(c => [`${seed} ${c}`, 'Related'])];
  const found = new Map(); let source = first.source;
  const add = (k, group) => { if (k && k !== seed && k.length <= 90 && !found.has(k)) found.set(k, group); };
  first.items.forEach(k => add(k, 'Related'));
  await pool(jobs, 4, async ([q, group]) => { const r = await settle(suggest(q, { gl, hl })); if (r.ok) r.value.items.forEach(k => add(k, /^(how|what|why|when|where|which|who|can|is|are|does|do|will|should)\b/.test(k) ? 'Questions' : group)); });
  let gsc = null;
  if (site && gscConfigured()) {
    const g = await settle(gscQueries(site, { contains: seed }));
    if (g.ok) { gsc = new Map(g.value.map(r => [r.key, r])); for (const r of g.value) add(r.key, /^(how|what|why|when|where|which|who|can|is|are|does|do|will|should)\b/.test(r.key) ? 'Questions' : 'From your Search Console'); }
  }
  const seedToks = new Set(tokenize(seed));
  const all = [...found].map(([keyword, group]) => ({ keyword, group, intent: intentOf(keyword), words: keyword.split(' ').length, gsc: gsc?.get(keyword) || null }));
  const counts = new Map();
  for (const k of all) for (const t of new Set(tokenize(k.keyword))) if (!seedToks.has(t) && !STOP.has(t) && t.length > 2) counts.set(t, (counts.get(t) || 0) + 1);
  const clusters = [...counts].filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([term, count]) => ({ term, count }));
  all.sort((a, b) => (b.gsc?.impressions || 0) - (a.gsc?.impressions || 0) || a.keyword.localeCompare(b.keyword));
  return { seed, gl, hl, source, total: all.length, hasGsc: !!gsc, keywords: all, clusters, groups: ['Questions', 'Prepositions', 'Comparisons', 'Buying', 'Related', 'From your Search Console'].map(g => ({ group: g, count: all.filter(k => k.group === g).length })).filter(g => g.count) };
}

// Difficulty = how strong the sites on page one are. One live Google search plus one authority lookup.
export async function keywordDifficulty(keyword, { gl = 'uk', hl = 'en' } = {}) {
  const s = await serp(String(keyword).trim().slice(0, 90), { gl, hl });
  const top = s.results.slice(0, 10);
  let scored = null;
  if (getKey('opr') && top.length) { const a = await settle(authority(top.map(r => r.domain))); if (a.ok) scored = new Map(a.value.map(x => [x.domain, x])); }
  const rows = top.map(r => ({ ...r, authority: scored?.get(r.domain)?.score ?? null, referringDomains: scored?.get(r.domain)?.referringDomains ?? null }));
  const vals = rows.map(r => r.authority).filter(v => v != null);
  const difficulty = vals.length >= 3 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) : null;
  const weakest = vals.length ? Math.min(...vals) : null;
  return { keyword: s.keyword, difficulty, label: difficulty == null ? null : difficulty >= 70 ? 'Very hard' : difficulty >= 55 ? 'Hard' : difficulty >= 40 ? 'Moderate' : 'Easier', weakest, results: rows, peopleAlsoAsk: s.peopleAlsoAsk, related: s.related, features: s.features };
}
