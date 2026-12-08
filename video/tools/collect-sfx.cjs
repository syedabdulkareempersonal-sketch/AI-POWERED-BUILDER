/* Collect every scene's sfx cues → out/sfx.json (consumed by tools/mix_sfx.py).  node tools/collect-sfx.cjs */
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const { serve } = require('./serve.cjs');
const OK = new Set(['pop', 'tick', 'click', 'whoosh', 'swell', 'count', 'slide', 'tap', 'settle']);
(async () => {
  const srv = await serve(); const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto(srv.url); await page.waitForFunction(() => window.__ready === true);
  const cues = await page.evaluate(() => window.__sfx()); await b.close(); srv.close();
  const out = cues.map(({ t, type, gain, note, dur, dir, size }) => { if (!OK.has(type)) { console.warn('unknown sfx type, mapped to pop:', type, t); type = 'pop'; } return Object.assign({ t: +(+t).toFixed(4), type }, gain != null ? { gain } : {}, note != null ? { note } : {}, dur != null ? { dur } : {}, dir != null ? { dir } : {}, size != null ? { size } : {}); });
  const f = path.join(__dirname, '..', 'out', 'sfx.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(out, null, 1));
  const by = {}; out.forEach((c) => (by[c.type] = (by[c.type] || 0) + 1)); console.log(`wrote ${f}: ${out.length} cues`, by);
})().catch((e) => { console.error(e); process.exit(1); });
