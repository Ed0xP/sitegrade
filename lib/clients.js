// Clients: a group of pages with a private share link and optional scheduled reports by email.
import crypto from 'node:crypto';
import { readJson, writeJson, newId, historyFor, recordScan, getSettings } from './store.js';
import { scan, normalizeUrl } from './scanner.js';
import { lastCrawl } from './crawlstore.js';
import { sendMail, smtpConfigured } from './monitor.js';
import { renderAvailable, renderPdf } from './render.js';
import { ScanError, settle } from './net.js';

const EVERY = { weekly: 7, monthly: 30 };
export const listClients = () => readJson('clients.json', []);
const save = l => writeJson('clients.json', l);
export function saveClient(input) {
  const name = String(input.name || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80); if (name.length < 2) throw new ScanError('Enter the client’s name.');
  const urls = [...new Set(String(input.urls || '').split(/[\n,\s]+/).filter(Boolean).map(u => { try { return normalizeUrl(u); } catch { return null; } }).filter(Boolean))].slice(0, 10);
  if (!urls.length) throw new ScanError('Add at least one page to report on.');
  const email = String(input.email || '').trim(); if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) throw new ScanError('That email address does not look right.');
  const list = listClients(); const c = list.find(x => x.id === input.id) || { id: newId(), token: crypto.randomBytes(18).toString('hex'), createdAt: new Date().toISOString(), lastReport: Date.now() };
  Object.assign(c, { name, urls, email, every: EVERY[input.every] ? input.every : 'off' });
  if (!list.includes(c)) list.push(c); if (list.length > 100) throw new ScanError('Client limit reached (100).');
  save(list); return c;
}
export function removeClient(id) { save(listClients().filter(c => c.id !== id)); }

function pageRows(c) {
  return c.urls.map(url => { const h = historyFor(url); const l = h[h.length - 1]; return l ? { url: l.url, score: l.score, grade: l.grade, at: l.at, trend: h.slice(-20).map(e => e.score), change: h.length > 1 ? l.score - h[h.length - 2].score : null, cats: l.cats, fails: l.failNames || l.fails } : { url, score: null }; });
}
/** What a client sees through their share link. Read-only, no admin data. */
export async function shareView(token) {
  const c = listClients().find(x => typeof token === 'string' && token.length === x.token.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(x.token)));
  if (!c) throw new ScanError('This link is no longer valid.');
  const s = getSettings(); const crawl = lastCrawl(c.urls[0]);
  return { client: c.name, brand: { name: s.brandName, logo: s.logo, accent: s.accent, contact: s.contact, footer: s.footer }, pdf: await renderAvailable(), pages: pageRows(c),
    crawl: crawl ? { at: crawl.crawledAt, score: crawl.score, grade: crawl.grade, pages: crawl.counts.html, totals: crawl.totals, top: crawl.issues.slice(0, 8).map(i => ({ title: i.title, severity: i.severity, count: i.count })) } : null };
}

/** Re-scan the client's pages and email a summary, with PDF reports attached when Chrome rendering is installed. */
export async function sendClientReport(id, port) {
  const c = listClients().find(x => x.id === id); if (!c) throw new ScanError('Client not found.');
  if (!c.email) throw new ScanError('Add an email address for this client first.');
  if (!smtpConfigured()) throw new ScanError('Email is not set up. Start the scanner with SMTP_URL set.');
  const s = getSettings(); const lines = []; const attachments = []; const canPdf = await renderAvailable();
  for (const url of c.urls) {
    const before = historyFor(url).pop(); const r = await settle(scan(url));
    if (!r.ok) { lines.push(`${url}\n  Could not be scanned: ${r.error}\n`); continue; }
    recordScan(r.value, 'report'); const rep = r.value; const d = before ? rep.score - before.score : null;
    lines.push(`${rep.finalUrl}\n  Score ${rep.score}/100 (grade ${rep.grade})${d == null ? '' : d === 0 ? ', unchanged' : `, ${d > 0 ? 'up' : 'down'} ${Math.abs(d)} since the last report`}\n  ${rep.recommendations.length ? 'Fix first: ' + rep.recommendations.slice(0, 5).map(x => x.title).join('; ') : 'No outstanding issues.'}\n`);
    if (canPdf && attachments.length < 3) { const local = new URL(`http://127.0.0.1:${port}/`); local.searchParams.set('url', rep.finalUrl); local.searchParams.set('pdf', '1'); const pdf = await settle(renderPdf(local.href)); if (pdf.ok) attachments.push({ filename: `seo-report-${new URL(rep.finalUrl).hostname}${attachments.length ? '-' + (attachments.length + 1) : ''}.pdf`, content: pdf.value, contentType: 'application/pdf' }); }
  }
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const text = `SEO report for ${c.name}\n${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}\n\n${lines.join('\n')}${base ? `\nLive dashboard: ${base}/share/${c.token}\n` : ''}\n${s.footer || `Prepared by ${s.brandName}.`}${s.contact ? '\n' + s.contact : ''}\n`;
  await sendMail({ to: c.email, subject: `SEO report for ${c.name}`, text, attachments });
  const l = listClients(); const cur = l.find(x => x.id === id); if (cur) { cur.lastReport = Date.now(); save(l); }
  return { sent: c.email, pages: c.urls.length, pdfs: attachments.length };
}
export function clientRows() { return listClients().map(c => ({ ...c, pages: pageRows(c) })); }
export function startClientScheduler(port) {
  let busy = false;
  setInterval(async () => { if (busy || !smtpConfigured()) return; busy = true; try { for (const c of listClients()) if (EVERY[c.every] && c.email && Date.now() - (c.lastReport || 0) >= EVERY[c.every] * 86400000) await sendClientReport(c.id, port).catch(e => console.error('Client report failed:', e.message)); } finally { busy = false; } }, 3600e3).unref();
}
