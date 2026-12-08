/* Render the video:  node tools/render.cjs [--workers 4] [--from 0] [--to 900] [--frames DIR] [--out FILE] [--audio WAV] [--crf 17] [--encode-only] [--format png|jpeg]
   Frames are PNG (lossless) -> libx264 yuv420p (bt709). */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { serve } = require('./serve.cjs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const ROOT = path.join(__dirname, '..');
(async () => {
  const T = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/timing.json'), 'utf8'));
  const framesDir = path.resolve(arg('frames', process.env.FRAMES_DIR || path.join(ROOT, 'out/frames'))); fs.mkdirSync(framesDir, { recursive: true });
  const out = path.resolve(arg('out', path.join(ROOT, 'out/showcase.mp4')));
  const from = Number(arg('from', 0)), to = Number(arg('to', T.frames)), workers = Number(arg('workers', 4));
  const fmt = arg('format', 'png');
  if (!arg('encode-only', false)) {
    const srv = await serve(); const browser = await chromium.launch();
    let done = 0; const t0 = Date.now(); const errs = new Set();
    const chunk = Math.ceil((to - from) / workers);
    const worker = async (w) => {   // each worker renders a CONTIGUOUS range in order → consistent raster state frame to frame
      const a = from + w * chunk, b = Math.min(to, a + chunk);
      const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errs.add(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.add(m.text()); });
      await page.goto(srv.url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
      // warm-up: Chromium can raster huge page images lazily, so the FIRST screenshot of a fresh page may be incomplete.
      for (let k = 0; k < 2; k++) { await page.evaluate((t) => window.__frame(t), a / T.fps); await page.screenshot({ type: 'jpeg', quality: 40 }); }
      for (let i = a; i < b; i++) {
        await page.evaluate((t) => window.__frame(t), i / T.fps);
        const buf = await page.screenshot(fmt === 'jpeg' ? { type: 'jpeg', quality: 97 } : { type: 'png' });
        fs.writeFileSync(path.join(framesDir, `${String(i).padStart(5, '0')}.${fmt === 'jpeg' ? 'jpg' : 'png'}`), buf);
        if (++done % 30 === 0) { const el = (Date.now() - t0) / 1000; process.stdout.write(`\r${done}/${to - from} frames  ${(done / el).toFixed(2)} fps  eta ${(((to - from) - done) / (done / el)).toFixed(0)}s   `); }
      }
      await ctx.close();
    };
    await Promise.all(Array.from({ length: workers }, (_, w) => worker(w)));
    await browser.close(); srv.close(); console.log('\nframes done'); if (errs.size) console.log('PAGE ERRORS:', [...errs].join(' | '));
  }
  if (to - from === T.frames || arg('encode-only', false)) {
    const audio = arg('audio', null);
    const ext = fmt === 'jpeg' ? 'jpg' : 'png';
    const args = ['-y', '-loglevel', 'error', '-framerate', String(T.fps), '-i', path.join(framesDir, `%05d.${ext}`)];
    if (audio && audio !== true) args.push('-i', path.resolve(audio));
    args.push('-c:v', 'libx264', '-preset', 'slow', '-crf', String(arg('crf', 17)), '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-r', String(T.fps), '-movflags', '+faststart');
    if (audio && audio !== true) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', String(T.duration));
    args.push(out); cp.execFileSync('ffmpeg', args, { stdio: 'inherit' }); console.log('wrote', out);
  }
})().catch((e) => { console.error(e); process.exit(1); });
