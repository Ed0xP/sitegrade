// Outside data sources, all with free tiers:
//   autocomplete suggestions (no key) · SerpApi (free: 250 Google searches a month) · Open PageRank (free: 30,000 domains a month)
import { readJson, writeJson } from './store.js';
import { ScanError, UA, friendlyError } from './net.js';

const ENV = { serpapi: 'SERPAPI_KEY', opr: 'OPR_API_KEY', gemini: 'GEMINI_API_KEY', perplexity: 'PERPLEXITY_API_KEY', bing: 'BING_WEBMASTER_KEY', dfsLogin: 'DATAFORSEO_LOGIN', dfsPassword: 'DATAFORSEO_PASSWORD' };
const DFS_BASE = process.env.DATAFORSEO_BASE || 'https://api.dataforseo.com';
const BING_BASE = process.env.BING_API_BASE || 'https://ssl.bing.com/webmaster/api.svc/json';
const SERPAPI_BASE = process.env.SERPAPI_BASE || 'https://serpapi.com';
const OPR_BASE = process.env.OPR_BASE || 'https://openpagerank.keywordseverywhere.com';
const SUGGEST = process.env.SUGGEST_BASE || 'https://suggestqueries.google.com/complete/search';
const month = () => new Date().toISOString().slice(0, 7);
const cache = new Map();
const cached = async (key, ms, fn) => { const h = cache.get(key); if (h && Date.now() - h.t < ms) return h.v; const v = await fn(); cache.set(key, { t: Date.now(), v }); if (cache.size > 3000) cache.delete(cache.keys().next().value); return v; };

export const getKey = name => process.env[ENV[name]] || readJson('keys.json', {})[name] || '';
export function setKeys(input) {
  const k = readJson('keys.json', {});
  for (const name of Object.keys(ENV)) {
    if (typeof input[name] !== 'string') continue;
    const v = input[name].trim();
    if (v && !/^[\x21-\x7e]{4,200}$/.test(v)) throw new Error('That key does not look right. Paste it exactly as shown in your account.');
    if (v) k[name] = v; else delete k[name];
  }
  if (input.serpLimit != null) k.serpLimit = Math.max(1, Math.min(Number(input.serpLimit) || 250, 1_000_000));
  writeJson('keys.json', k);
}
export const serpLimit = () => Number(process.env.SERPAPI_MONTHLY_LIMIT) || readJson('keys.json', {}).serpLimit || 250;
export function usage() { const u = readJson('usage.json', {}); return u.month === month() ? u : { month: month(), serpapi: 0 }; }
export function sourceStatus() { const u = usage(); return { serpapi: !!getKey('serpapi'), opr: !!getKey('opr'), gemini: !!getKey('gemini'), perplexity: !!getKey('perplexity'), bing: !!getKey('bing'), dfs: !!(getKey('dfsLogin') && getKey('dfsPassword')), serpUsed: u.serpapi || 0, serpLimit: serpLimit(), serpLeft: Math.max(0, serpLimit() - (u.serpapi || 0)) }; }
function spend() {
  const u = usage();
  if ((u.serpapi || 0) >= serpLimit()) throw new ScanError(`This month’s Google search allowance (${serpLimit()}) is used up. It resets on the 1st, or raise the limit in Settings if your SerpApi plan allows more.`);
  u.serpapi = (u.serpapi || 0) + 1; writeJson('usage.json', u);
}
async function getJson(url, init = {}) {
  let res;
  try { res = await fetch(url, { ...init, headers: { 'user-agent': UA, accept: 'application/json,text/javascript,*/*', ...(init.headers || {}) }, signal: AbortSignal.timeout(init.timeout || 20000) }); }
  catch (e) { throw new ScanError(`Could not reach ${new URL(url).hostname}: ${friendlyError(e)}`); }
  const text = await res.text(); let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { res, data };
}
export const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
export const cleanDomain = d => hostOf(/^https?:/i.test(d) ? d : 'https://' + String(d).trim()).replace(/[^a-z0-9.\-]/g, '');

// ---- autocomplete suggestions (unofficial public endpoints; no key). Tries Google, then Bing, then DuckDuckGo. ----
export async function suggest(q, { gl = 'uk', hl = 'en' } = {}) {
  const e = encodeURIComponent(q);
  const sources = [
    ['Google', `${SUGGEST}?client=firefox&ie=utf8&oe=utf8&hl=${hl}&gl=${gl}&q=${e}`],
    ['Bing', `https://api.bing.com/osjson.aspx?market=${hl}-${(gl === 'uk' ? 'gb' : gl).toUpperCase()}&query=${e}`],
    ['DuckDuckGo', `https://duckduckgo.com/ac/?type=list&q=${e}`],
  ];
  return cached(`sg:${gl}:${hl}:${q}`, 6 * 3600e3, async () => {
    let last = 'no source answered';
    for (const [source, url] of process.env.SUGGEST_BASE ? sources.slice(0, 1) : sources) {
      try {
        const { res, data } = await getJson(url, { timeout: 6000 });
        if (res.ok && Array.isArray(data) && Array.isArray(data[1])) return { source, items: data[1].filter(x => typeof x === 'string').map(x => x.toLowerCase().trim()) };
        last = `${source} answered ${res.status}`;
      } catch (err) { last = err.message; }
    }
    throw new ScanError(`Keyword suggestions are unavailable right now (${last}).`);
  });
}

// ---- Google results through SerpApi ----
export async function serp(keyword, { gl = 'uk', hl = 'en', pages = 1, fresh = false } = {}) {
  const key = getKey('serpapi');
  if (!key) throw new ScanError('Add a free SerpApi key in Settings to check live Google results.');
  const run = async () => {
    const out = { keyword, gl, hl, at: new Date().toISOString(), results: [], peopleAlsoAsk: [], related: [], features: [] };
    for (let p = 0; p < Math.max(1, Math.min(pages, 5)); p++) {
      spend();
      const q = new URLSearchParams({ engine: 'google', q: keyword, gl, hl, start: String(p * 10), api_key: key });
      const { res, data } = await getJson(`${SERPAPI_BASE}/search.json?${q}`, { timeout: 40000 });
      if (!data || data.error || !res.ok) {
        if (/hasn't returned any results/i.test(data?.error || '')) break;
        throw new ScanError(`SerpApi: ${data?.error || 'HTTP ' + res.status}`);
      }
      for (const r of data.organic_results || []) if (r.link) out.results.push({ position: out.results.length + 1, title: r.title || '', url: r.link, domain: hostOf(r.link), snippet: r.snippet || '' });
      if (p === 0) {
        out.peopleAlsoAsk = (data.related_questions || []).map(x => x.question).filter(Boolean).slice(0, 10);
        out.related = (data.related_searches || []).map(x => x.query).filter(Boolean).slice(0, 12);
        for (const [f, label] of [['ai_overview', 'AI Overview'], ['answer_box', 'Featured snippet'], ['local_results', 'Local pack'], ['knowledge_graph', 'Knowledge panel'], ['shopping_results', 'Shopping'], ['inline_videos', 'Videos'], ['top_stories', 'Top stories'], ['inline_images', 'Images'], ['ads', 'Ads']]) if (data[f] && (!Array.isArray(data[f]) || data[f].length)) out.features.push(label);
      }
      if (!(data.organic_results || []).length) break;
    }
    return out;
  };
  const ck = `serp:${gl}:${hl}:${pages}:${keyword.toLowerCase()}`;
  if (fresh) { const v = await run(); cache.set(ck, { t: Date.now(), v }); return v; }
  return cached(ck, 12 * 3600e3, run);
}

// ---- Open PageRank: authority 0–10 and referring-domain counts, built from Common Crawl ----
export async function authority(domains) {
  const key = getKey('opr');
  if (!key) throw new ScanError('Add a free Open PageRank key in Settings to see authority scores.');
  const list = [...new Set(domains.map(cleanDomain).filter(Boolean))].slice(0, 300);
  const out = new Map(); const need = [];
  for (const d of list) { const h = cache.get('opr:' + d); if (h && Date.now() - h.t < 24 * 3600e3) out.set(d, h.v); else need.push(d); }
  for (let i = 0; i < need.length; i += 100) {
    const { res, data } = await getJson(`${OPR_BASE}/v1/domains/bulk`, { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify({ domains: need.slice(i, i + 100), include_history: false }) });
    if (!res.ok || !data?.results) throw new ScanError(`Open PageRank: ${data?.error?.message || 'HTTP ' + res.status}`);
    for (const r of data.results) {
      const v = { domain: cleanDomain(r.domain), found: !!r.found, score: r.open_page_rank ?? null, rank: r.rank ?? null, referringDomains: r.referring_domains ?? null };
      out.set(v.domain, v); cache.set('opr:' + v.domain, { t: Date.now(), v });
    }
  }
  return list.map(d => out.get(d) || { domain: d, found: false, score: null, rank: null, referringDomains: null });
}

// ---- Google search volumes through DataForSEO (paid, pay as you go). One request covers up to 1,000 keywords. ----
const COUNTRY = { uk: 'United Kingdom', us: 'United States', ie: 'Ireland', au: 'Australia', ca: 'Canada', nz: 'New Zealand', in: 'India', de: 'Germany', fr: 'France', es: 'Spain', it: 'Italy', nl: 'Netherlands' };
export async function searchVolumes(keywords, { gl = 'uk', hl = 'en' } = {}) {
  const login = getKey('dfsLogin'), pass = getKey('dfsPassword');
  if (!login || !pass) throw new ScanError('Add your DataForSEO login and password in Settings to fetch search volumes.');
  const list = [...new Set(keywords.map(k => String(k).toLowerCase().replace(/[^\p{L}\p{N}\s'&.-]/gu, ' ').replace(/\s+/g, ' ').trim()).filter(k => k && k.length <= 80 && k.split(' ').length <= 10))].slice(0, 1000);
  if (!list.length) throw new ScanError('No keywords to look up.');
  const { res, data } = await getJson(`${DFS_BASE}/v3/keywords_data/google_ads/search_volume/live`, { method: 'POST', timeout: 60000, headers: { authorization: 'Basic ' + Buffer.from(`${login}:${pass}`).toString('base64'), 'content-type': 'application/json' }, body: JSON.stringify([{ keywords: list, location_name: COUNTRY[gl] || 'United Kingdom', language_code: hl }]) });
  const task = data?.tasks?.[0];
  if (!res.ok || !task || task.status_code !== 20000) throw new ScanError(`DataForSEO: ${task?.status_message || data?.status_message || 'HTTP ' + res.status}`);
  return { cost: task.cost ?? data.cost ?? null, rows: (task.result || []).map(r => ({ keyword: r.keyword, volume: r.search_volume ?? null, cpc: r.cpc ?? null, competition: r.competition ?? null })) };
}

// ---- Bing demand through Bing Webmaster Tools (free key). Weekly impressions on Bing for any keyword. ----
export async function bingDemand(keywords, { gl = 'uk', hl = 'en' } = {}) {
  const key = getKey('bing');
  if (!key) throw new ScanError('Add your free Bing Webmaster Tools API key in Settings.');
  const country = gl === 'uk' ? 'gb' : gl; const out = [];
  for (const k of keywords.slice(0, 30)) {
    const row = await cached(`bing:${gl}:${k}`, 24 * 3600e3, async () => {
      const { res, data } = await getJson(`${BING_BASE}/GetKeywordStats?${new URLSearchParams({ q: k, country, language: `${hl}-${country.toUpperCase()}`, apikey: key })}`);
      if (!res.ok || !data || !Array.isArray(data.d)) throw new ScanError(`Bing Webmaster: ${data?.Message || data?.ErrorCode || 'HTTP ' + res.status}`);
      const weeks = data.d.map(w => ({ t: Number(/\d+/.exec(w.Date || '')?.[0] || 0), exact: w.Impressions || 0, broad: w.BroadImpressions || 0 })).sort((a, b) => b.t - a.t).slice(0, 4);
      return { keyword: k, bingExact: weeks.reduce((a, w) => a + w.exact, 0), bingBroad: weeks.reduce((a, w) => a + w.broad, 0) };
    });
    out.push(row);
  }
  return out;
}
