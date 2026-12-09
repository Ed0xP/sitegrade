// Optional local Lighthouse: the same lab test as PageSpeed Insights, run on this machine with no Google quota.
// Install with: npm run setup-lighthouse (needs Chrome; "npm run setup-render" provides one).
import { ScanError, assertPublicUrl } from './net.js';
import { normalizeUrl } from './scanner.js';

let mods;
async function load() {
  if (mods !== undefined) return mods;
  try { mods = { lighthouse: (await import('lighthouse')).default, launcher: await import('chrome-launcher') }; } catch { mods = null; }
  return mods;
}
export async function lighthouseAvailable() { return !!(await load()); }
async function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const n of ['playwright', 'playwright-core']) { try { const m = await import(n); const p = (m.chromium || m.default?.chromium)?.executablePath(); if (p) return p; } catch { /* next */ } }
  return undefined;   // chrome-launcher then looks for an installed Chrome
}
let busy = false;
export async function runLighthouse(input, strategy = 'mobile') {
  const m = await load(); if (!m) throw new ScanError('Local Lighthouse is not installed. Run "npm run setup-lighthouse" in the scanner folder.');
  if (busy) throw new ScanError('A Lighthouse test is already running.');
  const url = normalizeUrl(input); await assertPublicUrl(url);
  busy = true; let chrome;
  try {
    const root = typeof process.getuid === 'function' && process.getuid() === 0;
    chrome = await m.launcher.launch({ chromePath: await chromePath(), chromeFlags: ['--headless=new', '--disable-gpu', ...(root || process.env.CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : [])] });
    const desktop = strategy === 'desktop';
    const res = await m.lighthouse(url, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'seo', 'accessibility', 'best-practices'], formFactor: desktop ? 'desktop' : 'mobile', screenEmulation: desktop ? { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false } : undefined, throttling: desktop ? { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 } : undefined });
    const lh = res?.lhr; if (!lh) throw new ScanError('Lighthouse returned no result.');
    if (lh.runtimeError?.message) throw new ScanError(`Lighthouse: ${lh.runtimeError.message}`);
    const a = lh.audits || {};
    return {
      strategy: desktop ? 'desktop' : 'mobile', local: true,
      scores: Object.fromEntries(Object.entries(lh.categories || {}).map(([k, v]) => [k, Math.round((v.score ?? 0) * 100)])),
      lab: ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index'].filter(k => a[k]).map(k => ({ id: k, title: a[k].title, value: a[k].displayValue, score: a[k].score })),
      field: [], fieldOverall: null,
      opportunities: Object.values(a).filter(x => x.score !== null && x.score < 0.9 && (x.details?.type === 'opportunity' || x.metricSavings) && (x.details?.overallSavingsMs || x.displayValue)).sort((x, y) => (y.details?.overallSavingsMs || 0) - (x.details?.overallSavingsMs || 0)).slice(0, 8).map(x => ({ title: x.title, savings: x.displayValue || (x.details?.overallSavingsMs ? `${Math.round(x.details.overallSavingsMs)} ms` : '') })),
    };
  } catch (e) { if (e instanceof ScanError) throw e; throw new ScanError(`Lighthouse could not run: ${String(e.message).split('\n')[0]}`); }
  finally { busy = false; try { await chrome?.kill(); } catch { /* already gone */ } }
}
