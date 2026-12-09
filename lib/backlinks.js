// Free backlink data from Common Crawl's open web graph (about 118 million domains, 2.8 billion domain-to-domain links).
// The graph is downloaded once (about 13 GB) and searched on this machine: who links to a domain, how strong those
// sites are, and which sites link to competitors but not to you. Domain-level only: no page URLs or anchor text.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { DATA_DIR, readJson, writeJson } from './store.js';
import { cleanDomain } from './providers.js';
import { ScanError } from './net.js';
import { siteOf } from './extra.js';

const BASE = process.env.CC_BASE || 'https://data.commoncrawl.org/projects/hyperlinkgraph';
export const DEFAULT_RELEASE = 'cc-main-2026-may-jun-jul';
const DIR = path.join(DATA_DIR, 'commoncrawl');
const OUT = path.join(DATA_DIR, 'backlinks');
const KINDS = ['vertices', 'ranks', 'edges'];
const fileOf = (release, kind) => path.join(DIR, `${release}-domain-${kind}.txt.gz`);
const rev = d => d.split('.').reverse().join('.');
let job = null;   // one download or lookup at a time

export function graphStatus() {
  const st = readJson('commoncrawl.json', {});
  const ready = !!st.release && KINDS.every(k => fs.existsSync(fileOf(st.release, k)));
  return { release: st.release || null, ready, defaultRelease: DEFAULT_RELEASE, job: job ? { type: job.type, stage: job.stage, done: job.done, total: job.total, error: job.error || null, finished: !!job.finished, domains: job.domains || null } : null };
}

export function startDownload(releaseRaw) {
  if (job && !job.finished) throw new ScanError('A backlink job is already running.');
  const release = String(releaseRaw || DEFAULT_RELEASE).trim();
  if (!/^cc-main-[a-z0-9-]{8,40}$/.test(release)) throw new ScanError('That release name does not look right. It should look like cc-main-2026-may-jun-jul.');
  fs.mkdirSync(DIR, { recursive: true });
  job = { type: 'download', stage: 'Starting', done: 0, total: 0 };
  const me = job;
  (async () => {
    for (const kind of KINDS) {
      const dest = fileOf(release, kind); if (fs.existsSync(dest)) continue;
      const part = dest + '.part'; const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
      const res = await fetch(`${BASE}/${release}/domain/${release}-domain-${kind}.txt.gz`, { headers: have ? { range: `bytes=${have}-` } : {} });
      if (res.status === 404) throw new Error(`Release “${release}” was not found on Common Crawl. Check the name at commoncrawl.org/web-graphs.`);
      if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`);
      const resume = res.status === 206;
      me.stage = `Downloading ${kind} (${KINDS.indexOf(kind) + 1} of 3)`; me.done = resume ? have : 0; me.total = (Number(res.headers.get('content-length')) || 0) + (resume ? have : 0);
      const out = fs.createWriteStream(part, { flags: resume ? 'a' : 'w' });
      for await (const chunk of res.body) { me.done += chunk.length; if (!out.write(chunk)) await new Promise(r => out.once('drain', r)); }
      await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
      fs.renameSync(part, dest);
    }
    writeJson('commoncrawl.json', { release, downloadedAt: new Date().toISOString() });
    me.stage = 'Done';
  })().catch(e => { me.error = e.message; }).finally(() => { me.finished = true; });
  return graphStatus();
}

function gunzipLines(file, onProgress) {
  const src = fs.createReadStream(file, { highWaterMark: 1 << 20 }); const total = fs.statSync(file).size; let done = 0;
  src.on('data', c => { done += c.length; onProgress(done, total); });
  const gz = src.pipe(zlib.createGunzip());
  return { rl: readline.createInterface({ input: gz, crlfDelay: Infinity }), gz, src };
}

export function startLookup(domainsRaw) {
  if (job && !job.finished) throw new ScanError('A backlink job is already running.');
  const st = graphStatus(); if (!st.ready) throw new ScanError('Download the link graph first.');
  const domains = [...new Set(domainsRaw.map(d => siteOf(cleanDomain(d))).filter(d => d && d.includes('.')))].slice(0, 6);
  if (!domains.length) throw new ScanError('Enter at least one domain.');
  const release = st.release;
  job = { type: 'lookup', stage: 'Finding the domains', done: 0, total: 1, domains };
  const me = job; const prog = (d, t) => { me.done = d; me.total = t; };
  (async () => {
    // 1. ids of the target domains
    const want = new Map(domains.map(d => [rev(d), d])); const ids = new Map();   // id -> domain
    let a = gunzipLines(fileOf(release, 'vertices'), prog);
    for await (const line of a.rl) {
      const t1 = line.indexOf('\t'); if (t1 < 0) continue; const t2 = line.indexOf('\t', t1 + 1);
      const name = line.slice(t1 + 1, t2 < 0 ? undefined : t2);
      if (want.has(name)) { ids.set(Number(line.slice(0, t1)), want.get(name)); if (ids.size === want.size) break; }
    }
    a.rl.close(); a.src.destroy();
    // 2. every edge pointing at one of them (fast byte scan; the file holds billions of lines)
    me.stage = 'Scanning 2.8 billion links (the long part)';
    const tIds = [...ids.keys()]; const sources = new Map(tIds.map(i => [i, new Set()])); const more = new Map(tIds.map(i => [i, 0]));
    if (tIds.length) await new Promise((resolve, reject) => {
      const src = fs.createReadStream(fileOf(release, 'edges'), { highWaterMark: 1 << 20 }); const total = fs.statSync(fileOf(release, 'edges')).size; let read = 0;
      src.on('data', c => { read += c.length; prog(read, total); });
      let from = 0, to = 0, field = 0, digit = false;
      const gz = src.pipe(zlib.createGunzip());
      gz.on('data', buf => {
        for (let i = 0; i < buf.length; i++) {
          const c = buf[i];
          if (c >= 48 && c <= 57) { digit = true; if (field === 0) from = from * 10 + (c - 48); else to = to * 10 + (c - 48); }
          else if (c === 10) {
            if (field === 1) for (let k = 0; k < tIds.length; k++) if (to === tIds[k] && from !== to) { const s = sources.get(to); if (s.size < 300000) s.add(from); else more.set(to, more.get(to) + 1); }
            from = 0; to = 0; field = 0; digit = false;
          } else if (digit && field === 0) field = 1;
        }
      });
      gz.on('end', resolve); gz.on('error', reject); src.on('error', reject);
    });
    // 3. names of the linking domains
    me.stage = 'Naming the linking sites';
    const needIds = new Set(); for (const s of sources.values()) for (const i of s) needIds.add(i);
    const names = new Map();
    if (needIds.size) {
      a = gunzipLines(fileOf(release, 'vertices'), prog);
      for await (const line of a.rl) {
        const t1 = line.indexOf('\t'); if (t1 < 0) continue; const id = Number(line.slice(0, t1));
        if (needIds.has(id)) { const t2 = line.indexOf('\t', t1 + 1); names.set(id, line.slice(t1 + 1, t2 < 0 ? undefined : t2)); if (names.size === needIds.size) break; }
      }
      a.rl.close(); a.src.destroy();
    }
    // 4. authority rank of each (harmonic centrality position; 1 = strongest site on the web)
    me.stage = 'Ranking the linking sites';
    const needNames = new Set([...names.values(), ...want.keys()]); const ranks = new Map(); let nodes = 0;
    a = gunzipLines(fileOf(release, 'ranks'), prog);
    for await (const line of a.rl) {
      if (line.charCodeAt(0) === 35) continue;
      const f = line.split('\t'); nodes++;
      if (needNames.has(f[4])) { ranks.set(f[4], Number(f[0])); if (ranks.size === needNames.size) break; }
    }
    a.rl.close(); a.src.destroy();
    const N = 118_000_000; const score = r => (r ? Math.max(0, Math.round(100 * (1 - Math.log10(r) / Math.log10(N)))) : 0);
    fs.mkdirSync(OUT, { recursive: true });
    for (const d of domains) {
      const id = tIds.find(i => ids.get(i) === d);
      const list = id == null ? [] : [...sources.get(id)].map(i => names.get(i)).filter(Boolean).map(n => ({ domain: rev(n), rank: ranks.get(n) || null, score: score(ranks.get(n)) })).sort((x, y) => (x.rank || 1e12) - (y.rank || 1e12));
      const total = list.length + (id == null ? 0 : more.get(id));
      fs.writeFileSync(path.join(OUT, d + '.json'), JSON.stringify({ domain: d, release, at: new Date().toISOString(), found: id != null, rank: ranks.get(rev(d)) || null, score: score(ranks.get(rev(d))), referringDomains: total, strong: list.filter(x => x.score >= 50).length, sources: list.slice(0, 5000) }));
    }
    me.stage = 'Done';
  })().catch(e => { me.error = e.message; }).finally(() => { me.finished = true; });
  return graphStatus();
}

/** Saved results for these domains, plus the link gap for the first one against the rest. */
export function backlinkResults(domainsRaw) {
  const domains = [...new Set(domainsRaw.map(d => siteOf(cleanDomain(d))).filter(Boolean))].slice(0, 6);
  const res = domains.map(d => { try { return JSON.parse(fs.readFileSync(path.join(OUT, d + '.json'), 'utf8')); } catch { return { domain: d, missing: true }; } });
  const [me, ...others] = res; let gap = [];
  if (me && !me.missing && others.some(o => !o.missing)) {
    const mine = new Set(me.sources.map(s => s.domain)); const m = new Map();
    for (const o of others) if (!o.missing) for (const s of o.sources) { if (mine.has(s.domain) || domains.includes(s.domain)) continue; const e = m.get(s.domain) || { ...s, linksTo: [] }; e.linksTo.push(o.domain); m.set(s.domain, e); }
    gap = [...m.values()].sort((a, b) => b.linksTo.length - a.linksTo.length || (a.rank || 1e12) - (b.rank || 1e12)).slice(0, 500);
  }
  return { results: res.map(r => (r.missing ? r : { ...r, sources: r.sources.slice(0, 500) })), gap };
}
