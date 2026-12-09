// SiteGrade — web server and API. Run: npm start  (then open http://localhost:3000)
import './lib/env.js';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { scan, pageSpeed, normalizeUrl } from './lib/scanner.js';
import { crawl } from './lib/crawler.js';
import { ScanError, isPrivateIp } from './lib/net.js';
import { renderAvailable, renderPdf } from './lib/render.js';
import { gscConfigured, gscAccount, gscReport, gscInsights } from './lib/gsc.js';
import { startInspect, inspectStatus, lastInspect, indexNowStatus, indexNowSubmit } from './lib/indexing.js';
import { listMonitors, addMonitor, removeMonitor, runMonitor, listAlerts, startScheduler } from './lib/monitor.js';
import { sourceStatus, setKeys, authority, searchVolumes, bingDemand } from './lib/providers.js';
import { listAiProjects, saveAiProject, removeAiProject, runAiProject, aiProjectView, aiRunStatus, enginesReady, ENGINES, startAiScheduler } from './lib/aivis.js';
import { saveClient, removeClient, clientRows, shareView, sendClientReport, startClientScheduler } from './lib/clients.js';
import { lighthouseAvailable, runLighthouse } from './lib/lighthouse.js';
import { smtpConfigured } from './lib/monitor.js';
import { keywordIdeas, keywordDifficulty } from './lib/keywords.js';
import { contentGap } from './lib/content.js';
import { listProjects, saveProject, removeProject, checkProject, projectView, startRankScheduler } from './lib/ranks.js';
import { saveCrawl, lastCrawl, listSchedules, addSchedule, removeSchedule, startCrawlScheduler } from './lib/crawlstore.js';
import { aiAvailable, aiModel, suggestMeta } from './lib/ai.js';
import { emailConfigured } from './lib/monitor.js';
import { graphStatus, startDownload, startLookup, backlinkResults } from './lib/backlinks.js';
import { recordScan, historyFor, historySites, getSettings, saveSettings, readLines, writeLines, appendLine, newId } from './lib/store.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const RATE_LIMIT = Number(process.env.RATE_LIMIT) || 30;                 // scans per IP per 10 minutes
const WINDOW_MS = 10 * 60 * 1000;
const CACHE_MS = Number(process.env.CACHE_MINUTES ?? 5) * 60 * 1000;
// Number of reverse proxies in front of the app (1 for a single Nginx, Caddy or hosting platform). 0 = none.
const TRUST_HOPS = /^(true|yes)$/i.test(process.env.TRUST_PROXY || '') ? 1 : Math.max(0, Math.min(Math.floor(Number(process.env.TRUST_PROXY)) || 0, 10));
const TRUST_PROXY = TRUST_HOPS > 0;
const CORS_ORIGIN = process.env.CORS_ORIGIN || '';
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT) || 4;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';                        // required for admin pages on a public server
const LOCAL_ADMIN = process.env.LOCAL_ADMIN !== '0';                       // 0 = never grant admin by network address (set in the Docker images)
const MAX_CRAWL_PAGES = Number(process.env.MAX_CRAWL_PAGES) || 500;       // for the admin
const PUBLIC_CRAWL_PAGES = Number(process.env.PUBLIC_CRAWL_PAGES) || 50;  // for anonymous visitors
const EMBED_ORIGINS = process.env.EMBED_ORIGINS || '*';                   // sites allowed to embed the lead widget

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const hits = new Map(); const cache = new Map(); const jobs = new Map();
let running = 0;

function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) {
    // Each proxy appends the address it saw, so the entries on the right are the trustworthy ones.
    // Anything further left was supplied by the visitor and can be faked.
    const chain = String(req.headers['x-forwarded-for']).split(',').map(x => x.trim()).filter(Boolean);
    const ip = chain[Math.max(0, chain.length - TRUST_HOPS)];
    if (ip) return ip;
  }
  return (req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}
function limit(req, bucket, max) {
  const key = bucket + ':' + clientIp(req); const now = Date.now();
  const list = (hits.get(key) || []).filter(t => now - t < WINDOW_MS);
  list.push(now); hits.set(key, list);
  if (list.length > max) throw new HttpError(429, 'Too many requests from your address. Please wait a few minutes.');
}
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of hits) if (!list.some(t => now - t < WINDOW_MS)) hits.delete(k);
  for (const [k, v] of cache) if (now - v.t > CACHE_MS) cache.delete(k);
  for (const [k, j] of jobs) if (j.finishedAt && now - j.finishedAt > 60 * 60 * 1000) jobs.delete(k);
}, 60_000).unref();

// Admin = someone allowed to see leads, history, monitors and settings.
// With ADMIN_TOKEN set, the token is required. Without it, only requests from this machine or
// the local network are admins, and never when the app sits behind a reverse proxy.
function isAdmin(req) {
  const tok = req.headers['x-admin-token'];
  if (ADMIN_TOKEN) {
    if (typeof tok !== 'string') return false;
    const a = crypto.createHash('sha256').update(tok).digest(); const b = crypto.createHash('sha256').update(ADMIN_TOKEN).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!LOCAL_ADMIN || TRUST_PROXY || req.headers['x-forwarded-for'] || req.headers.forwarded) return false;
  const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!net.isIP(ip) || !isPrivateIp(ip)) return false;
  const host = String(req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return host === 'localhost' || net.isIP(host) !== 0;   // a hostname here would allow DNS-rebinding tricks
}
const needAdmin = req => { if (!isAdmin(req)) throw new HttpError(401, ADMIN_TOKEN ? 'Enter the admin token to continue.' : LOCAL_ADMIN ? 'This page is only available from the computer running the scanner. Set ADMIN_TOKEN to use it remotely.' : 'Set ADMIN_TOKEN to use this page. See docs/CONFIGURATION.md.'); };

function sameOrigin(req) {
  const o = req.headers.origin; if (!o) return;
  let h; try { h = new URL(o).host; } catch { throw new HttpError(403, 'Bad origin.'); }
  if (h !== req.headers.host) throw new HttpError(403, 'Cross-site requests are not allowed.');
}

async function body(req, max = 20_000) {
  if (!/application\/json/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send JSON.');
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new HttpError(413, 'That upload is too large.'); chunks.push(c); }
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* fall through */ }
  throw new HttpError(400, 'Invalid JSON.');
}

function send(res, status, data, type = 'application/json; charset=utf-8', extra = {}) {
  const headers = { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN', 'cache-control': 'no-store', ...extra };
  if (CORS_ORIGIN) headers['access-control-allow-origin'] = CORS_ORIGIN;
  for (const k of Object.keys(headers)) if (headers[k] == null) delete headers[k];
  res.writeHead(status, headers);
  res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
}

async function cached(key, fn, fresh) {
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.t < CACHE_MS) return { ...hit.data, cached: true };
  const data = await fn();
  cache.set(key, { t: Date.now(), data });
  return data;
}
async function heavy(fn) {
  if (running >= MAX_CONCURRENT) throw new HttpError(503, 'The scanner is busy. Please try again in a moment.');
  running++;
  try { return await fn(); } finally { running--; }
}

function scanOptions(q) {
  return { keyword: (q.get('keyword') || '').trim().slice(0, 80), local: q.get('local') === '1', render: q.get('render') === '1' };
}
const scanKey = (url, o) => `scan:${url.trim().toLowerCase()}|${o.keyword.toLowerCase()}|${o.local ? 1 : 0}|${o.render ? 1 : 0}`;
async function doScan(url, o, fresh) {
  return cached(scanKey(url, o), async () => { const r = await scan(url, o); try { recordScan(r, 'manual'); } catch (e) { console.error('history:', e.message); } return r; }, fresh);
}

const validEmail = e => typeof e === 'string' && e.length <= 200 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(e);
const csv = rows => rows.map(r => r.map(v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');

const routes = {
  'GET /health': async () => ({ ok: true }),

  'GET /api/config': async (req) => {
    const admin = isAdmin(req);
    return { admin, tokenRequired: !!ADMIN_TOKEN, render: await renderAvailable(), gsc: gscConfigured(), gscAccount: admin ? gscAccount() : null, psiKey: !!process.env.PSI_API_KEY, maxCrawl: admin ? MAX_CRAWL_PAGES : PUBLIC_CRAWL_PAGES, alertWebhook: !!process.env.ALERT_WEBHOOK, emailAlerts: emailConfigured(), smtp: smtpConfigured(), lighthouse: await lighthouseAvailable(), publicUrl: process.env.PUBLIC_URL || '', ai: admin ? await aiAvailable() : false, aiModel: aiModel(), settings: getSettings() };
  },

  'GET /api/scan': async (req, q) => {
    const url = q.get('url'); if (!url) throw new HttpError(400, 'Add ?url=https://example.com');
    limit(req, 'scan', RATE_LIMIT);
    const o = scanOptions(q);
    if (o.render && !(await renderAvailable())) o.render = false;
    return heavy(() => doScan(url, o, q.get('fresh') === '1'));
  },

  'GET /api/pagespeed': async (req, q) => {
    const url = q.get('url'); if (!url) throw new HttpError(400, 'Add ?url=');
    limit(req, 'scan', RATE_LIMIT);
    const strategy = q.get('strategy') === 'desktop' ? 'desktop' : 'mobile';
    return heavy(() => cached(`psi:${strategy}:${url.trim().toLowerCase()}`, () => pageSpeed(url, strategy)));
  },

  'GET /api/report.pdf': async (req, q, res) => {
    const url = q.get('url'); if (!url) throw new HttpError(400, 'Add ?url=');
    if (!(await renderAvailable())) throw new HttpError(501, 'PDF export needs Chrome rendering. Run "npm run setup-render", or use Print → Save as PDF in your browser.');
    limit(req, 'scan', RATE_LIMIT);
    const target = normalizeUrl(url);
    const local = new URL(`http://127.0.0.1:${PORT}/`);
    local.searchParams.set('url', target); local.searchParams.set('pdf', '1');
    for (const k of ['keyword', 'local', 'render']) if (q.get(k)) local.searchParams.set(k, q.get(k));
    const pdf = await heavy(() => renderPdf(local.href));
    const name = new URL(target).hostname.replace(/[^a-z0-9.-]/gi, '');
    send(res, 200, pdf, 'application/pdf', { 'content-disposition': `attachment; filename="seo-report-${name}.pdf"` });
  },

  // ---- site crawl ----
  'POST /api/crawl': async (req) => {
    sameOrigin(req);
    const b = await body(req);
    const admin = isAdmin(req);
    if (!admin) limit(req, 'crawl', 4);
    const url = normalizeUrl(b.url);
    if ([...jobs.values()].filter(j => j.status === 'running').length >= 2) throw new HttpError(503, 'Two crawls are already running. Try again when one finishes.');
    const max = Math.max(1, Math.min(Number(b.max) || 50, admin ? MAX_CRAWL_PAGES : PUBLIC_CRAWL_PAGES));
    const job = { id: newId(), url, status: 'running', startedAt: Date.now(), progress: { crawled: 0, queued: 0, max, current: 'Starting…' }, cancel: false };
    jobs.set(job.id, job);
    const render = b.render === true && admin && (await renderAvailable());
    crawl(url, { maxPages: max, render }, { progress: p => { job.progress = p; }, cancelled: () => job.cancel })
      .then(result => { try { result = saveCrawl(result); } catch (e) { console.error('crawl store:', e.message); } job.status = 'done'; job.result = result; }, e => { job.status = 'error'; job.error = e instanceof ScanError ? e.message : 'The crawl failed unexpectedly.'; if (!(e instanceof ScanError)) console.error(e); })
      .finally(() => { job.finishedAt = Date.now(); });
    return { id: job.id, max };
  },
  'GET /api/crawl': async (req, q) => {
    const j = jobs.get(q.get('id') || ''); if (!j) throw new HttpError(404, 'That crawl has expired. Start a new one.');
    return { id: j.id, url: j.url, status: j.status, progress: j.progress, error: j.error || null, result: j.status === 'done' ? j.result : null };
  },
  'POST /api/crawl/cancel': async (req) => { sameOrigin(req); const b = await body(req); const j = jobs.get(String(b.id || '')); if (j) j.cancel = true; return { ok: true }; },

  // ---- history and monitoring (admin) ----
  'GET /api/history': async (req, q) => { needAdmin(req); const url = q.get('url'); return url ? { entries: historyFor(url) } : { sites: historySites() }; },
  'GET /api/monitors': async (req) => { needAdmin(req); return { monitors: listMonitors(), alerts: listAlerts() }; },
  'POST /api/monitors': async (req) => {
    needAdmin(req); sameOrigin(req);
    const b = await body(req);
    const m = addMonitor({ url: normalizeUrl(b.url), frequency: b.frequency, keyword: b.keyword, local: b.local });
    runMonitor(m.id).catch(() => {});
    return { monitor: m };
  },
  'POST /api/monitors/run': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req); const entry = await heavy(() => runMonitor(String(b.id || ''))); return { entry }; },
  'DELETE /api/monitors': async (req, q) => { needAdmin(req); sameOrigin(req); return { ok: removeMonitor(q.get('id') || '') }; },

  // ---- leads ----
  'POST /api/lead': async (req) => {
    sameOrigin(req); limit(req, 'lead', 10);
    const b = await body(req);
    if (!validEmail(b.email)) throw new HttpError(422, 'Enter a valid email address.');
    if (b.consent !== true) throw new HttpError(422, 'Please tick the consent box.');
    const url = normalizeUrl(b.url);
    const hit = cache.get(scanKey(url, { keyword: '', local: false, render: false }))?.data;
    const lead = { id: newId(), at: new Date().toISOString(), email: b.email.trim(), name: String(b.name || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 80), url, score: hit?.score ?? null, grade: hit?.grade ?? null, consent: getSettings().consentText };
    appendLine('leads.jsonl', lead);
    const hook = process.env.LEAD_WEBHOOK;
    if (hook) { const text = `New SEO lead: ${lead.email} — ${lead.url} (score ${lead.score ?? '?'})`; fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, content: text, lead }), signal: AbortSignal.timeout(8000) }).catch(() => {}); }
    return { ok: true, report: '/?url=' + encodeURIComponent(url) };
  },
  'GET /api/leads': async (req) => { needAdmin(req); return { leads: readLines('leads.jsonl').reverse() }; },
  'GET /api/leads.csv': async (req, q, res) => {
    needAdmin(req);
    const rows = [['Date', 'Email', 'Name', 'Website', 'Score', 'Grade', 'Consent wording'], ...readLines('leads.jsonl').map(l => [l.at, l.email, l.name, l.url, l.score, l.grade, l.consent])];
    send(res, 200, csv(rows), 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="seo-leads.csv"' });
  },
  'DELETE /api/leads': async (req, q) => { needAdmin(req); sameOrigin(req); const id = q.get('id'); const all = readLines('leads.jsonl'); writeLines('leads.jsonl', all.filter(l => l.id !== id)); return { ok: true }; },

  // ---- settings and Search Console (admin) ----
  'POST /api/settings': async (req) => { needAdmin(req); sameOrigin(req); try { return { settings: saveSettings(await body(req, 600_000)) }; } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(422, e.message); } },
  'GET /api/gsc': async (req, q) => { needAdmin(req); if (!gscConfigured()) throw new HttpError(501, 'Search Console is not set up yet.'); return cached('gsc:' + q.get('url'), () => gscReport(normalizeUrl(q.get('url')))); },
};

Object.assign(routes, {
  // ---- data sources (admin) ----
  'GET /api/sources': async (req) => { needAdmin(req); return { ...sourceStatus(), gsc: gscConfigured(), graph: graphStatus() }; },
  'POST /api/sources': async (req) => { needAdmin(req); sameOrigin(req); try { setKeys(await body(req)); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(422, e.message); } return sourceStatus(); },

  // ---- keyword research (admin: uses your quotas) ----
  'GET /api/keywords': async (req, q) => { needAdmin(req); return cached(`kw:${q.get('seed')}|${q.get('gl')}|${q.get('hl')}|${q.get('site')}`.toLowerCase(), () => keywordIdeas(q.get('seed'), { gl: q.get('gl') || 'uk', hl: q.get('hl') || 'en', site: q.get('site') || '' })); },
  'GET /api/keywords/difficulty': async (req, q) => { needAdmin(req); return keywordDifficulty(q.get('keyword') || '', { gl: q.get('gl') || 'uk', hl: q.get('hl') || 'en' }); },

  // ---- rank tracking (admin) ----
  'GET /api/rank': async (req) => { needAdmin(req); return { projects: listProjects().map(projectView), sources: { ...sourceStatus(), gsc: gscConfigured() } }; },
  'POST /api/rank': async (req) => { needAdmin(req); sameOrigin(req); const p = saveProject(await body(req, 60_000)); checkProject(p.id, { gsc: true, serp: false }).catch(() => {}); return { project: p }; },
  'DELETE /api/rank': async (req, q) => { needAdmin(req); sameOrigin(req); removeProject(q.get('id') || ''); return { ok: true }; },
  'POST /api/rank/check': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req); return checkProject(String(b.id || ''), { gsc: true, serp: b.serp === true }); },

  // ---- backlinks (admin) ----
  'GET /api/backlinks/authority': async (req, q) => { needAdmin(req); return { domains: await authority((q.get('domains') || '').split(',')) }; },
  'GET /api/backlinks/graph': async (req, q) => { needAdmin(req); return { ...graphStatus(), ...(q.get('domains') ? backlinkResults(q.get('domains').split(',')) : {}) }; },
  'POST /api/backlinks/download': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req); return startDownload(b.release); },
  'POST /api/backlinks/lookup': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req); return startLookup(Array.isArray(b.domains) ? b.domains.map(String) : []); },

  // ---- search volumes (admin; DataForSEO is paid, Bing is free) ----
  'POST /api/keywords/volumes': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req, 200_000); const list = Array.isArray(b.keywords) ? b.keywords.map(String) : []; return b.source === 'bing' ? { rows: await bingDemand(list, { gl: b.gl || 'uk' }) } : searchVolumes(list, { gl: b.gl || 'uk' }); },

  // ---- AI visibility (admin) ----
  'GET /api/aivis': async (req) => { needAdmin(req); return { projects: listAiProjects().map(aiProjectView), ready: enginesReady(), labels: ENGINES, run: aiRunStatus(), ollama: await aiAvailable() }; },
  'POST /api/aivis': async (req) => { needAdmin(req); sameOrigin(req); return { project: saveAiProject(await body(req, 60_000)) }; },
  'DELETE /api/aivis': async (req, q) => { needAdmin(req); sameOrigin(req); removeAiProject(q.get('id') || ''); return { ok: true }; },
  'POST /api/aivis/run': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req); return { run: runAiProject(String(b.id || '')) }; },

  // ---- clients, share links and emailed reports ----
  'GET /api/clients': async (req) => { needAdmin(req); return { clients: clientRows() }; },
  'POST /api/clients': async (req) => { needAdmin(req); sameOrigin(req); return { client: saveClient(await body(req, 60_000)) }; },
  'DELETE /api/clients': async (req, q) => { needAdmin(req); sameOrigin(req); removeClient(q.get('id') || ''); return { ok: true }; },
  'POST /api/clients/report': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req); return heavy(() => sendClientReport(String(b.id || ''), PORT)); },
  'GET /api/share': async (req, q) => { limit(req, 'share', 120); return shareView(q.get('token') || ''); },

  // ---- local Lighthouse (admin) ----
  'GET /api/lighthouse': async (req, q) => { needAdmin(req); return heavy(() => runLighthouse(q.get('url') || '', q.get('strategy') === 'desktop' ? 'desktop' : 'mobile')); },

  // ---- saved crawls and scheduled crawls (admin) ----
  'GET /api/crawl/last': async (req, q) => { needAdmin(req); return { result: lastCrawl(q.get('site') || ''), schedules: listSchedules() }; },
  'POST /api/crawl/schedule': async (req) => { needAdmin(req); sameOrigin(req); try { return { schedule: addSchedule(await body(req)) }; } catch (e) { if (e instanceof HttpError || e instanceof ScanError) throw e; throw new HttpError(422, e.message); } },
  'DELETE /api/crawl/schedule': async (req, q) => { needAdmin(req); sameOrigin(req); removeSchedule(q.get('id') || ''); return { ok: true }; },

  // ---- bulk audit ----
  'POST /api/bulk': async (req) => {
    sameOrigin(req); const b = await body(req, 100_000); const admin = isAdmin(req); if (!admin) limit(req, 'crawl', 4);
    const urls = [...new Set((Array.isArray(b.urls) ? b.urls : []).map(u => { try { return normalizeUrl(u); } catch { return null; } }).filter(Boolean))].slice(0, admin ? 200 : 20);
    if (!urls.length) throw new HttpError(422, 'Paste at least one web address.');
    if ([...bulk.values()].some(j => j.status === 'running')) throw new HttpError(503, 'A bulk audit is already running.');
    const opts = { keyword: String(b.keyword || '').trim().slice(0, 80), local: false, render: false };
    const job = { id: newId(), status: 'running', done: 0, of: urls.length, rows: [], cancel: false }; bulk.set(job.id, job);
    (async () => {
      let i = 0;
      await Promise.all(Array.from({ length: 2 }, async () => {
        while (i < urls.length && !job.cancel) {
          const u = urls[i++];
          try { const r = await doScan(u, opts, false); job.rows.push({ url: u, finalUrl: r.finalUrl, score: r.score, grade: r.grade, cats: Object.fromEntries(r.categories.filter(c => c.score != null).map(c => [c.id, c.score])), fails: r.checks.filter(c => c.status === 'fail').length, warns: r.checks.filter(c => c.status === 'warn').length, top: r.recommendations.slice(0, 3).map(x => x.title), title: r.page.title || '', words: r.page.wordCount, ttfb: r.http.ttfb }); }
          catch (e) { job.rows.push({ url: u, error: e instanceof ScanError ? e.message : 'Scan failed.' }); }
          job.done++;
        }
      }));
      job.status = 'done'; setTimeout(() => bulk.delete(job.id), 3600e3).unref();
    })();
    return { id: job.id, of: job.of };
  },
  'GET /api/bulk': async (req, q) => { const j = bulk.get(q.get('id') || ''); if (!j) throw new HttpError(404, 'That bulk audit has expired.'); return { status: j.status, done: j.done, of: j.of, rows: j.rows }; },
  'POST /api/bulk/cancel': async (req) => { sameOrigin(req); const b = await body(req); const j = bulk.get(String(b.id || '')); if (j) j.cancel = true; return { ok: true }; },

  // ---- local AI suggestions (admin; needs Ollama running on this machine) ----
  'POST /api/ai/meta': async (req) => { needAdmin(req); sameOrigin(req); return suggestMeta(await body(req, 20_000)); },

  // ---- index status, IndexNow and Search Console insights (admin) ----
  'POST /api/index/inspect': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req, 200_000); return startInspect(b.site, Array.isArray(b.urls) ? b.urls : [], b.max); },
  'GET /api/index/inspect': async (req, q) => { needAdmin(req); return q.get('id') ? inspectStatus(q.get('id')) : { result: lastInspect(q.get('site') || '') }; },
  'GET /api/indexnow': async (req, q) => { needAdmin(req); return indexNowStatus(q.get('site') || ''); },
  'POST /api/indexnow': async (req) => { needAdmin(req); sameOrigin(req); const b = await body(req, 600_000); return indexNowSubmit(b.site, Array.isArray(b.urls) ? b.urls : []); },
  'GET /api/insights': async (req, q) => { needAdmin(req); if (!gscConfigured()) throw new HttpError(501, 'Connect Google Search Console first (see Settings).'); return cached('ins:' + (q.get('site') || '').toLowerCase(), () => gscInsights(q.get('site') || '')); },

  // ---- content gap (public, rate limited; automatic competitor lookup only for the admin) ----
  'POST /api/content': async (req) => { sameOrigin(req); limit(req, 'scan', RATE_LIMIT); const b = await body(req); return heavy(() => contentGap({ url: b.url, keyword: b.keyword || '', competitors: Array.isArray(b.competitors) ? b.competitors : [], gl: b.gl || 'uk', hl: b.hl || 'en', allowSerp: isAdmin(req) })); },
});

const bulk = new Map();
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    const handler = routes[`${req.method} ${u.pathname}`];
    if (handler) {
      const out = await handler(req, u.searchParams, res);
      if (!res.writableEnded && out !== undefined) send(res, 200, out);
      return;
    }
    if (req.method === 'GET') {
      const file = u.pathname === '/' ? '/index.html' : u.pathname === '/widget' ? '/widget.html' : /^\/share\/[a-f0-9]{36}$/.test(u.pathname) ? '/share.html' : u.pathname;
      if (/^\/[\w-]+\.(html|js|css|svg)$/.test(file)) {
        const data = await readFile(path.join(PUBLIC_DIR, file)).catch(() => null);
        if (data) {
          const widget = file === '/widget.html';
          return send(res, 200, data, TYPES[path.extname(file)], { 'cache-control': 'no-cache', 'x-frame-options': widget ? null : 'SAMEORIGIN', 'content-security-policy': widget ? `frame-ancestors ${EMBED_ORIGINS}` : null, 'access-control-allow-origin': file === '/embed.js' ? '*' : (CORS_ORIGIN || null) });
        }
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    if (e instanceof ScanError) return send(res, 422, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Stop the other program or start with a different port: PORT=3001 npm start`);
  else console.error(e.message);
  process.exit(1);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });

server.listen(PORT, HOST, () => {
  console.log(`SiteGrade running at http://localhost:${PORT}`);
  if (ADMIN_TOKEN && ADMIN_TOKEN.length < 16) console.log('Warning: ADMIN_TOKEN is short. Use at least 16 random characters.');
  if (!ADMIN_TOKEN) console.log(LOCAL_ADMIN
    ? 'Private tabs (leads, monitoring, rankings, settings) are open to this computer and your local network. Set ADMIN_TOKEN before putting it online.'
    : 'ADMIN_TOKEN is not set, so the private tabs (leads, monitoring, rankings, settings) are switched off. Set ADMIN_TOKEN to use them.');
  if (process.env.ALLOW_PRIVATE === '1') console.log('ALLOW_PRIVATE=1: local and private-network addresses can be scanned. Do not use this setting on a public server.');
});
startScheduler();
startRankScheduler();
startCrawlScheduler();
startAiScheduler();
startClientScheduler(PORT);
