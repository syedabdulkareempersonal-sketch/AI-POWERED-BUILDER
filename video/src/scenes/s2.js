/* ══════════════════════════════════════════════════════════════════════════
   Scene 2 — "What I've worked on"  (4.0 → 11.0 s)

   Timeline (t → event)
     4.20        steady state in: pose {540,1000,1}, page y 0, bar 1
     4.35-5.65   auto-scroll #1  hero → Services row 05 "Digital Marketing & Ads" (smoothstep, zero end-velocity)
     4.40-4.90   browser bar collapses (page.bar 1→0)
     5.00        callout "Google Ads"       (L)  slides/pops in · icon strokes in 0.4 s · gold underline draws
     5.55-5.90   focus ring (#10B981) draws around the real service row; leader ticks in 5.70 / 5.95
     5.75        callout "Meta Ads"         (R)
     5.65-6.25   hold on Services
     6.25-7.05   auto-scroll #2  Services → Marketing channel tabs (the SEO tab lands right where the SEO pill hangs)
     6.50        callout "SEO"              (L)  hooks on the SEO tab's edge
     6.90-7.20   focus ring draws on the SEO tab
     7.25        callout "Content strategy" (R)  ring glides SEO → Content & Copy (7.25-7.60); the site's real
                 "Content & Copy" capture crossfades over the default marketing capture (7.30-7.55)
     7.05-8.10   hold on the tabs
     8.10-9.40   auto-scroll #3  Marketing panel → About badge
     8.25-9.00   phone pulls back {540,860,.80} (ease.inOut) + whoosh
     8.50 8.75 9.00 9.25 9.50   industry chips pop (bubble spring .85→1, label fades in 0.04 s behind)
     9.40-9.95   slow crawl on About
     9.95-10.80  auto-scroll #4  About → end of About / "Selected work" heading  (y = work − 120)
     10.80-11.20 chips slide down 24 px + fade (≤ 12 f), never below y 1688 (tray rows y 1452-1540 / 1560-1648)

   Pills: parallax 1.2× the phone's motion; every callout leaves again 1.25 s after it entered (0.25 s exit) → max 2 callouts at once.
   Status-bar cover (#111216, 62 px, inside ctx.screen) hides page content that scrolls under the clock / island once the bar collapses.
   Everything is a pure function of t.  Shared DOM touched: only an extra <img> + <div> inside #page-inner
   (Content & Copy capture + opaque #111216 underlay for the default capture's extra 69 px).
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.CONFIG, K = V.PHONE.k;
  const { clamp, lerp, ease, p } = V;
  const T_IN = 4.2, T_OUT = 10.8;

  /* ───────── timeline constants (all discrete events sit on the 0.25 s grid; strokes on 0.083 s) ───────── */
  const TL = {
    scroll1: [4.35, 5.65], hold1: [5.65, 6.25], scroll2: [6.25, 7.05], hold2: [7.05, 8.10],
    scroll3: [8.10, 9.40], hold3: [9.40, 9.95], scroll4: [9.95, 10.80],
    bar: [4.4, 4.9],
    pull: [8.25, 9.0],
    callouts: [5.0, 5.75, 6.5, 7.25],
    chips: [8.5, 8.75, 9.0, 9.25, 9.5],
    chipsOut: [10.8, 11.2],
  };
  const PILL_OUT0 = 1.25, PILL_OUT = 0.25;   // exit starts 1.25 s after the entrance and takes 0.25 s: pill N is gone exactly when pill N+2 enters → never more than 2 callouts at once

  /* ───────── scroll targets (site CSS px, from the real captures' rects) ───────── */
  let _tg = null;
  function targets() {
    if (_tg) return _tg;
    const S = V.page.abs('services'), M = V.page.abs('marketing'), A = V.page.abs('about'), W = V.page.abs('work');
    const fall = (id, y, h) => ({ x: 19.5, y: V.page.abs(id, y), w: 351, h });
    const row5 = V.page.rect('services', 'rows.4') || fall('services', 817, 112);
    const tab0 = V.page.rect('marketing', 'tabs.0') || fall('marketing', 892, 79);
    const tab4 = V.page.rect('marketing', 'tabs.4') || fall('marketing', 1264, 79);
    // page y that puts absolute strip point `absY` at screen y `sy` (browser bar collapsed → page top offset 56)
    const at = (absY, sy) => absY - (sy - 56) / K;
    _tg = {
      S, M, A, W, row5, tab0, tab4,
      y1: at(row5.y + row5.h / 2, 520),
      y2: at((tab0.y + tab4.y + tab4.h) / 2, 600),
      y3: A + 60,
      y4: W - 120,
    };
    return _tg;
  }

  /* cubic Hermite through keys [t, y, v] (v = css px / s). All junctions here use v = 0 → each segment is a smoothstep. */
  function herm(t, keys) {
    const n = keys.length;
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 1; while (keys[i][0] < t) i++;
    const [t0, y0, v0] = keys[i - 1], [t1, y1, v1] = keys[i];
    const h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * h * v0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * h * v1;
  }
  function scrollY(t) {
    const g = targets();
    return herm(t, [
      [TL.scroll1[0], 0, 0], [TL.scroll1[1], g.y1, 0],
      [TL.hold1[1], g.y1, 0],
      [TL.scroll2[1], g.y2, 0],
      [TL.hold2[1], g.y2, 0],
      [TL.scroll3[1], g.y3, 0],
      [TL.hold3[1], g.y3 + 50, 110],                // About: slow crawl over the badge, then ease out to the end
      [TL.scroll4[1], g.y4, 0],
    ]);
  }
  function poseAt(t) {
    const u = clamp((t - T_IN) / (T_OUT - T_IN));
    const pb = t >= TL.pull[0] + 1.5 ? 1 : V.spring(t - TL.pull[0], 100, 20);   // critically damped (k=100, c=2*sqrt(k)): from rest, clears the chip tray before chip #1 pops; residual at 10.8 is ~1e-10
    // very slow parallax drift, exactly 0 at 4.2 and 10.8
    const dx = 5 * Math.sin(Math.PI * u), dy = 3 * Math.sin(2 * Math.PI * u);
    return { x: 540 + dx, y: lerp(1000, 860, pb) + dy, s: lerp(1, 0.8, pb) };
  }
  const pageAt = (t) => ({ y: scrollY(t), z: 1, bar: V.track(t, [[TL.bar[0], 1], [TL.bar[1], 0]]) });

  /* page point → stage px for ANY t (same maths as V.pageToStage, but from explicit state: no hit-pulse, order-independent) */
  function stageAt(px, py, t) {
    const pg = Object.assign({}, V.DEF_PAGE, pageAt(t)), ps = Object.assign({}, V.DEF_POSE, poseAt(t));
    const q = V.pageToScreen(px, py, pg), P = V.PHONE;
    return { x: ps.x + ps.s * (16 + q.x - P.w / 2), y: ps.y + ps.s * (16 + q.y - P.h / 2) };
  }

  /* ───────── SVG icons (24×24, drawn with stroke-dash; every path uses pathLength=1) ───────── */
  const ICONS = {
    target: ['<circle cx="12" cy="12" r="9.2"/>', '<circle cx="12" cy="12" r="4.9"/>', '<circle cx="12" cy="12" r="0.9"/>'],
    infinity: ['<path d="M12 12c-1.9-2.5-3.4-4-5.3-4a4 4 0 1 0 0 8c1.9 0 3.4-1.5 5.3-4zm0 0c1.9 2.5 3.4 4 5.3 4a4 4 0 1 0 0-8c-1.9 0-3.4 1.5-5.3 4z"/>'],
    search: ['<circle cx="10.5" cy="10.5" r="6.6"/>', '<path d="M15.4 15.4 20.6 20.6"/>'],
    pen: ['<path d="M4 20l1.1-4.3L16.4 4.4a2.2 2.2 0 0 1 3.2 3.2L8.3 18.9z"/>', '<path d="M14.4 6.4l3.2 3.2"/>'],
  };
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
  const setDraw = (e, pr) => { pr = clamp(pr); e.style.strokeDashoffset = (1 - pr).toFixed(4); e.style.opacity = pr < 0.004 ? '0' : '1'; };

  /* ───────── CSS ───────── */
  V.css(`
  .s2-pill{position:absolute;display:flex;align-items:center;height:104px;padding:0 32px 0 20px;border-radius:52px;white-space:nowrap;
    background:rgba(15,23,42,.74);border:1px solid rgba(248,250,252,.16);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);
    box-shadow:0 30px 80px rgba(2,6,23,.55),inset 0 1px 0 rgba(248,250,252,.10);visibility:hidden;opacity:0}
  .s2-pill.two{height:auto;min-height:104px;padding:20px 32px 20px 20px;border-radius:72px}
  .s2-pill.two .tx{white-space:normal;width:min-content;line-height:1.08}
  .s2-pill.two .ul{bottom:-14px}
  .s2-pill .ico{flex:none;width:56px;height:56px;border-radius:50%;margin-right:16px;display:flex;align-items:center;justify-content:center;
    background:rgba(3,105,161,.34);border:1px solid rgba(248,250,252,.16)}
  .s2-pill .ico svg{width:34px;height:34px;fill:none;stroke:#F8FAFC;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;overflow:visible}
  .s2-pill .ico svg *{stroke-dasharray:1;stroke-dashoffset:1;opacity:0}
  .s2-pill .tx{position:relative;font:700 52px/1 var(--head);color:#fff;letter-spacing:-.02em}
  .s2-pill .ul{position:absolute;left:0;bottom:-18px;height:3px;width:100%;border-radius:2px;background:#D4AF37;transform-origin:0 50%;transform:scaleX(0)}
  .s2-lines{position:absolute;left:0;top:0;width:1080px;height:1920px;overflow:visible}
  .s2-lines path{fill:none;stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1;opacity:0}
  .s2-ring{position:absolute;left:0;top:0;width:608px;height:1298px;overflow:visible}
  .s2-ring path{fill:none;stroke-dasharray:1;stroke-dashoffset:1;opacity:0}
  .s2-rows{position:absolute;left:0;width:1080px;display:flex;justify-content:center;gap:14px}
  .s2-chip{position:relative;display:flex;align-items:center;height:88px;padding:0 24px 0 22px;white-space:nowrap;visibility:hidden;opacity:0;will-change:transform,opacity}
  .s2-chip .bg{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:44px;background:rgba(15,23,42,.80);border:2px solid #334155;box-shadow:0 18px 44px rgba(2,6,23,.5);will-change:transform,opacity}
  .s2-chip .in{position:relative;display:flex;align-items:center;will-change:transform,opacity}
  .s2-chip .dot{flex:none;width:16px;height:16px;border-radius:50%;background:#10B981;margin-right:16px;box-shadow:0 0 0 6px rgba(16,185,129,.16)}
  .s2-chip .lbl{font:600 48px/1 var(--body);color:#F8FAFC}
  `);

  /* ───────── scene state (DOM refs) ───────── */
  const S2 = { pills: [], chips: [], variant: null, under: null, ring: null, lines: null, cover: null };

  V.scene({
    id: 2,
    springIn: false,

    init(ctx) {
      /* variant capture (Content & Copy tab selected) + opaque underlay covering the default's extra bottom height */
      const inner = document.getElementById('page-inner');
      const man = V.page.manifest, M = V.page.abs('marketing');
      const seg = man && man.segments && man.segments['marketing-content'];
      if (seg && !seg.placeholder) {
        const under = V.el('div', { style: `position:absolute;left:0;width:390px;top:${M + seg.cssH}px;height:${Math.max(0, V.page.heights.marketing - seg.cssH)}px;background:#111216;opacity:0` });
        const img = V.el('img', { attrs: { alt: '', 'data-seg': 'marketing-content', src: 'assets/' + seg.file } });
        img.style.top = M + 'px'; img.style.height = seg.cssH + 'px'; img.style.opacity = '0';
        inner.appendChild(under); inner.appendChild(img);
        S2.variant = img; S2.under = under;
      }

      /* focus ring lives INSIDE the phone screen (page plane), leaders + pills live in front */
      const ring = svgEl('svg', { class: 's2-ring', viewBox: '0 0 608 1298' });
      const rGlow = svgEl('path', { pathLength: 1, stroke: 'rgba(16,185,129,.22)', 'stroke-width': 11 });
      const rLine = svgEl('path', { pathLength: 1, stroke: '#10B981', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
      const rFill = svgEl('path', { fill: 'rgba(16,185,129,.07)', stroke: 'none' });
      rFill.style.opacity = '0'; rFill.style.strokeDasharray = 'none';
      ring.appendChild(rFill); ring.appendChild(rGlow); ring.appendChild(rLine);
      ctx.screen.appendChild(ring);
      S2.ring = { rFill, rGlow, rLine };

      /* status-bar cover: once the browser bar collapses the page scrolls UNDER the clock / island / battery, and the site's text and
         images show through the transparent status bar.  A flat #111216 strip (the site's own background, 62 px = status bar + the 6 px above the floating nav pill, so no
         glyph slivers peek out) over the page plane, below the status icons, fades in with the collapse (bar 1→0) and hides it (core would clip #page at the page-top offset instead). */
      S2.cover = V.el('div', { style: 'position:absolute;left:0;top:0;width:608px;height:62px;background:#111216;opacity:0' });
      ctx.screen.appendChild(S2.cover);

      const lines = svgEl('svg', { class: 's2-lines', viewBox: '0 0 1080 1920' });
      ctx.root.appendChild(lines);
      S2.lines = lines;

      C.callouts.forEach((c, i) => {
        const side = i % 2 === 0 ? 'L' : 'R';
        const paths = (ICONS[c.icon] || ICONS.target);
        const svg = `<svg viewBox="0 0 24 24">${paths.map((d) => d.replace('<path', '<path pathLength="1"').replace('<circle', '<circle pathLength="1"')).join('')}</svg>`;
        const el = V.el('div', { cls: 's2-pill' + (c.text.length > 12 ? ' two' : '') });   // long labels wrap onto two lines
        el.innerHTML = `<span class="ico">${svg}</span><span class="tx">${c.text}<i class="ul"></i></span>`;
        ctx.root.appendChild(el);
        const lp = svgEl('path', { pathLength: 1, stroke: '#F8FAFC', 'stroke-width': 2.5, 'stroke-opacity': 0.9 });
        const dot = svgEl('circle', { r: 7, fill: '#10B981' });
        const halo = svgEl('circle', { r: 7, fill: 'none', stroke: '#10B981', 'stroke-width': 2 });
        dot.style.opacity = '0'; halo.style.opacity = '0';
        lines.appendChild(lp); lines.appendChild(halo); lines.appendChild(dot);
        S2.pills.push({ el, side, i, t: TL.callouts[i] != null ? TL.callouts[i] : 5 + 0.75 * i, ico: [...el.querySelectorAll('.ico svg *')], ul: el.querySelector('.ul'), lp, dot, halo });
      });

      /* industries chips — two flex rows, centred */
      const inds = C.industries;
      const split = Math.ceil(inds.length / 2) - (inds.length > 4 ? 0 : 0);
      const rows = [inds.slice(0, 2), inds.slice(2)];
      const rowTop = [1452, 1560];
      rows.forEach((arr, r) => {
        const row = V.el('div', { cls: 's2-rows', style: { top: rowTop[r] + 'px' } });
        arr.forEach((name) => {
          const bg = V.el('i', { cls: 'bg' }), inn = V.el('span', { cls: 'in' }, V.el('i', { cls: 'dot' }), V.el('span', { cls: 'lbl', text: name }));
          const chip = V.el('div', { cls: 's2-chip' }, bg, inn);
          row.appendChild(chip);
          S2.chips.push({ chip, bg, inn, dot: inn.firstChild });
        });
        ctx.root.appendChild(row);
      });
    },

    frame(t, ctx) {
      const g = targets();
      /* shared: Content & Copy capture crossfade (pure function of t; stays shown after) */
      const q = p(t, 7.30, 7.55, ease.inOut);
      if (S2.variant) { S2.variant.style.opacity = q.toFixed(4); S2.under.style.opacity = q.toFixed(4); }
      if (!ctx.active) return;
      S2.cover.style.opacity = clamp((1 - V.state.pageState.bar) * 3).toFixed(3);

      const pose = V.state.pose;
      const px = (pose.x - 540) * 1.2, py = (pose.y - 1000) * 1.2;   // overlay parallax: 1.2× the phone's motion

      /* ── focus ring (page plane) ── */
      {
        const m = p(t, 7.25, 7.60, ease.inOut);
        const r = (t < 6.6) ? g.row5 : { x: lerp(g.tab0.x, g.tab4.x, m), y: lerp(g.tab0.y, g.tab4.y, m), w: g.tab0.w, h: g.tab0.h };
        const prog = (t < 6.6) ? p(t, 5.55, 5.90, ease.out) * (1 - p(t, 6.20, 6.45, ease.in))
                               : p(t, 6.90, 7.20, ease.out) * (1 - p(t, 8.15, 8.40, ease.in));
        const pad = 9;
        const a = V.pageToScreen(r.x - pad, r.y - pad), b = V.pageToScreen(r.x + r.w + pad, r.y + r.h + pad);
        const x = a.x, y = a.y, w = b.x - a.x, h = b.y - a.y, rad = 22;
        const d = `M${(x + rad).toFixed(1)} ${y.toFixed(1)}H${(x + w - rad).toFixed(1)}A${rad} ${rad} 0 0 1 ${(x + w).toFixed(1)} ${(y + rad).toFixed(1)}V${(y + h - rad).toFixed(1)}A${rad} ${rad} 0 0 1 ${(x + w - rad).toFixed(1)} ${(y + h).toFixed(1)}H${(x + rad).toFixed(1)}A${rad} ${rad} 0 0 1 ${x.toFixed(1)} ${(y + h - rad).toFixed(1)}V${(y + rad).toFixed(1)}A${rad} ${rad} 0 0 1 ${(x + rad).toFixed(1)} ${y.toFixed(1)}Z`;
        const R = S2.ring;
        R.rLine.setAttribute('d', d); R.rGlow.setAttribute('d', d); R.rFill.setAttribute('d', d);
        setDraw(R.rLine, prog); setDraw(R.rGlow, prog * 0.9);
        R.rFill.style.opacity = String(clamp((prog - 0.6) / 0.4).toFixed(3));
      }

      /* ── callout pills + leaders ── */
      const L = layout();
      const sx = pose.x - 540, sy = pose.y - 1000;                 // the phone's own motion (leader ends that sit on the page)
      S2.pills.forEach((pl) => {
        const dtIn = t - pl.t;
        const e = V.spring(dtIn, 190, 23);
        const inA = p(t, pl.t, pl.t + 0.25, ease.smooth);
        const outP = p(t, pl.t + PILL_OUT0, pl.t + PILL_OUT0 + PILL_OUT, ease.in);
        const dir = pl.side === 'L' ? -1 : 1;
        const slide = dir * ((1 - e) * 60 + outP * 60);   // slide in from / out toward the stage edge (stays inside the 60..1020 text margins)
        V.vis(pl.el, inA * (1 - outP));
        const lo = L[pl.i];
        pl.el.style.left = lo.edge === 'L' ? lo.x + 'px' : '';
        pl.el.style.right = lo.edge === 'R' ? (1080 - lo.x) + 'px' : '';
        pl.el.style.top = lo.top + 'px';
        V.xf(pl.el, { x: slide + px, y: py, s: 0.965 + 0.035 * e });
        // icon strokes (0.4 s total, staggered 0.083 s) + gold underline
        const nI = pl.ico.length, dI = 0.4 - 0.083 * (nI - 1);
        pl.ico.forEach((n, k) => setDraw(n, p(t, pl.t + 0.08 + k * 0.083, pl.t + 0.08 + k * 0.083 + dI, ease.inOut)));
        pl.ul.style.transform = `scaleX(${p(t, pl.t + 0.30, pl.t + 0.70, ease.out).toFixed(4)})`;
        // leader: page target edge → pill edge, strokes in, then retracts (always toward the pill)
        const lp = p(t, lo.lead[0], lo.lead[1], ease.out) * (1 - p(t, lo.lead[2], lo.lead[3], ease.in));
        const tg = lo.target(t);                                    // stage point on the ring edge (follows the page)
        const pe = { x: lo.pillEnd.x + px, y: lo.pillEnd.y + py };   // stage point on the pill edge (1.2× parallax)
        pl.lp.setAttribute('d', `M${tg.x.toFixed(1)} ${tg.y.toFixed(1)}L${pe.x.toFixed(1)} ${pe.y.toFixed(1)}`);
        setDraw(pl.lp, lp);
        pl.dot.setAttribute('cx', tg.x.toFixed(1)); pl.dot.setAttribute('cy', tg.y.toFixed(1));
        pl.dot.setAttribute('r', (7 * ease.back(clamp((lp - 0.1) / 0.9), 1.4)).toFixed(2));
        pl.dot.style.opacity = lp < 0.02 ? '0' : '1';
        pl.halo.setAttribute('cx', tg.x.toFixed(1)); pl.halo.setAttribute('cy', tg.y.toFixed(1));
        const ph = ((t - pl.t) % 1.0 + 1.0) % 1.0;                    // soft sonar ping on the contact dot
        pl.halo.setAttribute('r', (7 + 14 * ph).toFixed(2));
        pl.halo.style.opacity = (lp < 0.9 ? 0 : 0.5 * (1 - ph)).toFixed(3);
      });

      /* ── industry chips: the bubble pops (spring scale .85 → 1 + fade); the label fades in right behind it at a constant 48 px,
            so rendered text is never below the 48 px floor.  Exit: slide down 24 px + fade inside 10.8-11.2 ── */
      S2.chips.forEach((c, i) => {
        const t0 = TL.chips[i];
        const pop = V.spring(t - t0, 300, 22);
        const o0 = TL.chipsOut[0] + i * 0.02;                                   // leave inside 10.8-11.2: gone before the phone grows over the tray
        const fo = p(t, o0, o0 + 0.20, ease.inOut), sl = p(t, o0, o0 + 0.32, ease.in);
        V.vis(c.chip, 1 - fo);
        V.xf(c.chip, { y: sl * 24 });
        V.vis(c.bg, p(t, t0, t0 + 0.10, ease.out));
        V.xf(c.bg, { s: 0.85 + 0.15 * pop });
        const la = p(t, t0 + 0.04, t0 + 0.22, ease.out);
        V.vis(c.inn, la);
        V.xf(c.inn, { y: (1 - la) * 10 });
        c.dot.style.transform = `scale(${(0.5 + 0.5 * V.spring(t - t0 - 0.06, 260, 18)).toFixed(3)})`;
        const br = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t - t0) / 2.0 + i);       // slow "live" breathe on the dot's halo
        c.dot.style.boxShadow = `0 0 0 ${(5 + 3 * br).toFixed(2)}px rgba(16,185,129,${(0.12 + 0.10 * br).toFixed(3)})`;
      });
    },

    pose: poseAt,
    page: pageAt,

    sfx: [
      { t: 4.5, type: 'slide' },                                   // hero → Services fling
      { t: 5.0, type: 'pop' }, { t: 5.75, type: 'pop' }, { t: 6.5, type: 'pop' }, { t: 7.25, type: 'pop' },   // callouts
      { t: 6.25, type: 'slide' },                                  // Services → Marketing tabs
      { t: 8.25, type: 'whoosh' },                                 // phone pull-back
      { t: 8.5, type: 'pop' }, { t: 8.75, type: 'pop' }, { t: 9.0, type: 'pop' }, { t: 9.25, type: 'pop' }, { t: 9.5, type: 'pop' },   // industry chips
      { t: 10.25, type: 'slide' },                                 // About → Selected work glide
    ],
  });

  /* pill + leader layout (stage px), derived from the real element rects at the hold moments */
  let _lo = null;
  function layout() {
    if (_lo) return _lo;
    const g = targets(), pad = 9;
    const box = (r, t) => { const a = stageAt(r.x - pad, r.y - pad, t), b = stageAt(r.x + r.w + pad, r.y + r.h + pad, t); return { l: a.x, t: a.y, r: b.x, b: b.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
    const H1 = 6.0, H2 = 7.7;
    const row = box(g.row5, H1), tab0 = box(g.tab0, H2), tab4 = box(g.tab4, H2);
    const tab5 = box(V.page.rect('marketing', 'tabs.5') || { x: g.tab4.x, y: g.tab4.y + 93, w: g.tab4.w, h: g.tab4.h }, H2);
    const winA = [5.70, 6.00, 6.15, 6.30];
    // follow(rect, edge, sx) → stage point on the ring edge at the CURRENT frame (leaders stay glued while the page moves);
    // for the bottom edge the leader is vertical at stage x = sx (+ the phone's own drift)
    const follow = (r, edge, sx) => () => {
      const dx = V.state.pose.x - 540;
      if (edge === 'b') { const e = V.pageToStage(r.x, r.y + r.h + pad); return { x: sx + dx, y: e.y }; }
      const e = V.pageToStage(r.x - pad, r.y + r.h * 0.5); return e;
    };
    const rect = (r) => r;
    _lo = [
      // 0 Google Ads (L): under row 05, left
      { edge: 'R', x: 500, top: row.b + 22, lead: winA, pillEnd: { x: 400, y: row.b + 22 }, target: follow(g.row5, 'b', 400) },
      // 1 Meta Ads (R): under row 05, right, a touch lower (zig-zag)
      { edge: 'L', x: 590, top: row.b + 22 + 34, lead: [5.95, 6.25, 6.25, 6.45], pillEnd: { x: 700, y: row.b + 22 + 34 }, target: follow(g.row5, 'b', 700) },
      // 2 SEO (L): hangs on the phone's left edge at the SEO tab
      { edge: 'R', x: 292, top: tab0.cy - 52, lead: [0, 0, 0, 0], pillEnd: { x: 292, y: tab0.cy }, target: follow(g.tab0, 'l', 0) },
      // 3 Content strategy (R, two-line): under the Content & Copy tab, on the empty right side of the rows below
      { edge: 'R', x: 983, top: tab4.b + 44, lead: [7.6, 7.9, 8.2, 8.4], pillEnd: { x: 760, y: tab4.b + 44 }, target: follow(g.tab4, 'b', 760) },
    ];
    return _lo;
  }
})();
