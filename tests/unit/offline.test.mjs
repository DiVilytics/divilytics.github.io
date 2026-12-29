// The copy for when there's no connection (offline.js) names every page, but
// the 404 and the test ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('every page opens offline', () => {
  const listed = fs.readFileSync(path.join(ROOT, 'offline.js'), 'utf8').match(/OFFLINE_PAGES = \[([^\]]+)\]/)[1].match(/[\w-]+(?=')/g).map(p => `${p}.html`);
  const pages  = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !['404.html', 'strength.html'].includes(f));
  assert.deepEqual(listed.sort(), pages.sort());
});
