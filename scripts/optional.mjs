#!/usr/bin/env node
// Installs the optional packages (Chrome rendering, local Lighthouse) without recording them in
// package.json or package-lock.json. The repository files stay untouched, so "git pull" never conflicts.
// Any optional package that is already installed is kept, whichever set you ask for.
//
//   node scripts/optional.mjs render        playwright
//   node scripts/optional.mjs lighthouse    lighthouse, chrome-launcher
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SETS = { render: ['playwright'], lighthouse: ['lighthouse', 'chrome-launcher'] };
const want = SETS[process.argv[2]];
if (!want) { console.error('Usage: node scripts/optional.mjs render|lighthouse'); process.exit(1); }

const root = fileURLToPath(new URL('..', import.meta.url));
const installed = Object.values(SETS).flat().filter(p => existsSync(`${root}/node_modules/${p}/package.json`));
const packages = [...new Set([...installed, ...want])];

console.log(`Installing ${packages.join(', ')} (not saved to package.json)`);
const result = spawnSync(`npm install --no-save ${packages.join(' ')}`, { cwd: root, stdio: 'inherit', shell: true });
process.exit(result.status ?? 1);
