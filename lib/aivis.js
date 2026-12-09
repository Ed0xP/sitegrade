// AI visibility: ask AI assistants the questions your customers ask and record whether your brand is named or cited.
//   Gemini (Google AI Studio key, answers grounded in Google Search) · Perplexity Sonar (paid per request) · Ollama (free, local, no live search)
import { readJson, writeJson, readLines, appendLine, newId } from './store.js';
import { getKey, cleanDomain, hostOf } from './providers.js';
import { ScanError, friendlyError, settle } from './net.js';

const GEMINI_BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const PPLX_BASE = process.env.PERPLEXITY_BASE || 'https://api.perplexity.ai';
const PPLX_MODEL = process.env.PERPLEXITY_MODEL || 'sonar';
const OLLAMA = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';
export const ENGINES = { gemini: 'Gemini with Google Search', perplexity: 'Perplexity', ollama: 'Local model (no live search)' };
export const enginesReady = () => ({ gemini: !!getKey('gemini'), perplexity: !!getKey('perplexity'), ollama: true });

async function post(url, headers, body, timeout = 90000) {
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }); }
  catch (e) { throw new ScanError(`Could not reach ${new URL(url).hostname}: ${friendlyError(e)}`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ScanError(`${new URL(url).hostname}: ${data.error?.message || data.error || 'HTTP ' + res.status}`);
  return data;
}
const ASK = {
  async gemini(q) {
    const d = await post(`${GEMINI_BASE}/models/${GEMINI_MODEL}:generateContent`, { 'x-goog-api-key': getKey('gemini') }, { contents: [{ parts: [{ text: q }] }], tools: [{ google_search: {} }] });
    const c = d.candidates?.[0] || {};
    const chunks = c.groundingMetadata?.groundingChunks || [];
    return { text: (c.content?.parts || []).map(p => p.text || '').join(''), sources: chunks.map(g => g.web).filter(Boolean).map(w => (/vertexaisearch|googleusercontent/.test(w.uri || '') ? cleanDomain(w.title || '') : hostOf(w.uri || ''))).filter(Boolean) };
  },
  async perplexity(q) {
    const d = await post(`${PPLX_BASE}/chat/completions`, { authorization: 'Bearer ' + getKey('perplexity') }, { model: PPLX_MODEL, messages: [{ role: 'user', content: q }] });
    return { text: d.choices?.[0]?.message?.content || '', sources: [...(d.citations || []), ...(d.search_results || []).map(s => s.url)].map(hostOf).filter(Boolean) };
  },
  async ollama(q) {
    const d = await post(`${OLLAMA}/api/generate`, {}, { model: OLLAMA_MODEL, prompt: q, stream: false }, 180000);
    return { text: d.response || '', sources: [] };
  },
};

export const listAiProjects = () => readJson('ai-projects.json', []);
const save = l => writeJson('ai-projects.json', l);
export function saveAiProject(input) {
  const brand = String(input.brand || '').replace(/\s+/g, ' ').trim().slice(0, 60); const domain = cleanDomain(input.domain || '');
  if (brand.length < 2) throw new ScanError('Enter your brand or business name.');
  const prompts = [...new Set(String(input.prompts || '').split('\n').map(p => p.replace(/\s+/g, ' ').trim()).filter(p => p.length >= 8 && p.length <= 300))].slice(0, 40);
  if (!prompts.length) throw new ScanError('Add at least one question, as a customer would ask it.');
  const competitors = [...new Set(String(input.competitors || '').split(/[\n,]+/).map(c => c.replace(/\s+/g, ' ').trim()).filter(c => c.length >= 2 && c.length <= 60))].slice(0, 8);
  const engines = (Array.isArray(input.engines) ? input.engines : []).filter(e => ASK[e]); if (!engines.length) throw new ScanError('Choose at least one assistant to ask.');
  const list = listAiProjects(); const p = list.find(x => x.id === input.id) || { id: newId(), createdAt: new Date().toISOString(), lastRun: 0 };
  Object.assign(p, { brand, domain, prompts, competitors, engines, every: ['weekly', 'monthly'].includes(input.every) ? input.every : 'off' });
  if (!list.includes(p)) list.push(p); if (list.length > 20) throw new ScanError('Project limit reached (20).');
  save(list); return p;
}
export function removeAiProject(id) { save(listAiProjects().filter(p => p.id !== id)); }

const has = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}])${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}\\p{N}]|$)`, 'u').test(text);
let running = null;
export const aiRunStatus = () => (running ? { ...running } : null);
export function runAiProject(id) {
  const p = listAiProjects().find(x => x.id === id); if (!p) throw new ScanError('Project not found.');
  if (running && !running.finished) throw new ScanError('A visibility check is already running.');
  const ready = enginesReady(); const engines = p.engines.filter(e => ready[e]);
  if (!engines.length) throw new ScanError('None of the chosen assistants has a key yet. Add one in Settings.');
  running = { id, done: 0, of: p.prompts.length * engines.length, errors: [] }; const me = running; const at = new Date().toISOString();
  (async () => {
    for (const engine of engines) for (const prompt of p.prompts) {
      const r = await settle(ASK[engine](prompt));
      if (r.ok) {
        const low = r.value.text.toLowerCase(); const order = [p.brand, ...p.competitors].map(n => ({ n, i: low.search(new RegExp(n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i).map(x => x.n);
        const mentioned = has(low, p.brand) || (!!p.domain && low.includes(p.domain)); const i = mentioned ? Math.max(0, low.indexOf(p.brand.toLowerCase())) : -1;
        appendLine('aivis.jsonl', { pid: p.id, at, engine, prompt, mentioned, cited: !!p.domain && r.value.sources.some(s => s === p.domain || s.endsWith('.' + p.domain)), rank: mentioned ? order.indexOf(p.brand) + 1 || 1 : null, comps: Object.fromEntries(p.competitors.map(c => [c, has(low, c)])), sources: [...new Set(r.value.sources)].slice(0, 10), excerpt: r.value.text.slice(Math.max(0, i - 120), Math.max(0, i - 120) + 420).replace(/\s+/g, ' ').trim() });
      } else if (me.errors.length < 5) me.errors.push(`${ENGINES[engine]}: ${r.error}`);
      me.done++;
      if (!r.ok && /key|quota|401|403|429|not installed|not found/i.test(r.error)) { me.done += p.prompts.length - 1 - p.prompts.indexOf(prompt); break; }
    }
    const l = listAiProjects(); const cur = l.find(x => x.id === id); if (cur) { cur.lastRun = Date.now(); save(l); }
  })().catch(e => me.errors.push(e.message)).finally(() => { me.finished = true; });
  return aiRunStatus();
}

export function aiProjectView(p) {
  const rows = readLines('aivis.jsonl').filter(r => r.pid === p.id); const runs = [...new Set(rows.map(r => r.at))].sort(); const last = rows.filter(r => r.at === runs[runs.length - 1]);
  const pct = (list, f) => (list.length ? Math.round((list.filter(f).length / list.length) * 100) : null);
  const engines = p.engines.map(e => { const l = last.filter(r => r.engine === e); return { engine: e, label: ENGINES[e], asked: l.length, mentioned: pct(l, r => r.mentioned), cited: e === 'ollama' ? null : pct(l, r => r.cited) }; });
  const share = [p.brand, ...p.competitors].map(n => ({ name: n, you: n === p.brand, mentions: last.filter(r => (n === p.brand ? r.mentioned : r.comps?.[n])).length, of: last.length })).sort((a, b) => b.mentions - a.mentions);
  const domains = new Map(); for (const r of last) for (const s of r.sources || []) domains.set(s, (domains.get(s) || 0) + 1);
  return { ...p, runs: runs.length, lastAt: runs[runs.length - 1] || null, engines, share, trend: runs.slice(-20).map(at => ({ at, v: pct(rows.filter(r => r.at === at), r => r.mentioned) })),
    prompts: p.prompts.map(q => ({ prompt: q, results: p.engines.map(e => last.find(r => r.prompt === q && r.engine === e) || null) })), topSources: [...domains].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([domain, count]) => ({ domain, count, yours: !!p.domain && (domain === p.domain || domain.endsWith('.' + p.domain)) })), requestsPerRun: p.prompts.length * p.engines.length };
}
export function startAiScheduler() {
  setInterval(() => { for (const p of listAiProjects()) { const gap = p.every === 'weekly' ? 7 : p.every === 'monthly' ? 30 : 0; if (gap && Date.now() - (p.lastRun || 0) >= gap * 86400000 && !(running && !running.finished)) { try { runAiProject(p.id); } catch { /* try next tick */ } break; } } }, 3600e3).unref();
}
