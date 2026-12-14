#!/usr/bin/env node
// ── CSS CHECK ─────────────────────────────────────────────────────────────────
// Keeps style.css from drifting. Run from the repo's root, nothing to install:
//
//   node tools/check-css.mjs
//
//   1. Dead rules: a class or id in style.css that no page, script or data
//      file names (nor builds from a prefix, `lvl-${id}`). Rules outlive the
//      markup they styled; this finds them.
//   2. The shared sizes written in px: a space of 8, 16 or 32 (margin, gap)
//      is --sp-group, --sp-block, --sp-section; a control's height of 36 or a
//      row's 46 is --h-ctl, --h-row (CODEBASE_MAP "Spaces", "Three sizes").
//      Other values are a local fine-tune, allowed.
//
// Exit code 1 on an error.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
if (!fs.existsSync(path.join(ROOT, 'style.css'))) {
  console.error('Run it from the repo root (style.css not found).');
  process.exit(2);
}
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const errors = [];

// Classes kept on purpose with nothing using them yet: the beta / release
// switch for a page's markup (lang.js sets data-beta).
const KEEP = new Set(['.beta-only', '.release-only']);

const raw = read('style.css');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));   // comments out, lines kept
const lineOf = i => css.slice(0, i).split('\n').length;

// ── 1. Dead rules ─────────────────────────────────────────────────────────────
const files = [
  ...fs.readdirSync(ROOT).filter(f => /\.(html|js)$/.test(f)),
  ...fs.readdirSync(path.join(ROOT, 'asset/data')).filter(f => f.endsWith('.json')).map(f => `asset/data/${f}`),
];
const src = files.map(read).join('\n');
const seen = new Map();   // '.name' / '#name' → its first line
for (const m of css.matchAll(/([^{}]+)\{/g)) {
  const sel = m[1].trim();
  if (sel.startsWith('@') || /^(from|to|\d+%)/.test(sel)) continue;
  for (const n of sel.matchAll(/([.#])(-?[A-Za-z_][\w-]*)/g)) {
    const key = n[1] + n[2];
    if (!seen.has(key)) seen.set(key, lineOf(m.index + m[0].length - m[1].trimStart().length));
  }
}
const word = name => new RegExp(`(^|[^\\w-])${name.replace(/-/g, '\\-')}($|[^\\w-])`);
for (const [key, line] of seen) {
  if (KEEP.has(key)) continue;
  const name = key.slice(1);
  if (word(name).test(src)) continue;
  // Built from a prefix: `lvl-${id}`, 'pace-' + color.
  const parts = name.split('-');
  let built = false;
  for (let i = parts.length - 1; i > 0 && !built; i--) {
    const pre = parts.slice(0, i).join('-') + '-';
    built = src.includes(pre + '${') || src.includes(`'${pre}' +`) || src.includes(`"${pre}" +`);
  }
  if (!built) errors.push(`style.css:${line}: ${key} is used nowhere (a dead rule?)`);
}

// ── 2. Shared sizes in px ─────────────────────────────────────────────────────
const SPACE = { 8: '--sp-group', 16: '--sp-block', 32: '--sp-section' };
const HEIGHT = { 36: '--h-ctl', 46: '--h-row' };
const varsEnd = css.indexOf('--pad-card');   // the variables' own definitions
for (const m of css.matchAll(/(?<![\w-])(margin(?:-top|-bottom)?|gap|row-gap|column-gap)\s*:\s*(\d+)px\s*[;}]/g)) {
  if (m.index > varsEnd && SPACE[m[2]]) errors.push(`style.css:${lineOf(m.index)}: ${m[1]}: ${m[2]}px, use var(${SPACE[m[2]]})`);
}
for (const m of css.matchAll(/(?<![\w-])((?:min-)?height)\s*:\s*(\d+)px\s*[;}]/g)) {
  // A portrait or avatar's size is not a control's height: only the rule's
  // own selector tells, so a picture (img, -portrait, avatar) is left alone.
  const sel = css.slice(css.lastIndexOf('}', m.index) + 1, css.lastIndexOf('{', m.index));
  if (m.index > varsEnd && HEIGHT[m[2]] && !/portrait|avatar|img|icon/.test(sel)) {
    errors.push(`style.css:${lineOf(m.index)}: ${m[1]}: ${m[2]}px, use var(${HEIGHT[m[2]]})`);
  }
}

for (const e of errors) console.log(e);
console.log(`${seen.size} classes and ids checked, ${errors.length} error${errors.length === 1 ? '' : 's'}.`);
process.exit(errors.length ? 1 : 0);
