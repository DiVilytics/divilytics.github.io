#!/usr/bin/env node
// ── ITALIAN TRANSLATION CHECK ─────────────────────────────────────────────────
// Finds interface text with no Italian translation, and translations no longer
// used. Run from the repo's root, nothing to install:
//
//   node tools/check-i18n.mjs
//
// It reads i18n/it.js (the ui dictionary) and every page and script:
//   - t('…') and tn(n, '…', '…') with written-out text, also in a ternary
//     (t(x ? 'A' : 'B') checks both);
//   - elements marked data-i18n in the .html pages (the key is their HTML,
//     spaces collapsed, as applyI18n reads it) and the attributes named in
//     data-i18n-attr.
// Then it lists:
//   1. MISSING: text shown in English to Italian readers.
//   2. PLACEHOLDERS: a translation whose {name} placeholders differ from its
//      key's, so a value would show as {name} or go missing.
//   3. UNUSED: translations whose English text is nowhere in the code any more
//      (usually the English was reworded and its translation left behind).
//      Text that the code builds (t(c.label), `${key} (short)`) is matched
//      wherever it's written, so a key is unused only if no file has it.
// t(variable) can't be checked here: its text is listed under MISSING only if
// it's written out somewhere as a property (label: '…', desc: '…', …).
//
// Exit code 1 when something is missing or a placeholder differs, so it can
// run before a commit.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
if (!fs.existsSync(path.join(ROOT, 'i18n/it.js'))) {
  console.error('Run it from the repo root (i18n/it.js not found).');
  process.exit(2);
}

// Names that read the same in both languages. Other text that does is written
// in it.js as itself ("Account": "Account"), so that it's known to be checked.
const SAME = new Set(['DiVilytics', 'F.A.Q.', 'OK', 'QR', 'CSV', 'ID', 'Digital Villainous']);

// Text only ever shown in English: MetaCross's errata, the F.A.Q. in English
// (db.js _errataFaq, faq.js and villains.js when faqData.errata is set).
const EN_ONLY = new Set([
  'Important', 'Note', 'Setup', 'Note: {note}', 'Updated card (later printing)',
  'Card wording, Strength, actions, game variants and notes ({n} entries)',
  'Errata and clarifications: {n} card of {villain}.', 'Errata and clarifications: all {n} cards of {villain}.',
]);

// ── The dictionary ────────────────────────────────────────────────────────────
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'i18n/it.js'), 'utf8'), ctx);
const UI = ctx.window.I18N.it.ui;

// ── The files ─────────────────────────────────────────────────────────────────
const list = dir => fs.readdirSync(path.join(ROOT, dir)).map(f => path.join(dir, f));
const JS   = list('.').filter(f => f.endsWith('.js'));
const HTML = list('.').filter(f => f.endsWith('.html'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── A small JS lexer: strings, templates (with ${…} inside), comments, regexes ─
// Enough to find calls and the text in them; it doesn't parse anything else.
function lex(src) {
  const toks = [];
  let i = 0;
  const stack = [];          // for each open ${: the brace depth it opened at
  let depth = 0;
  const lastSig = () => toks.length ? toks[toks.length - 1] : null;
  const regexOk = () => {
    const p = lastSig();
    if (!p) return true;
    if (p.type === 'punct') return !')]}'.includes(p.v);
    if (p.type === 'ident') return /^(return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)$/.test(p.v);
    return false;
  };
  const readTemplate = () => {      // at the char after ` or after a ${…}'s }
    let s = '';
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { s += src[i] + src[i + 1]; i += 2; continue; }
      if (c === '`') { i++; toks.push({ type: 'tpl', v: s, end: true }); return; }
      if (c === '$' && src[i + 1] === '{') {
        i += 2; toks.push({ type: 'tpl', v: s, end: false });
        stack.push(depth); depth++; return;
      }
      s += c; i++;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); i = i < 0 ? src.length : i + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') { s += unescape(src[j + 1]); j += 2; } else s += src[j++];
      }
      toks.push({ type: 'str', v: s }); i = j + 1; continue;
    }
    if (c === '`') { i++; toks.push({ type: 'tplstart' }); readTemplate(); continue; }
    if (c === '/' && regexOk()) {
      let j = i + 1, cls = false;
      while (j < src.length && (cls || src[j] !== '/') && src[j] !== '\n') {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') cls = true;
        else if (src[j] === ']') cls = false;
        j++;
      }
      j++; while (/[a-z]/i.test(src[j] || '')) j++;
      toks.push({ type: 'regex' }); i = j; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i; while (/[\w$]/.test(src[j] || '')) j++;
      toks.push({ type: 'ident', v: src.slice(i, j) }); i = j; continue;
    }
    if (/[0-9]/.test(c)) { let j = i; while (/[\w.]/.test(src[j] || '')) j++; toks.push({ type: 'num' }); i = j; continue; }
    if (c === '{') { depth++; toks.push({ type: 'punct', v: c }); i++; continue; }
    if (c === '}') {
      depth--;
      if (stack.length && stack[stack.length - 1] === depth) { stack.pop(); i++; readTemplate(); continue; }
      toks.push({ type: 'punct', v: c }); i++; continue;
    }
    toks.push({ type: 'punct', v: c }); i++;
  }
  return toks;
}
function unescape(ch) { return { n: '\n', t: '\t', '\\': '\\', "'": "'", '"': '"', '`': '`' }[ch] ?? ch; }

// The arguments of the call whose ( is at toks[k]: arrays of tokens, top level.
function args(toks, k) {
  const out = [[]];
  let d = 0;
  for (let j = k + 1; j < toks.length; j++) {
    const tk = toks[j];
    if (tk.type === 'punct' && '([{'.includes(tk.v)) d++;
    if (tk.type === 'tplstart') d++;
    if (tk.type === 'tpl' && tk.end) d--;
    if (tk.type === 'punct' && ')]}'.includes(tk.v)) {
      if (d === 0) return out;
      d--;
    }
    if (d === 0 && tk.type === 'punct' && tk.v === ',') { out.push([]); continue; }
    out[out.length - 1].push(tk);
  }
  return out;
}

// The text keys an argument can be: its plain strings, and a template only if
// it has no ${…}. Strings inside a nested call or object are left out.
function keysOf(arg) {
  const keys = [];
  let d = 0;
  for (let j = 0; j < arg.length; j++) {
    const tk = arg[j];
    if (tk.type === 'punct' && '([{'.includes(tk.v)) d++;
    if (tk.type === 'punct' && ')]}'.includes(tk.v)) d--;
    if (d) continue;
    if (tk.type === 'str') {
      const next = arg[j + 1];   // 'a' + x: built, not a key (x + ':short' etc. likewise)
      const prev = arg[j - 1];
      if (next?.v === '+' || prev?.v === '+') continue;
      if (next?.v === '[' || next?.v === '.') continue;   // 'abc'[i], 'a'.repeat()
      keys.push(tk.v);
    }
    if (tk.type === 'tplstart' && arg[j + 1]?.type === 'tpl' && arg[j + 1].end) keys.push(arg[j + 1].v);
    else if (tk.type === 'tplstart') {   // `${ord[i]} seat`: any key it can build
      const parts = [];
      let td = 0;
      for (let q = j + 1; q < arg.length; q++) {
        const x = arg[q];
        if (x.type === 'tplstart') td++;
        if (x.type === 'tpl' && td === 0) { parts.push(x.v); if (x.end) break; }
        if (x.type === 'tpl' && x.end && td) td--;
      }
      const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (parts.join('').trim()) built.push(new RegExp('^' + parts.map(esc).join('.+?') + '$'));
    }
  }
  return keys;
}
const built = [];   // keys a t(`…${x}…`) can build, as patterns

// ── Collect ───────────────────────────────────────────────────────────────────
const used = new Map();           // key → first place it's used
const allText = [];               // every string in the code, for UNUSED
const props = new Map();          // label: '…' and co., for t(variable)
const use = (key, where) => { if (key && !used.has(key)) used.set(key, where); };
const PROP = /^(label|desc|description|hint|title|name|short|text|tip|help|placeholder|empty|msg|message|body|caption)$/;

function scanJS(src, file, lineOffset = 0) {
  const toks = lex(src);
  for (const tk of toks) if (tk.type === 'str' || tk.type === 'tpl') allText.push(tk.v);
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k];
    if (tk.type === 'str' && toks[k - 1]?.v === ':' && toks[k - 2]?.type === 'ident' && PROP.test(toks[k - 2].v)
        && !(toks[k + 1]?.v === '+')) {
      if (!props.has(tk.v)) props.set(tk.v, file);
    }
    if (tk.type !== 'ident' || (tk.v !== 't' && tk.v !== 'tn')) continue;
    if (toks[k + 1]?.v !== '(') continue;
    const prev = toks[k - 1];
    if (prev && (prev.v === '.' || prev.v === 'function' || (prev.type === 'ident' && /^(const|let|var)$/.test(prev.v)))) continue;
    const a = args(toks, k + 1);
    const texts = tk.v === 't' ? keysOf(a[0] || []) : [...keysOf(a[1] || []), ...keysOf(a[2] || [])];
    for (const s of texts) use(s, file);
  }
}

// The HTML an element holds, from its opening tag's end to its matching close.
function innerOf(html, from, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let d = 1, m;
  while ((m = re.exec(html))) {
    if (m[1]) { if (--d === 0) return html.slice(from, m.index); }
    else if (!m[0].endsWith('/>')) d++;
  }
  return null;
}

for (const f of JS) scanJS(read(f), f);
for (const f of HTML) {
  const html = read(f);
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) scanJS(m[1], f);
  allText.push(html);
  for (const m of html.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
    const [whole, tag, attrs] = m;
    if (/\sdata-i18n(\s|=|$)/.test(attrs) || /\sdata-i18n$/.test(attrs)) {
      const inner = innerOf(html, m.index + whole.length, tag);
      const key = inner?.replace(/\s+/g, ' ').trim();
      if (key && !/^<[^>]+>$/.test(key)) use(key, f);
    }
    const ia = /data-i18n-attr="([^"]*)"/.exec(attrs);
    if (ia) for (const name of ia[1].split(/\s+/)) {
      const v = new RegExp(`\\s${name}="([^"]*)"`).exec(attrs);
      if (v) use(v[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"'), f);
    }
  }
}
// The English data (card types, deck names, F.A.Q. terms) can reach t() too.
for (const f of list('asset/data')) if (f.endsWith('.json') && !f.endsWith('.it.json')) allText.push(read(f));

// ── Report ────────────────────────────────────────────────────────────────────
const holders = s => (s.match(/\{\w+\}/g) || []).sort().join(' ');
const base = k => k.replace(/(.)#[a-z]+$/, '$1');
const skip = s => SAME.has(base(s)) || EN_ONLY.has(s) || /^General and villains: from \{title\}/.test(s) || !/[A-Za-z]{2}/.test(s) || /^[\w.-]+@/.test(s);

const missing = [...used].filter(([k]) => !(k in UI) && !skip(k));
// Property text that is only ever passed through t(variable): reported apart,
// because some of it is never shown (an id, a CSS class).
const propMissing = [...props].filter(([s]) => !used.has(s) && !(s in UI) && !skip(s)
  && /\s/.test(s) && /^[A-Z]/.test(s) && !/[<>{}=;]/.test(s) && !/^https?:/.test(s));

// A placeholder the key doesn't fill shows as {name}; one the translation
// leaves out is lost, except {n} where the number is in the words ("la sua partita").
const badHolders = Object.entries(UI).filter(([k, v]) => {
  const kh = holders(base(k)).split(' ').filter(Boolean), vh = holders(v).split(' ').filter(Boolean);
  return vh.some(h => !kh.includes(h)) || kh.some(h => h !== '{n}' && !vh.includes(h));
});

const corpus = allText.join('\n');
const unused = Object.keys(UI).filter(k => {
  const b = base(k).replace(/(:short| \(short\))$/, '');
  return !used.has(k) && !corpus.includes(b) && !built.some(re => re.test(b));
});

const show = (title, rows) => {
  console.log(`\n${title}: ${rows.length}`);
  for (const r of rows) console.log('  ' + r);
};
show('MISSING (t() and data-i18n text with no Italian)', missing.map(([k, f]) => `${f}: ${JSON.stringify(k)}`));
show('MAYBE MISSING (written as a property, shown through t(variable))', propMissing.map(([k, f]) => `${f}: ${JSON.stringify(k)}`));
show('PLACEHOLDERS that differ', badHolders.map(([k, v]) => `${JSON.stringify(k)} → ${JSON.stringify(v)}`));
show('UNUSED (in it.js, nowhere in the code)', unused.map(k => JSON.stringify(k)));
console.log(`\n${used.size} texts checked, ${Object.keys(UI).length} translations.`);

process.exit(missing.length || badHolders.length ? 1 : 0);
