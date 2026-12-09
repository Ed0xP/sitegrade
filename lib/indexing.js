// Index status (is each page really in Google?) and IndexNow (tell Bing and others about changes at once).
import crypto from 'node:crypto';
import { safeFetch, decodeBody, settle, ScanError, friendlyError } from './net.js';
import { normalizeUrl, parseRobots } from './scanner.js';
import { loadSitemaps, canonUrl } from './crawler.js';
import { gscConfigured, gscSite, gscInspect } from './gsc.js';
import { readJson, writeJson, newId } from './store.js';

const jobs = new Map();
const bare = h => h.toLowerCase().replace(/^www\./, '');
const fileFor = host => `index-${host.replace(/[^a-z0-9.-]/g, '')}.json`;

export async function startInspect(siteInput, urlsInput, max = 100) {
  if (!gscConfigured()) throw new ScanError('Connect Google Search Console first (see Settings).');
  if ([...jobs.values()].some(j => j.status === 'running')) throw new ScanError('An index check is already running.');
  const home = normalizeUrl(siteInput); const origin = new URL(home).origin; const host = bare(new URL(home).hostname);
  const site = await gscSite(home);
  let urls = [...new Set((urlsInput || []).map(u => canonUrl(String(u).trim())).filter(u => u && bare(new URL(u).hostname) === host))];
  let from = 'your list';
  if (!urls.length) {
    let declared = [];
    const r = await settle(safeFetch(origin + '/robots.txt', { timeout: 8000, maxBytes: 512_000 }));
    if (r.ok && r.value.status === 200) declared = parseRobots(decodeBody(r.value.body, r.value.headers.get('content-type') || '')).sitemaps;
    const sm = await loadSitemaps(origin, declared, host);
    urls = [...sm.urls]; from = 'the sitemap';
    if (!urls.length) throw new ScanError('No sitemap was found for that site. Paste the URLs to check instead.');
  }
  const total = urls.length; urls = urls.slice(0, Math.max(1, Math.min(Number(max) || 100, 500)));
  const job = { id: newId(), status: 'running', host, site, from, total, done: 0, of: urls.length, rows: [], cancel: false };
  jobs.set(job.id, job);
  (async () => {
    let i = 0; let fatal = null;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (i < urls.length && !fatal && !job.cancel) {
        const url = urls[i++];
        try { job.rows.push({ url, ...(await gscInspect(site, url)) }); }
        catch (e) { const msg = friendlyError(e); if (/quota|rate|permission|403|429/i.test(msg) && job.rows.filter(r => !r.error).length === 0) fatal = msg; job.rows.push({ url, error: msg, verdict: 'ERROR', coverage: msg }); }
        job.done++;
      }
    }));
    if (fatal && !job.rows.some(r => !r.error)) throw new ScanError(fatal);
    const out = { host, site, from, total, checkedAt: new Date().toISOString(), rows: job.rows };
    writeJson(fileFor(host), out); job.result = out; job.status = 'done';
  })().catch(e => { job.status = 'error'; job.error = e.message; }).finally(() => setTimeout(() => jobs.delete(job.id), 3600e3).unref());
  return { id: job.id, of: job.of, total, from };
}
export function inspectStatus(id) { const j = jobs.get(id); if (!j) throw new ScanError('That check has expired.'); return { status: j.status, done: j.done, of: j.of, error: j.error || null, result: j.result || null }; }
export function lastInspect(siteInput) { try { return readJson(fileFor(bare(new URL(normalizeUrl(siteInput)).hostname)), null); } catch { return null; } }

// ---- IndexNow ----
const INDEXNOW = process.env.INDEXNOW_URL || 'https://api.indexnow.org/indexnow';
export function indexNowKey() { const k = readJson('keys.json', {}); if (!k.indexnow) { k.indexnow = crypto.randomBytes(16).toString('hex'); writeJson('keys.json', k); } return k.indexnow; }
export async function indexNowStatus(siteInput) {
  const u = new URL(normalizeUrl(siteInput)); const key = indexNowKey(); const keyUrl = `${u.origin}/${key}.txt`;
  const r = await settle(safeFetch(keyUrl, { timeout: 8000, maxBytes: 2000 }));
  const verified = r.ok && r.value.status === 200 && decodeBody(r.value.body, '').trim() === key;
  return { host: u.hostname, key, keyUrl, verified };
}
export async function indexNowSubmit(siteInput, urlsInput) {
  const st = await indexNowStatus(siteInput);
  if (!st.verified) throw new ScanError(`The key file was not found at ${st.keyUrl}. Upload it first.`);
  const urls = [...new Set((urlsInput || []).map(u => canonUrl(String(u).trim())).filter(u => u && new URL(u).hostname === st.host))].slice(0, 10000);
  if (!urls.length) throw new ScanError(`Add at least one URL on ${st.host}.`);
  let res;
  try { res = await fetch(INDEXNOW, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: st.host, key: st.key, keyLocation: st.keyUrl, urlList: urls }), signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new ScanError(`Could not reach IndexNow: ${friendlyError(e)}`); }
  if (![200, 202].includes(res.status)) throw new ScanError(`IndexNow refused the request (HTTP ${res.status}).`);
  return { submitted: urls.length, accepted: res.status };
}
