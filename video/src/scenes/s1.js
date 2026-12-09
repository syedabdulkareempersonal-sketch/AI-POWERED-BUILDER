/* ══════════════════════════════════════════════════════════════════════════
   Scene 1 — "Say hello"  (0 – 4 s)

   timeline (s)
   0.10-0.90  phone slides up from +1500 px; first contact ~0.91, one tiny spring overshoot (14 px) that peaks at ~1.10, so the
              1.00 settle thump lands while the phone is compressing into its seat
   0.75-1.05  URL lens (glass, 2 lines, 48 px) slides in above the phone
   0.95-1.25  connector line draws lens -> address bar
   1.00       settle contact: shock ring behind phone, address-bar focus ring, lens kick, caret starts blinking
   1.00-1.60  URL typed (eased) in the address bar AND in the lens, same characters
   1.60       enter: caret off, padlock closes, loader appears, blue progress line starts
   1.60-1.95  SK loader ring fills / percent counts 0->100 (ease.out)
   1.80-2.12  lens + connector leave
   1.95-2.15  loader fades; page already underneath
   2.00-2.55  hero reveal in the phone: status, title, sub, CTA, robot (+ everything below) — staggered 0.083 s
   2.00       NAME in (word masks, 0.083 stagger)   2.00-2.25 site nav fades in
   2.50       ROLE lines in (3 × 0.083 stagger)
   3.00       SLOGAN in
   2.90-3.00  real hero strip takes over from the reveal bands (pixel-identical, verified)
   3.80-4.01  hero text exits as one group (all start 3.80; slogan 0.15 s, roles 0.18 s, name 0.21 s; slide up 24 px + fade) -> clean at the T=4 hit
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.CONFIG;
  const { p, ease, clamp, lerp, el, vis, xf, css, typed } = V;
  const ST = 1 / 12;                                   // 0.083 s stagger (2.5 frames)
  const SWAP = 3.0;                                    // reveal bands -> real hero strip
  const KICK = (dt, peak) => (dt <= 0 ? 0 : (dt / peak) * Math.exp(1 - dt / peak));   // 0 -> 1 -> 0 impulse

  /* ───────── layout (stage px) ───────── */
  const LENS = { x: 60, y: 232, w: 960, h: 192 };
  const NAME = { y: 206 }, ROLE_Y = 322, ROLE_H = 58, SLOG_Y = 516;   // stack optically centred between the caption pill (bottom 184) and the phone rim (top 612)
  const BAR = { sx: 170, sy: 62 };                     // connector target on the address bar (phone-screen coords): left of the island
  const URL_AVAIL = 440;                               // visible width of the address-bar text field (css px)

  /* ───────── css ───────── */
  const CSS = `
  /* lens */
  .s1-lens{position:absolute;left:${LENS.x}px;top:${LENS.y}px;width:${LENS.w}px;height:${LENS.h}px;border-radius:64px;background:rgba(15,23,42,.72);
    box-shadow:0 30px 80px rgba(2,6,23,.55),inset 0 1px 0 rgba(248,250,252,.10)}
  .s1-lens .ln{position:absolute;left:36px;height:64px;font:600 48px/64px var(--body);letter-spacing:-.02em;color:#F8FAFC;white-space:nowrap}
  .s1-lens .ln.a{top:32px}.s1-lens .ln.b{top:96px}
  .s1-lens .cur{display:inline-block;width:4px;height:44px;margin-left:3px;border-radius:2px;background:#D4AF37;vertical-align:-9px}
  .s1-lock{position:absolute;left:852px;top:28px;width:72px;height:72px;border-radius:36px;display:grid;place-items:center}
  .s1-lock svg{display:block;overflow:visible}
  /* hero text */
  .s1-t{position:absolute;left:60px;width:960px}
  .s1-name{display:flex;gap:.27em;height:100px;font:800 92px/100px var(--head);letter-spacing:-.032em;color:#fff}
  .s1-name .m,.s1-role .m,.s1-slog .m{display:block;overflow:hidden;padding:12px 6px 16px 0;margin:-12px -6px -16px 0}
  .s1-name .m i,.s1-role .m i,.s1-slog .m i{display:block;font-style:normal;white-space:nowrap}
  .s1-role{display:flex;align-items:center;height:${ROLE_H}px;font:700 52px/${ROLE_H}px var(--head);letter-spacing:-.012em;color:rgba(248,250,252,.9)}
  .s1-role .dot{flex:none;width:14px;height:14px;margin-right:22px;border-radius:50%;background:#D4AF37;box-shadow:0 0 18px rgba(212,175,55,.5)}
  .s1-slog{height:64px;font:700 56px/64px var(--head);letter-spacing:-.015em;color:#D4AF37}
  .s1-sglow{position:absolute;left:-60px;top:-34px;width:900px;height:132px;background:radial-gradient(closest-side,rgba(212,175,55,.13),rgba(212,175,55,0) 100%)}   /* unclipped glow behind the masked slogan */
  /* phone-side bits */
  .s1-focus{position:absolute;left:17px;top:57px;width:574px;height:78px;border-radius:39px;border:2.5px solid rgba(3,105,161,.95);box-shadow:0 0 26px rgba(3,105,161,.55),inset 0 0 14px rgba(3,105,161,.25)}
  .s1-start{position:absolute;inset:0;background:radial-gradient(70% 38% at 50% 58%,rgba(3,105,161,.13),rgba(3,105,161,0) 100%)}
  .s1-ph{position:absolute;left:0;top:0;height:68px;font:500 21px/68px var(--body);color:rgba(248,250,252,.42);white-space:nowrap}
  #bar .url{-webkit-mask-image:none}
  /* site loader (rebuilt from ref/css/v2.css .loader) — laid out in site css px, scaled to the phone screen */
  .s1-loader{position:absolute;inset:0;background:#0d0e11;overflow:hidden}
  .s1-ld{position:absolute;left:0;top:0;width:390px;height:${(1298 / V.PHONE.k).toFixed(3)}px;transform-origin:0 0;display:grid;place-content:center;justify-items:center;gap:22px;padding-top:${(130 / V.PHONE.k).toFixed(2)}px;color:#e0ba5c}
  .s1-ld .mark{position:relative;width:120px;height:120px;display:grid;place-items:center;font:600 30px/1 var(--head);letter-spacing:.02em;color:#faecc2}
  .s1-ld .mark svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg);color:#e0ba5c}
  .s1-ld .nm{overflow:hidden;font:500 13px/1.4 var(--body);letter-spacing:.24em;text-transform:uppercase;color:#8c877c}
  .s1-ld .nm span{display:inline-block}
  .s1-ld .ct{font:500 13px/1 var(--body);letter-spacing:.16em;color:#8c877c;font-variant-numeric:tabular-nums}
  /* hero reveal bands (inside the page strip) */
  .s1-band{position:absolute;left:0;overflow:hidden;width:390px}
  .s1-band img{left:0;width:390px}
  `;

  /* ───────── state ───────── */
  const S = {};
  const BANDS = [   // css-px rows of the hero segment, cut inside flat background gaps
    { id: 'status', y0: 0,   y1: 176,  t0: 2.0 },
    { id: 'title',  y0: 176, y1: 296,  t0: 2.0 + ST },
    { id: 'sub',    y0: 296, y1: 398,  t0: 2.0 + 2 * ST },
    { id: 'cta',    y0: 398, y1: 468,  t0: 2.0 + 3 * ST },
    { id: 'rest',   y0: 468, y1: 1621, t0: 2.0 + 4 * ST },   // robot + deck + stats (only the robot top is on screen in S1)
  ];

  /* ───────── motion ───────── */
  const SLIDE = 1500;
  function slideOffset(t) {
    if (t >= 1.9) return 0;
    let o = SLIDE * (1 - V.spring(t - 0.10, 32, 9.4));       // spring k32 c9.4 (z≈.83): first contact 0.91, ~14 px overshoot peaking ~1.10 (thump at 1.00 lands mid-compression), <2 px by 1.6
    o *= 1 - p(t, 1.4, 1.9, ease.inOut);                  // residual (<6 px) melts to exactly 0 by 1.9
    return o;
  }

  function mk(tag, cls, text) { return el(tag, { cls, text }); }

  V.scene({
    id: 1,

    /* ───────── DOM ───────── */
    init(ctx) {
      css(CSS);
      const PH = V.PHONE, k = PH.k;
      const hero = V.page.imgs.hero;
      S.hero = hero;
      S.barUrl = document.getElementById('bar-url');
      S.barCaret = document.getElementById('bar-caret');
      S.barProg = document.getElementById('bar-prog');
      S.barUrl.style.display = 'inline-block';
      S.barCaret.style.display = 'inline-block';
      S.barUrl.style.verticalAlign = 'top';
      const urlBox = S.barUrl.parentElement; S.urlBox = urlBox;
      S.ph = mk('span', 's1-ph', 'Search or enter website'); urlBox.appendChild(S.ph);

      /* ---- back layer: halo + contact shock-ring ---- */
      S.halo = el('div', { style: 'position:absolute;left:0;top:0;width:1100px;height:1100px;background:radial-gradient(closest-side,rgba(3,105,161,.30),rgba(3,105,161,.10) 55%,rgba(3,105,161,0) 100%)' });
      S.shock = el('div', { style: 'position:absolute;left:0;top:0;width:640px;height:1330px;border-radius:96px;border:4px solid rgba(3,105,161,.9);box-shadow:0 0 60px rgba(3,105,161,.35);transform-origin:50% 50%' });
      ctx.back.append(S.halo, S.shock);

      /* ---- screen layer: new-tab start, focus ring, loader ---- */
      S.start = el('div', { cls: 's1-start' });
      S.focus = el('div', { cls: 's1-focus' });
      const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ring.setAttribute('viewBox', '0 0 120 120');
      ring.innerHTML = '<circle class="rg" cx="60" cy="60" r="52" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="327" stroke-dashoffset="327"/>';
      S.ldRing = ring.firstChild;
      S.ldNm = el('span', { text: C.name });
      S.ldNum = el('span', { text: '0' });
      S.ldIn = el('div', { cls: 's1-ld', style: `transform:scale(${k})` },
        el('div', { cls: 'mark' }, ring, el('span', { text: 'SK' })),
        el('p', { cls: 'nm' }, S.ldNm),
        el('p', { cls: 'ct' }, S.ldNum, '%'));
      S.loader = el('div', { cls: 's1-loader' }, S.ldIn);
      ctx.screen.append(S.start, S.focus, S.loader);

      /* ---- front layer: URL lens + connector ---- */
      const mkLine = (cls) => { const t = el('span'); const c = el('i', { cls: 'cur' }); return { box: el('div', { cls: 'ln ' + cls }, t, c), t, c }; };
      S.l1 = mkLine('a'); S.l2 = mkLine('b');
      const lockSvg = '<svg width="34" height="40" viewBox="0 0 20 24" fill="none" stroke="#10B981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="10" width="14" height="11" rx="3"/><path class="sh" d="M6 10V7a4 4 0 0 1 8 0v3"/></svg>';
      S.lock = el('div', { cls: 's1-lock', html: lockSvg, style: 'background:rgba(16,185,129,.12);box-shadow:inset 0 0 0 1.5px rgba(16,185,129,.38)' });
      S.shackle = S.lock.querySelector('.sh');
      S.lens = el('div', { cls: 's1-lens' }, S.l1.box, S.l2.box, S.lock);
      S.lens.style.backdropFilter = S.lens.style.webkitBackdropFilter = 'blur(22px)';
      S.lens.style.border = '1px solid rgba(248,250,252,.14)';

      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', '1080'); svg.setAttribute('height', '1920'); svg.setAttribute('viewBox', '0 0 1080 1920');
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
      const mkp = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const a in attrs) e.setAttribute(a, attrs[a]); svg.appendChild(e); return e; };
      S.cGlow = mkp('path', { fill: 'none', stroke: 'rgba(3,105,161,.38)', 'stroke-width': 9, 'stroke-linecap': 'round', pathLength: 1 });
      S.cLine = mkp('path', { fill: 'none', stroke: 'rgba(248,250,252,.82)', 'stroke-width': 2.5, 'stroke-linecap': 'round', pathLength: 1 });
      S.cDot0 = mkp('circle', { r: 6, fill: '#F8FAFC' });
      S.cDot1 = mkp('circle', { r: 7, fill: '#0369A1', stroke: '#F8FAFC', 'stroke-width': 2.5 });
      S.cPing = mkp('circle', { r: 14, fill: 'none', stroke: '#0369A1', 'stroke-width': 3 });
      S.conn = svg;

      /* ---- hero text ---- */
      const words = C.name.split(' ');
      S.nameBox = el('div', { cls: 's1-t', style: `top:${NAME.y}px` });
      const nm = el('div', { cls: 's1-name' }); S.nameW = [];
      words.forEach((w) => { const i = el('i', { text: w }); nm.appendChild(el('span', { cls: 'm' }, i)); S.nameW.push(i); });
      S.nameBox.appendChild(nm);
      S.roleBox = el('div', { cls: 's1-t', style: `top:${ROLE_Y}px;height:${ROLE_H * 3}px` });
      S.roles = C.roles.map((r, i) => {
        const dot = el('i', { cls: 'dot' }); const tx = el('i', { text: r });
        const row = el('div', { cls: 's1-role', style: `position:absolute;left:0;top:${i * ROLE_H}px` }, dot, el('span', { cls: 'm' }, tx));
        S.roleBox.appendChild(row); return { row, dot, tx };
      });
      S.slogBox = el('div', { cls: 's1-t', style: `top:${SLOG_Y}px` });
      S.slogI = el('i', { text: C.slogan });
      S.slogBox.append(el('div', { cls: 's1-sglow' }), el('div', { cls: 's1-slog' }, el('span', { cls: 'm' }, S.slogI)));
      ctx.root.append(S.lens, svg, S.nameBox, S.roleBox, S.slogBox);

      /* ---- reveal bands inside the page strip (same coordinate space as the real hero image) ---- */
      const inner = document.getElementById('page-inner');
      const hy = V.page.anchors.hero || 0, hh = V.page.heights.hero;
      S.wrap = el('div', { style: `position:absolute;left:0;top:${hy}px;width:390px;height:${hh}px` });
      // underlay = the site's own hero background (flat #111216 + .hero__glow: 507x700 radial gold glow, closest-side, transparent 70%, opacity .55,
      // centred on x=195, top -10 % of the hero), so partly-faded slices never show a lit rectangle on a flat field
      S.under = el('div', { style: `position:absolute;left:0;top:0;width:390px;height:${hh}px;background:#111216;overflow:hidden` },
        el('div', { style: `position:absolute;left:${195 - 253.5}px;top:${(-0.1 * hh).toFixed(1)}px;width:507px;height:700px;opacity:.55;background:radial-gradient(closest-side,rgba(224,186,92,.26),rgba(0,0,0,0) 70%)` }));
      S.wrap.appendChild(S.under);
      S.bands = BANDS.map((b) => {
        const img = el('img', { attrs: { alt: '' } }); img.src = hero.src; img.style.top = (-b.y0) + 'px'; img.style.height = hh + 'px';
        const box = el('div', { cls: 's1-band', style: `top:${b.y0}px;height:${b.y1 - b.y0}px` }, img);
        S.wrap.appendChild(box); return Object.assign({ box }, b);
      });
      inner.appendChild(S.wrap);
    },

    /* ───────── per-frame ───────── */
    frame(t, ctx) {
      const PH = V.PHONE, k = PH.k;
      const pose = V.state.pose;

      /* ===== SHARED: address bar (correct for every t) ===== */
      const typedP = p(t, 1.0, 1.6, ease.inOut);
      const str = typed(C.url, typedP);
      if (S.barUrl.textContent !== str) S.barUrl.textContent = str;
      const blink = (Math.floor(t / 0.25 + 1e-9) % 2) === 0;
      const caretOn = t >= 1.0 && t < 1.6 && blink;
      S.barCaret.style.visibility = caretOn ? 'visible' : 'hidden';
      S.ph.style.opacity = str.length === 0 ? String(+p(t, 0.5, 0.9, ease.out).toFixed(3)) : '0';
      // field scrolls so the caret stays in view while typing, then eases back to the start after enter
      const w = S.barUrl.offsetWidth;
      const off = Math.max(0, w + 6 - URL_AVAIL) * (1 - p(t, 1.6, 1.95, ease.inOut));
      const tx = `translate3d(${(-off).toFixed(2)}px,0,0)`;
      S.barUrl.style.transform = tx; S.barCaret.style.transform = tx;
      const maskOn = t >= 1.6 && off < 0.5 && w > URL_AVAIL;
      S.urlBox.style.webkitMaskImage = maskOn ? 'linear-gradient(90deg,#000 0,#000 calc(100% - 44px),rgba(0,0,0,0) 100%)' : 'none';
      // progress line: fills 1.60-2.00 then fades
      S.barProg.style.width = (564 * p(t, 1.6, 2.0, ease.out)).toFixed(2) + 'px';
      S.barProg.style.opacity = String(+(t < 1.6 ? 0 : 1 - p(t, 2.0, 2.2, ease.inOut)).toFixed(3));

      /* ===== SHARED: hero reveal bands / real strip ===== */
      // the real strip image is revealed UNDER the finished bands at SWAP-0.1, then the bands (+underlay) fade out over 3 frames:
      // bands and strip differ only by sub-pixel resampling, so the hand-over is invisible
      S.hero.style.visibility = t >= SWAP - 0.1 ? 'visible' : 'hidden';
      const wrapO = t < 1.9 ? 0 : 1 - p(t, SWAP - 0.1, SWAP, ease.inOut);
      V.vis(S.wrap, wrapO);
      S.wrap.style.display = wrapO <= 0 ? 'none' : 'block';
      if (wrapO > 0) {
        for (const b of S.bands) {
          const q = p(t, b.t0, b.t0 + 0.55, ease.out), o = p(t, b.t0, b.t0 + 0.4, ease.out);
          b.box.style.top = (b.y0 + 28 * (1 - q)).toFixed(2) + 'px';        // top (not transform): stays in the strip's own raster layer, so the settled bands match the real strip
          V.vis(b.box, o);
        }
      }

      if (!ctx.active) return;

      /* ===== back layer ===== */
      const presence = p(t, 0.12, 0.7, ease.out);
      S.halo.style.transform = `translate3d(${(pose.x - 550).toFixed(1)}px,${(Math.min(pose.y, 1130) - 550).toFixed(1)}px,0)`;   // light arrives before the phone; never below y 1680
      V.vis(S.halo, presence * (1 - p(t, 3.8, 4.2, ease.inOut)));   // gone exactly at 4.2 (scene's back layer is dropped there: no pop)
      const sp = p(t, 1.0, 1.6, ease.outQuart);                           // contact shock ring
      // ring leaves the phone outline: wider than tall so its bottom stays above the safe line (y 1688)
      S.shock.style.transform = `translate3d(${(pose.x - 320).toFixed(2)}px,${(pose.y - 665).toFixed(2)}px,0) scale(${(0.78 * (1 + 0.15 * sp)).toFixed(4)},${(0.78 * (1 + 0.06 * sp)).toFixed(4)})`;
      V.vis(S.shock, t < 1.0 ? 0 : 0.55 * (1 - p(t, 1.0, 1.6, ease.out)));

      /* ===== screen layer: start page, focus ring, loader ===== */
      V.vis(S.start, 1 - p(t, 1.6, 1.8, ease.inOut));
      const fIn = p(t, 1.0, 1.15, ease.out), fOut = p(t, 1.6, 1.8, ease.in);
      V.vis(S.focus, fIn * (1 - fOut) * (0.75 + 0.25 * KICK(t - 1.0, 0.12)));
      const lp = p(t, 1.6, 1.95, ease.out);
      const lo = p(t, 1.6, 1.8, ease.inOut) * (1 - p(t, 1.95, 2.15, ease.inOut));
      V.vis(S.loader, lo);
      S.ldRing.style.strokeDashoffset = (327 * (1 - lp)).toFixed(2);
      const pct = String(Math.round(lp * 100));
      if (S.ldNum.textContent !== pct) S.ldNum.textContent = pct;
      S.ldNm.style.transform = `translate3d(0,${(110 * (1 - p(t, 1.6, 1.95, ease.outQuart))).toFixed(2)}%,0)`;
      S.ldIn.style.transform = `scale(${(k * (1 + 0.04 * p(t, 1.95, 2.15, ease.in))).toFixed(5)})`;   // loader leans out as it fades

      /* ===== front layer: URL lens ===== */
      const lensIn = p(t, 0.75, 1.05, ease.out), lensOut = p(t, 1.72, 2.04, ease.inOut);
      const kick = KICK(t - 1.0, 0.07);
      const lo2 = lensIn * (1 - lensOut);
      xf(S.lens, { y: (1 - lensIn) * -30 - lensOut * 22 + kick * 3, s: 1 + 0.015 * (1 - lensIn) + 0.010 * kick });   // never below 1.0: the 48 px text must stay >= 48 px as rendered
      V.vis(S.lens, lo2);
      const n1 = C.urlLines[0].length;
      S.l1.t.textContent = str.slice(0, n1);
      S.l2.t.textContent = str.slice(n1);
      const typing = t >= 1.0 && t < 1.6 && blink;
      S.l1.c.style.display = (str.length <= n1 && typing) ? 'inline-block' : 'none';
      S.l2.c.style.display = (str.length > n1 && typing) ? 'inline-block' : 'none';
      // padlock: open while typing, shackle drops shut at enter
      const lk = p(t, 1.6, 1.78, (x) => ease.back(x, 1.4));
      S.shackle.style.transform = `translate3d(0,${(-4 * (1 - lk)).toFixed(2)}px,0)`;
      S.lock.style.opacity = String(+(0.55 + 0.45 * p(t, 1.0, 1.2, ease.out) + 0.0).toFixed(3));
      S.lock.style.boxShadow = `inset 0 0 0 1.5px rgba(16,185,129,${(0.30 + 0.35 * lk).toFixed(3)})`;

      // connector: lens bottom -> address bar (follows the real bar position every frame); retracts back up toward the lens
      const bp = V.screenToStage(BAR.sx, BAR.sy);
      const x0 = bp.x, y0 = LENS.y + LENS.h, y1 = bp.y - 6;
      const d = `M${x0.toFixed(2)} ${y0} L${x0.toFixed(2)} ${y1.toFixed(2)}`;
      S.cGlow.setAttribute('d', d); S.cLine.setAttribute('d', d);
      const draw = p(t, 0.95, 1.25, ease.inOut), undraw = p(t, 1.68, 1.92, ease.in);
      const dashOff = (1 - draw) + undraw;                                 // draws from the lens down to the bar, then retracts back toward the lens
      for (const e of [S.cGlow, S.cLine]) { e.setAttribute('stroke-dasharray', '1 1'); e.setAttribute('stroke-dashoffset', dashOff.toFixed(4)); }
      const cOp = draw > 0 && undraw < 1 ? 1 : 0;
      S.conn.style.opacity = String(cOp);
      S.cDot0.setAttribute('cx', x0.toFixed(2)); S.cDot0.setAttribute('cy', y0);
      S.cDot0.setAttribute('opacity', String(+(p(t, 0.95, 1.05, ease.out) * (1 - p(t, 1.7, 1.92, ease.in))).toFixed(3)));
      S.cDot1.setAttribute('cx', x0.toFixed(2)); S.cDot1.setAttribute('cy', y1.toFixed(2));
      const d1 = p(t, 1.18, 1.3, ease.out) * (1 - p(t, 1.7, 1.92, ease.in));
      S.cDot1.setAttribute('opacity', String(+d1.toFixed(3))); S.cDot1.setAttribute('r', (7 * (0.4 + 0.6 * d1)).toFixed(2));
      S.cPing.setAttribute('cx', x0.toFixed(2)); S.cPing.setAttribute('cy', y1.toFixed(2));
      const pg = p(t, 1.25, 1.65, ease.out);
      S.cPing.setAttribute('r', (8 + 22 * pg).toFixed(2));
      S.cPing.setAttribute('opacity', String(+((t < 1.25 ? 0 : 0.7 * (1 - pg)) * (1 - p(t, 1.7, 1.92, ease.in))).toFixed(3)));

      /* ===== front layer: hero text ===== */
      // exit: bottom -> top so each tier clears before the rising phone reaches it
      const exit = (t0, d) => p(t, t0, t0 + d, ease.in), exitO = (t0, d) => 1 - p(t, t0, t0 + d, ease.inOut);
      const eS = 3.80, eR = 3.80, eN = 3.80;                      // one group, one start (no 1-frame stagger); the cascade comes from the durations:
      const dS = 0.15, dR = 0.18, dN = 0.21;                    // slogan (nearest the rising phone) clears first, name last; fully gone by 4.01, i.e. clean at the T=4 hit
      // name — word masks rise, stagger 0.083
      S.nameW.forEach((wEl, i) => {
        const t0 = 2.0 + i * ST;
        wEl.style.transform = `translate3d(0,${(112 * (1 - p(t, t0, t0 + 0.6, ease.outQuart))).toFixed(2)}%,0)`;
      });
      xf(S.nameBox, { y: -24 * exit(eN, dN) }); V.vis(S.nameBox, exitO(eN, dN) * p(t, 1.99, 2.0, ease.out));
      // roles
      S.roles.forEach((r, i) => {
        const t0 = 2.5 + i * ST;
        r.tx.style.transform = `translate3d(0,${(112 * (1 - p(t, t0, t0 + 0.55, ease.outQuart))).toFixed(2)}%,0)`;
        const bs = V.spring(t - t0 - 0.04, 320, 17);
        r.dot.style.transform = `scale(${clamp(bs, 0, 1.2).toFixed(3)})`;
        r.dot.style.opacity = String(+p(t, t0, t0 + 0.12, ease.out).toFixed(3));
      });
      xf(S.roleBox, { y: -24 * exit(eR, dR) }); V.vis(S.roleBox, exitO(eR, dR) * (t < 2.5 ? 0 : 1));
      // slogan
      S.slogI.style.transform = `translate3d(0,${(112 * (1 - p(t, 3.0, 3.6, ease.outQuart))).toFixed(2)}%,0)`;
      xf(S.slogBox, { y: -24 * exit(eS, dS) }); V.vis(S.slogBox, exitO(eS, dS) * (t < 3.0 ? 0 : 1));
    },

    /* ───────── rig state ───────── */
    pose(t) { const u = clamp((t - 2.8) / 1.0), fl = Math.pow(Math.sin(Math.PI * u), 2);   // 10 px float during the hero hold (zero at 2.8 and 3.8 = boundary table exact)
      return { x: 540, y: 1130 + slideOffset(t) - 10 * fl, s: 0.78, rx: 0, ry: 0, rz: 0, o: 1 }; },
    page(t) { return { y: 0, z: 1, fx: 0.5, fy: 0.5, bar: 1, navO: p(t, 2.0, 2.25, ease.out) }; },

    sfx: [
      { t: 0.15, type: 'whoosh', dir: 'up', dur: 0.5 },     // phone slides up
      { t: 0.75, type: 'pop' },                              // URL lens appears
      { t: 1.70, type: 'count' }, { t: 1.80, type: 'count' }, { t: 1.90, type: 'count' },   // loader percent
      { t: 3.80, type: 'slide', dir: 'up', dur: 0.25 },      // hero text lifts away
    ],
  });
})();
