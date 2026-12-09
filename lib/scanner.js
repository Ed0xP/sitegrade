// The audit: fetches a page plus its supporting files, runs the checks and scores them.
import { safeFetch, decodeBody, settle, friendlyError, ScanError } from './net.js';
import { extract } from './extract.js';
import { gatherExtras, extraChecks, AI_BOTS } from './extra.js';
import { renderPage } from './render.js';

export const CATEGORIES = [
  { id: 'onpage', label: 'On-page SEO', weight: 30 },
  { id: 'keyword', label: 'Target keyword', weight: 15 },
  { id: 'technical', label: 'Technical SEO', weight: 20 },
  { id: 'performance', label: 'Performance', weight: 20 },
  { id: 'mobile', label: 'Mobile & usability', weight: 8 },
  { id: 'social', label: 'Social', weight: 7 },
  { id: 'security', label: 'Security', weight: 10 },
  { id: 'a11y', label: 'Accessibility', weight: 8 },
  { id: 'ai', label: 'AI search readiness', weight: 5 },
  { id: 'local', label: 'Local SEO', weight: 10 },
];

const P = 'pass', W = 'warn', F = 'fail', I = 'info';
const VALUE = { pass: 1, warn: 0.5, fail: 0 };

export function gradeFor(score) {
  const bands = [[95, 'A+'], [90, 'A'], [85, 'A-'], [80, 'B+'], [75, 'B'], [70, 'B-'], [65, 'C+'], [60, 'C'], [55, 'C-'], [50, 'D+'], [45, 'D'], [40, 'D-']];
  return (bands.find(([min]) => score >= min) || [0, 'F'])[1];
}

export function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw new ScanError('Enter a website address to scan.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new ScanError('That does not look like a valid web address.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new ScanError('Only http and https URLs can be scanned.');
  if (!u.hostname.includes('.') && u.hostname !== 'localhost' && !/^\[/.test(u.hostname)) throw new ScanError('That does not look like a valid domain.');
  u.hash = '';
  return u.href;
}

const kb = n => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB');
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;

// ---------- supporting fetches ----------

function robotsRegex(pattern) {
  let re = '^';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') re += '.*';
    else if (c === '$' && i === pattern.length - 1) re += '$';
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(re);
}

export function parseRobots(text) {
  const groups = []; let cur = null; let lastWasAgent = false; const sitemaps = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(); const val = m[2].trim();
    if (key === 'sitemap') { if (val) sitemaps.push(val); continue; }
    if (key === 'user-agent') {
      if (!lastWasAgent || !cur) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase()); lastWasAgent = true; continue;
    }
    lastWasAgent = false;
    if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val });
  }
  return { groups, sitemaps };
}

export function robotsAllows(parsed, path, agent = 'googlebot') {
  const group = parsed.groups.find(g => g.agents.includes(agent)) || parsed.groups.find(g => g.agents.includes('*'));
  if (!group) return { allowed: true, rule: null };
  let best = null;
  for (const r of group.rules) {
    if (!r.path) continue; // empty Disallow = allow everything
    if (robotsRegex(r.path).test(path)) {
      if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
    }
  }
  return { allowed: !best || best.allow, rule: best ? `${best.allow ? 'Allow' : 'Disallow'}: ${best.path}` : null };
}

async function checkRobots(origin, pageUrl) {
  const r = await safeFetch(origin + '/robots.txt', { timeout: 8000, maxBytes: 512_000 });
  const text = decodeBody(r.body, r.headers.get('content-type') || '');
  if (r.status !== 200 || /<html[\s>]/i.test(text.slice(0, 500))) return { exists: false, status: r.status, sitemaps: [] };
  const parsed = parseRobots(text);
  const u = new URL(pageUrl);
  const page = robotsAllows(parsed, u.pathname + u.search);
  const root = robotsAllows(parsed, '/');
  return { exists: true, status: 200, sitemaps: parsed.sitemaps, pageAllowed: page.allowed, rule: page.rule, blocksAll: !root.allowed, lines: text.split('\n').length,
    ai: AI_BOTS.map(b => ({ ...b, allowed: robotsAllows(parsed, u.pathname + u.search, b.agent.toLowerCase()).allowed })) };
}

async function checkSitemap(origin, fromRobots) {
  const candidates = [...new Set([...fromRobots, origin + '/sitemap.xml', origin + '/sitemap_index.xml'])].slice(0, 4);
  for (const c of candidates) {
    const r = await settle(safeFetch(c, { timeout: 10000, maxBytes: 10_000_000 }));
    if (!r.ok || r.value.status !== 200) continue;
    const xml = decodeBody(r.value.body, r.value.headers.get('content-type') || '', c);
    if (/<(\w+:)?(urlset|sitemapindex)[\s>]/i.test(xml)) {
      return { found: true, url: c, inRobots: fromRobots.includes(c), index: /<(\w+:)?sitemapindex/i.test(xml), entries: (xml.match(/<(\w+:)?loc>/gi) || []).length };
    }
  }
  return { found: false, tried: candidates };
}

async function probe404(origin) {
  const r = await safeFetch(`${origin}/seo-scan-check-${Math.random().toString(36).slice(2, 10)}`, { timeout: 8000, readBody: false });
  return { status: r.status, redirected: r.hops.length > 0, finalUrl: r.url };
}

async function checkHttpRedirect(finalUrl) {
  const u = new URL(finalUrl);
  if (u.protocol !== 'https:') return { applicable: false };
  u.protocol = 'http:';
  const r = await safeFetch(u.href, { timeout: 8000, readBody: false });
  return { applicable: true, redirects: r.url.startsWith('https:'), firstStatus: r.hops[0]?.status ?? r.status, finalUrl: r.url };
}

async function checkHostVariant(finalUrl) {
  const u = new URL(finalUrl);
  const host = u.hostname;
  if (/^[\d.]+$/.test(host) || host.split('.').length < 2) return { applicable: false };
  const variant = host.startsWith('www.') ? host.slice(4) : 'www.' + host;
  const v = new URL(u.origin); v.hostname = variant;
  const r = await settle(safeFetch(v.href, { timeout: 8000, readBody: false }));
  if (!r.ok) return { applicable: true, variant, reachable: false, error: r.error };
  return { applicable: true, variant, reachable: true, consolidated: new URL(r.value.url).hostname === host, landedOn: r.value.url, status: r.value.status };
}

async function checkFavicon(origin) {
  const r = await safeFetch(origin + '/favicon.ico', { timeout: 6000, readBody: false });
  return r.status === 200 && /image|icon|octet/i.test(r.headers.get('content-type') || 'image');
}

async function checkLinks(links, max) {
  const seen = new Set(); const pick = [];
  for (const internal of [true, false]) {
    for (const l of links) {
      if (l.internal !== internal || seen.has(l.href)) continue;
      seen.add(l.href);
      if (pick.length < (internal ? Math.ceil(max * 0.6) : max)) pick.push(l);
    }
  }
  const results = []; let i = 0;
  const worker = async () => {
    while (i < pick.length) {
      const l = pick[i++];
      let status = null, error = null;
      try {
        let r = await safeFetch(l.href, { method: 'HEAD', timeout: 8000, readBody: false });
        if ([400, 403, 405, 501].includes(r.status)) r = await safeFetch(l.href, { timeout: 8000, readBody: false });
        status = r.status;
      } catch (e) { error = friendlyError(e); }
      results.push({ ...l, status, error });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const broken = results.filter(r => r.status && (r.status === 404 || r.status === 410 || r.status >= 500));
  const blocked = results.filter(r => r.status === 401 || r.status === 403 || r.status === 429 || r.status === 999);
  const unreachable = results.filter(r => !r.status);
  return { checked: results.length, broken, blocked, unreachable };
}

// ---------- main ----------

export async function scan(input, opts = {}) {
  const started = Date.now();
  const url = normalizeUrl(input);
  let main;
  try { main = await safeFetch(url, { timeout: 20000 }); }
  catch (e) { throw new ScanError(`Could not load ${url}: ${friendlyError(e)}`); }

  const ctype = main.headers.get('content-type') || '';
  const html = decodeBody(main.body, ctype);
  if (main.status >= 400) {
    const challenge = main.headers.get('cf-mitigated') || /just a moment|attention required|captcha|access denied|bot protection|are you a robot/i.test(html.slice(0, 20000));
    if ([401, 403, 429, 503].includes(main.status) && challenge) throw new ScanError(`The site blocked the scanner (HTTP ${main.status}). It uses bot protection (e.g. Cloudflare) that stops automated audits. Try running the scanner from a different network, or ask the site owner to allow it.`);
    if (main.status === 404 || main.status === 410) throw new ScanError(`That page doesn't exist (HTTP ${main.status}). Check the URL.`);
    if (main.status === 401 || main.status === 403) throw new ScanError(`The site refused access (HTTP ${main.status}). The page may need a login, or the site blocks automated tools.`);
    throw new ScanError(`The server responded with an error (HTTP ${main.status}). Try again later.`);
  }
  if (ctype && !/html|xml/i.test(ctype)) throw new ScanError(`That URL returned "${ctype.split(';')[0]}", not a web page.`);
  if (!html.trim()) throw new ScanError(`The page returned an empty response (HTTP ${main.status}).`);

  const rawPage = extract(html, main.url);
  let page = rawPage; let rendered = null;
  if (opts.render) {
    const r = await settle(renderPage(main.url));
    if (r.ok) { rendered = r.value; page = extract(rendered.html, main.url); }
    else rendered = { error: r.error };
  }
  const origin = new URL(main.url).origin;

  const robotsP = settle(checkRobots(origin, main.url));
  const [robots, sitemap, notFound, httpRedirect, hostVariant, faviconFile, links, extras] = await Promise.all([
    robotsP,
    robotsP.then(r => settle(checkSitemap(origin, r.ok ? r.value.sitemaps : []))),
    settle(probe404(origin)),
    settle(checkHttpRedirect(main.url)),
    settle(checkHostVariant(main.url)),
    page.favicon ? Promise.resolve({ ok: true, value: true }) : settle(checkFavicon(origin)),
    opts.checkLinks === false ? Promise.resolve({ ok: false, error: 'skipped' }) : settle(checkLinks(page.links, opts.maxLinks ?? 25)),
    gatherExtras({ main, page }),
  ]);

  const ctx = { url, main, html, page, rawPage, rendered, robots, sitemap, notFound, httpRedirect, hostVariant, faviconFile, links, extras, opts };
  const checks = runChecks(ctx);
  return buildReport(ctx, checks, Date.now() - started);
}

function runChecks(ctx) {
  const { url, main, html, page, robots, sitemap, notFound, httpRedirect, hostVariant, faviconFile, links } = ctx;
  const checks = [];
  const add = (cat, id, title, weight, status, value, detail, fix, items) =>
    checks.push({ cat, id, title, weight, status, value, detail, fix: status === P || status === I ? null : fix, items: items?.length ? items.slice(0, 60) : undefined });
  const h = k => main.headers.get(k);
  const isHttps = main.url.startsWith('https:');

  // ---------------- On-page ----------------
  const t = page.title; const tl = t ? [...t].length : 0;
  if (!t) add('onpage', 'title', 'Title tag', 10, F, 'Missing', 'The page has no <title>. It is the clickable headline in search results and a strong ranking signal.', 'Add a unique, descriptive <title> of 30–60 characters that leads with the main topic of the page.');
  else if (tl >= 30 && tl <= 60) add('onpage', 'title', 'Title tag', 10, page.titleCount > 1 ? W : P, `${tl} characters`, `“${t}”${page.titleCount > 1 ? ` — but ${page.titleCount} title tags were found.` : ''}`, 'Keep a single <title> tag in the <head>.');
  else add('onpage', 'title', 'Title tag', 10, tl < 10 ? F : W, `${tl} characters`, `“${t}” is ${tl < 30 ? 'short' : 'long'}; ideal length is 30–60 characters${tl > 60 ? ' (Google truncates at roughly 580px).' : '.'}`, tl < 30 ? 'Lengthen the title with your main keyword and a clear benefit or brand name.' : 'Shorten the title to about 60 characters so it is not cut off in search results.');

  const d = page.description; const dl = d ? [...d].length : 0;
  if (!d) add('onpage', 'description', 'Meta description', 8, F, 'Missing', 'There is no meta description, so search engines will pick a snippet from the page text.', 'Add a <meta name="description"> of 70–160 characters that summarises the page and invites the click.');
  else if (dl >= 70 && dl <= 160) add('onpage', 'description', 'Meta description', 8, page.descriptionCount > 1 ? W : P, `${dl} characters`, `“${d}”${page.descriptionCount > 1 ? ' — multiple description tags found.' : ''}`, 'Keep only one meta description tag.');
  else add('onpage', 'description', 'Meta description', 8, W, `${dl} characters`, `“${d}” is ${dl < 70 ? 'short' : 'long'}; aim for 70–160 characters.`, dl < 70 ? 'Expand the description to explain what the page offers and why to click.' : 'Trim the description to about 155 characters so it is not truncated.');

  const h1s = page.headings.filter(x => x.level === 1);
  if (h1s.length === 1) add('onpage', 'h1', 'H1 heading', 8, h1s[0].text ? P : W, '1 found', h1s[0].text ? `“${h1s[0].text}”` : 'The H1 is empty.', 'Put descriptive text in the H1.');
  else if (!h1s.length) add('onpage', 'h1', 'H1 heading', 8, F, 'Missing', 'No H1 heading was found. The H1 tells users and search engines what the page is about.', 'Add one H1 that states the page’s main topic, ideally including your primary keyword.');
  else add('onpage', 'h1', 'H1 heading', 8, W, `${h1s.length} found`, 'More than one H1 makes the main topic less clear.', 'Use a single H1 and demote the others to H2/H3.', h1s.map(x => x.text || '(empty)'));

  const skips = [];
  page.headings.forEach((x, i) => { const prev = page.headings[i - 1]; if (prev && x.level > prev.level + 1) skips.push(`H${prev.level} → H${x.level}: “${x.text.slice(0, 60)}”`); });
  const h2n = page.headings.filter(x => x.level === 2).length;
  add('onpage', 'headings', 'Heading structure', 4, !h2n ? W : skips.length ? W : P, `${page.headings.length} headings`,
    !h2n ? 'No H2 subheadings were found. Subheadings break content into scannable sections.' : skips.length ? `${plural(skips.length, 'heading level skip')} found.` : 'Headings follow a logical order.',
    !h2n ? 'Structure the content with H2 subheadings for each main section.' : 'Avoid skipping levels (e.g. H2 straight to H4) so the outline stays logical.', skips);

  const wc = page.wordCount;
  add('onpage', 'content', 'Content length', 6, wc >= 600 ? P : wc >= 300 ? W : F, `${wc.toLocaleString('en')} words`,
    wc >= 600 ? 'The page has a healthy amount of text content.' : `Pages with thin content (under ${wc < 300 ? 300 : 600} words) tend to rank poorly for competitive terms.`,
    'Add useful, original text that fully answers the questions people searching for this topic have. If the content is rendered by JavaScript, consider server-side rendering so crawlers see it.');

  const imgs = page.images; const noAlt = imgs.filter(i => i.alt === undefined);
  add('onpage', 'alt', 'Image alt text', 6, !imgs.length || !noAlt.length ? P : noAlt.length / imgs.length <= 0.1 ? W : F,
    imgs.length ? `${imgs.length - noAlt.length}/${imgs.length} have alt` : 'No images',
    noAlt.length ? `${plural(noAlt.length, 'image')} ${noAlt.length === 1 ? 'lacks' : 'lack'} an alt attribute, hurting accessibility and image search.` : 'All images have alt attributes.',
    'Add descriptive alt text to meaningful images (and alt="" to purely decorative ones).', noAlt.map(i => i.src));

  if (!page.canonical) add('onpage', 'canonical', 'Canonical tag', 5, W, 'Missing', 'No rel="canonical" link. Canonicals stop duplicate URLs (tracking parameters, http/https, www) from splitting ranking signals.', 'Add <link rel="canonical" href="…"> pointing to the preferred URL of this page.');
  else {
    const same = page.canonical.replace(/\/$/, '') === main.url.replace(/[?#].*$/, '').replace(/\/$/, '');
    add('onpage', 'canonical', 'Canonical tag', 5, page.canonicalCount > 1 ? F : same ? P : I, same ? 'Self-referencing' : 'Points elsewhere',
      page.canonicalCount > 1 ? 'Multiple canonical tags — Google may ignore all of them.' : same ? page.canonical : `Canonical points to ${page.canonical}. That’s fine if intentional; otherwise this page may not be indexed.`,
      'Keep exactly one canonical tag.');
  }

  const xrobots = (h('x-robots-tag') || '').toLowerCase();
  const noindex = /noindex|none/.test(page.robotsMeta) || /noindex|none/.test(xrobots);
  const nofollowAll = /nofollow|none/.test(page.robotsMeta);
  const robotsBlocked = robots.ok && robots.value.exists && robots.value.pageAllowed === false;
  add('onpage', 'indexable', 'Indexability', 10, noindex || robotsBlocked ? F : nofollowAll ? W : P,
    noindex ? 'noindex' : robotsBlocked ? 'Blocked by robots.txt' : 'Indexable',
    noindex ? `The page tells search engines not to index it (${page.robotsMeta || 'X-Robots-Tag: ' + xrobots}).` : robotsBlocked ? `robots.txt blocks Googlebot from this URL (${robots.value.rule}).` : nofollowAll ? 'The page is indexable but meta robots says nofollow, so its links pass no value.' : 'Search engines are allowed to index this page.',
    noindex ? 'Remove the noindex directive if you want this page in search results.' : robotsBlocked ? 'Update robots.txt so this URL is not disallowed.' : 'Remove nofollow from the meta robots tag unless intended.');

  add('onpage', 'lang', 'Language declared', 3, page.lang ? P : W, page.lang || 'Missing',
    page.lang ? `<html lang="${page.lang}">` : 'No lang attribute on <html>. It helps search engines and screen readers handle the language correctly.',
    'Add a lang attribute, e.g. <html lang="en-GB">.');

  const kw = page.keywords.single.slice(0, 5);
  const placed = kw.filter(k => k.inTitle || k.inDescription || k.inHeadings);
  add('onpage', 'keywords', 'Keyword consistency', 5, !kw.length ? W : placed.length >= Math.min(3, kw.length) ? P : placed.length ? W : F,
    kw.length ? `${placed.length}/${kw.length} top terms placed` : 'Not enough text',
    kw.length ? `Most used terms: ${kw.map(k => k.term).join(', ')}. ${placed.length < kw.length ? 'Some do not appear in the title, description or headings.' : 'They are reflected in the title, description or headings.'}` : 'There is too little text to identify keywords.',
    'Make sure the terms you want to rank for appear in the title, meta description and headings — and that the body text actually uses them.');

  const u = new URL(main.url);
  const urlIssues = [];
  if (main.url.length > 100) urlIssues.push(`Long URL (${main.url.length} characters)`);
  if (/_/.test(u.pathname)) urlIssues.push('Uses underscores instead of hyphens');
  if (/[A-Z]/.test(u.pathname)) urlIssues.push('Contains uppercase letters');
  if ([...u.searchParams].length > 2) urlIssues.push('Many query parameters');
  add('onpage', 'url', 'SEO-friendly URL', 2, urlIssues.length ? W : P, urlIssues.length ? plural(urlIssues.length, 'issue') : 'Clean', urlIssues.length ? urlIssues.join('; ') + '.' : 'The URL is short, lowercase and readable.', 'Use short, lowercase, hyphen-separated URLs that describe the page.');

  const internal = page.links.filter(l => l.internal); const external = page.links.filter(l => !l.internal);
  add('onpage', 'internal-links', 'Internal links', 3, internal.length ? P : W, `${internal.length} internal · ${external.length} external`,
    internal.length ? `The page links to ${plural(new Set(internal.map(l => l.href)).size, 'unique internal URL')}.` : 'No internal links found, so crawlers can’t discover the rest of your site from here.',
    'Link to related pages on your site with descriptive anchor text.');

  const emptyAnchors = page.links.filter(l => !l.text);
  const generic = page.links.filter(l => /^(click here|here|read more|more|learn more|link|this)$/i.test(l.text));
  add('onpage', 'anchors', 'Link anchor text', 2, emptyAnchors.length + generic.length === 0 ? P : W,
    emptyAnchors.length + generic.length ? `${emptyAnchors.length + generic.length} weak anchors` : 'Descriptive',
    `${plural(emptyAnchors.length, 'link')} without text and ${plural(generic.length, 'generic anchor')} (“click here”, “read more”).`,
    'Give every link text (or an aria-label) that describes where it goes.', [...emptyAnchors, ...generic].map(l => `${l.text || '(no text)'} → ${l.href}`));

  if (links.ok) {
    const L = links.value;
    if (L.checked) add('onpage', 'broken-links', 'Broken links', 6, L.broken.length ? F : P, `${L.broken.length} broken of ${L.checked} checked`,
      L.broken.length ? 'Broken links waste crawl budget and frustrate visitors.' : `No broken links among the ${L.checked} links tested${L.blocked.length ? ` (${L.blocked.length} refused automated checks)` : ''}.`,
      'Fix or remove links that return 404/410 or server errors.', L.broken.map(b => `${b.status} → ${b.href}`));
  }

  // ---------------- Technical ----------------
  const st = main.status;
  add('technical', 'status', 'HTTP status', 10, st === 200 ? P : st < 400 ? W : F, `HTTP ${st}`,
    st === 200 ? 'The page responds with 200 OK.' : st >= 500 ? 'The server returned an error.' : st >= 400 ? 'The page returns an error status, so it will not be indexed.' : `Unexpected status ${st}.`,
    'Make sure the page returns HTTP 200.');

  add('technical', 'https', 'HTTPS', 10, isHttps ? P : F, isHttps ? 'Secure' : 'Not secure', isHttps ? 'The page is served over HTTPS.' : 'The page is served over plain HTTP. HTTPS is a ranking signal and browsers flag HTTP pages as “Not secure”.', 'Install an SSL certificate (free from Let’s Encrypt) and redirect all HTTP traffic to HTTPS.');

  if (httpRedirect.ok && httpRedirect.value.applicable) {
    const r = httpRedirect.value;
    add('technical', 'http-redirect', 'HTTP → HTTPS redirect', 5, r.redirects ? ([301, 308].includes(r.firstStatus) ? P : W) : F,
      r.redirects ? `${r.firstStatus} redirect` : 'No redirect',
      r.redirects ? ([301, 308].includes(r.firstStatus) ? 'http:// requests are permanently redirected to HTTPS.' : `http:// redirects with a temporary ${r.firstStatus}; a permanent 301 passes ranking signals more reliably.`) : 'The http:// version does not redirect to HTTPS, creating duplicate content.',
      'Add a permanent (301) redirect from every http:// URL to its https:// equivalent.');
  } else if (httpRedirect.ok === false) {
    add('technical', 'http-redirect', 'HTTP → HTTPS redirect', 0, I, 'Not tested', `The http:// version could not be reached (${httpRedirect.error}).`);
  }

  if (hostVariant.ok && hostVariant.value.applicable) {
    const v = hostVariant.value;
    add('technical', 'host', 'www / non-www consolidation', 3, !v.reachable || v.consolidated ? P : W,
      !v.reachable ? `${v.variant} not served` : v.consolidated ? 'Consolidated' : 'Both versions live',
      !v.reachable ? `${v.variant} does not resolve, so there is no duplicate.` : v.consolidated ? `${v.variant} redirects to ${new URL(main.url).hostname}.` : `${v.variant} serves content without redirecting to ${new URL(main.url).hostname}, which can split ranking signals.`,
      `Redirect ${v.variant} to your preferred hostname with a 301.`);
  }

  const hops = main.hops.length;
  add('technical', 'redirects', 'Redirect chain', 3, hops <= 1 ? P : hops === 2 ? W : F, hops ? plural(hops, 'redirect') : 'None',
    hops ? `${url} redirects ${plural(hops, 'time')} before reaching ${main.url}.` : 'The URL loads directly without redirects.',
    'Link straight to the final URL and collapse redirect chains to a single hop.', main.hops.map(x => `${x.status} ${x.url}`));

  if (robots.ok) {
    const r = robots.value;
    add('technical', 'robots', 'robots.txt', 5, !r.exists ? W : r.blocksAll ? F : P, !r.exists ? 'Not found' : r.blocksAll ? 'Blocks whole site' : 'Found',
      !r.exists ? `No robots.txt at the site root (HTTP ${r.status}).` : r.blocksAll ? 'robots.txt disallows the entire site for Googlebot.' : `robots.txt found${r.sitemaps.length ? ` and references ${plural(r.sitemaps.length, 'sitemap')}` : ''}.`,
      !r.exists ? 'Add a /robots.txt file, even a minimal one that points to your sitemap.' : 'Remove “Disallow: /” unless you intend to hide the whole site from search.');
  } else add('technical', 'robots', 'robots.txt', 0, I, 'Not tested', robots.error);

  if (sitemap.ok) {
    const s = sitemap.value;
    add('technical', 'sitemap', 'XML sitemap', 5, s.found ? (s.inRobots ? P : W) : F, s.found ? plural(s.entries, s.index ? 'sitemap' : 'URL') : 'Not found',
      s.found ? `${s.url}${s.inRobots ? ' (listed in robots.txt)' : ' — not referenced in robots.txt'}.` : 'No XML sitemap found in robots.txt or at /sitemap.xml.',
      s.found ? 'Add a “Sitemap: …” line to robots.txt so all search engines find it.' : 'Generate an XML sitemap, reference it in robots.txt and submit it in Google Search Console.');
  }

  if (notFound.ok) {
    const n = notFound.value;
    const good = n.status === 404 || n.status === 410;
    add('technical', '404', 'Error page handling', 3, good ? P : W, `Missing pages return ${n.status}`,
      good ? 'Non-existent URLs correctly return a 404 status.' : n.redirected ? 'Missing pages redirect elsewhere instead of returning 404 (a “soft 404”).' : `Missing pages return ${n.status} instead of 404 — search engines may index junk URLs.`,
      'Return a real 404 status (with a helpful custom page) for URLs that don’t exist.');
  }

  add('technical', 'schema', 'Structured data', 4, page.jsonLdErrors ? W : page.schemaTypes.length ? P : W, page.schemaTypes.length ? page.schemaTypes.slice(0, 3).join(', ') : 'None',
    page.jsonLdErrors ? `${plural(page.jsonLdErrors, 'JSON-LD block')} could not be parsed.` : page.schemaTypes.length ? `Schema.org types found: ${page.schemaTypes.join(', ')}.` : 'No schema.org markup found. Structured data can earn rich results (stars, FAQs, breadcrumbs).',
    page.jsonLdErrors ? 'Fix the JSON syntax in your structured data.' : 'Add JSON-LD structured data (e.g. Organization, LocalBusiness, Article, Product, BreadcrumbList).', page.schemaTypes);

  add('technical', 'charset', 'Character encoding', 2, page.charset || /charset/i.test(h('content-type') || '') ? P : W, page.charset ? 'Declared' : 'Not declared', page.charset ? 'A character set is declared.' : 'No charset declared; text may render incorrectly.', 'Add <meta charset="utf-8"> as the first element in <head>.');
  add('technical', 'doctype', 'Doctype', 2, page.doctype ? P : W, page.doctype ? 'HTML5' : 'Missing', page.doctype ? '<!DOCTYPE html> found.' : 'No HTML5 doctype; browsers may render in quirks mode.', 'Start the document with <!DOCTYPE html>.');
  if (page.hreflang.length) add('technical', 'hreflang', 'hreflang', 0, I, plural(page.hreflang.length, 'language'), 'Alternate language versions are declared.', null, page.hreflang.map(x => `${x.lang} → ${x.href}`));
  add('technical', 'deprecated', 'Deprecated HTML', 1, page.deprecated.length ? W : P, page.deprecated.length ? page.deprecated.join(', ') : 'None', page.deprecated.length ? 'Obsolete HTML tags were found.' : 'No obsolete tags found.', 'Replace obsolete tags with CSS and modern HTML.');

  // ---------------- Performance ----------------
  const ttfb = main.ttfb;
  add('performance', 'ttfb', 'Server response time', 8, ttfb < 600 ? P : ttfb < 1500 ? W : F, `${ttfb} ms`,
    `Time to first byte from our scanner was ${ttfb} ms (Google recommends under 800 ms; under 600 ms is good).`,
    'Use page caching, a CDN and faster hosting, and reduce slow database or API calls on the server.');
  add('performance', 'download', 'HTML download time', 0, I, `${main.total} ms`, `Fetching the HTML${hops ? ' including redirects' : ''} took ${main.total} ms in total.`);

  const size = main.bytes;
  add('performance', 'size', 'HTML size', 5, size < 100_000 ? P : size < 500_000 ? W : F, kb(size) + (main.truncated ? '+' : ''),
    `The HTML document is ${kb(size)} uncompressed${main.truncated ? ' (truncated at 5 MB)' : ''}.`, 'Reduce inline scripts, styles and embedded data; large HTML delays the first render.');

  const enc = (h('content-encoding') || '').toLowerCase();
  add('performance', 'compression', 'Compression', 6, enc ? P : size < 2000 ? P : F, enc ? enc.toUpperCase() : 'None',
    enc ? `The HTML is served with ${enc} compression.` : size < 2000 ? 'The page is too small for compression to matter.' : 'The HTML is served uncompressed, so it takes longer to download.', 'Enable Brotli or Gzip compression on your server or CDN.');

  const requests = page.scripts.length + page.stylesheets.length + page.images.length + page.iframes;
  add('performance', 'requests', 'Page resources', 4, requests < 50 ? P : requests < 100 ? W : F, `${requests} files`,
    `${plural(page.scripts.length, 'script')}, ${plural(page.stylesheets.length, 'stylesheet')}, ${plural(page.images.length, 'image')} and ${plural(page.iframes, 'iframe')} referenced in the HTML.`,
    'Combine or remove unneeded scripts and styles, and drop third-party embeds that aren’t earning their weight.');

  const blk = page.blocking.length;
  add('performance', 'render-blocking', 'Render-blocking scripts', 5, !blk ? P : blk <= 2 ? W : F, blk ? `${blk} in <head>` : 'None',
    blk ? `${plural(blk, 'script')} in <head> load synchronously and delay rendering.` : 'Scripts in <head> are async, deferred or modules.',
    'Add defer (or async) to scripts in <head>, or move them to the end of <body>.', page.blocking);

  const real = imgs.filter(i => !/\.svg(\?|$)/i.test(i.src) && i.src !== '(inline data image)');
  const modern = real.filter(i => /\.(webp|avif)(\?|$)/i.test(i.src) || i.modernSource || /[?&](fm|format|auto)=(webp|avif|format)/i.test(i.src));
  if (real.length) add('performance', 'img-format', 'Modern image formats', 3, modern.length / real.length >= 0.5 ? P : W, `${modern.length}/${real.length} WebP/AVIF`,
    'WebP and AVIF images are typically 25–50% smaller than JPEG or PNG.', 'Serve images in WebP or AVIF (with <picture> fallbacks if needed).', real.filter(i => !modern.includes(i)).map(i => i.src));
  if (real.length > 3) {
    const lazy = real.filter(i => i.lazy).length;
    add('performance', 'lazy', 'Lazy-loaded images', 3, lazy >= (real.length - 3) * 0.5 ? P : W, `${lazy}/${real.length} lazy`,
      lazy ? `${lazy} images use lazy loading.` : 'No images use loading="lazy", so off-screen images download up front.', 'Add loading="lazy" to images below the fold (but not to the main hero image).');
  }
  if (real.length) {
    const unsized = real.filter(i => !i.sized);
    add('performance', 'dimensions', 'Image dimensions', 2, unsized.length / real.length <= 0.2 ? P : W, `${real.length - unsized.length}/${real.length} sized`,
      'Images without width and height attributes cause layout shift (CLS) as they load.', 'Set width and height attributes on <img> elements.', unsized.map(i => i.src));
  }

  // ---------------- Mobile & usability ----------------
  const vp = (page.viewport || '').toLowerCase();
  add('mobile', 'viewport', 'Mobile viewport', 10, vp.includes('width=device-width') ? P : vp ? W : F, vp ? 'Set' : 'Missing',
    vp ? `<meta name="viewport" content="${page.viewport}">` : 'No viewport meta tag — the page will render zoomed-out on phones. Google indexes mobile-first.',
    'Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
  const noZoom = /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?(\D|$)/.test(vp);
  if (vp) add('mobile', 'zoom', 'Pinch-zoom allowed', 3, noZoom ? W : P, noZoom ? 'Disabled' : 'Allowed', noZoom ? 'The viewport disables zooming, which is an accessibility failure.' : 'Visitors can zoom the page.', 'Remove user-scalable=no and maximum-scale=1 from the viewport tag.');
  const fav = !!page.favicon || (faviconFile.ok && faviconFile.value);
  add('mobile', 'favicon', 'Favicon', 3, fav ? P : W, fav ? 'Found' : 'Missing', fav ? 'A favicon is available; Google shows it next to mobile results.' : 'No favicon found. Google shows it beside your site in mobile results.', 'Add a favicon (at least 48×48px) with <link rel="icon">.');
  add('mobile', 'touch-icon', 'Apple touch icon', 1, page.appleTouchIcon ? P : W, page.appleTouchIcon ? 'Found' : 'Missing', page.appleTouchIcon ? 'Home-screen icon set.' : 'No apple-touch-icon for when visitors save the site to their home screen.', 'Add <link rel="apple-touch-icon" href="/apple-touch-icon.png"> (180×180px).');
  add('mobile', 'plugins', 'No plugins', 2, page.plugins ? F : P, page.plugins ? plural(page.plugins, 'plugin') : 'None', page.plugins ? 'Flash/Java style <object>/<embed> content does not work on mobile devices.' : 'No legacy plugin content.', 'Replace plugin content with HTML5 video, audio or images.');
  add('mobile', 'iframes', 'Iframes', 0, I, String(page.iframes), page.iframes ? `${plural(page.iframes, 'iframe')} embedded. Content inside iframes isn’t credited to your page.` : 'No iframes.');
  add('mobile', 'inline-styles', 'Inline styles', 1, page.inlineStyles > 50 ? W : P, String(page.inlineStyles), page.inlineStyles > 50 ? 'Heavy use of inline style attributes bloats the HTML.' : 'Inline style usage is moderate.', 'Move inline styles into a stylesheet.');

  // ---------------- Social ----------------
  const ogKeys = ['title', 'description', 'image', 'url'];
  const ogHave = ogKeys.filter(k => page.og[k]);
  add('social', 'og', 'Open Graph tags', 8, ogHave.length === 4 ? P : ogHave.length ? W : F, `${ogHave.length}/4 core tags`,
    ogHave.length === 4 ? 'og:title, og:description, og:image and og:url are set, so shared links look good on Facebook, LinkedIn, WhatsApp and Slack.' : `Missing: ${ogKeys.filter(k => !page.og[k]).map(k => 'og:' + k).join(', ')}. Shared links will look plain or pull random text.`,
    'Add the missing Open Graph meta tags — especially og:image (1200×630px).', Object.entries(page.og).map(([k, v]) => `og:${k} = ${v}`));
  add('social', 'twitter', 'X / Twitter card', 4, page.twitter.card ? P : W, page.twitter.card || 'Missing',
    page.twitter.card ? `twitter:card is “${page.twitter.card}”.` : 'No twitter:card tag; X falls back to Open Graph but shows a small preview.', 'Add <meta name="twitter:card" content="summary_large_image">.');
  add('social', 'profiles', 'Social profiles linked', 3, page.socialProfiles.length ? P : W, page.socialProfiles.length ? page.socialProfiles.map(s => s.network).join(', ') : 'None found',
    page.socialProfiles.length ? 'The page links to your social profiles.' : 'No links to social media profiles were found.', 'Link to your active social profiles (usually in the footer) and list them in Organization schema “sameAs”.', page.socialProfiles.map(s => s.href));

  // ---------------- Security ----------------
  const hsts = h('strict-transport-security');
  add('security', 'hsts', 'HSTS', 4, isHttps && hsts ? P : F, !isHttps ? 'Needs HTTPS' : hsts ? 'Enabled' : 'Missing', !isHttps ? 'HSTS only works on HTTPS pages.' : hsts ? hsts : 'No Strict-Transport-Security header, so browsers may still try insecure HTTP first.', 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains once HTTPS works everywhere.');
  const mixed = isHttps ? page.resourceUrls.filter(x => x.startsWith('http://')) : [];
  add('security', 'mixed', 'Mixed content', 5, mixed.length ? F : P, mixed.length ? `${mixed.length} insecure` : 'None', mixed.length ? 'HTTPS page loads resources over HTTP; browsers block or warn about these.' : 'All resources load over HTTPS.', 'Change resource URLs to https://.', [...new Set(mixed)]);
  const csp = h('content-security-policy');
  add('security', 'csp', 'Content-Security-Policy', 3, csp ? P : W, csp ? 'Set' : 'Missing', csp ? 'A CSP header restricts what scripts can run.' : 'No Content-Security-Policy header to limit injected scripts.', 'Add a Content-Security-Policy header (start in report-only mode).');
  add('security', 'nosniff', 'X-Content-Type-Options', 2, /nosniff/i.test(h('x-content-type-options') || '') ? P : W, h('x-content-type-options') || 'Missing', 'Prevents browsers from MIME-sniffing responses.', 'Send X-Content-Type-Options: nosniff.');
  const frame = h('x-frame-options') || (/frame-ancestors/i.test(csp || '') ? 'CSP frame-ancestors' : null);
  add('security', 'frame', 'Clickjacking protection', 2, frame ? P : W, frame || 'Missing', 'Stops other sites embedding your pages in hidden frames.', 'Send X-Frame-Options: SAMEORIGIN or a CSP frame-ancestors directive.');
  add('security', 'referrer', 'Referrer-Policy', 1, h('referrer-policy') ? P : W, h('referrer-policy') || 'Missing', 'Controls how much URL information leaks to other sites.', 'Send Referrer-Policy: strict-origin-when-cross-origin.');
  const server = [h('server'), h('x-powered-by')].filter(Boolean).join(' / ');
  const leaks = /\d+\.\d+/.test(server);
  add('security', 'server', 'Server version hidden', 1, leaks ? W : P, server || 'Hidden', leaks ? `Headers reveal software versions (${server}), which helps attackers target known flaws.` : 'Server software versions are not exposed.', 'Hide version numbers in the Server and X-Powered-By headers.');

  ctx.summary = extraChecks(ctx, add);
  return checks;
}

function buildReport({ url, main, page, robots, sitemap, links, rendered, summary, opts }, checks, durationMs) {
  const categories = CATEGORIES.map(c => {
    const cs = checks.filter(x => x.cat === c.id && x.status !== I && x.weight > 0);
    const total = cs.reduce((a, x) => a + x.weight, 0);
    const score = total ? Math.round((100 * cs.reduce((a, x) => a + x.weight * VALUE[x.status], 0)) / total) : null;
    return { ...c, score, grade: score == null ? '–' : gradeFor(score), pass: cs.filter(x => x.status === P).length, warn: cs.filter(x => x.status === W).length, fail: cs.filter(x => x.status === F).length };
  });
  const scored = categories.filter(c => c.score != null);
  const score = Math.round(scored.reduce((a, c) => a + c.score * c.weight, 0) / scored.reduce((a, c) => a + c.weight, 0));

  const rank = x => (x.status === F ? 100 : 0) + x.weight * (x.status === F ? 2 : 1);
  const recommendations = checks.filter(x => x.status === F || x.status === W).sort((a, b) => rank(b) - rank(a)).map(x => ({
    id: x.id, cat: x.cat, title: x.title, fix: x.fix, status: x.status,
    priority: x.status === F && x.weight >= 5 ? 'high' : x.status === F || x.weight >= 6 ? 'medium' : 'low',
  }));

  const safeHeaders = {};
  for (const k of ['content-type', 'content-encoding', 'cache-control', 'server', 'x-powered-by', 'strict-transport-security', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'x-robots-tag', 'last-modified', 'etag', 'vary', 'cf-cache-status', 'x-cache', 'age']) {
    const v = main.headers.get(k); if (v) safeHeaders[k] = v.length > 300 ? v.slice(0, 300) + '…' : v;
  }

  return {
    url, finalUrl: main.url, scannedAt: new Date().toISOString(), durationMs,
    score, grade: gradeFor(score), categories, checks, recommendations,
    page: {
      title: page.title, description: page.description, lang: page.lang, canonical: page.canonical,
      headings: page.headings.slice(0, 200), wordCount: page.wordCount, textRatio: page.textRatio, keywords: page.keywords,
      og: page.og, twitter: page.twitter, favicon: page.favicon, schemaTypes: page.schemaTypes, socialProfiles: page.socialProfiles,
      links: { total: page.links.length, internal: page.links.filter(l => l.internal).length, external: page.links.filter(l => !l.internal).length, nofollow: page.links.filter(l => l.nofollow).length },
      images: page.images.length, scripts: page.scripts.length, stylesheets: page.stylesheets.length,
    },
    http: { status: main.status, ttfb: main.ttfb, total: main.total, bytes: main.bytes, hops: main.hops, headers: safeHeaders },
    robots: robots.ok ? robots.value : null, sitemap: sitemap.ok ? sitemap.value : null,
    options: { keyword: summary.keyword?.keyword || null, local: summary.local.mode, rendered: !!(rendered && !rendered.error) },
    extras: summary,
    render: rendered ? (rendered.error ? { error: rendered.error } : { metrics: rendered.metrics, requests: rendered.requests, screenshots: rendered.screenshots }) : null,
    linkCheck: links.ok ? { checked: links.value.checked, broken: links.value.broken.length, blocked: links.value.blocked.length, unreachable: links.value.unreachable.length } : null,
  };
}

// ---------- Optional: Google PageSpeed Insights (real Lighthouse + Core Web Vitals) ----------

export async function pageSpeed(input, strategy = 'mobile', key = process.env.PSI_API_KEY) {
  const url = normalizeUrl(input);
  const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  api.searchParams.set('url', url);
  api.searchParams.set('strategy', strategy === 'desktop' ? 'desktop' : 'mobile');
  for (const c of ['performance', 'seo', 'accessibility', 'best-practices']) api.searchParams.append('category', c);
  if (key) api.searchParams.set('key', key);
  let res;
  try { res = await fetch(api, { signal: AbortSignal.timeout(90000) }); }
  catch (e) { throw new ScanError(`Couldn’t reach Google PageSpeed Insights (${friendlyError(e)}).`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `PageSpeed API error ${res.status}`;
    throw new ScanError(/quota/i.test(msg) ? 'Google’s free PageSpeed quota is used up. Add a free PSI_API_KEY to raise the limit.' : msg);
  }
  const lh = data.lighthouseResult || {}; const a = lh.audits || {};
  const scores = Object.fromEntries(Object.entries(lh.categories || {}).map(([k, v]) => [k, Math.round((v.score ?? 0) * 100)]));
  const lab = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index']
    .filter(k => a[k]).map(k => ({ id: k, title: a[k].title, value: a[k].displayValue, score: a[k].score }));
  const fm = data.loadingExperience?.metrics || {};
  const field = [['LARGEST_CONTENTFUL_PAINT_MS', 'Largest Contentful Paint', v => (v / 1000).toFixed(1) + ' s'],
    ['INTERACTION_TO_NEXT_PAINT', 'Interaction to Next Paint', v => v + ' ms'],
    ['CUMULATIVE_LAYOUT_SHIFT_SCORE', 'Cumulative Layout Shift', v => (v / 100).toFixed(2)]]
    .filter(([k]) => fm[k]).map(([k, title, f]) => ({ id: k, title, value: f(fm[k].percentile), category: fm[k].category }));
  const opportunities = Object.values(a)
    .filter(x => x.details?.type === 'opportunity' && x.score !== null && x.score < 0.9)
    .sort((x, y) => (y.details.overallSavingsMs || 0) - (x.details.overallSavingsMs || 0)).slice(0, 8)
    .map(x => ({ title: x.title, savings: x.displayValue || (x.details.overallSavingsMs ? `${Math.round(x.details.overallSavingsMs)} ms` : '') }));
  return { strategy, scores, lab, field, fieldOverall: data.loadingExperience?.overall_category || null, opportunities };
}
