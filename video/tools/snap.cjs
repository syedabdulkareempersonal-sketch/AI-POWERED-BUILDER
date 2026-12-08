/* Snapshot frames:  node tools/snap.cjs --t 0.5,1.2,3  |  --range 0,4,0.5   [--out DIR] [--scale 0.5] [--sheet COLS] [--label]
   Writes DIR/f_<ms>.png and (with --sheet) DIR/sheet.png (labelled contact sheet). Default out: $SNAP_OUT or ./_snap */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { serve } = require('./serve.cjs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
(async () => {
  let times = [];
  if (arg('t')) times = String(arg('t')).split(',').map(Number);
  if (arg('range')) { const [a, b, s] = String(arg('range')).split(',').map(Number); for (let t = a; t <= b + 1e-9; t += s) times.push(+t.toFixed(4)); }
  if (!times.length) { console.error('give --t or --range'); process.exit(1); }
  const out = path.resolve(arg('out', process.env.SNAP_OUT || path.join(process.cwd(), '_snap'))); fs.mkdirSync(out, { recursive: true });
  const scale = Number(arg('scale', 1)), sheet = arg('sheet', 0), label = !!arg('label', sheet ? true : false);
  const srv = await serve();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: Math.max(1, scale) });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push('pageerror: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(srv.url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const files = [];
  for (let k = 0; k < 2; k++) { await page.evaluate((t) => window.__frame(t), times[0]); await page.screenshot({ type: 'jpeg', quality: 40 }); } // warm-up (first shot of a fresh page can be partially unrastered)
  for (const t of times) {
    await page.evaluate(([t, label]) => {
      window.__frame(t);
      let d = document.getElementById('dbg');
      if (label) { if (!d) { d = document.createElement('div'); d.id = 'dbg'; d.style.cssText = 'position:fixed;left:8px;top:6px;width:auto;height:auto;z-index:99999;font:700 34px/1 monospace;color:#0f0;background:rgba(0,0,0,.7);padding:4px 8px'; document.body.appendChild(d); } d.textContent = t.toFixed(3) + 's f' + Math.round(t * 30); }
      else if (d) d.remove();
    }, [t, label]);
    const f = path.join(out, `f_${String(Math.round(t * 1000)).padStart(6, '0')}.png`);
    await page.screenshot({ path: f, type: 'png' });
    if (scale < 1) { // shoot at DPR 1 and downscale (Chromium's fractional DPR renders darker/thinner)
      const tmp = f + '.tmp.png'; fs.renameSync(f, tmp);
      cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-vf', `scale=${Math.round(1080 * scale)}:-2:flags=lanczos`, '-pix_fmt', 'rgb24', f]); fs.unlinkSync(tmp);
    }
    files.push(f);
  }
  await browser.close(); srv.close();
  if (errs.length) console.log('PAGE ERRORS:\n' + [...new Set(errs)].join('\n'));
  if (sheet) {
    const cols = Number(sheet), rows = Math.ceil(files.length / cols), w = Math.round(1080 * scale);
    const list = path.join(out, '_list.txt'); fs.writeFileSync(list, files.map((f) => `file '${f}'\nduration 1`).join('\n'));
    cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `format=rgb24,tile=${cols}x${rows}:padding=6:color=0x222222,format=rgb24`, '-frames:v', '1', '-pix_fmt', 'rgb24', path.join(out, 'sheet.png')]);
    console.log('sheet:', path.join(out, 'sheet.png'), `(${cols}x${rows}, tile ${w}px)`);
  }
  console.log(files.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
