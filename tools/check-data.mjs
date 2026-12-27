#!/usr/bin/env node
// ── DATA CHECK ────────────────────────────────────────────────────────────────
// Checks the data files and the text rules that are easy to break by hand.
// Run from the repo's root, nothing to install:
//
//   node tools/check-data.mjs
//
//   1. Every JSON file in asset/data (and the manifest) parses.
//   2. A translation has the same shape as its English (each entry replaces
//      its English one whole, _fetchJsonLocalized): the same keys, lists of the
//      same length. Only for the true translations, What's new and the
//      tournament help: the F.A.Q., the villain guides and the objectives are
//      written apart in each language (Villainous Italia's in Italian), and a
//      villain may have none in Italian yet.
//   3. What's new: each week keyed by its Monday, at most three points, and a
//      week marked "beta" so in both languages (the shape check covers it).
//   4. No em dash anywhere in the text: pages, scripts, dictionary, data.
//
// Exit code 1 on an error.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
if (!fs.existsSync(path.join(ROOT, 'asset/data'))) {
  console.error('Run it from the repo root (asset/data not found).');
  process.exit(2);
}
const errors = [];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── 1. JSON ───────────────────────────────────────────────────────────────────
const data = {};
const jsonFiles = fs.readdirSync(path.join(ROOT, 'asset/data')).filter(f => f.endsWith('.json')).map(f => `asset/data/${f}`);
for (const f of [...jsonFiles, ...fs.readdirSync(ROOT).filter(f => f.endsWith('.webmanifest') || f === 'manifest.json')]) {
  try { data[f] = JSON.parse(read(f)); } catch (e) { errors.push(`${f}: not valid JSON (${e.message})`); }
}

// ── 2. Translations' shape ────────────────────────────────────────────────────
function shape(a, b, where, out) {
  if (Array.isArray(a)) {
    if (!Array.isArray(b)) return out.push(`${where}: a list in English, not in the translation`);
    if (a.length !== b.length) out.push(`${where}: ${a.length} in English, ${b.length} translated`);
    a.forEach((x, i) => i < b.length && shape(x, b[i], `${where}[${i}]`, out));
  } else if (a && typeof a === 'object') {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return out.push(`${where}: an object in English, not in the translation`);
    for (const k of Object.keys(a)) if (!(k in b)) out.push(`${where}.${k}: missing in the translation`);
    for (const k of Object.keys(b)) if (!(k in a)) out.push(`${where}.${k}: not in English`);
    for (const k of Object.keys(a)) if (k in b) shape(a[k], b[k], `${where}.${k}`, out);
  }
}
const pair = name => [data[`asset/data/${name}.json`], data[`asset/data/${name}.it.json`]];

for (const name of ['changelog', 'tournament-help']) {
  const [en, it] = pair(name);
  if (en && it) shape(en, it, name, errors);
}

// ── 3. What's new ─────────────────────────────────────────────────────────────
for (const f of ['asset/data/changelog.json', 'asset/data/changelog.it.json']) {
  for (const [day, e] of Object.entries(data[f] || {})) {
    const d = new Date(`${day}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(d) || d.getUTCDay() !== 1) errors.push(`${f}: ${day} isn't a Monday`);
    if (!e.title) errors.push(`${f}: ${day} has no title`);
    if (!Array.isArray(e.items) || !e.items.length || e.items.length > 3) errors.push(`${f}: ${day} needs 1 to 3 points`);
    if ('beta' in e && e.beta !== true) errors.push(`${f}: ${day}: "beta" is true or left out`);
  }
}

// ── 4. Strategies: every villain with a guide has them, but the reworks and
// those villains.js lists (NO_STRATEGIES), so its links open something ────────
{
  const st = data['asset/data/strategies.json'], stIt = data['asset/data/strategies.it.json'];
  const src = read('villains.js').match(/NO_STRATEGIES = (\{[\s\S]*?\});/)[1];
  for (const [lang, x, f] of [['en', st, 'strategies.json'], ['it', stIt, 'strategies.it.json']]) {
    const none = [...src.match(new RegExp(`${lang}: \\[(.*?)\\]`))[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    for (const v of Object.keys(data['asset/data/villain-guides.json']).filter(v => !v.includes('['))) {
      if (v in x === none.includes(v)) errors.push(`${f}: ${v} ${v in x ? "has text: take it out of villains.js's NO_STRATEGIES" : 'is missing'}`);
    }
  }
  for (const [v, e] of Object.entries(stIt)) for (const n of Object.values(e.names || {})) {
    const d = data['asset/data/villain-decks.json'][v];
    if (![...d.villain, ...d.fate, ...(d.extra || []).flatMap(x => x.cards)].some(c => c.name === n)) errors.push(`strategies.it.json: ${v} has no card "${n}"`);
  }
  for (const [v, e] of Object.entries(st)) if (!e.url) errors.push(`strategies.json: ${v} has no link to its page on the wiki`);
}

// ── 5. No em dashes ───────────────────────────────────────────────────────────
const textFiles = [
  ...fs.readdirSync(ROOT).filter(f => /\.(html|js|css)$/.test(f)),
  'i18n/it.js', ...jsonFiles,
];
for (const f of textFiles) {
  read(f).split('\n').forEach((line, i) => {
    if (line.includes('—')) errors.push(`${f}:${i + 1}: an em dash (use a colon, comma or parentheses)`);
  });
}

// ── Report ────────────────────────────────────────────────────────────────────
for (const e of errors) console.log(`ERROR: ${e}`);
console.log(`\n${Object.keys(data).length} data files, ${textFiles.length} files checked for em dashes: ${errors.length} errors.`);
process.exit(errors.length ? 1 : 0);
