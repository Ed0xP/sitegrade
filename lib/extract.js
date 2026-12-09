// Turns an HTML document into the facts the checks need.
import * as cheerio from 'cheerio';

export const STOP = new Set(`a about above after again against all also am an and any are aren't as at be because been before
being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each
few for from further get got had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself
him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself just let's like may me might more
most mustn't my myself no nor not now of off on once one only or other ought our ours ourselves out over own per same
shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then
there there's these they they'd they'll they're they've this those through to too under until up upon us use used using
very via was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's
whom why why's will with won't would wouldn't yes yet you you'd you'll you're you've your yours yourself yourselves
new get see read learn find make view click page home menu skip content search close open next previous back more
cookie cookies accept privacy policy terms copyright rights reserved`.split(/\s+/));

const SOCIAL = [
  ['Facebook', /(^|\.)facebook\.com$/], ['X / Twitter', /(^|\.)(twitter|x)\.com$/], ['LinkedIn', /(^|\.)linkedin\.com$/],
  ['Instagram', /(^|\.)instagram\.com$/], ['YouTube', /(^|\.)youtube\.com$/], ['TikTok', /(^|\.)tiktok\.com$/],
  ['Pinterest', /(^|\.)pinterest\.[a-z.]+$/], ['GitHub', /(^|\.)github\.com$/], ['Threads', /(^|\.)threads\.net$/],
  ['Bluesky', /(^|\.)bsky\.app$/],
];

const SKIP_TEXT = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'head', 'select']);
const DEPRECATED = ['font', 'center', 'marquee', 'blink', 'frameset', 'frame', 'big', 'strike', 'tt', 'acronym', 'applet'];

export const tokenize = s => (s || '').toLowerCase().match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
const bareHost = h => h.replace(/^www\./, '');
const clean = s => (s || '').replace(/\s+/g, ' ').trim();

export function extract(html, baseUrl) {
  const $ = cheerio.load(html);
  const base = new URL($('base[href]').attr('href') || baseUrl, baseUrl).href;
  const host = bareHost(new URL(baseUrl).hostname);
  const abs = h => { try { return new URL(h.trim(), base).href; } catch { return null; } };
  const relHas = (el, v) => ($(el).attr('rel') || '').toLowerCase().split(/\s+/).includes(v);
  const meta = key => {
    const el = $('meta').filter((_, m) => {
      const n = ($(m).attr('name') || $(m).attr('property') || '').toLowerCase();
      return n === key;
    }).first();
    return el.length ? clean(el.attr('content')) : null;
  };

  const titles = $('title').filter((_, el) => !$(el).parents('svg').length);
  const metaDescs = $('meta').filter((_, m) => ($(m).attr('name') || '').toLowerCase() === 'description');

  const headings = [];
  $('h1,h2,h3,h4,h5,h6').each((_, el) => headings.push({ level: Number(el.tagName[1]), text: clean($(el).text()) }));
  // cheerio returns grouped selectors in document order; keep a stable sort by position just in case
  const canon = $('link').filter((_, el) => relHas(el, 'canonical'));
  const hreflang = $('link[hreflang]').filter((_, el) => relHas(el, 'alternate'))
    .map((_, el) => ({ lang: $(el).attr('hreflang'), href: abs($(el).attr('href') || '') })).get();

  // Links
  const links = [];
  $('a[href]').each((_, el) => {
    const raw = ($(el).attr('href') || '').trim();
    if (!raw || raw.startsWith('#') || /^(javascript|mailto|tel|sms|data):/i.test(raw)) return;
    const href = abs(raw);
    if (!href || !/^https?:/i.test(href)) return;
    const u = new URL(href);
    const text = clean($(el).text()) || clean($(el).find('img[alt]').attr('alt')) || clean($(el).attr('aria-label')) || clean($(el).attr('title'));
    links.push({ href: u.href.replace(/#.*$/, ''), text, internal: bareHost(u.hostname) === host, nofollow: relHas(el, 'nofollow') });
  });

  // Images
  const images = $('img').map((_, el) => {
    const $el = $(el);
    const src = $el.attr('src') || $el.attr('data-src') || $el.attr('data-lazy-src') || '';
    return {
      src: src.startsWith('data:') ? '(inline data image)' : (abs(src) || src),
      alt: $el.attr('alt'),
      lazy: ($el.attr('loading') || '').toLowerCase() === 'lazy' || !!$el.attr('data-src'),
      sized: !!($el.attr('width') && $el.attr('height')),
      inPicture: $el.parent('picture').length > 0,
      modernSource: $el.parent('picture').find('source[type="image/webp"],source[type="image/avif"]').length > 0,
    };
  }).get();

  // Resources
  const scripts = $('script[src]').map((_, el) => abs($(el).attr('src') || '')).get().filter(Boolean);
  const blocking = $('head script[src]').filter((_, el) => {
    const $el = $(el);
    return $el.attr('async') === undefined && $el.attr('defer') === undefined && ($el.attr('type') || '').toLowerCase() !== 'module';
  }).map((_, el) => abs($(el).attr('src') || '')).get();
  const stylesheets = $('link').filter((_, el) => relHas(el, 'stylesheet')).map((_, el) => abs($(el).attr('href') || '')).get().filter(Boolean);
  const iframes = $('iframe').length;

  const resourceUrls = [
    ...scripts, ...stylesheets,
    ...$('img[src],source[src],video[src],audio[src],iframe[src],embed[src]').map((_, el) => abs($(el).attr('src') || '')).get(),
    ...$('object[data]').map((_, el) => abs($(el).attr('data') || '')).get(),
  ].filter(Boolean);

  // Structured data
  const schemaTypes = new Set(); const schemaNodes = [];
  let jsonLdErrors = 0;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const walk = (n, d = 0) => {
        if (!n || d > 6) return;
        if (Array.isArray(n)) return n.forEach(x => walk(x, d));
        if (typeof n === 'object') {
          if (n['@type']) { [].concat(n['@type']).forEach(t => schemaTypes.add(String(t))); schemaNodes.push(n); }
          for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v, d + 1);
        }
      };
      walk(JSON.parse($(el).contents().text()));
    } catch { jsonLdErrors++; }
  });
  $('[itemscope][itemtype]').each((_, el) => schemaTypes.add(($(el).attr('itemtype') || '').split('/').pop()));

  const og = {}; const twitter = {};
  $('meta').each((_, m) => {
    const k = ($(m).attr('property') || $(m).attr('name') || '').toLowerCase();
    const v = clean($(m).attr('content'));
    if (k.startsWith('og:')) og[k.slice(3)] ??= v;
    if (k.startsWith('twitter:')) twitter[k.slice(8)] ??= v;
  });
  if (og.image) og.image = abs(og.image) || og.image;

  const icons = $('link').filter((_, el) => relHas(el, 'icon') || relHas(el, 'apple-touch-icon'));
  const socialProfiles = new Map();
  for (const l of links) {
    if (l.internal) continue;
    const h = new URL(l.href).hostname.toLowerCase();
    const hit = SOCIAL.find(([, re]) => re.test(h));
    if (hit && !socialProfiles.has(hit[0]) && new URL(l.href).pathname.length > 1) socialProfiles.set(hit[0], l.href);
  }

  const page = {
    title: titles.length ? clean(titles.first().text()) : null,
    titleCount: titles.length,
    description: metaDescs.length ? clean(metaDescs.first().attr('content')) : null,
    descriptionCount: metaDescs.length,
    robotsMeta: [meta('robots'), meta('googlebot')].filter(Boolean).join(', ').toLowerCase(),
    canonical: canon.length ? abs(canon.first().attr('href') || '') : null,
    canonicalCount: canon.length,
    hreflang,
    lang: clean($('html').attr('lang')) || null,
    viewport: meta('viewport'),
    charset: !!($('meta[charset]').length || $('meta[http-equiv]').filter((_, m) => /content-type/i.test($(m).attr('http-equiv'))).length),
    doctype: /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype html/i.test(html.replace(/^﻿/, '')),
    headings,
    links, images, scripts, blocking, stylesheets, iframes, resourceUrls,
    inlineStyles: $('[style]').length,
    deprecated: DEPRECATED.filter(t => $(t).length),
    plugins: $('object,embed,applet').length,
    schemaTypes: [...schemaTypes].filter(Boolean),
    jsonLdErrors,
    og, twitter,
    favicon: icons.filter((_, el) => relHas(el, 'icon')).length ? abs(icons.filter((_, el) => relHas(el, 'icon')).first().attr('href') || '') : null,
    appleTouchIcon: icons.filter((_, el) => relHas(el, 'apple-touch-icon')).length > 0,
    socialProfiles: [...socialProfiles].map(([network, href]) => ({ network, href })),
  };

  // Extra signals: local SEO, accessibility basics, AI readiness, technology detection
  page.generator = meta('generator');
  page.author = meta('author');
  page.tel = [...new Set($('a[href^="tel:"]').map((_, el) => ($(el).attr('href') || '').slice(4).replace(/[^\d+]/g, '')).get().filter(Boolean))];
  page.addressTag = clean($('address').first().text()) || null;
  const mapRe = /google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|g\.page\/|bing\.com\/maps|maps\.apple\.com|openstreetmap\.org/i;
  page.mapLinks = [...new Set([...$('a[href]').map((_, el) => $(el).attr('href')).get(), ...$('iframe[src]').map((_, el) => $(el).attr('src')).get()].filter(x => mapRe.test(x || '')))].slice(0, 10);
  page.schemaNodes = schemaNodes.slice(0, 120);
  page.rootMount = $('#root,#app,#__next,#__nuxt,#___gatsby,[data-reactroot],[ng-version],app-root').length > 0;
  page.questionHeadings = headings.filter(x => /\?\s*$/.test(x.text) || /^(who|what|when|where|why|how|can|does|do|is|are|should|which)\b/i.test(x.text)).length;
  page.modified = meta('article:modified_time') || meta('og:updated_time') || $('time[datetime]').first().attr('datetime') || null;
  const labelFor = new Set($('label[for]').map((_, el) => $(el).attr('for')).get());
  let fields = 0, unlabeled = 0;
  $('input,select,textarea').each((_, el) => {
    const $el = $(el);
    if (['hidden', 'submit', 'button', 'image', 'reset'].includes(($el.attr('type') || '').toLowerCase())) return;
    fields++;
    if (!($el.attr('aria-label') || $el.attr('aria-labelledby') || $el.attr('title') || $el.parents('label').length || labelFor.has($el.attr('id')))) unlabeled++;
  });
  page.fields = fields; page.unlabeledFields = unlabeled;
  page.unnamedButtons = $('button,[role="button"]').filter((_, el) => {
    const $el = $(el);
    return !(clean($el.text()) || $el.attr('aria-label') || $el.attr('aria-labelledby') || $el.attr('title') || $el.find('img[alt]').attr('alt') || clean($el.find('title').text()));
  }).length;
  page.prose = $('p').map((_, el) => clean($(el).text())).get().filter(x => x.split(' ').length >= 6).join(' ').slice(0, 60000);
  page.altText = images.map(i => i.alt || '').join(' | ');

  // Visible text (done last; walks the tree without mutating it)
  const parts = [];
  const walk = node => {
    if (node.type === 'text') { parts.push(node.data); return; }
    if (node.type === 'tag' || node.type === 'root') {
      if (SKIP_TEXT.has(node.name)) return;
      if (node.attribs && ('hidden' in node.attribs || node.attribs['aria-hidden'] === 'true')) return;
      (node.children || []).forEach(walk);
      parts.push(' ');
    }
  };
  const body = $('body')[0];
  if (body) walk(body);
  const text = clean(parts.join(' '));
  const tokens = tokenize(text);
  page.wordCount = tokens.length;
  page.textRatio = html.length ? Math.round((text.length / html.length) * 1000) / 10 : 0;
  page.keywords = keywords(tokens, page);
  page.firstWords = tokens.slice(0, 120).join(' ');
  page._text = text; page._tokens = tokens;
  return page;
}

function keywords(tokens, page) {
  const has = (s, phrase) => (' ' + tokenize(s).join(' ') + ' ').includes(' ' + phrase + ' ');
  const headingText = page.headings.map(h => h.text).join(' | ');
  const ok = w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w);
  const single = new Map(); const pairs = new Map();
  tokens.forEach((w, i) => {
    if (ok(w)) single.set(w, (single.get(w) || 0) + 1);
    const n = tokens[i + 1];
    if (n && ok(w) && ok(n) && w !== n) { const p = `${w} ${n}`; pairs.set(p, (pairs.get(p) || 0) + 1); }
  });
  const top = (m, n, min) => [...m].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([term, count]) => ({
      term, count,
      density: tokens.length ? Math.round((count / tokens.length) * 1000) / 10 : 0,
      inTitle: has(page.title, term), inDescription: has(page.description, term), inHeadings: has(headingText, term),
    }));
  return { single: top(single, 12, 2), phrases: top(pairs, 8, 2) };
}
