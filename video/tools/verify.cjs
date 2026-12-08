/* Per-frame layout verification.  node tools/verify.cjs [--step 0.1] [--from 0] [--to 30] [--json FILE]
   Checks (overlay layers only; anything inside [data-ui="phone"] or [data-exempt] is exempt from the font-size rule):
     SAFE-BOTTOM  visible text / painted element / phone bottom > 1688
     MIN-FONT     visible overlay text whose effective font size < 48px
     SIDE-MARGIN  visible text left < 60 or right > 1020 ; TOP-MARGIN text top < 96
     DIGITS       collects every visible text string containing digits (to compare to the allow-list in SPEC §0.1)
   Exit code 1 if any SAFE-BOTTOM / MIN-FONT / SIDE-MARGIN / TOP-MARGIN error. */
const { chromium } = require('playwright');
const fs = require('fs');
const { serve } = require('./serve.cjs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
(async () => {
  const step = Number(arg('step', 0.1)), from = Number(arg('from', 0)), to = Number(arg('to', 30));
  const srv = await serve(); const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1080, height: 1920 } })).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(srv.url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const issues = [], digits = new Map();
  const probe = () => {
    const out = [], dig = [];
    const SAFE = 1688.5;
    const roots = ['front', 'back', 'screen-front', 'caption'].map((id) => document.getElementById(id));
    const effOpacity = (e) => { let o = 1; for (let n = e; n && n !== document.body; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; o *= parseFloat(cs.opacity); } return o; };
    const exempt = (e) => !!e.closest('[data-ui="phone"], [data-exempt]');
    const inPhoneScreen = (e) => !!e.closest('#screen');
    const label = (e) => (e.id ? '#' + e.id : '') + '.' + String(e.className && e.className.baseVal != null ? e.className.baseVal : e.className).trim().split(/\s+/).join('.');
    for (const r of roots) {
      for (const e of r.querySelectorAll('*')) {
        const eo = effOpacity(e); if (eo < 0.05) continue;
        const rect = e.getBoundingClientRect(); if (rect.width < 1 || rect.height < 1) continue;
        const cs = getComputedStyle(e);
        const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
        if (own.length) {
          const rg = document.createRange(); rg.selectNodeContents(e); const tb = rg.getBoundingClientRect();
          const txt = own.map((n) => n.textContent.trim()).join(' ');
          const lh = e.offsetHeight || rect.height; const sc = e.offsetWidth ? rect.width / e.offsetWidth : 1;
          const eff = parseFloat(cs.fontSize) * (isFinite(sc) && sc > 0 ? sc : 1);
          if (/\d/.test(txt)) dig.push(txt);
          if (!exempt(e)) {
            if (eff < 47.5) out.push({ k: 'MIN-FONT', el: label(e), txt: txt.slice(0, 40), v: +eff.toFixed(1) });
            if (tb.left < 59.5 || tb.right > 1020.5) out.push({ k: 'SIDE-MARGIN', el: label(e), txt: txt.slice(0, 40), v: `${tb.left.toFixed(0)}..${tb.right.toFixed(0)}` });
            if (tb.top < 95.5) out.push({ k: 'TOP-MARGIN', el: label(e), txt: txt.slice(0, 40), v: tb.top.toFixed(0) });
          }
          if (!inPhoneScreen(e) && tb.bottom > SAFE) out.push({ k: 'SAFE-BOTTOM', el: label(e), txt: txt.slice(0, 40), v: tb.bottom.toFixed(0) });
        } else if (!inPhoneScreen(e) && !e.closest('[data-bg]')) {
          const painted = ['IMG', 'SVG', 'CANVAS', 'VIDEO'].includes(e.tagName.toUpperCase()) || (parseFloat((cs.backgroundColor.match(/[\d.]+(?=\))/) || [1])[0]) > 0.02 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0;
          if (painted && !(rect.width >= 1079 && rect.height >= 1919) && !(e.parentElement && e.parentElement.closest('svg'))) { if (rect.bottom > SAFE && effOpacity(e) >= 0.05) out.push({ k: 'SAFE-BOTTOM', el: label(e), v: rect.bottom.toFixed(0) }); }
        }
      }
    }
    const ph = document.getElementById('phone'); if (effOpacity(ph) >= 0.05 && window.__t >= 1.0) { const pr = ph.getBoundingClientRect(); const bz = ph.querySelector('.rim').getBoundingClientRect(); if (bz.bottom > SAFE + 2) out.push({ k: 'SAFE-BOTTOM', el: '#phone', v: bz.bottom.toFixed(0) }); }
    return { out, dig };
  };
  let n = 0;
  for (let t = from; t <= to + 1e-9; t += step) {
    await page.evaluate((t) => { window.__t = t; window.__frame(t); }, t);
    const { out, dig } = await page.evaluate(probe);
    n++;
    out.forEach((o) => issues.push(Object.assign({ t: +t.toFixed(2) }, o)));
    dig.forEach((s) => digits.set(s, (digits.get(s) || 0) + 1));
  }
  await browser.close(); srv.close();
  const byKey = new Map();
  issues.forEach((i) => { const key = `${i.k} ${i.el} ${i.txt || ''}`; const g = byKey.get(key) || { k: i.k, el: i.el, txt: i.txt, ts: [], v: [] }; g.ts.push(i.t); g.v.push(i.v); byKey.set(key, g); });
  console.log(`sampled ${n} frames @${step}s`);
  if (errs.length) console.log('PAGE ERRORS:', [...new Set(errs)].join(' | '));
  for (const g of byKey.values()) console.log(`${g.k.padEnd(12)} ${g.el} ${g.txt ? JSON.stringify(g.txt) : ''}  t=${g.ts[0]}..${g.ts[g.ts.length - 1]} (${g.ts.length} samples) worst=${g.k === 'MIN-FONT' ? Math.min(...g.v) : g.v[g.v.length - 1]}`);
  console.log('\nDIGIT STRINGS SEEN (check against SPEC §0.1 allow-list):'); [...digits.keys()].forEach((s) => console.log('  ' + JSON.stringify(s)));
  if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ issues, digits: [...digits.keys()] }, null, 1));
  console.log(byKey.size ? `\nFAIL: ${byKey.size} distinct issue(s)` : '\nPASS: no layout issues');
  process.exit(byKey.size ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
