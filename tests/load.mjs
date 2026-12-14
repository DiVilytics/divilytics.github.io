// Loads the site's scripts into a sandbox for the unit tests: the pages load
// them as plain <script>s sharing one global scope, so here they run in one
// vm context, with stubs for what the browser or the database would give.
//
//   const s = load(['games-csv.js'], { getCurrentProfile: () => null });
//   s.parseCsv('a,b\n1,2')
//
// Everything the scripts declare at the top level (function, const, let) is
// on the returned object.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function load(files, stubs = {}) {
  const ctx = vm.createContext({
    console, Intl, Date, Math, JSON, Promise, Set, Map,
    t: (s, vars) => vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s.replace(/(.)#[a-z]+$/, '$1'),
    tn: (n, one, many, vars) => (n === 1 ? one : many).replace(/\{(\w+)\}/g, (m, k) => (k === 'n' ? n : vars?.[k] ?? m)),
    LANG: 'en', LOCALE: 'en-US', IS_BETA: false,
    ...stubs,
  });
  const names = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    // Top-level const/let aren't properties of the context: collected by name
    // and handed back after the last file.
    for (const m of src.matchAll(/^(?:const|let|var|function|async function|class)\s+([A-Za-z_$][\w$]*)/gm)) names.push(m[1]);
    vm.runInContext(src, ctx, { filename: f });
  }
  return vm.runInContext(`({ ${[...new Set(names)].join(', ')} })`, ctx);
}
