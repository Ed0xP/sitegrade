// Optional headless-Chrome rendering. Works when the "playwright" package is installed
// (npm run setup-render). Without it the scanner still runs, using the raw HTML only.
import { assertPublicUrl, ScanError } from './net.js';

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 SiteGrade/6.1';
let chromium; let browserP = null; let active = 0;

async function lib() {
  if (chromium !== undefined) return chromium;
  chromium = null;
  for (const name of ['playwright', 'playwright-core']) {
    try { const m = await import(name); chromium = m.chromium || m.default?.chromium || null; if (chromium) break; } catch { /* not installed */ }
  }
  return chromium;
}

export async function renderAvailable() { return !!(await lib()); }

async function browser() {
  const c = await lib();
  if (!c) throw new ScanError('Chrome rendering is not installed. Run "npm run setup-render" in the scanner folder.');
  if (!browserP) {
    const root = typeof process.getuid === 'function' && process.getuid() === 0;
    browserP = c.launch({ executablePath: process.env.CHROME_PATH || undefined, args: root || process.env.CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : [] })
      .then(b => { b.on('disconnected', () => { browserP = null; }); return b; })
      .catch(e => { browserP = null; throw new ScanError(`Chrome could not start: ${String(e.message).split('\n')[0]}`); });
  }
  return browserP;
}

// Block requests to private/internal addresses from inside the headless browser too.
async function guard(context, allowOrigin) {
  const verdict = new Map();
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!/^https?:/i.test(url)) return route.continue();
    let origin; try { origin = new URL(url).origin; } catch { return route.abort(); }
    if (origin === allowOrigin) return route.continue();
    if (!verdict.has(origin)) verdict.set(origin, assertPublicUrl(url).then(() => true, () => false));
    return (await verdict.get(origin)) ? route.continue() : route.abort();
  });
}

export async function renderPage(url) {
  if (active >= 2) throw new ScanError('The renderer is busy. Try again in a moment.');
  active++;
  const b = await browser().catch(e => { active--; throw e; });
  const context = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: MOBILE_UA, deviceScaleFactor: 1, bypassCSP: true });
  try {
    await guard(context, null);
    const page = await context.newPage();
    const reqs = { count: 0, bytes: 0, byType: {} };
    const consoleErrors = []; const pending = [];
    page.on('console', m => { if (m.type() === 'error' && consoleErrors.length < 15) consoleErrors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => { if (consoleErrors.length < 15) consoleErrors.push(String(e.message).slice(0, 300)); });
    page.on('requestfinished', req => {
      pending.push(req.sizes().then(s => {
        const t = req.resourceType(); const n = (s.responseBodySize || 0) + (s.responseHeadersSize || 0);
        reqs.count++; reqs.bytes += n;
        (reqs.byType[t] ||= { count: 0, bytes: 0 }); reqs.byType[t].count++; reqs.byType[t].bytes += n;
      }).catch(() => {}));
    });
    await page.addInitScript(() => {
      window.__sg = { lcp: 0, cls: 0 };
      try {
        new PerformanceObserver(l => { for (const e of l.getEntries()) window.__sg.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__sg.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
      } catch { /* older engines */ }
    });
    const res = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    const metrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
      const targets = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,[role=button]')].filter(vis);
      const small = targets.filter(el => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).length;
      let chars = 0, tiny = 0;
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(), i = 0; n && i < 4000; n = tw.nextNode(), i++) {
        const t = n.nodeValue.trim(); if (!t || !n.parentElement || !vis(n.parentElement)) continue;
        chars += t.length; if (parseFloat(getComputedStyle(n.parentElement).fontSize) < 12) tiny += t.length;
      }
      return {
        lcp: Math.round(window.__sg?.lcp || 0), cls: Math.round((window.__sg?.cls || 0) * 1000) / 1000,
        domContentLoaded: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0),
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth), targets: targets.length, smallTargets: small, smallText: chars ? tiny / chars : 0,
      };
    });
    const html = await page.content();
    let axe = null;   // WCAG A and AA rules from axe-core, the engine behind most accessibility checkers
    try {
      const { createRequire } = await import('node:module');
      await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') });
      axe = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        return { passes: r.passes.length, violations: r.violations.map(v => ({ id: v.id, impact: v.impact || 'moderate', help: v.help, count: v.nodes.length, sample: v.nodes.slice(0, 4).map(n => String(n.target.join(' ')).slice(0, 160)) })) };
      });
    } catch (e) { if (process.env.DEBUG_AXE) console.error('axe:', e.message); }
    const shot = async () => 'data:image/jpeg;base64,' + (await page.screenshot({ type: 'jpeg', quality: 55 })).toString('base64');
    const mobile = await shot();
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(350);
    const desktop = await shot();
    await Promise.all(pending);
    return { html, status: res?.status() ?? null, metrics, requests: reqs, consoleErrors, axe, screenshots: { mobile, desktop } };
  } catch (e) {
    if (e instanceof ScanError) throw e;
    throw new ScanError(`Chrome could not render the page: ${String(e.message).split('\n')[0]}`);
  } finally { await context.close().catch(() => {}); active--; }
}

// Rendered HTML only (no screenshots or metrics), for crawling JavaScript-built sites. At most two pages at a time.
let slots = 2; const waiting = [];
export async function renderHtml(url) {
  if (slots <= 0) await new Promise(r => waiting.push(r)); else slots--;
  let context;
  try {
    const b = await browser();
    context = await b.newContext({ viewport: { width: 1280, height: 900 }, userAgent: MOBILE_UA.replace(' Mobile', '') });
    await guard(context, null);
    const page = await context.newPage();
    await page.route('**/*', r => (['image', 'media', 'font'].includes(r.request().resourceType()) ? r.abort() : r.fallback()));
    await page.goto(url, { waitUntil: 'load', timeout: 25000 });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    return await page.content();
  } catch (e) {
    if (e instanceof ScanError) throw e;
    throw new ScanError(`Chrome could not render the page: ${String(e.message).split('\n')[0]}`);
  } finally { await context?.close().catch(() => {}); const next = waiting.shift(); if (next) next(); else slots++; }
}

// Print one of this app's own report pages to a real PDF file.
export async function renderPdf(localUrl) {
  const b = await browser();
  const context = await b.newContext({ viewport: { width: 1100, height: 1400 } });
  try {
    await guard(context, new URL(localUrl).origin);
    const page = await context.newPage();
    await page.goto(localUrl, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => window.__reportReady === true || window.__reportReady === 'error', null, { timeout: 90000 });
    if (await page.evaluate(() => window.__reportReady) === 'error') throw new ScanError('The report could not be generated for that URL.');
    await page.waitForTimeout(1300);
    return await page.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
  } finally { await context.close().catch(() => {}); }
}
