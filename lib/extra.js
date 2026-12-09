// Extra signals and checks: target keyword, AI-search readiness, local SEO, readability, image weight,
// caching, third parties, technology, SSL certificate, email DNS, accessibility basics, rendered-page metrics.
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { safeFetch, decodeBody, settle, assertPublicUrl } from './net.js';
import { tokenize } from './extract.js';

const P = 'pass', W = 'warn', F = 'fail', I = 'info';
const kb = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// search = fetches pages to answer questions and cite sources; training = collects data to train models
export const AI_BOTS = [
  { agent: 'OAI-SearchBot', owner: 'OpenAI', use: 'search', note: 'ChatGPT search results' },
  { agent: 'ChatGPT-User', owner: 'OpenAI', use: 'search', note: 'pages opened for a ChatGPT user' },
  { agent: 'PerplexityBot', owner: 'Perplexity', use: 'search', note: 'Perplexity answers' },
  { agent: 'Claude-SearchBot', owner: 'Anthropic', use: 'search', note: 'Claude search results' },
  { agent: 'Claude-User', owner: 'Anthropic', use: 'search', note: 'pages opened for a Claude user' },
  { agent: 'GPTBot', owner: 'OpenAI', use: 'training', note: 'model training' },
  { agent: 'ClaudeBot', owner: 'Anthropic', use: 'training', note: 'model training' },
  { agent: 'Google-Extended', owner: 'Google', use: 'training', note: 'Gemini training and grounding' },
  { agent: 'Applebot-Extended', owner: 'Apple', use: 'training', note: 'Apple Intelligence training' },
  { agent: 'CCBot', owner: 'Common Crawl', use: 'training', note: 'open dataset used to train many models' },
  { agent: 'Bytespider', owner: 'ByteDance', use: 'training', note: 'model training' },
  { agent: 'meta-externalagent', owner: 'Meta', use: 'training', note: 'Meta AI training' },
  { agent: 'Amazonbot', owner: 'Amazon', use: 'training', note: 'Alexa answers and training' },
];

const VENDORS = [
  [/googletagmanager\.com/, 'Google Tag Manager', 'Tag manager'], [/google-analytics\.com|analytics\.google\.com/, 'Google Analytics', 'Analytics'],
  [/googlesyndication|doubleclick\.net|googleadservices|adservice\.google/, 'Google Ads', 'Advertising'], [/connect\.facebook\.net|facebook\.com\/tr/, 'Meta Pixel', 'Advertising'],
  [/hotjar\.com/, 'Hotjar', 'Analytics'], [/clarity\.ms/, 'Microsoft Clarity', 'Analytics'], [/plausible\.io/, 'Plausible', 'Analytics'], [/matomo/, 'Matomo', 'Analytics'],
  [/usefathom|cdn\.usefathom/, 'Fathom', 'Analytics'], [/segment\.(com|io)/, 'Segment', 'Analytics'], [/mixpanel/, 'Mixpanel', 'Analytics'], [/cloudflareinsights/, 'Cloudflare Analytics', 'Analytics'],
  [/hs-scripts|hubspot|hs-analytics|hsforms|hscollectedforms/, 'HubSpot', 'Marketing'], [/klaviyo/, 'Klaviyo', 'Marketing'], [/mailchimp|chimpstatic|list-manage/, 'Mailchimp', 'Marketing'],
  [/intercom(cdn)?\.(io|com)/, 'Intercom', 'Chat'], [/tawk\.to/, 'Tawk.to', 'Chat'], [/crisp\.chat/, 'Crisp', 'Chat'], [/zdassets|zendesk/, 'Zendesk', 'Chat'], [/drift(t)?\.com/, 'Drift', 'Chat'], [/livechatinc/, 'LiveChat', 'Chat'], [/tidio/, 'Tidio', 'Chat'],
  [/cookiebot|cookielaw\.org|onetrust|iubenda|cookieyes|termly|usercentrics/, 'Cookie consent', 'Consent'],
  [/js\.stripe\.com/, 'Stripe', 'Payments'], [/paypal(objects)?\.com/, 'PayPal', 'Payments'],
  [/youtube(-nocookie)?\.com|ytimg\.com/, 'YouTube', 'Video'], [/vimeo(cdn)?\.com/, 'Vimeo', 'Video'], [/wistia/, 'Wistia', 'Video'],
  [/fonts\.(googleapis|gstatic)\.com/, 'Google Fonts', 'Fonts'], [/use\.typekit|typekit\.net/, 'Adobe Fonts', 'Fonts'], [/fontawesome/, 'Font Awesome', 'Fonts'],
  [/jsdelivr|cdnjs\.cloudflare|unpkg\.com|ajax\.googleapis|code\.jquery/, 'Public CDN library', 'Library'],
  [/recaptcha|hcaptcha|challenges\.cloudflare/, 'CAPTCHA', 'Security'],
  [/linkedin\.com|licdn\.com/, 'LinkedIn Insight', 'Advertising'], [/tiktok/, 'TikTok Pixel', 'Advertising'], [/ads-twitter|platform\.twitter|twitter\.com|\.x\.com/, 'X / Twitter', 'Social'],
  [/pinterest|pinimg/, 'Pinterest', 'Advertising'], [/bat\.bing|bing\.com/, 'Microsoft Ads', 'Advertising'], [/snap\.licdn|sc-static\.net/, 'Snap Pixel', 'Advertising'],
  [/trustpilot/, 'Trustpilot', 'Reviews'], [/cdn\.shopify\.com|shopifycdn/, 'Shopify', 'Platform'], [/sentry/, 'Sentry', 'Monitoring'], [/newrelic|nr-data/, 'New Relic', 'Monitoring'],
  [/optimizely/, 'Optimizely', 'Testing'], [/calendly/, 'Calendly', 'Booking'], [/typeform/, 'Typeform', 'Forms'], [/google\.[a-z.]+\/maps|maps\.googleapis/, 'Google Maps', 'Maps'], [/gstatic\.com/, 'Google static', 'Library'],
];
const ANALYTICS_INLINE = [[/gtag\(|GoogleAnalyticsObject|google-analytics\.com/, 'Google Analytics'], [/googletagmanager\.com\/gtm|GTM-[A-Z0-9]{4,}/, 'Google Tag Manager'], [/plausible/, 'Plausible'], [/_paq\.push|matomo/, 'Matomo'], [/fbq\(/, 'Meta Pixel'], [/clarity\(/, 'Microsoft Clarity'], [/hotjar|hj\(/, 'Hotjar']];

const TECH = [
  ['WordPress', /wp-content\/|wp-includes\//], ['WooCommerce', /woocommerce/i], ['Elementor', /elementor/], ['Yoast SEO', /yoast/i], ['Rank Math', /rank-?math/i], ['All in One SEO', /aioseo/i],
  ['Shopify', /cdn\.shopify\.com|Shopify\.theme/], ['Wix', /static\.wixstatic\.com|wix-code/], ['Squarespace', /squarespace/i], ['Webflow', /webflow/i], ['Drupal', /Drupal\.settings|\/sites\/default\/files/],
  ['Joomla', /\/media\/jui\/|\/components\/com_/], ['Magento', /Magento_|\/static\/version\d+\/frontend/], ['Ghost', /ghost-(portal|search)|content\/themes\/casper/], ['HubSpot CMS', /hs-sites|hubspotusercontent/],
  ['Next.js', /__NEXT_DATA__|\/_next\/static/], ['Nuxt', /__NUXT__|\/_nuxt\//], ['Gatsby', /___gatsby/], ['Astro', /astro-island|data-astro-/], ['SvelteKit', /__sveltekit|\/_app\/immutable/],
  ['React', /data-reactroot|react(-dom)?(\.production)?(\.min)?\.js/], ['Vue.js', /data-v-[0-9a-f]{8}|vue(\.runtime)?(\.global)?(\.prod)?(\.min)?\.js/], ['Angular', /ng-version=/],
  ['jQuery', /jquery[.-]?[\d.]*(\.slim)?(\.min)?\.js/], ['Bootstrap', /bootstrap(\.bundle)?(\.min)?\.(js|css)/], ['Tailwind CSS', /tailwind/i],
];

const LOCAL_TYPE = /^(LocalBusiness|.*(Restaurant|Store|Salon|Shop|Service|Business|Dealer|Repair|Clinic|Agency|Agent|Contractor|Establishment)|Cafe|CafeOrCoffeeShop|Bakery|BarOrPub|Winery|Brewery|Dentist|Physician|Hospital|Pharmacy|Optician|Attorney|Notary|Plumber|Electrician|Locksmith|MovingCompany|HousePainter|DaySpa|HealthClub|ExerciseGym|SportsActivityLocation|Hotel|Motel|Hostel|BedAndBreakfast|Resort|Campground|VeterinaryCare|AnimalShelter|Florist|DryCleaningOrLaundry|Library|SelfStorage|ShoppingCenter|TattooParlor|ChildCare|GolfCourse|TouristInformationCenter)$/;

const SCHEMA_REQ = {
  Article: ['headline', 'author', 'datePublished', 'image'], BlogPosting: ['headline', 'author', 'datePublished', 'image'], NewsArticle: ['headline', 'author', 'datePublished', 'image'],
  Product: ['name', 'image', ['offers', 'review', 'aggregateRating']], LocalBusiness: ['name', 'address', 'telephone'], Organization: ['name', 'url', 'logo'],
  FAQPage: ['mainEntity'], BreadcrumbList: ['itemListElement'], Event: ['name', 'startDate', 'location'], Recipe: ['name', 'image', 'recipeIngredient'], WebSite: ['name', 'url'],
  VideoObject: ['name', 'thumbnailUrl', 'uploadDate'], JobPosting: ['title', 'datePosted', 'hiringOrganization', 'description'], Review: ['itemReviewed', 'author'], HowTo: ['name', 'step'],
};

// Approximate registrable domain ("www.shop.example.co.uk" -> "example.co.uk")
export function siteOf(host) {
  host = String(host || '').toLowerCase().replace(/\.$/, '');
  if (net.isIP(host)) return host;
  const p = host.split('.');
  if (p.length <= 2) return host;
  const sld = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'ltd', 'plc', 'me', 'sch', 'nhs', 'or', 'ne', 'go']);
  return (p[p.length - 1].length === 2 && sld.has(p[p.length - 2]) ? p.slice(-3) : p.slice(-2)).join('.');
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = { error: String(e?.message || e) }; } }
  }));
  return out;
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms).unref())]);

async function imageInfo(url) {
  let r = await safeFetch(url, { method: 'HEAD', timeout: 7000, readBody: false, headers: { accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } });
  let bytes = Number(r.headers.get('content-length')) || 0;
  if (r.status !== 200 || !bytes) {
    r = await safeFetch(url, { timeout: 8000, maxBytes: 2_000_000, headers: { accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } });
    bytes = Number(r.headers.get('content-length')) || r.bytes;
  }
  return { url, status: r.status, bytes, type: (r.headers.get('content-type') || '').split(';')[0], truncated: r.truncated };
}

async function assetInfo(url) {
  let r = await safeFetch(url, { method: 'HEAD', timeout: 7000, readBody: false, headers: { accept: '*/*' } });
  if ([403, 405, 501].includes(r.status)) r = await safeFetch(url, { timeout: 8000, readBody: false, headers: { accept: '*/*' } });
  const cc = (r.headers.get('cache-control') || '').toLowerCase();
  const maxAge = Number(/max-age=(\d+)/.exec(cc)?.[1] ?? (r.headers.get('expires') ? Math.round((Date.parse(r.headers.get('expires')) - Date.now()) / 1000) : 0)) || 0;
  return { url, status: r.status, bytes: Number(r.headers.get('content-length')) || 0, encoding: r.headers.get('content-encoding') || '', maxAge, immutable: cc.includes('immutable'), noStore: /no-store|no-cache/.test(cc) };
}

function tlsProbe(host, port) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port, servername: net.isIP(host) ? undefined : host, ALPNProtocols: ['h2', 'http/1.1'], rejectUnauthorized: false }, () => {
      const c = s.getPeerCertificate() || {};
      const validTo = c.valid_to ? new Date(c.valid_to) : null;
      resolve({
        authorized: s.authorized, authError: s.authorizationError ? String(s.authorizationError) : null, protocol: s.getProtocol(), alpn: s.alpnProtocol || null,
        validTo: validTo ? validTo.toISOString() : null, daysLeft: validTo ? Math.floor((validTo - Date.now()) / 86400000) : null,
        issuer: c.issuer?.O || c.issuer?.CN || null, subject: c.subject?.CN || null,
      });
      s.end();
    });
    s.setTimeout(7000, () => { s.destroy(); reject(new Error('timeout')); });
    s.on('error', reject);
  });
}

async function emailDns(host) {
  const domain = siteOf(host);
  if (net.isIP(domain) || !domain.includes('.')) return { tested: false };
  const q = p => withTimeout(p, 5000).then(v => ({ ok: true, v }), e => ({ ok: false, code: e.code || e.message }));
  const [mx, txt, dm] = await Promise.all([q(dns.resolveMx(domain)), q(dns.resolveTxt(domain)), q(dns.resolveTxt('_dmarc.' + domain))]);
  const broken = r => !r.ok && !['ENODATA', 'ENOTFOUND'].includes(r.code);
  if (broken(mx) && broken(txt)) return { tested: false };
  const flat = r => (r.ok ? r.v.map(x => x.join('')) : []);
  return { tested: true, domain, mx: mx.ok && mx.v.length > 0, spf: flat(txt).find(x => /^v=spf1/i.test(x)) || null, dmarc: flat(dm).find(x => /^v=DMARC1/i.test(x)) || null };
}

async function llmsTxt(origin) {
  const r = await safeFetch(origin + '/llms.txt', { timeout: 6000, maxBytes: 300_000, headers: { accept: 'text/plain,text/markdown,*/*' } });
  const text = decodeBody(r.body, r.headers.get('content-type') || '');
  const found = r.status === 200 && text.trim().length > 0 && !/<html[\s>]|<!doctype/i.test(text.slice(0, 500));
  return { found, bytes: found ? r.bytes : 0 };
}

/** Network lookups that run alongside the main scan. Everything is optional; failures are recorded, never thrown. */
export async function gatherExtras({ main, page }) {
  const u = new URL(main.url);
  const http = x => /^https?:/i.test(x);
  const imgUrls = [...new Set(page.images.map(i => i.src).filter(http))].slice(0, 24);
  const assetUrls = [...new Set([...page.scripts, ...page.stylesheets].filter(http))].slice(0, 18);
  const direct = !(process.env.HTTPS_PROXY || process.env.https_proxy);
  const [images, assets, llms, ssl, mail, ogImage] = await Promise.all([
    pool(imgUrls, 6, imageInfo), pool(assetUrls, 6, assetInfo), settle(llmsTxt(u.origin)),
    u.protocol === 'https:' && direct ? settle(assertPublicUrl(u.href).then(() => tlsProbe(u.hostname.replace(/^\[|\]$/g, ''), Number(u.port) || 443))) : Promise.resolve({ ok: false, error: 'skipped' }),
    direct ? settle(emailDns(u.hostname)) : Promise.resolve({ ok: false, error: 'skipped' }),
    page.og.image && http(page.og.image) ? settle(imageInfo(page.og.image)) : Promise.resolve(null),
  ]);
  return { images: images.filter(x => x && !x.error), assets: assets.filter(x => x && !x.error), llms: llms.ok ? llms.value : null, ssl: ssl.ok ? ssl.value : null, mail: mail.ok ? mail.value : null, ogImage: ogImage && ogImage.ok ? ogImage.value : null };
}

// ---------- text helpers ----------
const stem = w => (w.length > 3 ? w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1') : w);
const prep = t => tokenize(t).map(stem);

function syllables(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return w ? 1 : 0;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  return (w.match(/[aeiouy]{1,2}/g) || [1]).length;
}

export function readability(prose) {
  const sentences = prose.split(/[.!?]+(?:\s+|$)/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 3);
  const words = prose.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  if (words.length < 100 || !sentences.length) return null;
  const wps = words.length / sentences.length;
  const score = Math.max(0, Math.min(100, Math.round(206.835 - 1.015 * wps - 84.6 * (words.reduce((a, w) => a + syllables(w), 0) / words.length))));
  const label = score >= 70 ? 'Easy to read' : score >= 60 ? 'Plain English' : score >= 50 ? 'Fairly difficult' : score >= 30 ? 'Difficult' : 'Very difficult';
  return { score, label, wordsPerSentence: Math.round(wps * 10) / 10, sentences: sentences.length };
}

const typesOf = n => [].concat(n['@type'] || []).map(String);

// ---------- checks ----------
export function extraChecks(ctx, add) {
  const { main, html, page, rawPage, rendered, robots, extras: x, opts } = ctx;
  const u = new URL(main.url);
  const h = k => main.headers.get(k);
  const isHttps = u.protocol === 'https:';
  const summary = {};

  // ---- Target keyword ----
  const keyword = clean(opts.keyword).slice(0, 80);
  const kt = prep(keyword);
  if (kt.length) {
    const phrase = ' ' + kt.join(' ') + ' ';
    const where = toks => { const s = ' ' + toks.join(' ') + ' '; return s.includes(phrase) ? 'exact' : kt.every(w => toks.includes(w)) ? 'partial' : 'none'; };
    const st = m => (m === 'exact' ? P : m === 'partial' ? W : F);
    const say = (m, place) => (m === 'exact' ? `“${keyword}” appears in ${place}.` : m === 'partial' ? `The words of “${keyword}” appear in ${place}, but not together as a phrase.` : `“${keyword}” does not appear in ${place}.`);
    const q = (id, title, w, text, place, fix) => { const m = where(prep(text)); add('keyword', id, title, w, st(m), m === 'exact' ? 'Found' : m === 'partial' ? 'Partial match' : 'Not found', say(m, place), fix); return m; };

    const tToks = prep(page.title); const tm = where(tToks);
    const early = tm === 'exact' && (' ' + tToks.join(' ') + ' ').indexOf(phrase) <= Math.max(12, (tToks.join(' ').length) / 2);
    add('keyword', 'kw-title', 'Keyword in title', 5, st(tm), tm === 'exact' ? (early ? 'Found near the start' : 'Found, but late') : tm === 'partial' ? 'Partial match' : 'Not found', say(tm, 'the title tag') + (tm === 'exact' && !early ? ' Titles work best with the keyword near the front.' : ''), `Put “${keyword}” in the title tag, as close to the start as reads naturally.`);
    q('kw-h1', 'Keyword in H1', 4, page.headings.filter(z => z.level === 1).map(z => z.text).join(' | '), 'the H1 heading', `Include “${keyword}” in the page’s main H1 heading.`);
    q('kw-desc', 'Keyword in meta description', 2, page.description, 'the meta description', `Mention “${keyword}” in the meta description — Google bolds matching words in results.`);
    const home = u.pathname === '/' || u.pathname === '';
    const um = where(prep(decodeURIComponent(u.pathname).replace(/[-_/+.]/g, ' ') + (home ? ' ' + u.hostname.replace(/[-.]/g, ' ') : '')));
    add('keyword', 'kw-url', 'Keyword in URL', 2, home && um === 'none' ? I : st(um), um === 'exact' ? 'Found' : um === 'partial' ? 'Partial match' : home ? 'Homepage' : 'Not found', home && um === 'none' ? 'This is the homepage, so the URL can’t carry the keyword.' : say(um, 'the URL'), `Use a short, hyphenated URL containing the keyword, e.g. /${kt.join('-')}/ (redirect the old URL if you change it).`);
    q('kw-intro', 'Keyword in opening text', 3, page.firstWords, 'the first 100 words', `Use “${keyword}” naturally in the first paragraph.`);
    const subs = page.headings.filter(z => z.level === 2 || z.level === 3).map(z => z.text);
    if (subs.length) q('kw-sub', 'Keyword in subheadings', 2, subs.join(' | '), 'the H2/H3 subheadings', `Work “${keyword}” (or a close variation) into at least one subheading.`);
    if (page.images.length) q('kw-alt', 'Keyword in image alt text', 1, page.altText, 'image alt text', `Describe at least one relevant image with alt text that includes “${keyword}”.`);
    const body = ' ' + (page._tokens || []).map(stem).join(' ') + ' ';
    let count = 0; for (let i = body.indexOf(phrase); i !== -1; i = body.indexOf(phrase, i + phrase.length - 1)) count++;
    const density = page.wordCount ? Math.round((count * kt.length / page.wordCount) * 1000) / 10 : 0;
    add('keyword', 'kw-body', 'Keyword use in content', 4, count >= 2 && density <= 3 ? P : count === 0 ? F : W, `${count}× · ${density}%`,
      count === 0 ? `“${keyword}” never appears in the page text.` : density > 3 ? `The keyword makes up ${density}% of the text, which reads as keyword stuffing.` : count === 1 ? 'The keyword appears only once in the page text.' : `The keyword appears ${count} times (${density}% of the text), a natural level.`,
      density > 3 ? 'Reduce repetition; use synonyms and related terms instead.' : `Use “${keyword}” a few times in the body text, alongside related terms and synonyms.`);
    const anchors = page.links.filter(l => l.internal && where(prep(l.text)) === 'exact').length;
    add('keyword', 'kw-anchors', 'Keyword in internal link text', 0, I, String(anchors), anchors ? `${plural(anchors, 'internal link')} on this page use the keyword as anchor text.` : 'No internal links here use the keyword. Links from other pages to this one, with the keyword as anchor text, help most.');
    summary.keyword = { keyword, count, density };
  }

  // ---- Readability ----
  const english = !page.lang || /^en/i.test(page.lang);
  const rd = english ? readability(page.prose || '') : null;
  if (rd) add('onpage', 'readability', 'Readability', 2, rd.score >= 50 ? P : W, `${rd.score}/100 · ${rd.label}`, `Flesch reading-ease score ${rd.score} with ${rd.wordsPerSentence} words per sentence on average. General web copy reads best at 60 or above.`, 'Shorten sentences, prefer everyday words and break long paragraphs up.');
  else add('onpage', 'readability', 'Readability', 0, I, english ? 'Not enough prose' : 'Not scored', english ? 'There are too few full paragraphs to measure reading ease.' : `Reading ease is only calculated for English pages (this page is “${page.lang}”).`);
  summary.readability = rd;

  // ---- Structured data quality ----
  const problems = [];
  for (const n of page.schemaNodes || []) {
    for (const t of typesOf(n)) {
      const req = SCHEMA_REQ[t] || (LOCAL_TYPE.test(t) ? SCHEMA_REQ.LocalBusiness : null);
      if (!req) continue;
      const missing = req.filter(r => (Array.isArray(r) ? !r.some(k => n[k] != null) : n[r] == null || n[r] === '')).map(r => (Array.isArray(r) ? r.join(' or ') : r));
      if (missing.length) problems.push(`${t}: missing ${missing.join(', ')}`);
    }
  }
  if ((page.schemaNodes || []).length) add('technical', 'schema-valid', 'Structured data completeness', 2, problems.length ? W : P, problems.length ? plural(problems.length, 'gap') : 'Complete', problems.length ? 'Some schema.org items lack properties Google needs for rich results.' : 'Recognised schema types include the properties Google expects.', 'Add the missing properties, then confirm with Google’s Rich Results Test.', [...new Set(problems)]);

  // ---- Technology, analytics, third parties ----
  const tech = TECH.filter(([, re]) => re.test(html)).map(([n]) => n);
  if (page.generator) { const g = page.generator.split(/[\s;,]/)[0]; if (g && !tech.some(t => t.toLowerCase() === g.toLowerCase())) tech.unshift(page.generator.slice(0, 40)); }
  const hosting = [['cf-ray', 'Cloudflare'], ['x-vercel-id', 'Vercel'], ['x-nf-request-id', 'Netlify'], ['x-amz-cf-id', 'Amazon CloudFront'], ['x-github-request-id', 'GitHub Pages'], ['x-shopify-stage', 'Shopify'], ['x-wix-request-id', 'Wix'], ['fly-request-id', 'Fly.io'], ['x-render-origin-server', 'Render']].filter(([k]) => h(k)).map(([, v]) => v);
  if (/fastly/i.test(h('x-served-by') || '') || h('x-fastly-request-id')) hosting.push('Fastly');
  const mySite = siteOf(u.hostname);
  const tpMap = new Map();
  for (const r of page.resourceUrls || []) {
    let host; try { host = new URL(r).hostname.toLowerCase(); } catch { continue; }
    if (siteOf(host) === mySite) continue;
    const v = VENDORS.find(([re]) => re.test(r));
    const e = tpMap.get(host) || { host, vendor: v ? v[1] : null, category: v ? v[2] : 'Other', count: 0 };
    e.count++; tpMap.set(host, e);
  }
  const thirdParty = [...tpMap.values()].sort((a, b) => b.count - a.count);
  const analytics = [...new Set([...thirdParty.filter(t => ['Analytics', 'Tag manager'].includes(t.category)).map(t => t.vendor), ...ANALYTICS_INLINE.filter(([re]) => re.test(html)).map(([, n]) => n)])];
  add('technical', 'analytics', 'Analytics installed', 1, analytics.length ? P : W, analytics.length ? analytics.slice(0, 3).join(', ') : 'None detected', analytics.length ? 'Visitor analytics is set up.' : 'No analytics tool was detected, so you can’t measure whether SEO changes work.', 'Install an analytics tool (Google Analytics 4, Plausible or Matomo) and verify the site in Google Search Console.');
  add('technical', 'tech', 'Technology', 0, I, tech.slice(0, 4).join(', ') || 'Not identified', [tech.length ? `Detected: ${tech.join(', ')}.` : 'No well-known CMS or framework signature found.', hosting.length ? `Served via ${hosting.join(', ')}.` : ''].join(' ').trim());
  const tpDomains = new Set(thirdParty.map(t => siteOf(t.host))).size;
  add('performance', 'third-party', 'Third-party requests', 2, tpDomains <= 5 ? P : tpDomains <= 12 ? W : F, plural(tpDomains, 'outside domain'), tpDomains ? `The page loads files from ${plural(tpDomains, 'other company', 'other companies')}. Each one adds connection time and can slow or break the page.` : 'Everything loads from your own domain.', 'Remove tags you no longer use, load chat and marketing widgets after the page is interactive, and self-host fonts.', thirdParty.map(t => `${t.vendor || 'Unknown'} (${t.category}) — ${t.host} ×${t.count}`));
  summary.tech = tech; summary.hosting = hosting; summary.thirdParty = thirdParty.slice(0, 40); summary.analytics = analytics;

  // ---- Image weight, caching, HTTP/2 ----
  const sized = x.images.filter(i => i.status === 200 && i.bytes);
  if (sized.length) {
    const heavy = sized.filter(i => i.bytes > 200_000).sort((a, b) => b.bytes - a.bytes);
    const total = sized.reduce((a, i) => a + i.bytes, 0);
    add('performance', 'img-weight', 'Image file sizes', 4, heavy.some(i => i.bytes > 500_000) || total > 3_000_000 ? F : heavy.length ? W : P, heavy.length ? `${heavy.length} over 200 KB` : `${kb(total)} total`,
      `${plural(sized.length, 'image')} measured, ${kb(total)} in total${heavy.length ? `; the largest is ${kb(heavy[0].bytes)}.` : '. None is over 200 KB.'}`,
      'Resize images to the size they are displayed at, compress them, and convert to WebP or AVIF. Aim for under 200 KB each.', heavy.map(i => `${kb(i.bytes)}${i.truncated ? '+' : ''} — ${i.url}`));
    summary.images = sized.sort((a, b) => b.bytes - a.bytes).slice(0, 24).map(i => ({ url: i.url, bytes: i.bytes, type: i.type }));
    summary.imageBytes = total;
  }
  const brokenImgs = x.images.filter(i => i.status >= 400);
  if (x.images.length) add('onpage', 'broken-images', 'Broken images', 3, brokenImgs.length ? F : P, brokenImgs.length ? `${brokenImgs.length} broken` : 'None', brokenImgs.length ? 'Some images fail to load.' : `All ${x.images.length} tested images load.`, 'Fix the image URLs or remove the broken images.', brokenImgs.map(i => `${i.status} → ${i.url}`));
  const own = x.assets.filter(a => a.status === 200);
  if (own.length) {
    const weak = own.filter(a => !(a.immutable || a.maxAge >= 604800));
    add('performance', 'cache', 'Browser caching', 3, weak.length / own.length <= 0.2 ? P : weak.length / own.length <= 0.6 ? W : F, `${own.length - weak.length}/${own.length} cached long-term`, weak.length ? `${plural(weak.length, 'script or stylesheet')} can’t be cached for at least a week, so returning visitors download them again.` : 'Scripts and stylesheets are cached for a week or longer.', 'Serve static files with Cache-Control: public, max-age=31536000, immutable and fingerprinted file names.', weak.map(a => `${a.maxAge ? Math.round(a.maxAge / 3600) + 'h' : 'no cache'} — ${a.url}`));
    const raw = own.filter(a => a.bytes > 2000 && !a.encoding);
    add('performance', 'asset-compress', 'Script and style compression', 2, raw.length ? W : P, raw.length ? `${raw.length} uncompressed` : 'Compressed', raw.length ? 'Some text assets are served without Gzip or Brotli.' : 'Text assets are served compressed.', 'Enable Brotli or Gzip for .js and .css files.', raw.map(a => `${kb(a.bytes)} — ${a.url}`));
    summary.assetBytes = own.reduce((a, b) => a + b.bytes, 0);
  }
  if (x.ssl) {
    add('performance', 'http2', 'HTTP/2', 2, x.ssl.alpn === 'h2' ? P : W, x.ssl.alpn === 'h2' ? 'Supported' : 'HTTP/1.1 only', x.ssl.alpn === 'h2' ? 'The server speaks HTTP/2, which loads many files over one connection.' : 'The server only offers HTTP/1.1, which is slower for pages with many files.', 'Enable HTTP/2 (or HTTP/3) on your web server or put the site behind a CDN.');
    const s = x.ssl; const bad = !s.authorized;
    add('security', 'ssl-expiry', 'SSL certificate', 4, bad || (s.daysLeft ?? 0) < 7 ? F : s.daysLeft < 21 ? W : P, bad ? 'Not trusted' : `${s.daysLeft} days left`,
      bad ? `Browsers will not trust this certificate (${s.authError}).` : `Issued by ${s.issuer || 'unknown'}, valid until ${s.validTo?.slice(0, 10)}.`,
      bad ? 'Install a valid certificate from a trusted authority such as Let’s Encrypt.' : 'Renew the certificate now and turn on automatic renewal.');
    add('security', 'tls-version', 'TLS version', 1, /TLSv1\.[23]/.test(s.protocol || '') ? P : F, s.protocol || 'Unknown', 'Modern browsers need TLS 1.2 or 1.3.', 'Disable TLS 1.0/1.1 and enable TLS 1.3.');
    summary.ssl = s;
  }
  if (x.mail?.tested) {
    const m = x.mail;
    if (m.mx) {
      add('security', 'spf', 'SPF record', 1, m.spf ? P : W, m.spf ? 'Found' : 'Missing', m.spf || `No SPF record on ${m.domain}. Without it, others can send email pretending to be you and your own mail is more likely to land in spam.`, 'Add a TXT record starting v=spf1 that lists the services allowed to send mail for your domain.');
      add('security', 'dmarc', 'DMARC record', 1, m.dmarc ? (/p=none/i.test(m.dmarc) ? W : P) : W, m.dmarc ? (/p=none/i.test(m.dmarc) ? 'Monitoring only' : 'Enforced') : 'Missing', m.dmarc || `No DMARC record at _dmarc.${m.domain}.`, m.dmarc ? 'Move the policy from p=none to p=quarantine or p=reject once reports look clean.' : 'Add a DMARC TXT record, starting with v=DMARC1; p=none; rua=mailto:you@yourdomain to collect reports.');
    } else add('security', 'spf', 'Email authentication', 0, I, 'No mail server', `${m.domain} has no MX records, so SPF and DMARC were not scored.`);
    summary.mail = m;
  }
  if (x.ogImage) {
    const o = x.ogImage; const okImg = o.status === 200 && /^image\//.test(o.type || 'image/');
    add('social', 'og-image-ok', 'Share image loads', 2, okImg ? (o.bytes > 5_000_000 ? W : P) : F, okImg ? kb(o.bytes) : `HTTP ${o.status}`, okImg ? 'The og:image URL returns an image.' : 'The og:image URL does not return an image, so shared links show no picture.', 'Point og:image at a working JPEG or PNG of about 1200×630px, under 5 MB.');
  }

  // ---- Accessibility basics ----
  if (page.fields) add('mobile', 'form-labels', 'Form field labels', 2, page.unlabeledFields ? W : P, `${page.fields - page.unlabeledFields}/${page.fields} labelled`, page.unlabeledFields ? `${plural(page.unlabeledFields, 'form field')} ${page.unlabeledFields === 1 ? 'has' : 'have'} no label. Placeholders alone don’t count for screen readers.` : 'Every form field has a label.', 'Give each input a <label for="…"> or an aria-label.');
  if (page.unnamedButtons) add('mobile', 'button-names', 'Button names', 1, W, `${page.unnamedButtons} unnamed`, 'Icon-only buttons without a text alternative are announced as just “button”.', 'Add an aria-label to icon buttons.');

  // ---- Rendered-page checks (headless Chrome) ----
  if (rendered && !rendered.error) {
    const m = rendered.metrics;
    add('performance', 'lcp', 'Largest Contentful Paint (lab)', 5, m.lcp && m.lcp < 2500 ? P : m.lcp && m.lcp < 4000 ? W : m.lcp ? F : I, m.lcp ? (m.lcp / 1000).toFixed(1) + ' s' : 'Not measured', 'Time until the largest visible element painted, measured in headless Chrome on this server. Good is under 2.5 s.', 'Speed up the server, preload the hero image and remove render-blocking scripts and styles.');
    add('performance', 'cls', 'Layout shift (lab)', 3, m.cls < 0.1 ? P : m.cls < 0.25 ? W : F, m.cls.toFixed(2), 'Cumulative Layout Shift while the page loaded. Good is under 0.1.', 'Reserve space for images, ads and embeds with width and height attributes or CSS aspect-ratio.');
    add('performance', 'page-weight', 'Total page weight', 4, rendered.requests.bytes < 1_600_000 ? P : rendered.requests.bytes < 4_000_000 ? W : F, `${kb(rendered.requests.bytes)} · ${plural(rendered.requests.count, 'request')}`, 'Everything the browser downloaded to show the page.', 'Compress images, remove unused scripts and styles, and lazy-load what is below the fold.', Object.entries(rendered.requests.byType).sort((a, b) => b[1].bytes - a[1].bytes).map(([t, v]) => `${t}: ${kb(v.bytes)} in ${plural(v.count, 'request')}`));
    add('technical', 'console-errors', 'JavaScript errors', 1, rendered.consoleErrors.length ? W : P, rendered.consoleErrors.length ? plural(rendered.consoleErrors.length, 'error') : 'None', rendered.consoleErrors.length ? 'The browser console reported errors while loading.' : 'No console errors while loading.', 'Open the browser console on the page and fix the reported errors.', rendered.consoleErrors);
    add('mobile', 'h-scroll', 'Fits a phone screen', 4, m.overflowX > 4 ? F : P, m.overflowX > 4 ? `${m.overflowX}px too wide` : 'No sideways scroll', m.overflowX > 4 ? 'On a 390px-wide phone the page is wider than the screen, forcing sideways scrolling.' : 'The page fits a 390px-wide phone without sideways scrolling.', 'Find the element that is wider than the screen (often a table, image or fixed-width block) and make it shrink or scroll.');
    add('mobile', 'tap-targets', 'Tap target size', 2, !m.targets || m.smallTargets / m.targets <= 0.1 ? P : W, `${m.smallTargets}/${m.targets} too small`, 'Links and buttons smaller than 24×24px are hard to tap accurately.', 'Give links and buttons at least 24×24px (44px is comfortable) of tappable area, with padding.');
    if (rendered.axe) {
      const W8 = { critical: 4, serious: 3, moderate: 2, minor: 1 };
      for (const v of rendered.axe.violations) add('a11y', 'axe-' + v.id, v.help, W8[v.impact] || 2, v.impact === 'critical' || v.impact === 'serious' ? F : W, `${plural(v.count, 'element')} · ${v.impact}`, `Fails the WCAG rule “${v.id}”. People using screen readers, keyboards or zoom may not be able to use these parts of the page.`, `Fix the elements listed below. For how, search for the rule “${v.id}” at dequeuniversity.com/rules/axe.`, v.sample);
      if (rendered.axe.passes) add('a11y', 'axe-passed', 'Automated WCAG checks passed', Math.max(4, Math.min(24, rendered.axe.passes)), P, plural(rendered.axe.passes, 'rule'), 'Rules from WCAG 2.1 levels A and AA that this page passes.');
      add('a11y', 'axe-note', 'Manual testing still needed', 0, I, 'Automated only', 'Automated tools find only some accessibility problems. Keyboard-only use, screen-reader order and meaningful alt text need a person to check.');
    }
    add('mobile', 'font-size', 'Legible text size', 2, m.smallText <= 0.1 ? P : W, `${Math.round(m.smallText * 100)}% under 12px`, 'Share of visible text set smaller than 12px on a phone.', 'Use at least 16px for body text and nothing below 12px.');
  }

  // ---- AI search readiness ----
  const bots = robots.ok && robots.value.exists && robots.value.ai ? robots.value.ai : AI_BOTS.map(b => ({ ...b, allowed: true, named: false }));
  const search = bots.filter(b => b.use === 'search'); const blockedSearch = search.filter(b => !b.allowed);
  add('ai', 'ai-search-bots', 'AI search crawlers allowed', 5, !blockedSearch.length ? P : blockedSearch.length === search.length ? F : W, `${search.length - blockedSearch.length}/${search.length} allowed`,
    blockedSearch.length ? `robots.txt blocks ${blockedSearch.map(b => b.agent).join(', ')}. Those assistants cannot read or cite this page when answering questions.` : 'ChatGPT, Perplexity and Claude can fetch this page to answer questions and cite it.',
    'Remove the Disallow rules for AI search agents in robots.txt if you want to appear in AI answers.', search.map(b => `${b.allowed ? 'Allowed' : 'Blocked'} — ${b.agent} (${b.owner}: ${b.note})`));
  const training = bots.filter(b => b.use === 'training'); const blockedTrain = training.filter(b => !b.allowed);
  add('ai', 'ai-training', 'AI training crawlers', 0, I, `${blockedTrain.length}/${training.length} blocked`, 'Whether to let AI companies train on your content is a business choice, not an SEO fault. Blocking these does not affect Google rankings.', null, training.map(b => `${b.allowed ? 'Allowed' : 'Blocked'} — ${b.agent} (${b.owner}: ${b.note})`));
  const rawWords = rawPage.wordCount; const finalWords = page.wordCount;
  const jsOnly = rendered && !rendered.error ? rawWords < finalWords * 0.5 && finalWords - rawWords > 100 : rawWords < 80 && rawPage.rootMount && rawPage.scripts.length > 0;
  add('ai', 'js-content', 'Content readable without JavaScript', 4, jsOnly ? F : P, rendered && !rendered.error ? `${rawWords} of ${finalWords} words in raw HTML` : jsOnly ? 'Needs JavaScript' : 'Yes',
    jsOnly ? 'Most of the text only appears after JavaScript runs. AI crawlers and many search bots do not run JavaScript, so they see an almost empty page.' : 'The main text is in the HTML the server sends, so every crawler can read it.',
    'Render the content on the server (SSR or static generation) or pre-render pages for crawlers.');
  const snippet = /nosnippet|max-snippet:\s*0\b/.test(page.robotsMeta + ' ' + (h('x-robots-tag') || '').toLowerCase());
  add('ai', 'snippet', 'Snippets allowed', 2, snippet ? W : P, snippet ? 'Restricted' : 'Allowed', snippet ? 'A nosnippet or max-snippet:0 directive stops search engines and AI overviews quoting this page.' : 'Search engines may quote text from this page.', 'Remove nosnippet / max-snippet:0 unless you intend to keep the page out of snippets and AI overviews.');
  const faq = page.schemaTypes.filter(t => /^(FAQPage|QAPage|HowTo)$/.test(t));
  add('ai', 'answer-format', 'Question-and-answer structure', 0, I, `${plural(page.questionHeadings, 'question heading')}${faq.length ? ' · ' + faq.join(', ') : ''}`, 'Headings phrased as the questions people ask, each followed by a direct answer, are easy for search engines and AI assistants to quote.');
  const author = page.author || (page.schemaNodes || []).some(n => n.author);
  add('ai', 'freshness', 'Author and date signals', 0, I, [author ? 'Author named' : 'No author', page.modified ? 'Dated' : 'No date'].join(' · '), 'A visible author and a last-updated date help readers and answer engines judge how trustworthy and current a page is.');
  add('ai', 'llms', 'llms.txt', 0, I, x.llms?.found ? 'Found' : 'Not found', x.llms?.found ? `/llms.txt exists (${kb(x.llms.bytes)}).` : 'No /llms.txt file. It is an emerging, unofficial convention for giving AI tools a summary of your site; no major AI company has confirmed using it, so this is not scored.');
  summary.aiBots = bots.map(b => ({ agent: b.agent, owner: b.owner, use: b.use, note: b.note, allowed: b.allowed }));
  summary.llms = !!x.llms?.found;

  // ---- Local SEO ----
  const nodes = page.schemaNodes || [];
  const biz = nodes.find(n => typesOf(n).some(t => LOCAL_TYPE.test(t)));
  const org = nodes.find(n => typesOf(n).includes('Organization') && n.address);
  const text = page._text || '';
  const phoneText = /(?:\+|\b0)\d[\d\s().-]{8,16}\d\b/.exec(text)?.[0];
  const postcode = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/.exec(text)?.[0] || /\b[A-Z][a-z]+,?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/.exec(text)?.[0];
  const localAuto = !!biz || (page.tel.length > 0 && !!(page.addressTag || postcode));
  const localMode = opts.local ? 'on' : localAuto ? 'auto' : 'off';
  if (localMode !== 'off') {
    const n = biz || org || {};
    const addr = n.address && typeof n.address === 'object' ? ([].concat(n.address)[0] || {}) : n.address ? { streetAddress: String(n.address) } : {};
    add('local', 'local-schema', 'LocalBusiness schema', 4, biz ? P : org ? W : F, biz ? typesOf(biz).join(', ') : org ? 'Organization only' : 'Missing', biz ? 'The page identifies the business to Google with LocalBusiness structured data.' : 'No LocalBusiness structured data. It tells Google your name, address, phone and opening hours in a form it can trust.', 'Add JSON-LD of the most specific LocalBusiness type (e.g. Dentist, Restaurant, Plumber) with name, address, telephone, openingHoursSpecification and geo.');
    const nap = [['name', n.name], ['street address', addr.streetAddress], ['town', addr.addressLocality], ['postcode', addr.postalCode], ['telephone', n.telephone]];
    const missing = nap.filter(([, v]) => !v).map(([k]) => k);
    add('local', 'nap', 'Name, address and phone in schema', 3, !missing.length ? P : missing.length <= 2 && (biz || org) ? W : F, missing.length ? `Missing ${missing.length}` : 'Complete', missing.length ? `Missing from structured data: ${missing.join(', ')}.` : `${n.name} · ${[addr.streetAddress, addr.addressLocality, addr.postalCode].filter(Boolean).join(', ')} · ${n.telephone}`, 'Fill in the full name, address and phone in the schema, exactly as they appear on your Google Business Profile.');
    add('local', 'phone', 'Phone number on page', 2, page.tel.length ? P : phoneText ? W : F, page.tel.length ? page.tel[0] : phoneText ? 'Not clickable' : 'Not found', page.tel.length ? 'A click-to-call phone link is present.' : phoneText ? `A phone number (${phoneText.trim()}) is shown but is not a tel: link, so mobile visitors can’t tap to call.` : 'No phone number found on the page.', 'Show your phone number as a link: <a href="tel:+441234567890">01234 567890</a>.');
    const hasAddr = !!(page.addressTag || postcode || addr.streetAddress);
    add('local', 'address', 'Address on page', 2, page.addressTag || postcode ? P : hasAddr ? W : F, page.addressTag || postcode ? 'Shown' : hasAddr ? 'Schema only' : 'Not found', page.addressTag || postcode ? `Address text found${postcode ? ` (${postcode})` : ''}.` : hasAddr ? 'The address is in structured data but not visible in the page text.' : 'No street address found.', 'Show the full address in the footer or contact section, matching your Google Business Profile exactly.');
    add('local', 'map', 'Map or directions link', 1, page.mapLinks.length ? P : W, page.mapLinks.length ? 'Found' : 'Missing', page.mapLinks.length ? 'The page embeds or links to a map.' : 'No map embed or directions link.', 'Embed a Google Map or link to your Google Business Profile so visitors can get directions.');
    const hours = n.openingHoursSpecification || n.openingHours;
    add('local', 'hours', 'Opening hours in schema', 1, hours ? P : W, hours ? 'Set' : 'Missing', hours ? 'Opening hours are provided in structured data.' : 'No opening hours in structured data.', 'Add openingHoursSpecification to the LocalBusiness schema.');
    add('local', 'geo', 'Coordinates in schema', 1, n.geo ? P : W, n.geo ? 'Set' : 'Missing', n.geo ? 'Latitude and longitude are provided.' : 'No geo coordinates in structured data.', 'Add a geo property with latitude and longitude.');
    const gbp = page.links.find(l => /g\.page\/|google\.[a-z.]+\/maps\/place|maps\.app\.goo\.gl|business\.google\.com|search\.google\.com\/local/.test(l.href));
    add('local', 'gbp', 'Google Business Profile link', 0, I, gbp ? 'Linked' : 'Not linked', gbp ? gbp.href : 'No link to a Google Business Profile was found. Rankings in the map pack depend heavily on the profile itself: categories, reviews, photos and accurate details.');
  }
  summary.local = { mode: localMode };
  return summary;
}
