#!/usr/bin/env node
/*
 * KAREEM reveal: tiny static file server (no build step, no dependencies).
 *
 *   node tools/serve.cjs [port] [--host 127.0.0.1] [--root <dir>] [--quiet]
 *       port 0 picks a random free port. Default port 8123, default root = kareem-reveal/.
 *
 *   const { start } = require('./serve.cjs');
 *   const srv = await start(8123, { mounts: { '/__page/': '/some/dir' }, quiet: true });
 *   // srv.url === 'http://127.0.0.1:8123', srv.port === 8123
 *   await srv.close();
 *
 * Every response is sent with no-cache headers, so a reload always picks up
 * freshly rebuilt assets and edited modules. `mounts` maps extra URL prefixes to
 * other directories (the QA tools use it to serve throwaway test pages next to
 * the real project files).
 */
'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_PORT = 8123;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ktx2': 'image/ktx2',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
};

function mimeFor(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/** resolve a URL path against the root + mounts; null when it escapes its directory */
function resolvePath(urlPath, root, mounts) {
  let base = root;
  let rel = urlPath;
  // longest matching mount prefix wins
  const prefixes = Object.keys(mounts).sort((a, b) => b.length - a.length);
  for (const prefix of prefixes) {
    const p = prefix.endsWith('/') ? prefix : prefix + '/';
    if (urlPath === p.slice(0, -1) || urlPath.startsWith(p)) {
      base = mounts[prefix];
      rel = urlPath.slice(p.length - 1);
      break;
    }
  }
  const full = path.resolve(base, '.' + path.posix.normalize('/' + rel));
  const inside = path.relative(base, full);
  if (inside.startsWith('..') || path.isAbsolute(inside)) return null;
  return full;
}

function send(res, status, body, headers = {}) {
  const buf = Buffer.from(body);
  res.writeHead(status, { ...NO_CACHE, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': buf.length, ...headers });
  res.end(res.req.method === 'HEAD' ? undefined : buf);
}

function createHandler({ root, mounts, log }) {
  return function handle(req, res) {
    const t0 = Date.now();
    res.on('finish', () => log && log(`${req.method} ${req.url} ${res.statusCode} ${Date.now() - t0}ms`));
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'method not allowed\n', { Allow: 'GET, HEAD' });
      return;
    }
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch (e) {
      send(res, 400, 'bad request\n');
      return;
    }
    if (urlPath.includes('\0')) {
      send(res, 400, 'bad request\n');
      return;
    }
    const file = resolvePath(urlPath, root, mounts);
    if (!file) {
      send(res, 403, 'forbidden\n');
      return;
    }
    fs.stat(file, (err, st) => {
      if (!err && st.isDirectory()) {
        if (!urlPath.endsWith('/')) {
          // keep relative URLs inside index.html working
          const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
          res.writeHead(301, { ...NO_CACHE, Location: urlPath + '/' + q, 'Content-Length': 0 });
          res.end();
          return;
        }
        serveFile(req, res, path.join(file, 'index.html'));
        return;
      }
      if (err) {
        // browsers ask for a favicon on their own; do not turn that into a 404 console error
        if (urlPath === '/favicon.ico') {
          res.writeHead(204, { ...NO_CACHE });
          res.end();
          return;
        }
        send(res, 404, `not found: ${urlPath}\n`);
        return;
      }
      serveFile(req, res, file, st);
    });
  };
}

function serveFile(req, res, file, st) {
  if (!st) {
    try {
      st = fs.statSync(file);
    } catch (e) {
      send(res, 404, 'not found\n');
      return;
    }
  }
  if (!st.isFile()) {
    send(res, 404, 'not found\n');
    return;
  }
  const headers = {
    ...NO_CACHE,
    'Content-Type': mimeFor(file),
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'Last-Modified': st.mtime.toUTCString(),
  };
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range) && st.size > 0) {
    const [a, b] = range.slice(6).split('-');
    if (a === '') {
      start = Math.max(0, st.size - Number(b));
    } else {
      start = Number(a);
      if (b !== '') end = Math.min(end, Number(b));
    }
    if (start > end || start >= st.size) {
      res.writeHead(416, { ...NO_CACHE, 'Content-Range': `bytes */${st.size}` });
      res.end();
      return;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = st.size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || st.size === 0) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/**
 * Start the server.
 * @param {number} [port=8123]  0 = random free port
 * @param {{root?:string, host?:string, mounts?:Object<string,string>, quiet?:boolean, log?:Function}} [opts]
 * @returns {Promise<{server:http.Server, port:number, host:string, url:string, root:string, close:()=>Promise<void>}>}
 */
function start(port = DEFAULT_PORT, opts = {}) {
  const root = path.resolve(opts.root || ROOT);
  const host = opts.host || '127.0.0.1';
  const mounts = {};
  for (const [prefix, dir] of Object.entries(opts.mounts || {})) {
    const p = '/' + prefix.replace(/^\/+/, '').replace(/\/*$/, '/');
    mounts[p] = path.resolve(dir);
  }
  const log = opts.quiet ? null : opts.log || ((m) => console.log(`[serve] ${m}`));
  const server = http.createServer(createHandler({ root, mounts, log }));
  server.keepAliveTimeout = 2000;
  const sockets = new Set();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const actual = server.address().port;
      const urlHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
      resolve({
        server,
        port: actual,
        host,
        root,
        mounts,
        url: `http://${urlHost}:${actual}`,
        close: () =>
          new Promise((res) => {
            for (const s of sockets) s.destroy();
            server.close(() => res());
          }),
      });
    });
  });
}

module.exports = { start, MIME, ROOT, DEFAULT_PORT };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = { quiet: false };
  let port = DEFAULT_PORT;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--host') opts.host = args[++i];
    else if (a === '--root') opts.root = args[++i];
    else if (a === '--quiet' || a === '-q') opts.quiet = true;
    else if (a === '--help' || a === '-h') {
      console.log('usage: node tools/serve.cjs [port=8123] [--host 127.0.0.1] [--root <dir>] [--quiet]');
      process.exit(0);
    } else if (/^\d+$/.test(a)) port = Number(a);
    else {
      console.error(`serve: unknown argument ${a}`);
      process.exit(2);
    }
  }
  start(port, opts)
    .then((srv) => {
      console.log(`[serve] ${srv.root}`);
      console.log(`[serve] listening on ${srv.url}/  (Ctrl+C to stop)`);
      const stop = () => srv.close().then(() => process.exit(0));
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    })
    .catch((e) => {
      console.error(`[serve] cannot listen on port ${port}: ${e.message}`);
      process.exit(1);
    });
}
