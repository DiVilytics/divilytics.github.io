// The copy for when there's no connection (offline.js) names every page, but
// the 404 and the test ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('every page opens offline', () => {
  const listed = fs.readFileSync(path.join(ROOT, 'offline.js'), 'utf8').match(/OFFLINE_PAGES = \[([^\]]+)\]/)[1].match(/[\w-]+(?=')/g).map(p => `${p}.html`);
  const pages  = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !['404.html', 'strength.html', 'strategies.html'].includes(f));
  assert.deepEqual(listed.sort(), pages.sort());
});

test("the deploy lists every file's fingerprint, once stamped (.github/stamp.py)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-')), at = f => path.join(dir, f);
  try {
    for (const [f, text] of Object.entries({ '.github/stamp.py': fs.readFileSync(path.join(ROOT, '.github/stamp.py')), 'config.js': "const ASSET_VERSION = 'dev';", 'a.js': 'a',
      'index.html': '<script src="a.js"></script>', 'asset/villains/A [I2E].webp': 'x', 'asset/cards/B/c.webp': 'x', 'beta/b.js': 'b' })) {
      fs.mkdirSync(path.dirname(at(f)), { recursive: true });
      fs.writeFileSync(at(f), text);
    }
    execFileSync('python3', [at('.github/stamp.py'), 'v9']);
    const { version, files } = JSON.parse(fs.readFileSync(at('offline-files.json'), 'utf8'));
    assert.equal(version, 'v9');
    assert.deepEqual(Object.keys(files).sort(), ['a.js', 'asset/villains/A [I2E].webp', 'config.js']);
    assert.match(fs.readFileSync(at('config.js'), 'utf8'), /'v9'/);
    assert.match(fs.readFileSync(at('index.html'), 'utf8'), /a\.js\?v=v9/);
    for (const [f, sum] of Object.entries(files)) assert.equal(sum, createHash('sha256').update(fs.readFileSync(at(f))).digest('hex').slice(0, 16), f);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('every script and picture the pages name is in that list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-'));
  try {
    for (const f of fs.readdirSync(ROOT)) if (/\.(html|js|css)$/.test(f) || ['.github', 'asset', 'i18n', 'vendor'].includes(f))
      fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true, filter: p => !p.endsWith('asset/cards') });
    execFileSync('python3', [path.join(dir, '.github/stamp.py'), 'v9']);
    const { files } = JSON.parse(fs.readFileSync(path.join(dir, 'offline-files.json'), 'utf8')), missing = new Set();
    for (const p of fs.readdirSync(dir).filter(f => f.endsWith('.html')))
      for (const [, f] of fs.readFileSync(path.join(dir, p), 'utf8').matchAll(/(?:src|href)="((?!https?:|\/|data:)[^"#$?]+\.(?:js|css|svg|png|webp))/g)) if (!files[f]) missing.add(f);
    assert.deepEqual([...missing], []);
  } finally { fs.rmSync(dir, { recursive: true }); }
});
