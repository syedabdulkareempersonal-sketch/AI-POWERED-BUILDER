// Deterministic frame renderer: headless Chromium (SwiftShader WebGL2) -> raw RGBA -> ffmpeg.
// Usage:
//   node render.js video --from 0 --to 300 --w 3840 --h 2160 --out seg.mp4 [--crf 16] [--preset medium]
//   node render.js stills --frames 10,200,450 --w 1920 --h 1080 --outdir stills/
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = __dirname;
const FONT_ROOT = path.join(ROOT, '..', 'fontpkgs', 'node_modules', '@fontsource');
const mode = process.argv[2];
const A = {};
for (let i = 3; i < process.argv.length; i += 2) A[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const W = +(A.w || 1920), H = +(A.h || 1080);
const FPS = 30;

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.glsl': 'text/plain', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.css': 'text/css', '.png': 'image/png' };

let onFrame = null; // async (buf) => void

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/frame') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const buf = Buffer.concat(chunks);
      try { await onFrame(buf, +url.searchParams.get('f')); res.end('ok'); }
      catch (e) { console.error(e); res.statusCode = 500; res.end(String(e)); }
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/log') {
    let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { console.log('[page]', s); res.end('ok'); });
    return;
  }
  let p = decodeURIComponent(url.pathname);
  let file = p.startsWith('/fonts/') ? path.join(FONT_ROOT, p.slice(7)) : path.join(ROOT, p === '/' ? 'index.html' : p);
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; res.end('nf'); return; }
    res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  });
});

function writeAsync(stream, buf) {
  return new Promise((resolve, reject) => {
    const onErr = (e) => reject(e);
    stream.once('error', onErr);
    const done = () => { stream.removeListener('error', onErr); resolve(); };
    if (!stream.write(buf)) stream.once('drain', done); else done();
  });
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch({
    args: A.gl === 'swiftshader'
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog', '--js-flags=--max-old-space-size=4096']
      : ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--disable-gpu-watchdog', '--js-flags=--max-old-space-size=4096'],
    env: { ...process.env, GALLIUM_DRIVER: 'llvmpipe', LP_NUM_THREADS: A.lpthreads || String(require('os').cpus().length) },
  });
  const page0 = await browser.newPage();
  const renderer = await page0.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const d = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(d.UNMASKED_RENDERER_WEBGL); });
  console.log('GL renderer:', renderer); await page0.close();
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.on('console', (m) => console.log('[console]', m.type(), m.text()));
  page.on('pageerror', (e) => { console.error('[pageerror]', e); process.exitCode = 2; });
  const q = new URLSearchParams({ w: W, h: H, rs: A.rs || '0', out: (mode === 'video' || mode === 'rawyuv' || mode === 'bench') ? 'yuv' : 'rgba', film: A.film || './film.js' });
  await page.goto(`http://127.0.0.1:${port}/index.html?${q}`);
  await page.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 120000 });
  const err = await page.evaluate(() => window.__error || null);
  if (err) { console.error('INIT ERROR', err); process.exit(3); }

  if (mode === 'video') {
    const from = +A.from, to = +A.to;
    const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', String(FPS),
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-i', '-',
      '-c:v', 'libx264', '-preset', A.preset || 'medium', '-crf', A.crf || '18', '-tune', 'film',
      '-profile:v', 'high', '-level:v', W > 2000 ? '5.1' : '4.2', '-pix_fmt', 'yuv420p',
      '-x264-params', 'keyint=60:min-keyint=30:aq-mode=3',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-threads', A.ffthreads || '2', '-movflags', '+faststart', A.out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const ffDone = new Promise((r) => ff.on('close', r));
    // frames may arrive out of order (two uploads in flight): reassemble in order
    const pending = new Map(); let expected = from; let chain = Promise.resolve();
    const expectBytes = W * H * 3 / 2;
    onFrame = (buf, f) => {
      if (buf.length !== expectBytes) throw new Error(`frame ${f}: got ${buf.length} bytes, want ${expectBytes}`);
      pending.set(f, buf);
      chain = chain.then(async () => { while (pending.has(expected)) { const b = pending.get(expected); pending.delete(expected); expected++; await writeAsync(ff.stdin, b); } });
      return chain;
    };
    const t0 = Date.now();
    for (let f = from; f < to; f++) {
      const r = await page.evaluate((f) => window.renderAndSend(f), f);
      if (r !== 'ok') throw new Error('frame ' + f + ' failed: ' + r);
      if ((f - from) % 30 === 29 || f === to - 1) {
        const el = (Date.now() - t0) / 1000, done = f - from + 1;
        console.log(`frame ${f + 1}/${to}  ${(el / done).toFixed(2)}s/f  eta ${((to - f - 1) * el / done / 60).toFixed(1)}min`);
      }
    }
    const fl = await page.evaluate(() => window.flushSends());
    if (fl !== 'ok') throw new Error('flush failed ' + fl);
    await chain;
    if (expected !== to) throw new Error(`only ${expected - from} of ${to - from} frames written`);
    ff.stdin.end();
    const code = await ffDone;
    console.log('ffmpeg exit', code);
  } else if (mode === 'bench') {
    const frames = A.frames.split(',').map(Number);
    await page.evaluate((f) => window.__benchFrame(f), frames[0]); // warm-up (shader JIT)
    for (const f of frames) {
      const ms = await page.evaluate((f) => window.__benchFrame(f), f);
      console.log(`bench frame ${f} (t=${(f / FPS).toFixed(2)}s): ${ms.toFixed(0)} ms @ ${W}x${H}`);
    }
  } else if (mode === 'rawyuv') {
    const f = +A.frame;
    onFrame = async (buf) => { fs.writeFileSync(A.outfile, buf); };
    console.log(await page.evaluate((f) => window.renderAndSend(f), f), await page.evaluate(() => window.flushSends()));
  } else if (mode === 'stills') {
    const frames = A.frames.split(',').map(Number);
    fs.mkdirSync(A.outdir, { recursive: true });
    onFrame = async (buf, f) => {
      const raw = path.join(A.outdir, `f${String(f).padStart(5, '0')}.raw`);
      fs.writeFileSync(raw, buf);
      await new Promise((r) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', raw,
        '-vf', 'vflip', path.join(A.outdir, `f${String(f).padStart(5, '0')}.png`)]).on('close', r));
      fs.unlinkSync(raw);
    };
    for (const f of frames) {
      const t0 = Date.now();
      const r = await page.evaluate((f) => window.renderAndSend(f), f);
      await page.evaluate(() => window.flushSends());
      console.log('still', f, r, ((Date.now() - t0) / 1000).toFixed(2) + 's');
      if (r !== 'ok') process.exitCode = 4;
    }
  }
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
