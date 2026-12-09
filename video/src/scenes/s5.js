/* ══════════════════════════════════════════════════════════════════════════
   Scene 5 — "What I can build for you"  (25 → 30 s)

   timeline (t → event)
     25.00        hit: horizontal light line cuts the frame at the first word's line + soft backing glow flash
     25.50 26.00 26.50 27.00   kinetic words slam in (scale 1.12→1 spring, ty 40→0, opacity in 3 f), gold full stop stamps
                  3 f later; previous words rise one line and dim to 40 %
     27.50–27.90  stack tidies: all words settle to one tone and slide up 12 f; caption fades out 27.50–27.80
     27.75        SK monogram (+ gold outline draws), name 27.83, hairline draws 27.83
     28.00        slogan, URL (2 lines, 0.083 stagger), button rises (settled at 28.25)
     28.25–28.50  touch dot scales in on the button
     28.50        TAP: button presses .96 (6 f) → spring back, #10B981 ripple (0.55 s), ring pulse, glow bloom
     29.50–30.00  hold; only the slow glow breathe
   ghost phone: pose(25.2) = {470,760,.55,0,-28,0,o.22}; quarter-sine drift ≤ 18 px / 1.4 deg; o → .12 by 28.0
   everything is a pure function of t.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { clamp, lerp, ease, p, track, spring, el, vis, xf, css } = V;
  const r2 = (v) => +v.toFixed(2);

  /* ───────── timing ───────── */
  const T_HIT = 25.0, T_WORD0 = 25.5, T_STEP = 0.5;
  const T_TIDY = 27.5, D_TIDY = 0.4;                 // 12 frames
  const T_CAPFADE = [27.5, 27.8];
  const T_RULE = 27.75 + 0.083, T_LOGO = 27.75, T_NAME = 27.75 + 0.083, T_SLOGAN = 28.0, T_URL1 = 28.0, T_URL2 = 28.0 + 0.083, T_BTN = [28.0, 28.25];
  const T_DOT_IN = [28.25, 28.5], T_TAP = 28.5, T_PRESS = 0.2;                  // press = 6 f
  const T_RELEASE = T_TAP + T_PRESS;

  /* ───────── geometry (stage px) ───────── */
  const MARGIN = 60, MAXW = 957;                     // widest word must end ≤ 1017 (stage margin 60 → 1020)
  const Y_A = 1040;                                  // centre line of the newest word while slamming
  const FINAL_TOP = 212;                             // centre of the first word in the tidied stack
  const KW_FINAL_ALPHA = 0.7;                        // tidied stack tone: recedes behind the lockup (gold stops stay gold)
  const L = {                                        // lockup, 8 px grid
    rule: 784,
    logo: { x: MARGIN, y: 856, s: 144 },
    nameCx: MARGIN + 144 + 32,                       // x of the name
    slogan: 1056,
    url: 1184,
    btn: { x: MARGIN, y: 1416, w: 704, h: 136 },                    // wide enough that the touch dot sits clear of the label + arrow
  };

  /* ghost-phone drift: quarter sine, zero at 25.2, zero velocity at 29.8 */
  const drift = (t) => Math.sin(clamp((t - 25.2) / 4.6) * Math.PI / 2);

  /* ───────── css ───────── */
  css(`
.s5 *{box-sizing:border-box}
.s5-abs{position:absolute;left:0;top:0}
.s5-line{position:absolute;left:0;width:1080px;height:3px;margin-top:-1px;transform-origin:50% 50%;
  background:linear-gradient(90deg,rgba(248,250,252,0) 0%,rgba(248,250,252,.95) 50%,rgba(248,250,252,0) 100%);
  box-shadow:0 0 28px 4px rgba(3,105,161,.65),0 0 6px rgba(248,250,252,.55)}
.s5-spot{position:absolute;border-radius:50%;background:radial-gradient(closest-side,rgba(3,105,161,.62),rgba(3,105,161,.24) 52%,rgba(3,105,161,0) 100%)}
.s5-kw{position:absolute;left:${MARGIN}px;white-space:nowrap;font:800 140px/1 var(--head);letter-spacing:-.025em;color:#fff;transform-origin:0 50%}
.s5-kw .d{display:inline-block;color:#D4AF37;transform-origin:50% 82%}
.s5-rule{position:absolute;left:${MARGIN}px;height:2px;width:960px;background:linear-gradient(90deg,rgba(212,175,55,.85) 0,rgba(212,175,55,.85) 96px,rgba(51,65,85,.9) 96px);transform-origin:0 50%}
.s5-logo{position:absolute;border-radius:36px;background:#111216;display:flex;align-items:center;justify-content:center;
  font:800 64px/1 var(--head);letter-spacing:.01em;color:#D4AF37;padding-top:2px;
  box-shadow:0 18px 44px rgba(2,6,23,.6),inset 0 0 0 1px rgba(248,250,252,.14)}
.s5-logo-ring{position:absolute;overflow:visible}
.s5-name{position:absolute;white-space:nowrap;font:800 72px/80px var(--head);letter-spacing:-.02em;color:#fff}
.s5-slogan{position:absolute;white-space:nowrap;font:700 56px/72px var(--head);letter-spacing:-.01em;color:#D4AF37}
.s5-url{position:absolute;left:${MARGIN}px;white-space:nowrap;font:600 48px/64px var(--body);color:#F8FAFC}
.s5-btn{position:absolute;border-radius:68px;overflow:hidden;
  background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,0) 58%),#0369A1;
  box-shadow:0 26px 64px rgba(3,105,161,.5),0 10px 26px rgba(2,6,23,.55),inset 0 0 0 1px rgba(248,250,252,.24);
  display:flex;align-items:center;justify-content:center;gap:20px;color:#fff}
.s5-btn .lb{position:relative;z-index:1;font:700 56px/1 var(--head);letter-spacing:-.005em;white-space:nowrap;padding-bottom:3px}
.s5-btn .ar{position:relative;z-index:1;display:block}
.s5-btn svg{display:block;flex:none}
.s5-ripple{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none}
.s5-ring{position:absolute;border-radius:68px;border:3px solid rgba(16,185,129,.85)}
.s5-touch{position:absolute;border-radius:50%;background:rgba(248,250,252,.30);border:2px solid rgba(248,250,252,.62);box-shadow:0 10px 30px rgba(2,6,23,.35)}
.s5-bloom{position:absolute;border-radius:50%;background:radial-gradient(closest-side,rgba(3,105,161,.60),rgba(3,105,161,.24) 55%,rgba(3,105,161,0) 100%)}
.s5-bloomg{position:absolute;border-radius:50%;background:radial-gradient(closest-side,rgba(16,185,129,.42),rgba(16,185,129,0) 100%)}
`);

  /* ───────── scene ───────── */
  const S = V.scene({
    id: 5,
    springIn: true,

    init(ctx) {
      const cfg = ctx.cfg;
      const words = cfg.kinetic;
      const n = words.length;
      const D = { n, words: [] };
      this.D = D;

      /* ghost screen: the page content frosts over as the lockup arrives (keeps the poster clean) */
      D.cover = el('div', { style: 'position:absolute;left:0;top:0;right:0;bottom:0;background:#0F172A' });
      ctx.screen.appendChild(D.cover); vis(D.cover, 0);

      /* back layer: soft light behind everything */
      D.spot = el('div', { cls: 's5-spot' });
      D.bloom = el('div', { cls: 's5-bloom' });
      D.bloomG = el('div', { cls: 's5-bloomg' });
      ctx.back.append(D.spot, D.bloom, D.bloomG);

      /* front layer */
      const root = el('div', { cls: 's5 s5-abs', style: 'width:1080px;height:1920px' });
      ctx.root.appendChild(root);
      D.line = el('div', { cls: 's5-line' });
      root.appendChild(D.line);

      D.kw = el('div', { cls: 's5-abs' });
      root.appendChild(D.kw);
      words.forEach((w) => {
        const hasStop = /\.$/.test(w);
        const base = hasStop ? w.slice(0, -1) : w;
        const dot = hasStop ? el('span', { cls: 'd', text: '.' }) : null;
        const tx = el('span', { cls: 't', text: base });
        const e = el('div', { cls: 's5-kw' }, tx, dot);
        D.kw.appendChild(e);
        D.words.push({ e, tx, dot });
      });

      D.rule = el('div', { cls: 's5-rule', style: `top:${L.rule}px` });
      D.logo = el('div', { cls: 's5-logo', text: 'SK', style: `left:${L.logo.x}px;top:${L.logo.y}px;width:${L.logo.s}px;height:${L.logo.s}px` });
      const ls = L.logo.s;
      D.logoRing = el('div', { cls: 's5-logo-ring', style: `left:${L.logo.x}px;top:${L.logo.y}px;width:${ls}px;height:${ls}px`,
        html: `<svg width="${ls}" height="${ls}" viewBox="0 0 ${ls} ${ls}" fill="none"><rect x="1.5" y="1.5" width="${ls - 3}" height="${ls - 3}" rx="34.5" stroke="#D4AF37" stroke-width="3" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" stroke-linecap="round"/></svg>` });
      D.ringRect = D.logoRing.querySelector('rect');
      D.name = el('div', { cls: 's5-name', text: cfg.name, style: `left:${L.nameCx}px;top:${L.logo.y + ls / 2 - 40}px` });
      D.slogan = el('div', { cls: 's5-slogan', text: cfg.slogan, style: `left:${MARGIN}px;top:${L.slogan}px` });
      D.url = cfg.urlLines.map((u, i) => el('div', { cls: 's5-url', text: u, style: `top:${L.url + i * 64}px` }));

      /* button (pill, label + drawn arrow) */
      const B = L.btn;
      D.btnBox = el('div', { cls: 's5-abs', style: `left:${B.x}px;top:${B.y}px;width:${B.w}px;height:${B.h}px` });
      D.ring = el('div', { cls: 's5-ring', style: `left:-3px;top:-3px;width:${B.w + 6}px;height:${B.h + 6}px` });
      D.btn = el('div', { cls: 's5-btn', style: `left:0;top:0;width:${B.w}px;height:${B.h}px` },
        el('span', { cls: 'lb', text: cfg.cta }),
        el('span', { cls: 'ar', html: '<svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 24h31M26 10l14 14-14 14" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/></svg>' }));
      D.arrow = D.btn.querySelector('path');
      D.tapX = B.w - 78; D.tapY = B.h / 2;                    // tap point inside the button box (clear of the label)
      D.ripple = el('div', { cls: 's5-ripple' });
      D.btn.appendChild(D.ripple);
      D.touch = el('div', { cls: 's5-touch', style: `left:${D.tapX - 56}px;top:${D.tapY - 56}px;width:112px;height:112px` });
      D.btnBox.append(D.ring, D.btn, D.touch);

      root.append(D.rule, D.logo, D.logoRing, D.name, D.slogan, ...D.url, D.btnBox);
      for (const e of [D.line, D.rule, D.logo, D.logoRing, D.name, D.slogan, ...D.url, D.btnBox, D.touch, D.spot, D.bloom, D.bloomG, ...D.words.map((w) => w.e)]) vis(e, 0);
      D.laid = false;
    },

    /* sizes depend on the bundled font → measure lazily on the first frame (fonts are ready by then) */
    layout(ctx) {
      const D = this.D;
      const probe = el('span', { style: 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font:800 100px/1 var(--head);letter-spacing:-.025em' });
      document.body.appendChild(probe);
      let maxW = 1;
      D.widths = D.words.map((w) => { probe.textContent = w.e.textContent; const wd = probe.getBoundingClientRect().width; maxW = Math.max(maxW, wd); return wd; });
      probe.remove();
      D.size = Math.min(160, Math.floor(MAXW / maxW * 100 / 4) * 4);         // as large as fits 957 px, multiple of 4
      D.pitch = Math.round(D.size * 1.06 / 4) * 4;                            // line pitch (148 @ 140)
      D.widths = D.widths.map((w) => w * D.size / 100);
      D.words.forEach((w, i) => { w.e.style.fontSize = D.size + 'px'; w.e.style.lineHeight = D.size + 'px'; w.e.style.height = D.size + 'px'; w.e.style.top = (Y_A - D.size / 2) + 'px'; });
      D.shift = (Y_A - (D.n - 1) * D.pitch) - FINAL_TOP;                      // tidy slide distance
      const sp = 1000; D.spot.style.cssText += `;left:${MARGIN + 380 - sp / 2}px;top:${Y_A - 290}px;width:${sp}px;height:580px`;
      const bl = { w: 1040, h: 400 }, B = L.btn;
      D.bloom.style.cssText += `;left:${B.x + B.w / 2 - bl.w / 2}px;top:${B.y + B.h / 2 - bl.h / 2}px;width:${bl.w}px;height:${bl.h}px`;
      const g = { w: 560, h: 320 };
      D.bloomG.style.cssText += `;left:${B.x + D.tapX - g.w / 2}px;top:${B.y + D.tapY - g.h / 2}px;width:${g.w}px;height:${g.h}px`;
      D.laid = true;
    },

    frame(t, ctx) {
      const D = this.D;
      if (!ctx.active) return;
      if (!D.laid) this.layout(ctx);
      const tidy = p(t, T_TIDY, T_TIDY + D_TIDY, ease.smooth);   // smoothstep: ≤ 1.5× average speed (≈ 48 px/frame)

      /* screen frost: 0.72 as the phone recedes (its real-site text no longer fights the kinetic words), 0.92 once the lockup lands */
      vis(D.cover, 0.72 * p(t, 24.85, 25.25, ease.inOut) + 0.2 * p(t, 27.5, 28.2, ease.inOut));

      /* ── 25.00 hit: light line + backing glow ── */
      {
        const dt = t - T_HIT;
        const on = dt >= 0 && dt < 0.55;
        D.line.style.top = Y_A + 'px';
        const w = lerp(0.12, 1, ease.outExpo(clamp(dt / 0.45)));
        const o = on ? (1 - p(t, T_HIT + 0.12, T_HIT + 0.5, ease.in)) : 0;
        xf(D.line, { sx: w, sy: 1 });
        vis(D.line, o);
        // spot: baseline fade-in with the first word; pulses on the hit and on every slam
        let a = 0.1 * p(t, T_HIT, T_WORD0 + 0.2, ease.out);
        if (dt >= 0) a += 0.36 * Math.exp(-dt / 0.11);
        for (let i = 0; i < D.n; i++) { const d = t - (T_WORD0 + i * T_STEP); if (d >= 0) a += 0.24 * Math.exp(-d / 0.14); }
        a *= 1 - p(t, T_TIDY, T_TIDY + 0.3, ease.in);
        xf(D.spot, { y: -tidy * 80 });
        vis(D.spot, clamp(a, 0, 0.6));
      }

      /* ── kinetic words ── */
      D.words.forEach((w, i) => {
        const ts = T_WORD0 + i * T_STEP;
        const s = spring(t - ts, 220, 16);
        const wd = D.widths[i];
        const sx0 = Math.min(1.12, (MAXW - 12) / wd);                 // never grows past the 60 px margins
        let y = 0;
        for (let j = i + 1; j < D.n; j++) y -= D.pitch * p(t, T_WORD0 + j * T_STEP, T_WORD0 + j * T_STEP + 0.3, ease.smooth);   // soft start: the stack glides up instead of kicking
        y -= D.shift * tidy;
        const dy = y + 40 * (1 - s);
        xf(w.e, { y: dy, sx: lerp(sx0, 1, s), sy: lerp(1.12, 1, s) });
        const dim = i < D.n - 1 ? lerp(1, 0.4, p(t, ts + T_STEP, ts + T_STEP + 0.25, ease.out)) : 1;
        const tone = lerp(dim, KW_FINAL_ALPHA, tidy);
        vis(w.e, p(t, ts, ts + 0.1, ease.smooth));
        w.tx.style.opacity = r2(tone);                          // white fades, the gold stop stays warmer
        if (w.dot) { const sd = spring(t - ts - 0.083, 300, 14), k = 1 + 0.3 * (1 - sd); w.dot.style.transform = Math.abs(k - 1) < 0.0005 ? 'none' : `scale(${k.toFixed(4)})`;   /* 2-D, and none once settled (stable raster) */ w.dot.style.opacity = r2(p(t, ts + 0.083, ts + 0.15, ease.out) * (0.55 + 0.45 * tone)); }
      });

      /* ── lockup ── */
      const inY = (e, t0, dur, dist) => { const q = p(t, t0, t0 + dur, ease.out); xf(e, { y: (1 - q) * dist }); vis(e, p(t, t0, t0 + 0.12, ease.out)); };
      {
        const q = p(t, T_RULE, T_RULE + 0.35, ease.out);
        xf(D.rule, { sx: q, sy: 1 }); vis(D.rule, q > 0 ? 1 : 0);
        const sl = spring(t - T_LOGO, 260, 20);
        xf(D.logo, { s: lerp(0.8, 1, sl), y: (1 - sl) * 16 }); vis(D.logo, p(t, T_LOGO, T_LOGO + 0.1, ease.out));
        xf(D.logoRing, { s: lerp(0.8, 1, sl), y: (1 - sl) * 16 }); vis(D.logoRing, p(t, T_LOGO, T_LOGO + 0.1, ease.out));
        D.ringRect.setAttribute('stroke-dashoffset', r2(1 - p(t, T_LOGO + 0.04, T_LOGO + 0.45, ease.inOut)));
        D.ringRect.setAttribute('stroke-opacity', r2(lerp(1, 0.45, p(t, T_LOGO + 0.45, T_LOGO + 0.85, ease.out))));
        const nq = p(t, T_NAME, T_NAME + 0.25, ease.out);
        xf(D.name, { x: (1 - nq) * -24 }); vis(D.name, p(t, T_NAME, T_NAME + 0.12, ease.out));
        inY(D.slogan, T_SLOGAN, 0.25, 24);
        inY(D.url[0], T_URL1, 0.25, 24);
        if (D.url[1]) inY(D.url[1], T_URL2, 0.25, 24);
      }

      /* ── button: rise, tap, press, ripple, bloom ── */
      {
        const B = L.btn;
        const rise = p(t, T_BTN[0], T_BTN[1], ease.out);
        const pressDown = p(t, T_TAP, T_TAP + T_PRESS, ease.out);
        const press = t < T_RELEASE ? 1 - 0.04 * pressDown : 0.96 + 0.04 * spring(t - T_RELEASE, 320, 17);
        xf(D.btnBox, { y: (1 - rise) * 40, s: lerp(0.94, 1, rise) * press });
        vis(D.btnBox, p(t, T_BTN[0], T_BTN[0] + 0.12, ease.out));
        D.arrow.setAttribute('stroke-dashoffset', r2(1 - p(t, T_BTN[0] + 0.05, T_BTN[1] + 0.1, ease.inOut)));

        // ripple (inside the pill) + ring pulse around it
        const rt = t - T_TAP, R = 0.55;
        if (rt >= 0 && rt <= R) {
          const q = ease.out(rt / R);
          const rad = 24 + q * 700, a = 0.5 * Math.pow(1 - rt / R, 1.2);      // gradient disc (keeps the element inside the pill)
          D.ripple.style.background = `radial-gradient(circle at ${D.tapX}px ${D.tapY}px,rgba(16,185,129,${r2(a)}) 0,rgba(16,185,129,${r2(a * 0.85)}) ${r2(rad * 0.74)}px,rgba(16,185,129,0) ${r2(rad)}px)`;
          vis(D.ripple, 1);
        } else vis(D.ripple, 0);
        if (rt >= 0 && rt <= 0.6) {
          const q = ease.out(rt / 0.6);
          xf(D.ring, { sx: 1 + q * 0.12, sy: 1 + q * 0.34 });
          vis(D.ring, 0.9 * Math.pow(1 - rt / 0.6, 1.6));
        } else vis(D.ring, 0);

        // finger touch dot
        const din = p(t, 28.05, T_DOT_IN[1], ease.out), rel = p(t, T_RELEASE, T_RELEASE + 0.3, ease.out);
        const trav = p(t, 28.05, 28.5, ease.inOut);                      // finger glides in from below-right and lands exactly on the tap point at 28.50
        xf(D.touch, { x: (1 - trav) * 84, y: (1 - trav) * 150, s: (0.55 + 0.45 * din) * (1 - 0.12 * pressDown * (1 - rel)) * (1 + 0.18 * rel) });
        vis(D.touch, din * (1 - rel));

        // glow bloom (settles into a slow breathe)
        const dt = t - T_TAP;
        const bl = p(t, T_TAP, T_TAP + 0.6, ease.out);
        const breathe = 0.84 + 0.1 * Math.sin((t - T_TAP) * Math.PI * 2 / 4);
        const flash = dt >= 0 ? 0.4 * Math.exp(-dt / 0.2) : 0;
        const pre = 0.16 * p(t, T_BTN[0], T_BTN[1] + 0.25, ease.out);          // faint under-glow so the button sits in light
        vis(D.bloom, clamp(pre + bl * 0.72 * breathe + flash, 0, 1));
        xf(D.bloom, { s: 0.92 + 0.08 * bl });
        vis(D.bloomG, dt >= 0 ? 0.9 * Math.exp(-dt / 0.28) * bl : 0);
      }
    },

    /* ghost phone ────────────────────────────────────────────── */
    pose(t) {
      const d = drift(t);
      return { x: 470 - 12 * d, y: 760 - 14 * d, s: 0.55, rx: 0, ry: -28 - 1.0 * d, rz: 0.4 * d,
        o: track(t, [[25.2, 0.22], [27.6, 0.22], [28.0, 0.12]]) };
    },
    page(t) { return { y: V.page.abs('work'), bar: 0 }; },

    /* caption: readable through 27.5, gone by 27.8 so the poster is clean */
    captionOpacity(t) { return 1 - p(t, T_CAPFADE[0], T_CAPFADE[1], ease.inOut); },

    sfx: [
      { t: 25.5, type: 'pop' }, { t: 26.0, type: 'pop' }, { t: 26.5, type: 'pop' }, { t: 27.0, type: 'pop' },
      { t: 27.5, type: 'whoosh', dir: 'up', dur: 0.4 },
      { t: 27.75, type: 'pop' }, { t: 28.0, type: 'pop' }, { t: 28.0, type: 'slide', dir: 'up', dur: 0.25 },
    ],
  });
})();
