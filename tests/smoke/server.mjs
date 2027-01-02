// A static server for the smoke tests: the repo as GitHub Pages serves it,
// at / (the release) and again at /beta/ (the same files, so IS_BETA is on).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

// `version`: stamped as the deploy does (.github/stamp.py), changed as it runs
// for a new release; `broken`: addresses that fail (a RegExp); `changed`: { file:
// text added to it }; `copied`: what the offline copy asked for;
// `gone`: addresses that aren't there; `root`: another version's files; `delay`: ms before each answer.
export function serve() {
  const it = { version: null, root: ROOT, broken: null, gone: null, changed: {}, copied: [], delay: 0 };
  const body = file => Buffer.concat([fs.readFileSync(file), Buffer.from(it.changed[path.relative(it.root, file)] || '')]);
  const stamped = file => body(file).toString()
    .replace(/((?:src|href)="(?!https?:|\/)[^"?#]+\.(?:js|css))"/g, `$1?v=${it.version}"`)
    .replace("const ASSET_VERSION = 'dev'", `const ASSET_VERSION = '${it.version}'`);
  const sum = f => crypto.createHash('sha256').update(f === 'config.js' ? stamped(path.join(it.root, f)) : body(path.join(it.root, f))).digest('hex').slice(0, 16);
  const server = http.createServer(async (req, res) => {
    if (it.delay) await new Promise(ok => setTimeout(ok, it.delay));
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/beta(?=\/|$)/, '');
    if (req.headers['x-offline-copy']) it.copied.push(p.slice(1));
    if (it.version && p === '/offline-files.json') {
      const files = fs.readdirSync(it.root, { recursive: true }).filter(f => /^(asset\/(?!cards\/).+|(i18n\/|vendor\/)?[^/]+)\.\w+$/.test(f) && !f.endsWith('.html') && fs.statSync(path.join(it.root, f)).isFile());
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ version: it.version, files: Object.fromEntries(files.map(f => [f, sum(f)])) }));
    }
    if (p === '' || p.endsWith('/')) p += 'index.html';
    const file = path.join(it.root, path.normalize(p));
    if (!file.startsWith(it.root) || !fs.existsSync(file) || fs.statSync(file).isDirectory() || it.gone?.test(p)) {
      res.writeHead(404, { 'content-type': 'text/html' });
      return res.end(fs.readFileSync(path.join(it.root, '404.html')));
    }
    if (it.broken?.test(req.url)) { res.writeHead(503); return res.end(); }
    const type = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
    if (it.version && /\.html$|\/config\.js$/.test(file)) {
      res.writeHead(200, type);
      return res.end(stamped(file));
    }
    res.writeHead(200, type);
    if (it.changed[path.relative(it.root, file)]) return res.end(body(file));
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(Object.assign(it, { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } }))));
}
