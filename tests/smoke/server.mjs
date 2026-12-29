// A static server for the smoke tests: the repo as GitHub Pages serves it,
// at / (the release) and again at /beta/ (the same files, so IS_BETA is on).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

// `version`: stamped as the deploy does (.github/stamp.py), changed as it runs
// for a new release; `broken`: addresses that fail (a RegExp).
export function serve() {
  const it = { version: null, broken: null };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/beta(?=\/|$)/, '');
    if (p === '' || p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, path.normalize(p));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/html' });
      return res.end(fs.readFileSync(path.join(ROOT, '404.html')));
    }
    if (it.broken?.test(req.url)) { res.writeHead(503); return res.end(); }
    const type = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
    if (it.version && /\.html$|\/config\.js$/.test(file)) {
      res.writeHead(200, type);
      return res.end(fs.readFileSync(file, 'utf8')
        .replace(/((?:src|href)="(?!https?:|\/)[^"?#]+\.(?:js|css))"/g, `$1?v=${it.version}"`)
        .replace("const ASSET_VERSION = 'dev'", `const ASSET_VERSION = '${it.version}'`));
    }
    res.writeHead(200, type);
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(Object.assign(it, { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } }))));
}
