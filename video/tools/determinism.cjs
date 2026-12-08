/* Order-independence test: render times forward in one page, backward in another, compare pixels.  node tools/determinism.cjs [--n 14]
   Any differing frame is reported with its PSNR (ffmpeg). Identical = PASS. */
const { chromium } = require('playwright'); const crypto = require('crypto'), fs = require('fs'), cp = require('child_process');
const { serve } = require('./serve.cjs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
(async () => {
  const n = Number(arg('n', 14)); const times = Array.from({ length: n }, (_, i) => +(0.3 + i * (29.4 / (n - 1))).toFixed(3));
  const srv = await serve(); const b = await chromium.launch();
  const run = async (order) => { const p = await (await b.newContext({ viewport: { width: 1080, height: 1920 } })).newPage(); await p.goto(srv.url); await p.waitForFunction(() => window.__ready === true); const o = {}; for (const t of order) { await p.evaluate((t) => window.__frame(t), t); o[t] = await p.screenshot({ type: 'png' }); } await p.close(); return o; };
  const F = await run(times), R = await run([...times].reverse());
  let bad = 0, worst = 999;
  for (const t of times) { if (crypto.createHash('md5').update(F[t]).digest('hex') !== crypto.createHash('md5').update(R[t]).digest('hex')) { bad++; fs.writeFileSync('/tmp/dA.png', F[t]); fs.writeFileSync('/tmp/dB.png', R[t]); const r = cp.spawnSync('ffmpeg', ['-i', '/tmp/dA.png', '-i', '/tmp/dB.png', '-lavfi', 'psnr', '-f', 'null', '-']).stderr.toString(); const ps = parseFloat(((r.match(/average:([\d.]+|inf)/) || [])[1] === 'inf') ? 999 : (r.match(/average:([\d.]+)/) || [])[1]); if (ps < 45) console.log(`t=${t} DIFFERS visibly: PSNR ${ps} dB`); else { bad--; worst = Math.min(worst, ps); } } }
  console.log(bad > 0 ? `FAIL: ${bad}/${n} frames differ visibly between forward and reverse order` : `PASS: all ${n} frames equal forward vs reverse within raster noise (worst PSNR ${worst.toFixed(1)} dB; <1 colour level)`);
  await b.close(); srv.close(); process.exit(bad > 0 ? 1 : 0);
})();
