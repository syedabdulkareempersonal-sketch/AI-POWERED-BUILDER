/* ══════════════════════════════════════════════════════════════════════════
   Scene 4 — "What I'm building" (18–25 s)

   Timeline (all discrete events on the 0.25 s grid; swaps are 12-frame windows centred on the grid time)
     17.80–18.20  rig: phone tilts to {540,1000,.92,6,-16,-2}; WaqtOS project screen slides/fades into the screen,
                  back glow fades up
     18.25        "Building with AI" pill pops in, sparkle icon strokes itself, caret blinks
     18.50        project card 1 (WaqtOS) springs in (shell, then logo / name / line staggered 0.083 s)
     18.50–19.75  pill text types (eased), caret solid while typing, blinks afterwards
     20.55–20.95  swap 1: screen slides WaqtOS -> HOOR-E-AIN (outgoing screen stays opaque underneath, incoming slides over it);
                  the glass card shell persists, its content leaves (5 f, ease.in) then lands (7 f, ease.out) without ever
                  double-exposing text; brand tint + pager cross-fade over the 12-frame window; shell hops 7 px at the pop (20.75)
     22.80–23.20  swap 2: HOOR-E-AIN -> CricApex, pop at 23.00
     24.80–25.20  exit: screen slides left + fades (reveals the page for S5's depth ghost), card + pill lift/fade over 24.8–25.0,
                  glow fades as S5 enters
   Sway: ±1.5° on ry/rx/rz + ≤6 px y float, windowed to ZERO at 18.2 and 24.8 so the boundary table is exact.
   Phone-screen content is REAL material only: brand-colour wash, the project's real logo on its real plate colour,
   and the real site card cropped out of the work.png capture. No screenshots of the apps exist, none are faked.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { clamp, lerp, ease, p, spring, el, vis, xf, css } = V;
  const TAU = Math.PI * 2, RAD = Math.PI / 180;

  /* ───────── contract numbers ───────── */
  const T0 = 18, T1 = 25, W = 0.2;                       // scene start / end, transition half-window
  const BASE = { x: 540, y: 1000, s: 0.92, rx: 6, ry: -16, rz: -2 };
  const SWAPS = [20.75, 23.0];                           // screen / card swap centres (0.25 grid)
  const TYPE_A = 18.5, TYPE_B = 19.75;                   // typing window
  const PILL_T = 18.25, CARD_T = 18.5;                   // pill pop, first card
  const SCR = { w: 608, h: 1298 };                       // phone screen
const SLIDE = 24;                                      // px the card content slides on a swap

  /* sway amplitude window: exactly 0 at 18.2 and at 24.8, 1 in the middle, smooth */
  const amp = (t) => p(t, T0 + W, T0 + W + 1.2, ease.inOut) * (1 - p(t, T1 - W - 0.6, T1 - W, ease.inOut));

  /* typing: eased progress; tick times = instant each new character lands */
  const typeProg = (t) => p(t, TYPE_A, TYPE_B, ease.inOut);
  const typeTicks = (str) => {
    const out = [], n = str.length;
    for (let k = 1; k <= n; k++) {
      if (str[k - 1] === ' ') continue;
      let a = TYPE_A, b = TYPE_B;                        // smallest t with round(prog*n) >= k
      for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (Math.round(typeProg(m) * n) >= k) b = m; else a = m; }
      out.push(+b.toFixed(3));
    }
    return out;
  };

  /* ───────── CSS ───────── */
  css(`
  .s4-scr{position:absolute;left:0;top:0;width:608px;height:1298px;overflow:hidden}
  .s4-scr .wash{position:absolute;inset:0}
  .s4-scr .hl{position:absolute;left:-60px;top:-30px;width:728px;height:760px;border-radius:50%;
    background:radial-gradient(closest-side,rgba(248,250,252,.20),rgba(248,250,252,.06) 55%,rgba(248,250,252,0) 100%)}
  .s4-scr .shade{position:absolute;left:0;top:0;width:608px;height:150px;
    background:linear-gradient(180deg,rgba(2,6,23,.55),rgba(2,6,23,0))}
  .s4-scr .foot{position:absolute;left:0;bottom:0;width:608px;height:340px;
    background:linear-gradient(180deg,rgba(13,14,17,0),rgba(13,14,17,.88))}
  .s4-scr .plate{position:absolute;display:flex;align-items:center;justify-content:center;
    box-shadow:0 26px 54px -18px rgba(2,6,23,.65),0 0 0 1px rgba(248,250,252,.16),inset 0 0 0 1px rgba(2,6,23,.06)}
  .s4-scr .plate img{display:block;width:100%;height:100%;object-fit:contain}
  .s4-scr .tile{position:absolute;overflow:hidden;background:#111216;border-radius:40px;
    box-shadow:0 30px 60px -20px rgba(2,6,23,.7),0 0 0 1px rgba(248,250,252,.14)}
  .s4-scr .tile img{position:absolute;left:0;display:block;max-width:none}

  .s4-card{position:absolute;left:60px;width:960px;height:280px;border-radius:48px}
  .s4-card .row{position:absolute;left:36px;top:0;right:36px;height:100%;display:flex;align-items:center;gap:32px}
  .s4-card .logo{flex:none;display:flex;align-items:center;justify-content:center;box-shadow:0 14px 30px -12px rgba(2,6,23,.7),0 0 0 1px rgba(248,250,252,.16)}
  .s4-card .logo img{display:block;width:100%;height:100%;object-fit:contain}
  .s4-card .txt{flex:1;min-width:0}
  .s4-card .nm{font:800 72px/1.04 var(--head);letter-spacing:-.02em;color:#fff;white-space:nowrap}
  .s4-card .ln{margin-top:8px;font:500 48px/1.24 var(--body);color:#F8FAFC;letter-spacing:-.005em}
  .s4-card .dots{position:absolute;right:40px;top:40px;display:flex;gap:10px;align-items:center}
  .s4-card .dots i{display:block;height:12px;border-radius:6px}
  .s4-card .tint{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:47px}

  .s4-pill{position:absolute;right:92px;top:264px;height:88px;padding:0 40px 0 30px;border-radius:44px;display:flex;align-items:center;gap:18px;
    background:rgba(15,23,42,.72)}
  .s4-pill svg{display:block;flex:none;width:44px;height:44px;overflow:visible}
  .s4-pill .tw{position:relative;font:600 48px/1 var(--body);color:#F8FAFC;white-space:nowrap;letter-spacing:-.005em}
  .s4-pill .ghost{visibility:hidden;padding-right:14px}
  .s4-pill .live{position:absolute;left:0;top:0;height:100%;display:flex;align-items:center}
  .s4-pill .cr{display:inline-block;width:4px;height:46px;margin-left:5px;border-radius:2px;background:#D4AF37}

  .s4-glow{position:absolute;left:0;top:0;border-radius:50%}
  `);

  /* ───────── helpers ───────── */
  const byName = (arr, name) => (arr || []).find((x) => x && x.name === name) || null;
  const mix = (b) => `color-mix(in srgb, ${b} 32%, #0d0e11)`;     // identical to the site's own brandGrad()

  /* plate geometry (height fixed, width follows the logo's aspect so wide logos are not tiny) */
  const plateBox = (proj, h, maxW, k) => {
    const a = proj && proj.logoSize ? proj.logoSize.w / proj.logoSize.h : 1;
    const w = Math.round(clamp(h * a * k, h, maxW));
    const pad = Math.round(Math.min(w, h) * 0.1);
    return { w, h, r: Math.round(Math.min(w, h) * 0.22), pad };
  };

  /* parallax of a layer sitting `depth` px in front of the phone plane at stage point (cx,cy), following the sway.
     k = 1.1–1.4 → moves k× the phone's own motion; zero at the scene's nominal pose. */
  const parallax = (pose, depth, k, cx, cy) => {
    const dry = (pose.ry - BASE.ry) * RAD, drx = (pose.rx - BASE.rx) * RAD, drz = (pose.rz - BASE.rz) * RAD;
    const dx = k * (depth * Math.cos(pose.ry * RAD) * dry - (cy - pose.y) * drz);
    const dy = k * (-depth * Math.cos(pose.rx * RAD) * drx + (cx - pose.x) * drz + (pose.y - BASE.y));
    return { dx, dy };
  };

  /* the scene's own pose (no rig blending) — overlays follow THIS so they never inherit the transition motion */
  const poseAt = (t) => {
    const a = amp(t);
    return {
      x: BASE.x,
      y: BASE.y + a * 12 * Math.sin(TAU * t / 3.9 + 0.7),
      s: BASE.s,
      rx: BASE.rx + a * 3.2 * Math.sin(TAU * t / 5.1 + 1.9),
      ry: BASE.ry + a * 4.5 * Math.sin(TAU * t / 4.3 + 0.4),
      rz: BASE.rz + a * 1.8 * Math.sin(TAU * t / 4.9 + 2.6),
    };
  };

  /* ───────── scene state ───────── */
  const S = { screens: [], shell: null, tints: [], rows: [], dots: [], pill: null, glow: null, glow2: null };

  /* sfx (discrete events only; the fixed hit cues live in timing.json) */
  const NAME = V.cfg.building;
  const sfx = [
    { t: PILL_T, type: 'pop' },
    { t: CARD_T, type: 'pop' },
    ...typeTicks(NAME).map((t) => ({ t, type: 'tick' })),
    { t: SWAPS[0] - 0.25, type: 'slide' }, { t: SWAPS[0], type: 'pop' },
    { t: SWAPS[1] - 0.25, type: 'slide' }, { t: SWAPS[1], type: 'pop' },
  ];

  V.scene({
    id: 4,
    springIn: true,
    sfx,

    init(ctx) {
      const projects = ctx.assets.projects || [];
      const rects = (ctx.assets.manifest && ctx.assets.manifest.rects && ctx.assets.manifest.rects.work) || {};
      const cards = rects.cards || [];
      const list = ctx.cfg.buildingProjects;

      /* ── back: pulsing blue / gold glow (radial gradients only) ── */
      S.glow = el('div', { cls: 's4-glow', attrs: { 'data-bg': '' }, style: 'width:1560px;height:1560px;background:radial-gradient(closest-side,rgba(3,105,161,.58),rgba(3,105,161,.22) 52%,rgba(3,105,161,0) 100%)' });
      S.glow2 = el('div', { cls: 's4-glow', attrs: { 'data-bg': '' }, style: 'width:1000px;height:1000px;background:radial-gradient(closest-side,rgba(212,175,55,.26),rgba(212,175,55,.08) 55%,rgba(212,175,55,0) 100%)' });
      ctx.back.appendChild(S.glow); ctx.back.appendChild(S.glow2);

      /* ── phone screens (real material only) ── */
      list.forEach((item, i) => {
        const pr = byName(projects, item.name) || {};
        const rc = byName(cards, item.name);
        const brand = pr.brand || '#0f7a5c', plate = pr.plate || '#ffffff';
        const pb = plateBox(pr, 340, 480, 0.92);
        const scr = el('div', { cls: 's4-scr' });
        scr.appendChild(el('div', { cls: 'wash', style: `background:linear-gradient(168deg,${brand} 0%,${mix(brand)} 64%,#0d0e11 100%)` }));
        scr.appendChild(el('div', { cls: 'hl' }));
        scr.appendChild(el('div', { cls: 'foot' }));
        scr.appendChild(el('div', { cls: 'shade' }));
        /* logo on its real plate colour */
        const logo = el('img', { attrs: { alt: '', src: 'assets/' + (pr.logoFile || '') } });
        logo.style.padding = pb.pad + 'px';
        const plateEl = el('div', { cls: 'plate', style: `left:${Math.round((SCR.w - pb.w) / 2)}px;top:104px;width:${pb.w}px;height:${pb.h}px;border-radius:${pb.r}px;background:${plate}` }, logo);
        scr.appendChild(plateEl);
        /* the real site card, cropped from the work capture */
        let tileEl = null, tileBox = null;
        if (rc) {
          const sc = 1.3, pad = 12;
          const tw = Math.round(390 * sc), th = Math.round((rc.h + pad * 2) * sc);
          const img = el('img', { attrs: { alt: '', src: 'assets/site/work.png' } });
          img.style.width = (390 * sc).toFixed(2) + 'px';
          img.style.top = (-(rc.y - pad) * sc).toFixed(2) + 'px';
          tileEl = el('div', { cls: 'tile', style: `left:${Math.round((SCR.w - tw) / 2)}px;top:${104 + pb.h + 26}px;width:${tw}px;height:${th}px` }, img);
          scr.appendChild(tileEl);
          tileBox = { tw, th };
        }
        ctx.screen.appendChild(scr);
        S.screens.push({ el: scr, plate: plateEl, tile: tileEl, i });
      });

      /* ── front: ONE glass card shell that persists through the swaps; brand tint + content change inside it ── */
      const shell = el('div', { cls: 's4-card glass', style: 'top:1380px;background:linear-gradient(180deg,rgba(15,23,42,.74),rgba(15,23,42,.84))' });
      shell.style.visibility = 'hidden'; shell.style.opacity = '0';
      const tints = [], rows = [];
      list.forEach((item, i) => {
        const pr = byName(projects, item.name) || {};
        const pb = plateBox(pr, 144, 232, 0.86);
        const logo = el('img', { attrs: { alt: '', src: 'assets/' + (pr.logoFile || '') } });
        logo.style.padding = Math.max(10, Math.round(pb.pad * 0.8)) + 'px';
        const logoWrap = el('div', { cls: 'logo', style: `width:${pb.w}px;height:${pb.h}px;border-radius:${pb.r}px;background:${pr.plate || '#fff'}` }, logo);
        const nm = el('div', { cls: 'nm', text: item.name });
        const ln = el('div', { cls: 'ln', text: item.line });
        const txt = el('div', { cls: 'txt' }, nm, ln);
        const rgb = (pr.brand || '#0f7a5c').replace('#', '').match(/../g).map((h) => parseInt(h, 16)).join(',');
        tints.push(el('div', { cls: 'tint', style: `background:radial-gradient(460px 240px at 96px 50%,rgba(${rgb},.34),rgba(${rgb},0) 100%)` }));
        const row = el('div', { cls: 'row' }, logoWrap, txt);
        row.style.visibility = 'hidden'; row.style.opacity = '0';
        rows.push({ el: row, logo: logoWrap, nm, ln, i });
      });
      const dotEls = list.map(() => el('i', { style: 'width:12px;background:rgba(248,250,252,.28)' }));
      tints.forEach((e) => shell.appendChild(e));
      rows.forEach((r) => shell.appendChild(r.el));
      shell.appendChild(el('div', { cls: 'dots' }, ...dotEls));
      ctx.root.appendChild(shell);
      S.shell = shell; S.tints = tints; S.rows = rows; S.dots = dotEls;

      /* ── front: "Building with AI" typing pill ── */
      const spark = el('div', { html: '<svg viewBox="0 0 44 44" fill="none" stroke="#D4AF37" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path pathLength="100" d="M22 3C23.4 15.5 28.5 20.6 41 22C28.5 23.4 23.4 28.5 22 41C20.6 28.5 15.5 23.4 3 22C15.5 20.6 20.6 15.5 22 3Z"/></svg>' });
      const sparkPath = spark.querySelector('path');
      sparkPath.style.strokeDasharray = '100'; sparkPath.style.strokeDashoffset = '100';
      const ty = el('span', { cls: 'ty' }), cr = el('i', { cls: 'cr' });
      const tw = el('div', { cls: 'tw' }, el('span', { cls: 'ghost', text: ctx.cfg.building }), el('div', { cls: 'live' }, ty, cr));
      const pill = el('div', { cls: 's4-pill glass' }, spark.firstChild, tw);
      pill.style.visibility = 'hidden'; pill.style.opacity = '0';
      ctx.root.appendChild(pill);
      S.pill = { el: pill, ty, cr, sparkPath, svg: spark.firstChild || pill.querySelector('svg') };
    },

    /* phone pose — exact boundary values at 18.2 / 24.8, smooth windowed sway in between */
    pose(t) { return poseAt(t); },
    /* the project screens cover the page strip; keep it on the Work section so the entry crossfade is coherent */
    page(t) { return { y: V.page.abs('work'), z: 1, bar: 0 }; },

    frame(t, ctx) {
      if (!ctx.active) return;
      const pose = V.state.pose;                          // actual (rig-blended) phone pose: glow centres on it
      const own = poseAt(t);                              // scene-owned pose: overlays follow the sway only
      const env = p(t, T0 - W, T0 + W, ease.out) * (1 - p(t, T1 - W, T1 + W, ease.in));   // overall presence 0..1

      /* ── glow: SPEC intensity = 0.5 + 0.5·sin(2πt/2)·0.35 (= 0.5 ± 0.175), blue + gold (gold in anti-phase) ── */
      const pulse = 0.5 + 0.5 * Math.sin(TAU * t / 2) * 0.35;
      const pulseG = 0.5 + 0.5 * Math.sin(TAU * t / 2 + Math.PI) * 0.35;
      S.glow.style.transform = `translate3d(${(pose.x - 780).toFixed(1)}px,${(pose.y - 780).toFixed(1)}px,0)`;
      S.glow2.style.transform = `translate3d(${(pose.x - 330 - 500).toFixed(1)}px,${(pose.y + 360 - 500).toFixed(1)}px,0)`;
      S.glow.style.opacity = String(+(env * pulse).toFixed(4));
      S.glow2.style.opacity = String(+(env * pulseG).toFixed(4));
      V.state.glow = Math.max(V.state.glow || 0, env * pulse * 0.6);

      /* ── screens: entry (18.0) · swap · swap · exit (25.0); each a 12-frame window centred on the grid time ── */
      const tr = [p(t, T0 - W, T0 + W), p(t, SWAPS[0] - W, SWAPS[0] + W), p(t, SWAPS[1] - W, SWAPS[1] + W), p(t, T1 - W, T1 + W)];
      S.screens.forEach((s, i) => {
        const gi = tr[i], go = tr[i + 1];                 // incoming / outgoing progress of this screen
        let x = 0, o = 1, px = 0, tx = 0;
        if (gi < 1) {                                      // slides in from the right, plate/tile lag at different speeds
          if (i === 0) { x = (1 - gi) * SCR.w * 0.55; o = clamp(gi * 4); }
          else { x = (1 - gi) * SCR.w; o = gi > 0 ? 1 : 0; }   // swaps: incoming slab slides in from fully off-screen, opaque (outgoing stays under it) — no overprinted text, nothing visible before its window
          px = (1 - gi) * 70; tx = (1 - gi) * 150;
        }
        if (go > 0) {                                      // slides out to the left
          if (i < S.screens.length - 1) { x = -go * SCR.w * 0.3; px = -go * 40; tx = -go * 90; }
          /* a swap keeps the outgoing screen opaque underneath the incoming one (fading it would let the page strip show
             through on the left); only the final exit fades, revealing the page for S5's depth ghost */
          o = i < S.screens.length - 1 ? (go >= 1 ? 0 : 1) : 1;   // last screen stays whole; S5's navy frost + the phone's own dissolve take it from here
        }
        const bob = Math.sin(TAU * t / 3.4 + i * 1.7);
        s.el.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
        V.vis(s.el, o);
        s.plate.style.transform = `translate3d(${px.toFixed(2)}px,${(bob * 3).toFixed(2)}px,0)`;
        if (s.tile) s.tile.style.transform = `translate3d(${tx.toFixed(2)}px,${(-bob * 2).toFixed(2)}px,0)`;
      });

      /* ── card shell: springs in at 18.5, stays (hops 7 px on each swap pop), lifts away with the scene exit ── */
      const cardPar = parallax(own, 150, 1.25, 540, 1520);
      const dIn = t - CARD_T, sp0 = spring(dIn, 190, 20);
      let so = p(t, CARD_T, CARD_T + 0.25, ease.out), sy = (1 - sp0) * 22, ss = 0.95 + 0.05 * sp0;
      const qx = p(t, T1, T1 + W, ease.inOut);                 // lingers through the beat (T=25 keeps a readable anchor), lifts away over the 12-frame window
      so *= 1 - qx; sy += -qx * 34;
      SWAPS.forEach((Sw) => { const d = t - Sw; if (d > 0) sy -= 7 * (d / 0.08) * Math.exp(1 - d / 0.08); });
      S.shell.style.transformOrigin = '50% 50%';
      xf(S.shell, { x: cardPar.dx, y: sy + cardPar.dy, s: ss });
      V.vis(S.shell, so);

      /* brand tint + pager follow the swap windows (same 12 frames as the screen) */
      const sw = SWAPS.map((Sw) => p(t, Sw - W, Sw + W));
      const wts = [1 - sw[0], sw[0] * (1 - sw[1]), sw[1]];
      S.tints.forEach((e, i) => V.vis(e, wts[i]));
      S.dots.forEach((e, j) => {
        const w = wts[j];
        e.style.width = (12 + 24 * w).toFixed(2) + 'px';
        e.style.background = `rgba(${Math.round(lerp(248, 212, w))},${Math.round(lerp(250, 175, w))},${Math.round(lerp(252, 55, w))},${(0.28 + 0.72 * w).toFixed(3)})`;
      });

      /* content rows: old one leaves (ease.in, 5 f) and the new one lands (ease.out) one frame before the centre, so the two
         never overlap as double-exposed text and the glass shell never goes empty */
      S.rows.forEach((c, i) => {
        const qIn = i === 0 ? 1 : p(t, SWAPS[i - 1] - 1 / 30, SWAPS[i - 1] + W, ease.out);
        const qOut = i < SWAPS.length ? p(t, SWAPS[i] - W, SWAPS[i] - 1 / 30, ease.in) : 0;
        c.el.style.transform = `translate3d(${(((1 - qIn) - qOut) * SLIDE).toFixed(2)}px,0,0)`;
        V.vis(c.el, qIn * (1 - qOut));
        if (i === 0) {                                       /* first card: logo / name / line staggered 0.083 s */
          const st = (k) => p(t, CARD_T + 0.083 * k, CARD_T + 0.083 * k + 0.3, ease.out);
          [[c.logo, 0], [c.nm, 1], [c.ln, 2]].forEach(([e, k]) => { const q = st(k); e.style.opacity = String(+q.toFixed(4)); e.style.transform = `translate3d(0,${((1 - q) * 18).toFixed(2)}px,0)`; });
        } else {
          [c.logo, c.nm, c.ln].forEach((e) => { e.style.opacity = '1'; e.style.transform = 'none'; });
        }
      });

      /* ── pill ── */
      const pillPar = parallax(own, 210, 1.3, 760, 308);
      const pIn = t - PILL_T;
      const sp = spring(pIn, 200, 18);
      let po = p(t, PILL_T, PILL_T + 0.2, ease.out);
      let py = (1 - sp) * 16, ps = 0.9 + 0.1 * sp;
      const pq = p(t, T1, T1 + W, ease.inOut);
      po *= 1 - pq; py += -pq * 26;
      S.pill.el.style.transformOrigin = '100% 50%';
      xf(S.pill.el, { x: pillPar.dx, y: py + pillPar.dy, s: ps });
      V.vis(S.pill.el, po);
      /* spark strokes itself, then holds */
      const sd = p(t, PILL_T + 0.08, PILL_T + 0.58, ease.inOut);
      S.pill.sparkPath.style.strokeDashoffset = (100 * (1 - sd)).toFixed(2);
      S.pill.sparkPath.style.fill = `rgba(212,175,55,${(0.22 * p(t, PILL_T + 0.45, PILL_T + 0.8, ease.out)).toFixed(3)})`;
      /* typing + caret (solid while typing, blink afterwards: function of t, 0.25 s half-period) */
      const prog = typeProg(t);
      S.pill.ty.textContent = V.typed(NAME, prog);
      const typing = t >= TYPE_A && t < TYPE_B;
      const blinkOn = typing || (Math.floor(t * 4 + 1e-6) % 2 === 0);
      S.pill.cr.style.opacity = blinkOn ? '1' : '0';
    },
  });
})();
