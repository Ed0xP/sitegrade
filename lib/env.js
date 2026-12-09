// Loads settings from a .env file in the project folder (or the file named by ENV_FILE).
// Values already set in the real environment always win, so `PORT=4000 npm start` still works.
// Import this before any other project module: they read process.env when they load.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2];
    const q = v[0];
    if ((q === '"' || q === "'") && v.lastIndexOf(q) > 0) {
      v = v.slice(1, v.lastIndexOf(q));
      if (q === '"') v = v.replace(/\\n/g, '\n').replace(/\\"/g, '"');
    } else {
      v = v.replace(/\s+#.*$/, '').trim();        // unquoted values may carry a trailing comment
    }
    out[m[1]] = v;
  }
  return out;
}

export function loadEnv(file) {
  const target = file || process.env.ENV_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
  let text;
  try { text = readFileSync(target, 'utf8'); } catch { return []; }
  const applied = [];
  for (const [k, v] of Object.entries(parseEnv(text))) {
    if (process.env[k] === undefined && v !== '') { process.env[k] = v; applied.push(k); }
  }
  return applied;
}

loadEnv();
