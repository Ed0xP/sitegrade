// Rank tracking. Two free sources:
//   Search Console — your own sites, unlimited, Google's own average position, clicks and impressions.
//   SerpApi        — live Google results for any site (free plan: 250 searches a month), so competitors can be tracked too.
import { readJson, writeJson, readLines, appendLine, newId } from './store.js';
import { serp, getKey, cleanDomain, sourceStatus } from './providers.js';
import { gscConfigured, gscQueries } from './gsc.js';
import { settle, ScanError } from './net.js';

const DAY = 86400000;
const EVERY = { daily: DAY, weekly: 7 * DAY, off: Infinity };
let busy = false;
export const listProjects = () => readJson('rank-projects.json', []);
const save = list => writeJson('rank-projects.json', list);

export function saveProject(input) {
  const site = cleanDomain(input.site || '');
  if (!site || !site.includes('.')) throw new ScanError('Enter the website to track, e.g. yourbusiness.co.uk');
  const keywords = [...new Set(String(input.keywords || '').split(/[\n,]+/).map(k => k.toLowerCase().replace(/\s+/g, ' ').trim()).filter(k => k.length >= 2 && k.length <= 90))].slice(0, 500);
  if (!keywords.length) throw new ScanError('Add at least one keyword.');
  const competitors = [...new Set(String(input.competitors || '').split(/[\n,\s]+/).map(cleanDomain).filter(d => d && d.includes('.') && d !== site))].slice(0, 5);
  const list = listProjects();
  const p = list.find(x => x.id === input.id) || { id: newId(), createdAt: new Date().toISOString(), lastGsc: 0, lastSerp: 0 };
  Object.assign(p, { site, keywords, competitors, gl: /^[a-z]{2}$/.test(input.gl || '') ? input.gl : 'uk', hl: /^[a-z]{2}$/.test(input.hl || '') ? input.hl : 'en', serpEvery: EVERY[input.serpEvery] ? input.serpEvery : 'off', pages: Math.max(1, Math.min(Number(input.pages) || 1, 3)) });
  if (!list.includes(p)) list.push(p);
  if (list.length > 50) throw new ScanError('Project limit reached (50).');
  save(list); return p;
}
export function removeProject(id) { save(listProjects().filter(p => p.id !== id)); }
const touch = (id, patch) => { const l = listProjects(); const p = l.find(x => x.id === id); if (p) { Object.assign(p, patch); save(l); } };

/** Take a snapshot. sources: { gsc: bool, serp: bool } */
export async function checkProject(id, sources = { gsc: true, serp: false }) {
  const p = listProjects().find(x => x.id === id); if (!p) throw new ScanError('Project not found.');
  const at = new Date().toISOString(); const notes = []; let wrote = 0;
  if (sources.gsc && gscConfigured()) {
    const g = await settle(gscQueries(p.site, { days: 7, country: '' }));
    if (g.ok) {
      const m = new Map(g.value.map(r => [r.key.toLowerCase(), r]));
      for (const k of p.keywords) { const r = m.get(k); appendLine('ranks.jsonl', { pid: p.id, at, k, src: 'gsc', pos: r ? r.position : null, clicks: r?.clicks || 0, imp: r?.impressions || 0 }); wrote++; }
      touch(p.id, { lastGsc: Date.now() });
    } else notes.push(`Search Console: ${g.error}`);
  } else if (sources.gsc) notes.push('Search Console is not connected, so there is no free position data for this site yet.');
  if (sources.serp) {
    if (!getKey('serpapi')) notes.push('No SerpApi key, so live Google checks were skipped.');
    else {
      for (const k of p.keywords) {
        const s = await settle(serp(k, { gl: p.gl, hl: p.hl, pages: p.pages, fresh: true }));
        if (!s.ok) { notes.push(s.error); break; }
        const find = d => s.value.results.find(r => r.domain === d || r.domain.endsWith('.' + d));
        const mine = find(p.site);
        appendLine('ranks.jsonl', { pid: p.id, at, k, src: 'serp', pos: mine ? mine.position : null, url: mine?.url || null, depth: p.pages * 10, comp: Object.fromEntries(p.competitors.map(c => [c, find(c)?.position ?? null])), top: s.value.results.slice(0, 3).map(r => r.domain), feat: s.value.features });
        wrote++;
      }
      touch(p.id, { lastSerp: Date.now() });
    }
  }
  return { wrote, notes };
}

export function projectView(p) {
  const rows = readLines('ranks.jsonl').filter(r => r.pid === p.id);
  const by = new Map(p.keywords.map(k => [k, { keyword: k, gsc: [], serp: [] }]));
  for (const r of rows) by.get(r.k)?.[r.src].push(r);
  const keywords = [...by.values()].map(e => {
    const g = e.gsc[e.gsc.length - 1], gp = e.gsc[e.gsc.length - 2], s = e.serp[e.serp.length - 1], sp = e.serp[e.serp.length - 2];
    const best = [...e.gsc, ...e.serp].map(r => r.pos).filter(v => v != null);
    return {
      keyword: e.keyword,
      gsc: g ? { pos: g.pos, change: g.pos != null && gp?.pos != null ? Math.round((gp.pos - g.pos) * 10) / 10 : null, clicks: g.clicks, imp: g.imp, at: g.at } : null,
      serp: s ? { pos: s.pos, change: s.pos != null && sp?.pos != null ? sp.pos - s.pos : null, url: s.url, depth: s.depth, comp: s.comp || {}, top: s.top || [], feat: s.feat || [], at: s.at } : null,
      best: best.length ? Math.min(...best) : null,
      history: { gsc: e.gsc.slice(-60).map(r => ({ at: r.at, pos: r.pos })), serp: e.serp.slice(-60).map(r => ({ at: r.at, pos: r.pos })) },
    };
  });
  const cur = keywords.map(k => k.serp?.pos ?? k.gsc?.pos).filter(v => v != null);
  const perRun = p.keywords.length * p.pages; const runs = p.serpEvery === 'daily' ? 30 : p.serpEvery === 'weekly' ? 4.35 : 0;
  return { ...p, keywordsData: keywords, summary: { tracked: p.keywords.length, ranking: cur.length, top3: cur.filter(v => v <= 3).length, top10: cur.filter(v => v <= 10).length, avg: cur.length ? Math.round((cur.reduce((a, b) => a + b, 0) / cur.length) * 10) / 10 : null }, serpPerMonth: Math.round(perRun * runs), serpPerRun: perRun };
}

export function startRankScheduler() {
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      for (const p of listProjects()) {
        const now = Date.now();
        const wantGsc = gscConfigured() && now - (p.lastGsc || 0) >= DAY;
        const wantSerp = getKey('serpapi') && now - (p.lastSerp || 0) >= EVERY[p.serpEvery] && sourceStatus().serpLeft >= p.keywords.length * p.pages;
        if (wantGsc || wantSerp) await checkProject(p.id, { gsc: wantGsc, serp: wantSerp }).catch(() => {});
      }
    } finally { busy = false; }
  };
  setInterval(tick, 10 * 60_000).unref(); setTimeout(tick, 20_000).unref();
}
