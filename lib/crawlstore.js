// Keeps the last crawl of each site, compares each new crawl with the one before, and runs scheduled crawls.
import { crawl } from './crawler.js';
import { readJson, writeJson, newId } from './store.js';
import { raiseAlert } from './monitor.js';
import { normalizeUrl } from './scanner.js';

const DAY = 86400000; const EVERY = { daily: DAY, weekly: 7 * DAY, monthly: 30 * DAY };
const hostOf = u => new URL(u).hostname.replace(/^www\./, '').toLowerCase().replace(/[^a-z0-9.-]/g, '');
const fileFor = host => `crawl-${host}.json`;
const keysOf = r => new Set(r.issues.flatMap(i => i.rows.map(x => i.id + '\n' + x.url)));

export function saveCrawl(result) {
  const host = hostOf(result.origin); const store = readJson(fileFor(host), { history: [] }); const prev = store.last;
  if (prev && !result.cancelled) {
    const before = keysOf(prev), after = keysOf(result); const title = Object.fromEntries([...prev.issues, ...result.issues].map(i => [i.id, { title: i.title, severity: i.severity }]));
    const row = k => { const [id, url] = k.split('\n'); return { id, url, ...title[id] }; };
    const rank = { error: 0, warning: 1, notice: 2 }; const sort = a => a.sort((x, y) => rank[x.severity] - rank[y.severity]);
    const added = sort([...after].filter(k => !before.has(k)).map(row)), fixed = sort([...before].filter(k => !after.has(k)).map(row));
    result.diff = { since: prev.crawledAt, scoreBefore: prev.score, newCount: added.length, fixedCount: fixed.length, newErrors: added.filter(x => x.severity === 'error').length, added: added.slice(0, 200), fixed: fixed.slice(0, 200), pagesBefore: prev.counts.html };
  }
  if (!result.cancelled) {
    store.history = [...(store.history || []), { at: result.crawledAt, score: result.score, errors: result.totals.errors, warnings: result.totals.warnings, pages: result.counts.html }].slice(-30);
    store.last = result; result.history = store.history; writeJson(fileFor(host), store);
  }
  return result;
}
export function lastCrawl(site) { try { const s = readJson(fileFor(hostOf(normalizeUrl(site))), null); return s?.last ? { ...s.last, history: s.history } : null; } catch { return null; } }

export const listSchedules = () => readJson('crawl-schedules.json', []);
export function addSchedule({ site, max = 100, every = 'weekly' }) {
  const url = normalizeUrl(site); const list = listSchedules().filter(s => hostOf(s.site) !== hostOf(url));
  if (list.length >= 20) throw new Error('Schedule limit reached (20).');
  const s = { id: newId(), site: new URL(url).origin, max: Math.max(1, Math.min(Number(max) || 100, 2000)), every: EVERY[every] ? every : 'weekly', lastRun: Date.now() };
  list.push(s); writeJson('crawl-schedules.json', list); return s;
}
export function removeSchedule(id) { writeJson('crawl-schedules.json', listSchedules().filter(s => s.id !== id)); }

let busy = false;
export function startCrawlScheduler() {
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      for (const s of listSchedules()) {
        if (Date.now() - (s.lastRun || 0) < EVERY[s.every]) continue;
        const list = listSchedules(); const cur = list.find(x => x.id === s.id); if (cur) { cur.lastRun = Date.now(); writeJson('crawl-schedules.json', list); }
        try {
          const r = saveCrawl(await crawl(s.site, { maxPages: s.max }));
          if (r.diff?.newErrors) await raiseAlert({ url: s.site, type: 'critical', message: `Scheduled crawl found ${r.diff.newErrors} new ${r.diff.newErrors === 1 ? 'error' : 'errors'} (site health ${r.diff.scoreBefore} → ${r.score}).` });
          else if (r.diff && r.score <= r.diff.scoreBefore - 5) await raiseAlert({ url: s.site, type: 'drop', message: `Site health dropped from ${r.diff.scoreBefore} to ${r.score} in the scheduled crawl.` });
        } catch (e) { await raiseAlert({ url: s.site, type: 'critical', message: `The scheduled crawl failed: ${e.message}` }); }
      }
    } finally { busy = false; }
  };
  setInterval(tick, 30 * 60_000).unref(); setTimeout(tick, 45_000).unref();
}
