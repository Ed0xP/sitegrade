#!/usr/bin/env node
// Command line:
//   node scan-cli.js example.com [--keyword "oak tables"] [--local] [--render] [--json]
//   node scan-cli.js example.com --crawl 100 [--json]
import './lib/env.js';
import { scan } from './lib/scanner.js';
import { crawl } from './lib/crawler.js';

const args = process.argv.slice(2);
const flag = n => args.includes('--' + n);
const opt = n => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null; };
const valued = new Set(['keyword', 'crawl']);
const target = args.find((a, i) => !a.startsWith('--') && !(args[i - 1]?.startsWith('--') && valued.has(args[i - 1].slice(2))));
if (!target) { console.error('Usage: node scan-cli.js <url> [--keyword "phrase"] [--local] [--render] [--crawl N] [--json]'); process.exit(1); }

const json = flag('json');
const tty = process.stdout.isTTY && !json;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const mark = { pass: c(32, '✔'), warn: c(33, '!'), fail: c(31, '✖'), info: c(36, 'i'), error: c(31, '✖'), warning: c(33, '!'), notice: c(36, 'i') };
const bar = n => '█'.repeat(Math.round(n / 5)).padEnd(20, '░');

try {
  if (flag('crawl')) {
    const r = await crawl(target, { maxPages: Number(opt('crawl')) || 50 }, { progress: p => { if (tty) process.stdout.write(`\r${p.crawled}/${p.max} ${String(p.current || '').slice(0, 60).padEnd(60)}`); } });
    if (json) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }
    if (tty) process.stdout.write('\r' + ' '.repeat(75) + '\r');
    console.log(`${c(1, r.origin)}\nSite health ${c(1, r.score + '/100')}  Grade ${c(1, r.grade)}  ·  ${r.counts.html} pages, ${r.totals.errors} errors, ${r.totals.warnings} warnings, ${r.totals.notices} notices  (${Math.round(r.durationMs / 1000)}s)\n`);
    for (const i of r.issues) {
      console.log(`${mark[i.severity]} ${c(1, i.title)} (${i.count})`);
      for (const x of i.rows.slice(0, 5)) console.log(`    ${x.url.replace(r.origin, '') || '/'}${x.note ? '  — ' + x.note : ''}`);
      if (i.count > 5) console.log(`    … and ${i.count - 5} more`);
    }
  } else {
    const r = await scan(target, { keyword: opt('keyword') || '', local: flag('local'), render: flag('render') });
    if (json) { if (r.render?.screenshots) delete r.render.screenshots; console.log(JSON.stringify(r, null, 2)); process.exit(0); }
    if (r.render?.error) console.error(c(33, 'Rendering skipped: ') + r.render.error);
    console.log(`\n${c(1, r.finalUrl)}\nScore ${c(1, r.score + '/100')}  Grade ${c(1, r.grade)}  (${r.durationMs} ms)\n`);
    for (const cat of r.categories) if (cat.score != null) console.log(`${cat.label.padEnd(20)} ${bar(cat.score)} ${String(cat.score).padStart(3)}  ${cat.grade}`);
    console.log(`\n${c(1, 'Checks')}`);
    for (const ch of r.checks) console.log(`${mark[ch.status]} ${ch.title.padEnd(36)} ${ch.value ?? ''}`);
    if (r.recommendations.length) {
      console.log(`\n${c(1, 'Top fixes')}`);
      r.recommendations.slice(0, 10).forEach((x, i) => console.log(`${String(i + 1).padStart(2)}. [${x.priority}] ${x.title}: ${x.fix}`));
    }
  }
  console.log('');
  process.exit(0);
} catch (e) {
  console.error(c(31, 'Failed: ') + e.message);
  process.exit(1);
}
