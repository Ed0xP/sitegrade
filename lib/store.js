// Tiny file-based storage (JSON and JSON-lines) so the app needs no database.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = name => path.join(DATA_DIR, name);
const ensure = () => fs.mkdirSync(DATA_DIR, { recursive: true });
export const newId = () => crypto.randomBytes(8).toString('hex');

export function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
export function writeJson(name, data) {
  ensure();
  const tmp = file(name + '.' + process.pid + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file(name));
}
export function readLines(name) {
  let raw; try { raw = fs.readFileSync(file(name), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) { if (!line) continue; try { out.push(JSON.parse(line)); } catch { /* skip damaged line */ } }
  return out;
}
export function appendLine(name, obj, keep = 20000) {
  ensure();
  fs.appendFileSync(file(name), JSON.stringify(obj) + '\n');
  try {
    if (fs.statSync(file(name)).size > 8_000_000) writeLines(name, readLines(name).slice(-Math.floor(keep / 2)));
  } catch { /* ignore */ }
}
export function writeLines(name, list) {
  ensure();
  const tmp = file(name + '.' + process.pid + '.tmp');
  fs.writeFileSync(tmp, list.map(x => JSON.stringify(x)).join('\n') + (list.length ? '\n' : ''));
  fs.renameSync(tmp, file(name));
}

// ---- scan history ----
export const siteKey = u => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') + x.search).toLowerCase(); } catch { return String(u).toLowerCase(); } };

export function recordScan(report, source = 'manual') {
  const entry = {
    key: siteKey(report.finalUrl), url: report.finalUrl, at: report.scannedAt, source, score: report.score, grade: report.grade,
    keyword: report.options?.keyword || null,
    cats: Object.fromEntries(report.categories.filter(c => c.score != null).map(c => [c.id, c.score])),
    fails: report.checks.filter(c => c.status === 'fail').map(c => c.id), failNames: report.checks.filter(c => c.status === 'fail').map(c => c.title),
    ttfb: report.http.ttfb, words: report.page.wordCount,
    snap: { title: report.page.title || '', description: report.page.description || '', h1: report.page.headings.find(h => h.level === 1)?.text || '', canonical: report.page.canonical || '', indexable: report.checks.find(c => c.id === 'indexable')?.status !== 'fail', status: report.http.status },
  };
  appendLine('history.jsonl', entry);
  return entry;
}
export function historyFor(url) { const k = siteKey(url); return readLines('history.jsonl').filter(e => e.key === k); }
export function historySites() {
  const m = new Map();
  for (const e of readLines('history.jsonl')) {
    const s = m.get(e.key) || { key: e.key, url: e.url, scans: 0, first: e.score, trend: [] };
    s.scans++; s.url = e.url; s.score = e.score; s.grade = e.grade; s.at = e.at; s.trend.push(e.score); if (s.trend.length > 30) s.trend.shift();
    m.set(e.key, s);
  }
  return [...m.values()].sort((a, b) => (a.at < b.at ? 1 : -1));
}

// ---- settings (branding + widget text) ----
const DEFAULTS = { brandName: 'SiteGrade', accent: '#4a7dff', logo: '', footer: '', contact: '', widgetHeadline: 'Get a free SEO audit of your website', consentText: 'I agree to be contacted about my report.' };
export function getSettings() { return { ...DEFAULTS, ...readJson('settings.json', {}) }; }
export function saveSettings(input) {
  const s = getSettings();
  const str = (k, max) => { if (typeof input[k] === 'string') s[k] = input[k].replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); };
  str('brandName', 60); str('footer', 300); str('contact', 120); str('widgetHeadline', 120); str('consentText', 300);
  if (!s.brandName) s.brandName = DEFAULTS.brandName;
  if (typeof input.accent === 'string' && /^#[0-9a-f]{6}$/i.test(input.accent)) s.accent = input.accent.toLowerCase();
  if (input.logo === '') s.logo = '';
  else if (typeof input.logo === 'string') {
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.logo) || input.logo.length > 400_000) throw new Error('The logo must be a PNG, JPEG or WebP image under 300 KB.');
    s.logo = input.logo;
  }
  writeJson('settings.json', s);
  return s;
}
