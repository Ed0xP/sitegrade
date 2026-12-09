// Whole-site crawl: follows internal links and the XML sitemap, then reports site-wide problems.
import crypto from 'node:crypto';
import { safeFetch, decodeBody, settle, friendlyError, ScanError } from './net.js';
import { extract } from './extract.js';
import { renderHtml } from './render.js';
import { normalizeUrl, parseRobots, robotsAllows, gradeFor } from './scanner.js';

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp|pdf|zip|rar|gz|7z|mp[34]|mov|avi|wmv|webm|ogg|wav|docx?|xlsx?|pptx?|csv|exe|dmg|apk|css|js|json|xml|rss|atom|woff2?|ttf|eot)$/i;
const TRACKING = /^(utm_\w+|fbclid|gclid|msclkid|mc_[ce]id|_ga|_gl|ref)$/i;
const PENALTY = { error: 15, warning: 6, notice: 1.5 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const bare = h => h.toLowerCase().replace(/^www\./, '');
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;

export function canonUrl(href) {
  try {
    const u = new URL(href);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch { return null; }
}

export async function loadSitemaps(origin, declared, host) {
  const queue = [...new Set([...declared, origin + '/sitemap.xml', origin + '/sitemap_index.xml'])];
  const urls = new Set(); const sources = [];
  for (let n = 0; queue.length && n < 12 && urls.size < 5000; n++) {
    const sm = queue.shift();
    const r = await settle(safeFetch(sm, { timeout: 10000, maxBytes: 10_000_000 }));
    if (!r.ok || r.value.status !== 200) continue;
    const xml = decodeBody(r.value.body, r.value.headers.get('content-type') || '', sm);
    if (!/<(\w+:)?(urlset|sitemapindex)[\s>]/i.test(xml)) continue;
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&').trim());
    if (/<(\w+:)?sitemapindex/i.test(xml)) { for (const l of locs) if (!queue.includes(l)) queue.push(l); continue; }
    sources.push(sm);
    for (const l of locs) {
      const c = canonUrl(l);
      if (c && urls.size < 5000 && bare(new URL(c).hostname) === host) urls.add(c);
    }
  }
  return { found: sources.length > 0, urls, sources };
}

async function statusOf(url) {
  try {
    let r = await safeFetch(url, { method: 'HEAD', timeout: 8000, readBody: false });
    if ([400, 403, 405, 501].includes(r.status)) r = await safeFetch(url, { timeout: 8000, readBody: false });
    return r.status;
  } catch { return 0; }
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/**
 * crawl(url, { maxPages, concurrency, delayMs }, { progress(info), cancelled() })
 */
export async function crawl(input, opts = {}, hooks = {}) {
  const t0 = Date.now();
  const maxPages = Math.max(1, Math.min(Number(opts.maxPages) || 50, 2000));
  const startUrl = normalizeUrl(input);
  let first;
  try { first = await safeFetch(startUrl, { timeout: 20000, maxBytes: 3_000_000 }); }
  catch (e) { throw new ScanError(`Could not load ${startUrl}: ${friendlyError(e)}`); }
  if (first.status >= 400) throw new ScanError(`The start page returned HTTP ${first.status}, so the crawl could not begin.`);
  const home = canonUrl(first.url);
  const origin = new URL(home).origin; const host = bare(new URL(home).hostname); const hostPort = bare(new URL(home).host);
  const rel = u => (u.startsWith(origin) ? u.slice(origin.length) || '/' : u);

  let robots = { exists: false, parsed: { groups: [], sitemaps: [] } };
  const rr = await settle(safeFetch(origin + '/robots.txt', { timeout: 8000, maxBytes: 512_000 }));
  if (rr.ok && rr.value.status === 200) {
    const text = decodeBody(rr.value.body, rr.value.headers.get('content-type') || '');
    if (!/<html[\s>]/i.test(text.slice(0, 500))) robots = { exists: true, parsed: parseRobots(text) };
  }
  hooks.progress?.({ crawled: 0, queued: 1, max: maxPages, current: 'Reading sitemap…' });
  const sitemap = await loadSitemaps(origin, robots.parsed.sitemaps, host);

  const pages = new Map(); const seen = new Set(); const queue = [];
  const inlinks = new Map(); const externals = new Map();
  const note = (map, key, src) => { let s = map.get(key); if (!s) map.set(key, s = new Set()); if (s.size < 50) s.add(src); };
  const enqueue = (url, depth) => { if (seen.has(url)) return; seen.add(url); queue.push({ url, depth }); };
  let fetched = 0; let active = 0;
  const cancelled = () => hooks.cancelled?.() === true;

  const parse = (rec, r) => {
    const ctype = r.headers.get('content-type') || '';
    if (r.status !== 200 || !/html/i.test(ctype)) { rec.type = r.status >= 400 ? 'error' : 'file'; return; }
    const p = extract(r.rendered ?? decodeBody(r.body, ctype), r.url);
    const h1s = p.headings.filter(x => x.level === 1);
    Object.assign(rec, {
      type: 'html', title: (p.title || '').slice(0, 200), description: (p.description || '').slice(0, 320), h1: (h1s[0]?.text || '').slice(0, 160), h1Count: h1s.length,
      words: p.wordCount, lang: p.lang, viewport: !!p.viewport, canonical: p.canonical ? canonUrl(p.canonical) : null,
      noindex: /noindex|none/.test(p.robotsMeta) || /noindex|none/i.test(r.headers.get('x-robots-tag') || ''),
      imgs: p.images.length, imgsNoAlt: p.images.filter(i => i.alt === undefined).length, schema: p.schemaTypes.length > 0,
      mixed: rec.url.startsWith('https:') ? p.resourceUrls.filter(x => x.startsWith('http://')).length : 0,
      hash: crypto.createHash('sha1').update(((p.prose || '').split(' ').length >= 50 ? p.prose : p._text || '').toLowerCase()).digest('hex').slice(0, 16),
    });
    const out = new Set(); let ext = 0;
    for (const l of p.links) {
      const c = canonUrl(l.href); if (!c) continue;
      if (!l.internal || bare(new URL(c).host) !== hostPort) { ext++; note(externals, c, rec.url); continue; }
      if (c === rec.url) continue;
      out.add(c); note(inlinks, c, rec.url);
      if (!SKIP_EXT.test(new URL(c).pathname)) enqueue(c, rec.depth == null ? null : rec.depth + 1);
    }
    rec.outlinks = out.size; rec.externalLinks = ext; rec._out = out; rec._text = (p._text || '').toLowerCase().slice(0, 40000);
  };

  const visit = async ({ url, depth }) => {
    const u = new URL(url);
    const rec = { url, depth, inSitemap: sitemap.urls.has(url) };
    pages.set(url, rec);
    if (!robotsAllows(robots.parsed, u.pathname + u.search).allowed) { rec.type = 'blocked'; return; }
    fetched++;
    hooks.progress?.({ crawled: fetched, queued: queue.length, max: maxPages, current: rel(url) });
    let r;
    try {
      r = url === home && first ? { ...first, hops: [] } : await safeFetch(url, { timeout: 15000, maxBytes: 3_000_000 });
      first = null;
    } catch (e) { rec.type = 'error'; rec.status = 0; rec.error = friendlyError(e); return; }
    if (opts.render && r.status === 200 && /html/i.test(r.headers.get('content-type') || '')) { const h = await settle(renderHtml(r.url)); if (h.ok) r = { ...r, rendered: h.value }; else rec.renderError = h.error; }
    Object.assign(rec, { status: r.status, ttfb: r.ttfb, bytes: r.bytes, hops: r.hops.length });
    if (!r.hops.length) return parse(rec, r);
    const target = canonUrl(r.url);
    Object.assign(rec, { type: 'redirect', redirectTo: target, status: r.hops[0].status });
    if (!target || bare(new URL(target).hostname) !== host || seen.has(target)) return;
    seen.add(target);
    const t = { url: target, depth, inSitemap: sitemap.urls.has(target), status: r.status, ttfb: r.ttfb, bytes: r.bytes, hops: 0 };
    pages.set(target, t);
    parse(t, r);
  };

  const run = () => Promise.all(Array.from({ length: opts.concurrency || (opts.render ? 2 : 4) }, async () => {
    for (;;) {
      if (cancelled() || fetched >= maxPages) return;
      const item = queue.shift();
      if (!item) { if (active === 0) return; await sleep(40); continue; }
      active++;
      try { await visit(item); } catch (e) { const rec = pages.get(item.url); if (rec && !rec.type) { rec.type = 'error'; rec.status = 0; rec.error = String(e.message || e); } } finally { active--; }
      await sleep(opts.delayMs ?? 120);
    }
  }));

  enqueue(home, 0);
  await run();
  const linksExhausted = queue.length === 0;
  if (!cancelled() && fetched < maxPages) {
    for (const su of sitemap.urls) if (!seen.has(su)) { seen.add(su); queue.push({ url: su, depth: null }); }
    await run();
  }
  const capped = queue.length > 0;

  // Check link targets that were not crawled as pages (files, or pages beyond the limit) and a sample of external links.
  hooks.progress?.({ crawled: fetched, queued: 0, max: maxPages, current: 'Checking links…' });
  const loose = new Map();
  const unknown = [...inlinks.keys()].filter(t => !pages.has(t)).slice(0, 80);
  const extSample = [...externals.keys()].slice(0, opts.maxExternal ?? 40);
  const extStatus = new Map();
  if (!cancelled()) {
    await pool(unknown, 6, async t => { loose.set(t, await statusOf(t)); });
    await pool(extSample, 6, async t => { extStatus.set(t, await statusOf(t)); });
  }

  // ---------- analysis ----------
  const all = [...pages.values()];
  const html = all.filter(p => p.type === 'html');
  const redirectsTo = new Map();
  for (const p of all) if (p.type === 'redirect' && p.redirectTo) note(redirectsTo, p.redirectTo, p.url);
  const sources = u => [...(inlinks.get(u) || [])];
  for (const p of html) p.inlinks = new Set([...sources(p.url), ...[...(redirectsTo.get(p.url) || [])].flatMap(sources)]).size;
  const indexable = html.filter(p => !p.noindex && (!p.canonical || p.canonical === p.url));
  for (const p of html) p.indexable = indexable.includes(p);
  const from = u => { const s = sources(u); return s.length ? ` · linked from ${s.slice(0, 3).map(rel).join(', ')}${s.length > 3 ? ` and ${s.length - 3} more` : ''}` : ''; };

  const issues = []; const hits = new Map();
  const issue = (id, severity, title, why, fix, rows) => {
    if (!rows.length) return;
    issues.push({ id, severity, title, why, fix, count: rows.length, rows: rows.slice(0, 500).map(r => ({ url: r.url, note: r.note || '' })) });
    for (const r of rows) for (const u of r.blame || [r.url]) { if (!hits.has(u)) hits.set(u, []); hits.get(u).push(severity); }
  };
  const groups = (list, key) => {
    const m = new Map();
    for (const p of list) { const k = key(p); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(p); }
    return [...m.values()].filter(g => g.length > 1);
  };
  const dupRows = (gs, label, show) => gs.flatMap(g => g.map(p => ({ url: p.url, note: `Same ${label} as ${plural(g.length - 1, 'other page')}${show ? `: “${show(p).slice(0, 90)}”` : ` (${g.filter(o => o !== p).slice(0, 2).map(o => rel(o.url)).join(', ')})`}` })));

  const broken = [
    ...all.filter(p => p.type === 'error' && sources(p.url).length).map(p => ({ url: p.url, status: p.status, error: p.error })),
    ...[...loose].filter(([, s]) => s === 0 || s === 404 || s === 410 || s >= 500).map(([url, status]) => ({ url, status })),
  ];
  issue('broken', 'error', 'Broken internal links', 'These links lead to pages that return an error. Visitors hit a dead end and search engines waste their crawl on them.', 'Fix the link to point at a working page, or restore or redirect (301) the missing URL.',
    broken.map(b => ({ url: b.url, note: `${b.status ? 'HTTP ' + b.status : b.error || 'No response'}${from(b.url)}`, blame: sources(b.url) })));
  issue('broken-external', 'warning', 'Broken external links', 'Links to other websites that no longer work.', 'Update or remove the dead links.',
    [...extStatus].filter(([, s]) => s === 0 || s === 404 || s === 410 || s >= 500).map(([url, s]) => ({ url, note: `${s ? 'HTTP ' + s : 'No response'} · linked from ${[...externals.get(url)].slice(0, 3).map(rel).join(', ')}`, blame: [...externals.get(url)] })));
  issue('redirect-links', 'warning', 'Internal links that redirect', 'These links work, but go through a redirect first. That slows visitors down and leaks a little ranking value each hop.', 'Update the links to point straight at the final URL.',
    all.filter(p => p.type === 'redirect' && sources(p.url).length).map(p => ({ url: p.url, note: `${p.status} → ${rel(p.redirectTo || '?')}${from(p.url)}`, blame: sources(p.url) })));
  issue('redirect-chain', 'warning', 'Redirect chains', 'URLs that redirect two or more times before reaching a page.', 'Redirect straight to the final URL in a single hop.', all.filter(p => p.hops >= 2).map(p => ({ url: p.url, note: `${p.hops} hops → ${rel(p.redirectTo || '?')}` })));
  issue('dup-title', 'error', 'Duplicate title tags', 'Several pages share the same title, so search engines can’t tell which one to rank and searchers can’t tell them apart.', 'Give every page a unique title that describes its own content.', dupRows(groups(indexable, p => p.title.toLowerCase()), 'title', p => p.title));
  issue('dup-content', 'error', 'Duplicate content', 'These pages have the same body text. Google will pick one and ignore the others.', 'Merge the pages, or point the duplicates at the main version with a canonical tag or a 301 redirect.', dupRows(groups(indexable.filter(p => p.words >= 50), p => p.hash), 'content', null));
  issue('dup-desc', 'warning', 'Duplicate meta descriptions', 'Several pages share one meta description.', 'Write a unique description for each page.', dupRows(groups(indexable, p => p.description.toLowerCase()), 'description', p => p.description));
  issue('no-title', 'error', 'Missing title tags', 'Pages with no <title>.', 'Add a unique 30–60 character title to each page.', html.filter(p => !p.title).map(p => ({ url: p.url })));
  issue('no-desc', 'warning', 'Missing meta descriptions', 'Without a description, Google picks its own snippet from the page.', 'Add a 70–160 character meta description to each page.', indexable.filter(p => !p.description).map(p => ({ url: p.url })));
  issue('no-h1', 'warning', 'Missing H1 headings', 'Pages with no H1 heading.', 'Add one H1 that states what the page is about.', html.filter(p => !p.h1Count).map(p => ({ url: p.url })));
  issue('multi-h1', 'notice', 'Multiple H1 headings', 'Pages with more than one H1.', 'Keep one H1 and demote the rest to H2.', html.filter(p => p.h1Count > 1).map(p => ({ url: p.url, note: `${p.h1Count} H1s` })));
  issue('title-long', 'notice', 'Titles too long', 'Titles over 60 characters are cut off in search results.', 'Shorten to about 60 characters.', indexable.filter(p => p.title.length > 60).map(p => ({ url: p.url, note: `${p.title.length} characters` })));
  issue('title-short', 'notice', 'Titles too short', 'Titles under 30 characters waste space you could use for keywords.', 'Lengthen to 30–60 characters.', indexable.filter(p => p.title && p.title.length < 30).map(p => ({ url: p.url, note: `${p.title.length} characters: “${p.title}”` })));
  issue('desc-length', 'notice', 'Meta description length', 'Descriptions outside 70–160 characters are either truncated or too thin to persuade.', 'Aim for 70–160 characters.', indexable.filter(p => p.description && (p.description.length < 70 || p.description.length > 160)).map(p => ({ url: p.url, note: `${p.description.length} characters` })));
  issue('thin', 'warning', 'Thin content', 'Pages with under 300 words rarely rank for anything competitive.', 'Expand the page with useful detail, merge it into a stronger page, or set it to noindex if it has no search value.', indexable.filter(p => p.words < 300).map(p => ({ url: p.url, note: `${p.words} words` })));
  issue('canonical-broken', 'error', 'Canonical points to a broken or redirecting URL', 'The canonical tag names a URL that does not return a normal page, so the signal is ignored.', 'Point the canonical at a live, indexable URL.', html.filter(p => p.canonical && p.canonical !== p.url && pages.has(p.canonical) && pages.get(p.canonical).type !== 'html').map(p => ({ url: p.url, note: `→ ${rel(p.canonical)}` })));
  issue('orphan', 'warning', 'Orphan pages', `Pages listed in the sitemap that no crawled page links to${linksExhausted ? '' : ' (the crawl hit its page limit, so some links may not have been seen)'}. Pages without internal links get little ranking strength.`, 'Link to these pages from relevant pages or navigation, or remove them from the sitemap.', html.filter(p => p.inSitemap && !p.inlinks && p.url !== home).map(p => ({ url: p.url })));
  if (sitemap.found) {
    const why = p => (p.type === 'redirect' ? `redirects to ${rel(p.redirectTo || '?')}` : p.type === 'error' ? `returns ${p.status || 'no response'}` : p.type === 'blocked' ? 'blocked by robots.txt' : p.noindex ? 'set to noindex' : p.canonical && p.canonical !== p.url ? `canonical points to ${rel(p.canonical)}` : null);
    issue('sitemap-dirty', 'warning', 'Sitemap lists URLs that can’t be indexed', 'A sitemap should only contain live, indexable pages. Errors in it make search engines trust it less.', 'Remove these URLs from the sitemap or fix them.', all.filter(p => p.inSitemap && why(p)).map(p => ({ url: p.url, note: why(p) })));
    issue('not-in-sitemap', 'notice', 'Pages missing from the sitemap', 'Indexable pages found by crawling that the sitemap doesn’t list.', 'Add them to the XML sitemap so search engines discover changes quickly.', indexable.filter(p => !p.inSitemap).map(p => ({ url: p.url })));
  } else issue('no-sitemap', 'warning', 'No XML sitemap', 'No sitemap was found in robots.txt or at /sitemap.xml.', 'Generate an XML sitemap, reference it in robots.txt and submit it in Google Search Console.', [{ url: origin + '/sitemap.xml', blame: [] }]);
  if (!robots.exists) issue('no-robots', 'notice', 'No robots.txt', 'The site has no robots.txt file.', 'Add a robots.txt that points to your sitemap.', [{ url: origin + '/robots.txt', blame: [] }]);
  issue('slow', 'warning', 'Slow server response', 'Pages that took more than 1.5 seconds to start responding.', 'Add page caching, check slow database queries, or upgrade hosting.', html.filter(p => p.ttfb > 1500).map(p => ({ url: p.url, note: `${p.ttfb} ms` })));
  issue('missing-alt', 'warning', 'Images without alt text', 'Pages with images that have no alt attribute.', 'Add descriptive alt text (or alt="" for decorative images).', html.filter(p => p.imgsNoAlt).map(p => ({ url: p.url, note: `${p.imgsNoAlt} of ${plural(p.imgs, 'image')}` })));
  issue('mixed', 'error', 'Mixed content', 'HTTPS pages that load files over insecure HTTP. Browsers block or warn about these.', 'Change the resource URLs to https://.', html.filter(p => p.mixed).map(p => ({ url: p.url, note: plural(p.mixed, 'insecure resource') })));
  issue('no-viewport', 'warning', 'Not mobile-ready', 'Pages with no viewport meta tag render zoomed-out on phones.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', html.filter(p => !p.viewport).map(p => ({ url: p.url })));
  issue('noindex', 'notice', 'Pages set to noindex', 'These pages ask search engines not to index them. Check each one is intentional.', 'Remove the noindex directive from any page you want in search results.', html.filter(p => p.noindex).map(p => ({ url: p.url })));
  issue('blocked', 'notice', 'Blocked by robots.txt', 'Linked URLs that robots.txt tells search engines not to crawl.', 'Check each rule is intentional. Blocked pages can’t pass on or receive ranking signals properly.', all.filter(p => p.type === 'blocked').map(p => ({ url: p.url, note: from(p.url).replace(/^ · /, '') })));
  issue('canonical-other', 'notice', 'Canonicalised to another page', 'These pages name a different URL as the original, so they won’t be indexed themselves.', 'Confirm each canonical is intentional.', html.filter(p => p.canonical && p.canonical !== p.url).map(p => ({ url: p.url, note: `→ ${rel(p.canonical)}` })));
  issue('deep', 'notice', 'Pages buried deep in the site', 'Pages four or more clicks from the homepage are crawled less often and rank less well.', 'Link to important pages from the homepage, navigation or hub pages.', html.filter(p => p.depth >= 4).map(p => ({ url: p.url, note: `${p.depth} clicks from home` })));
  if (html.length > 8) issue('weak-links', 'notice', 'Only one internal link', 'Indexable pages that just one other page links to.', 'Add links from related pages, using descriptive anchor text.', indexable.filter(p => p.inlinks === 1 && p.url !== home).map(p => ({ url: p.url })));
  issue('no-lang', 'notice', 'Language not declared', 'Pages without a lang attribute on <html>.', 'Add lang="en" (or your language) to the <html> tag.', html.filter(p => !p.lang).map(p => ({ url: p.url })));
  issue('big-html', 'notice', 'Very large HTML', 'Pages whose HTML is over 500 KB.', 'Trim inline scripts, styles and embedded data.', html.filter(p => p.bytes > 500_000).map(p => ({ url: p.url, note: `${Math.round(p.bytes / 1024)} KB` })));

  // Link strength: an internal PageRank, so you can see which pages your own links favour.
  const idx = new Map(html.map((p, i) => [p.url, i])); const n = html.length || 1; let pr = new Float64Array(html.length).fill(1 / n);
  const outs = html.map(p => [...(p._out || [])].map(u => idx.get(pages.get(u)?.type === 'redirect' ? pages.get(u).redirectTo : u)).filter(i => i != null));
  for (let it = 0; it < 20; it++) {
    const nx = new Float64Array(html.length).fill(0.15 / n); let dangling = 0;
    outs.forEach((o, i) => { if (!o.length) dangling += pr[i]; else for (const j of o) nx[j] += (0.85 * pr[i]) / o.length; });
    for (let i = 0; i < nx.length; i++) nx[i] += (0.85 * dangling) / n;
    pr = nx;
  }
  const prMax = Math.max(1e-12, ...pr); html.forEach((p, i) => { p.strength = Math.round(100 * Math.log10(1 + (9 * pr[i]) / prMax)); });
  // Internal-link suggestions: pages that mention another page's topic in their text but do not link to it.
  const phraseOf = p => { const src = ((p.h1 || '').split(/\s+/).length >= 2 && (p.h1 || '').split(/\s+/).length <= 5 ? p.h1 : (p.title || '').split(/\s[|–—:-]\s/)[0]).toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim(); const w = src.split(' '); return w.length >= 2 && w.length <= 5 && src.length >= 8 ? src : null; };
  const linkSuggestions = [];
  for (const target of [...indexable].sort((a, b) => a.inlinks - b.inlinks)) {
    if (linkSuggestions.length >= 300) break;
    const ph = target.url === home ? null : phraseOf(target); if (!ph) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}\\p{N}]|$)`, 'u');
    for (const src of html) { if (src === target || !src._text || src._out?.has(target.url)) continue; if (re.test(src._text)) { linkSuggestions.push({ from: src.url, to: target.url, phrase: ph, inlinks: target.inlinks }); if (linkSuggestions.length >= 300) break; } }
  }

  const order = { error: 0, warning: 1, notice: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  for (const p of html) {
    const h = hits.get(p.url) || [];
    p.errors = h.filter(s => s === 'error').length; p.warnings = h.filter(s => s === 'warning').length; p.notices = h.filter(s => s === 'notice').length;
    p.score = Math.max(0, Math.round(100 - h.reduce((a, s) => a + PENALTY[s], 0)));
  }
  const score = html.length ? Math.round(html.reduce((a, p) => a + p.score, 0) / html.length) : 0;
  const tally = sev => issues.filter(i => i.severity === sev).reduce((a, i) => a + i.count, 0);
  const dist = (list, key) => list.reduce((m, p) => { const k = key(p); m[k] = (m[k] || 0) + 1; return m; }, {});
  const avg = (list, f) => (list.length ? Math.round(list.reduce((a, p) => a + f(p), 0) / list.length) : 0);

  return {
    start: startUrl, home, origin, crawledAt: new Date().toISOString(), durationMs: Date.now() - t0,
    maxPages, capped, cancelled: cancelled(), rendered: !!opts.render, score, grade: gradeFor(score),
    totals: { errors: tally('error'), warnings: tally('warning'), notices: tally('notice') },
    counts: { fetched, html: html.length, indexable: indexable.length, redirects: all.filter(p => p.type === 'redirect').length, errors: all.filter(p => p.type === 'error').length, blocked: all.filter(p => p.type === 'blocked').length, files: all.filter(p => p.type === 'file').length, externalChecked: extStatus.size },
    statusDist: dist(all, p => (p.type === 'blocked' ? 'Blocked' : p.type === 'redirect' ? 'Redirect (3xx)' : !p.status ? 'No response' : p.status >= 500 ? 'Server error (5xx)' : p.status >= 400 ? 'Not found (4xx)' : 'OK (200)')),
    depthDist: dist(html, p => (p.depth == null ? 'Sitemap only' : String(p.depth))),
    averages: { ttfb: avg(html, p => p.ttfb || 0), words: avg(html, p => p.words || 0), inlinks: avg(html, p => p.inlinks || 0) },
    sitemap: { found: sitemap.found, urls: sitemap.urls.size, sources: sitemap.sources }, robots: { exists: robots.exists },
    issues, linkSuggestions,
    pages: all.map(p => ({
      url: p.url, type: p.type, status: p.status ?? null, depth: p.depth, inSitemap: p.inSitemap, indexable: !!p.indexable, title: p.title || '', description: p.description || '', h1: p.h1 || '',
      words: p.words ?? null, inlinks: p.inlinks ?? sources(p.url).length, outlinks: p.outlinks ?? null, ttfb: p.ttfb ?? null, bytes: p.bytes ?? null, redirectTo: p.redirectTo || null,
      errors: p.errors ?? null, warnings: p.warnings ?? null, notices: p.notices ?? null, score: p.score ?? null, strength: p.strength ?? null,
    })),
  };
}
