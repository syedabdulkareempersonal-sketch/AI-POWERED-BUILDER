/* Render the video:  node tools/render.cjs [--workers 4] [--from 0] [--to 900] [--frames DIR] [--out FILE] [--audio WAV] [--crf 17] [--encode-only] [--format png|jpeg] [--no-blur] [--blur-min 28] [--shutter 0.4] [--blur-step 3.5]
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
  const BLUR = !arg('no-blur', false), BLUR_MIN = Number(arg('blur-min', 28));   // motion blur: 180-degree shutter, temporal supersampling where the camera moves fast
  const os = require('os'); const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mblur-'));
  const SHUTTER = Number(arg('shutter', 0.4)), STEP = Number(arg('blur-step', 3.5));   // shutter = fraction of a frame interval; STEP = max px between samples
  let blurred = 0, maxSpeed = 0;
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
      // stage-px/frame the phone + page content moves at t (pure function of t, from the rig)
      await page.evaluate(() => {
        window.__speed = (t) => {
          const h = 1 / 60, a = V.rig(Math.max(0, t - h)), b = V.rig(t + h), P = V.PHONE, s = (a.pose.s + b.pose.s) / 2, z = (a.page.z + b.page.z) / 2;
          return Math.abs(b.page.y - a.page.y) * P.k * z * s + Math.abs(b.page.z - a.page.z) * 500 * s + Math.hypot(b.pose.x - a.pose.x, b.pose.y - a.pose.y) + Math.abs(b.pose.s - a.pose.s) * 600;
        };
      });
      // pre-roll: a worker that starts mid-video first plays the 30 frames before its range (discarded) so layer raster history matches a sequential render
      for (let i = Math.max(0, a - 30); w > 0 && i < a; i++) { await page.evaluate((t) => window.__frame(t), i / T.fps); await page.screenshot({ type: 'jpeg', quality: 30 }); }
      for (let i = a; i < b; i++) {
        const tc = i / T.fps;
        const sp = BLUR ? await page.evaluate((t) => window.__speed(t), tc) : 0;
        let buf;
        if (BLUR && sp > BLUR_MIN) {
          const N = Math.min(24, Math.ceil(sp * SHUTTER / STEP) + 1), dir = path.join(tmpRoot, `w${w}`); fs.mkdirSync(dir, { recursive: true });
          for (let k = 0; k < N; k++) {
            const tk = Math.min(T.duration - 1 / T.fps, Math.max(0, tc + (k / (N - 1) - 0.5) * SHUTTER / T.fps));
            await page.evaluate((t) => window.__frame(t), tk);
            fs.writeFileSync(path.join(dir, `${k}.png`), await page.screenshot({ type: 'png' }));
          }
          const o = path.join(dir, 'avg.png');
          cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-start_number', '0', '-i', path.join(dir, '%d.png'), '-vf', `tmix=frames=${N},select='eq(n,${N - 1})'`, '-frames:v', '1', o]);
          buf = fs.readFileSync(o); blurred++; maxSpeed = Math.max(maxSpeed, sp);
        } else {
          await page.evaluate((t) => window.__frame(t), tc);
          buf = await page.screenshot(fmt === 'jpeg' ? { type: 'jpeg', quality: 97 } : { type: 'png' });
        }
        fs.writeFileSync(path.join(framesDir, `${String(i).padStart(5, '0')}.${fmt === 'jpeg' ? 'jpg' : 'png'}`), buf);
        if (++done % 30 === 0) { const el = (Date.now() - t0) / 1000; process.stdout.write(`\r${done}/${to - from} frames  ${(done / el).toFixed(2)} fps  eta ${(((to - from) - done) / (done / el)).toFixed(0)}s   `); }
      }
      await ctx.close();
    };
    await Promise.all(Array.from({ length: workers }, (_, w) => worker(w)));
    await browser.close(); srv.close(); fs.rmSync(tmpRoot, { recursive: true, force: true }); console.log('\nframes done' + (BLUR ? ` (motion blur on ${blurred} frames, peak ${maxSpeed.toFixed(0)} px/frame)` : '')); if (errs.size) console.log('PAGE ERRORS:', [...errs].join(' | '));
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
