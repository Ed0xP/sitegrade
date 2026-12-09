// Google Search Console: real clicks, impressions and positions for sites you own.
// Uses a Google Cloud service-account key (free). See README for the five-minute setup.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';
import { siteOf } from './extra.js';
import { ScanError } from './net.js';

const TOKEN_URL = process.env.GSC_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = process.env.GSC_API_BASE || 'https://www.googleapis.com/webmasters/v3';
const keyPath = () => process.env.GSC_KEY_FILE || path.join(DATA_DIR, 'gsc-key.json');
let token = null;

function key() { try { const k = JSON.parse(fs.readFileSync(keyPath(), 'utf8')); return k.client_email && k.private_key ? k : null; } catch { return null; } }
export const gscConfigured = () => !!key();
export const gscAccount = () => key()?.client_email || null;

async function accessToken() {
  if (token && token.exp > Date.now() + 60_000) return token.value;
  const k = key(); if (!k) throw new ScanError('Search Console is not set up yet.');
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const jwt = unsigned + '.' + crypto.createSign('RSA-SHA256').update(unsigned).sign(k.private_key).toString('base64url');
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }), signal: AbortSignal.timeout(15000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new ScanError(`Google rejected the service-account key: ${data.error_description || data.error || res.status}`);
  token = { value: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
  return token.value;
}

const call = (pathname, body) => callUrl(API + pathname, body);
async function callUrl(url, body) {
  const res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + (await accessToken()), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ScanError(`Search Console error: ${data.error?.message || res.status}`);
  return data;
}

const day = offset => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
const row = r => ({ key: r.keys?.[0] ?? '', clicks: r.clicks, impressions: r.impressions, ctr: Math.round(r.ctr * 1000) / 10, position: Math.round(r.position * 10) / 10 });

export const gscSite = u => pickSite(u);
async function pickSite(pageUrl) {
  const u = new URL(pageUrl);
  const sites = (await call('/sites')).siteEntry || [];
  const usable = sites.filter(s => s.permissionLevel !== 'siteUnverifiedUser').map(s => s.siteUrl);
  const wanted = [`sc-domain:${siteOf(u.hostname)}`, `sc-domain:${u.hostname}`, u.origin + '/', u.origin.replace(/^https:/, 'http:') + '/', u.origin.replace('://www.', '://') + '/', u.origin.replace('://', '://www.') + '/'];
  const site = wanted.find(w => usable.includes(w));
  if (!site) throw new ScanError(`The service account has no access to ${u.hostname} in Search Console. In Search Console open Settings → Users and permissions and add ${gscAccount()} as a user.`);
  return site;
}

// Queries for a site over the last N days: [{ key, clicks, impressions, ctr, position }]
export async function gscQueries(siteUrl, { contains = '', days = 28, country = '' } = {}) {
  const site = await pickSite(/^https?:/i.test(siteUrl) ? siteUrl : 'https://' + siteUrl);
  const filters = [];
  if (contains) filters.push({ dimension: 'query', operator: 'contains', expression: contains });
  if (country) filters.push({ dimension: 'country', operator: 'equals', expression: country });
  const body = { startDate: day(days + 2), endDate: day(3), dimensions: ['query'], rowLimit: 5000 };
  if (filters.length) body.dimensionFilterGroups = [{ filters }];
  const r = await call(`/sites/${encodeURIComponent(site)}/searchAnalytics/query`, body);
  return (r.rows || []).map(row);
}

export async function gscReport(pageUrl, days = 28) {
  const u = new URL(pageUrl);
  const sites = (await call('/sites')).siteEntry || [];
  const usable = sites.filter(s => s.permissionLevel !== 'siteUnverifiedUser').map(s => s.siteUrl);
  const wanted = [`sc-domain:${siteOf(u.hostname)}`, `sc-domain:${u.hostname}`, u.origin + '/', u.origin.replace(/^https:/, 'http:') + '/', u.origin.replace('://www.', '://') + '/'];
  const site = wanted.find(w => usable.includes(w));
  if (!site) throw new ScanError(`The service account has no access to ${u.hostname} in Search Console. In Search Console open Settings → Users and permissions and add ${gscAccount()} as a user.`);
  const range = { startDate: day(days + 2), endDate: day(3) };
  const q = (extra) => call(`/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { ...range, ...extra });
  const pageFilter = { dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'equals', expression: pageUrl }] }] };
  const [total, queries, pages, pageQueries] = await Promise.all([
    q({}), q({ dimensions: ['query'], rowLimit: 250 }), q({ dimensions: ['page'], rowLimit: 15 }), q({ dimensions: ['query'], rowLimit: 25, ...pageFilter }),
  ]);
  const all = (queries.rows || []).map(row);
  return {
    site, ...range, totals: total.rows?.[0] ? row(total.rows[0]) : { clicks: 0, impressions: 0, ctr: 0, position: 0 },
    topQueries: all.slice(0, 25), topPages: (pages.rows || []).map(row), pageQueries: (pageQueries.rows || []).map(row),
    // Keywords ranking just off page one: the cheapest wins.
    opportunities: all.filter(r => r.position > 8 && r.position <= 20 && r.impressions >= 10).sort((a, b) => b.impressions - a.impressions).slice(0, 15),
  };
}

// Is this URL in Google's index? (URL Inspection API: free, about 2,000 checks a day per site.)
const INSPECT = process.env.GSC_INSPECT_URL || 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
export async function gscInspect(site, url) {
  const r = await callUrl(INSPECT, { inspectionUrl: url, siteUrl: site, languageCode: 'en-GB' });
  const x = r.inspectionResult?.indexStatusResult || {};
  return { verdict: x.verdict || 'VERDICT_UNSPECIFIED', coverage: x.coverageState || 'Unknown', lastCrawl: x.lastCrawlTime || null, fetch: x.pageFetchState || null, robots: x.robotsTxtState || null, indexing: x.indexingState || null, googleCanonical: x.googleCanonical || null, userCanonical: x.userCanonical || null, crawledAs: x.crawledAs || null };
}

// Opportunities hiding in Search Console data: quick wins, cannibalisation, weak click-through and decaying pages.
const EXPECTED_CTR = { 1: 27, 2: 15, 3: 10, 4: 7, 5: 5 };
export async function gscInsights(siteUrl) {
  const site = await pickSite(/^https?:/i.test(siteUrl) ? siteUrl : 'https://' + siteUrl);
  const q = body => call(`/sites/${encodeURIComponent(site)}/searchAnalytics/query`, body);
  const now = { startDate: day(30), endDate: day(3) }, prev = { startDate: day(58), endDate: day(31) };
  const [qp, pNow, pPrev] = await Promise.all([q({ ...now, dimensions: ['query', 'page'], rowLimit: 25000 }), q({ ...now, dimensions: ['page'], rowLimit: 5000 }), q({ ...prev, dimensions: ['page'], rowLimit: 5000 })]);
  const byQuery = new Map();
  for (const r of qp.rows || []) {
    const e = byQuery.get(r.keys[0]) || { query: r.keys[0], clicks: 0, impressions: 0, w: 0, pages: [] };
    e.clicks += r.clicks; e.impressions += r.impressions; e.w += r.position * r.impressions;
    e.pages.push({ page: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: Math.round(r.position * 10) / 10 });
    byQuery.set(r.keys[0], e);
  }
  const queries = [...byQuery.values()].map(e => ({ ...e, position: Math.round((e.w / (e.impressions || 1)) * 10) / 10, ctr: Math.round((e.clicks / (e.impressions || 1)) * 1000) / 10, pages: e.pages.sort((a, b) => b.impressions - a.impressions) }));
  const slim = e => ({ query: e.query, clicks: e.clicks, impressions: e.impressions, position: e.position, ctr: e.ctr, page: e.pages[0]?.page || '' });
  const quickWins = queries.filter(e => e.position >= 8 && e.position <= 20 && e.impressions >= 30).sort((a, b) => b.impressions - a.impressions).slice(0, 50).map(slim);
  const lowCtr = queries.filter(e => e.position <= 5.5 && e.impressions >= 100 && e.ctr < EXPECTED_CTR[Math.max(1, Math.round(e.position))] / 2).sort((a, b) => b.impressions - a.impressions).slice(0, 40).map(e => ({ ...slim(e), expected: EXPECTED_CTR[Math.max(1, Math.round(e.position))] }));
  const cannibal = queries.filter(e => e.impressions >= 50).map(e => ({ query: e.query, impressions: e.impressions, position: e.position, pages: e.pages.filter(p => p.impressions / e.impressions >= 0.15).slice(0, 5) })).filter(e => e.pages.length >= 2).sort((a, b) => b.impressions - a.impressions).slice(0, 40);
  const before = new Map((pPrev.rows || []).map(r => [r.keys[0], r]));
  const pages = (pNow.rows || []).map(r => ({ page: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: Math.round(r.position * 10) / 10, prevClicks: before.get(r.keys[0])?.clicks ?? 0 }));
  for (const [page, r] of before) if (!pages.some(p => p.page === page)) pages.push({ page, clicks: 0, impressions: 0, position: null, prevClicks: r.clicks });
  const decay = pages.filter(p => p.prevClicks >= 10 && p.clicks <= p.prevClicks * 0.75).map(p => ({ ...p, change: p.clicks - p.prevClicks })).sort((a, b) => a.change - b.change).slice(0, 40);
  const rising = pages.filter(p => p.clicks >= 10 && p.clicks >= p.prevClicks * 1.25).map(p => ({ ...p, change: p.clicks - p.prevClicks })).sort((a, b) => b.change - a.change).slice(0, 15);
  const sum = (rows, k) => (rows || []).reduce((a, r) => a + r[k], 0);
  return { site, now, prev, totals: { clicks: sum(pNow.rows, 'clicks'), prevClicks: sum(pPrev.rows, 'clicks'), impressions: sum(pNow.rows, 'impressions'), prevImpressions: sum(pPrev.rows, 'impressions'), queries: queries.length }, quickWins, lowCtr, cannibal, decay, rising };
}
