// Scheduled re-scans with alerts when a site gets worse.
import { scan } from './scanner.js';
import { friendlyError, safeFetch } from './net.js';
import { readJson, writeJson, readLines, appendLine, recordScan, historyFor, newId } from './store.js';

const EVERY = { daily: 86400000, weekly: 7 * 86400000, monthly: 30 * 86400000 };
const CRITICAL = { indexable: 'Page is no longer indexable', status: 'Page returns an error', https: 'HTTPS stopped working', 'http-redirect': 'HTTP no longer redirects to HTTPS', robots: 'robots.txt blocks the site', title: 'Title tag is missing', sitemap: 'XML sitemap is missing', viewport: 'Mobile viewport tag is missing', mixed: 'Mixed content appeared', 'ssl-expiry': 'SSL certificate problem', 'broken-links': 'Broken links appeared', 'ai-search-bots': 'AI search crawlers are now blocked' };
let busy = false;

export const listMonitors = () => readJson('monitors.json', []);
const save = list => writeJson('monitors.json', list);
export const listAlerts = () => readLines('alerts.jsonl').slice(-200).reverse();

export function addMonitor({ url, frequency = 'weekly', keyword = '', local = false }) {
  const list = listMonitors();
  if (list.length >= 100) throw new Error('Monitor limit reached (100).');
  const m = { id: newId(), url, frequency: EVERY[frequency] ? frequency : 'weekly', keyword: String(keyword || '').slice(0, 80), local: !!local, createdAt: new Date().toISOString(), lastRun: null, lastScore: null, lastError: null, nextRun: Date.now() };
  list.push(m); save(list);
  return m;
}
export function removeMonitor(id) { const list = listMonitors(); const next = list.filter(m => m.id !== id); save(next); return next.length !== list.length; }

let mailer;
async function email(subject, text) {
  if (!process.env.SMTP_URL || !process.env.ALERT_EMAIL) return;
  try {
    if (mailer === undefined) mailer = (await import('nodemailer')).default.createTransport(process.env.SMTP_URL);
    await mailer.sendMail({ from: process.env.SMTP_FROM || process.env.ALERT_EMAIL, to: process.env.ALERT_EMAIL, subject, text });
  } catch (e) { console.error('Email alert failed:', e.message); }
}
export const emailConfigured = () => !!(process.env.SMTP_URL && process.env.ALERT_EMAIL);
export const smtpConfigured = () => !!process.env.SMTP_URL;
export async function sendMail(msg) {
  if (!process.env.SMTP_URL) throw new Error('Email is not set up. Start the scanner with SMTP_URL set.');
  if (mailer === undefined) mailer = (await import('nodemailer')).default.createTransport(process.env.SMTP_URL);
  return mailer.sendMail({ from: process.env.SMTP_FROM || process.env.ALERT_EMAIL || 'reports@localhost', ...msg });
}
export const raiseAlert = a => alert(a);
async function alert(a) {
  const entry = { id: newId(), at: new Date().toISOString(), ...a };
  appendLine('alerts.jsonl', entry, 2000);
  email(`SEO alert: ${a.url}`, `${a.message}\n\n${a.url}\n${entry.at}`);
  const hook = process.env.ALERT_WEBHOOK;
  if (hook) {
    const text = `SEO alert for ${a.url}: ${a.message}`;
    try { await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(8000) }); } catch { /* webhook is best-effort */ }
  }
}

export async function runMonitor(id) {
  const list = listMonitors(); const m = list.find(x => x.id === id);
  if (!m) throw new Error('Monitor not found.');
  const update = patch => { const cur = listMonitors(); const i = cur.findIndex(x => x.id === id); if (i >= 0) { Object.assign(cur[i], patch); save(cur); } };
  const nextRun = Date.now() + EVERY[m.frequency];
  try {
    const report = await scan(m.url, { keyword: m.keyword, local: m.local });
    const prev = historyFor(report.finalUrl).pop();
    const entry = recordScan(report, 'monitor');
    update({ lastRun: entry.at, lastScore: entry.score, lastGrade: entry.grade, lastError: null, nextRun });
    if (prev) {
      const drop = prev.score - entry.score;
      const newFails = entry.fails.filter(f => !prev.fails.includes(f) && CRITICAL[f]);
      if (newFails.length) await alert({ url: report.finalUrl, type: 'critical', message: newFails.map(f => CRITICAL[f]).join('; ') + '.', from: prev.score, to: entry.score });
      else if (drop >= 5) await alert({ url: report.finalUrl, type: 'drop', message: `Score dropped from ${prev.score} to ${entry.score}.`, from: prev.score, to: entry.score });
      else if (drop <= -5) await alert({ url: report.finalUrl, type: 'gain', message: `Score improved from ${prev.score} to ${entry.score}.`, from: prev.score, to: entry.score });
      if (prev.snap && entry.snap) {
        const a = prev.snap, b = entry.snap; const ch = []; const q = s => `“${String(s).slice(0, 70)}”`;
        if (a.title !== b.title) ch.push(`Title changed from ${q(a.title)} to ${q(b.title)}`);
        if (a.description !== b.description) ch.push(b.description ? 'Meta description changed' : 'Meta description was removed');
        if (a.h1 !== b.h1) ch.push(`H1 changed from ${q(a.h1)} to ${q(b.h1)}`);
        if (a.canonical !== b.canonical) ch.push(`Canonical changed to ${b.canonical || 'nothing'}`);
        if (prev.words >= 100 && entry.words < prev.words * 0.6) ch.push(`Page text shrank from ${prev.words} to ${entry.words} words`);
        if (ch.length) await alert({ url: report.finalUrl, type: 'change', message: ch.join('. ') + '.' });
      }
    }
    return entry;
  } catch (e) {
    const msg = friendlyError(e);
    if (!m.lastError) await alert({ url: m.url, type: 'critical', message: `The scheduled scan failed: ${msg}` });
    update({ lastRun: new Date().toISOString(), lastError: msg, nextRun });
    throw e;
  }
}

// Uptime: a light request to every monitored page every five minutes. Two failures in a row count as down.
async function pingAll() {
  const list = listMonitors(); let dirty = false;
  for (const m of list) {
    let ok = false, why = '';
    try { const r = await safeFetch(m.url, { timeout: 12000, readBody: false }); ok = r.status < 500; why = `HTTP ${r.status}`; } catch (e) { why = friendlyError(e); }
    m.pings = (m.pings || 0) + 1; if (!ok) m.pingFails = (m.pingFails || 0) + 1;
    m.failStreak = ok ? 0 : (m.failStreak || 0) + 1; dirty = true;
    if (!ok && m.failStreak === 2 && !m.downSince) { m.downSince = Date.now(); await alert({ url: m.url, type: 'critical', message: `The page is down (${why}).` }); }
    if (ok && m.downSince) { const mins = Math.max(1, Math.round((Date.now() - m.downSince) / 60000)); m.downSince = null; await alert({ url: m.url, type: 'gain', message: `Back up after about ${mins} ${mins === 1 ? 'minute' : 'minutes'}.` }); }
  }
  if (dirty) { const cur = listMonitors(); for (const c of cur) { const m = list.find(x => x.id === c.id); if (m) Object.assign(c, { pings: m.pings, pingFails: m.pingFails || 0, failStreak: m.failStreak, downSince: m.downSince || null }); } save(cur); }
}
export const pingNow = pingAll;

export function startScheduler() {
  setInterval(() => pingAll().catch(() => {}), Number(process.env.UPTIME_MINUTES || 5) * 60_000).unref();
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { for (const m of listMonitors()) if (!m.nextRun || Date.now() >= m.nextRun) await runMonitor(m.id).catch(() => {}); }
    finally { busy = false; }
  };
  setInterval(tick, 60_000).unref();
  setTimeout(tick, 5_000).unref();
}
