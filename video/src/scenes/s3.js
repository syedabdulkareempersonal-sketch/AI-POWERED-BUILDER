/* ══════════════════════════════════════════════════════════════════════════
   Scene 3 — "What I've delivered"  (11 → 18 s)

   Phone: lands on the site's real "Selected work" section (z 1), flies down the six folders, pushes in on the
   two live proof-of-delivery cards (Kadapa Cars, OCTO-SYNTH MK.IX) and pulls back to {work, z 1} for Scene 4.
   Overlays: one glass metric card at a time (rendered generically from CONFIG.METRICS), result chips from
   CONFIG.resultChips while a live card is in focus.  Everything is a pure function of t.

   Timeline (s):
     11.20  page {y: work, z 1, bar 0}; pose {540,1000,1}                       (boundary state)
     11.50  camera starts the fly-down past TKPL · WaqtOS · HOOR-E-AIN · CricApex
     11.75  metric #1 in (count 0.75 s, six bars rise in order); each card: in S..S+.25, out S+1.25..S+1.5 (1.5 s apart)
     13.25  metric #2 in  · camera lands + pushes into Kadapa Cars (z 1.4, whole card in the free band under the upper card)
     13.50  chip "Kadapa Cars · live" pops (as the camera lands); leaves with metric #2 at 14.50–14.75
     14.25  camera hop Kadapa → OCTO-SYNTH, lands 15.0 (z dips to 1.28, then pushes back in)
     14.75  metric #3 in
     15.00  chip "OCTO-SYNTH · 600 parts · 7 modes" pops (as the camera lands); leaves with metric #3 at 16.00–16.25
     16.00  camera starts the pull-back (z 1.4→1 by 17.0) and scrolls up to the section top (smoothstep, 1.8 s: no whip)
     16.25  metric #4 in (shield 0.25–0.8, check lands 0.75–1.1)
     17.50  metric #4 leaves 17.50–17.75
     17.80  page back at {work, z 1}; boundary state again                       (S4 takes over)
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { clamp, lerp, ease, p, track } = V;
  const CFG = V.cfg;
  const GRID = 0.25;
  const T_IN = 11.2, T_OUT = 17.8;           // steady range of the scene (start+0.2 / end-0.2)
  const START0 = 11.75;                       // first metric card
  const SLIDE = 0.25;                         // card slide in/out (7.5 frames)
  const SAFE = 1688;

  /* ───────── CSS ───────── */
  V.css(`
  .s3-card{position:absolute;left:0;top:0;width:800px;border-radius:48px;padding:44px 44px 40px;
    background:rgba(15,23,42,.84);border:1px solid rgba(248,250,252,.16);backdrop-filter:blur(26px);-webkit-backdrop-filter:blur(26px);
    box-shadow:0 30px 80px rgba(2,6,23,.55),inset 0 1px 0 rgba(248,250,252,.10)}
  .s3-card .row{position:relative;height:176px}
  .s3-card .num{position:absolute;left:0;top:0;height:176px;white-space:nowrap;font:800 168px/176px var(--head);
    letter-spacing:-.035em;color:#D4AF37;font-variant-numeric:lining-nums}
  .s3-card .side{position:absolute;right:0;top:0;width:288px;height:176px}
  .s3-card .side svg{position:absolute;right:0;top:0;overflow:visible}
  .s3-card .label{margin-top:6px;font:700 52px/64px var(--head);letter-spacing:-.01em;color:#fff}
  .s3-card .strip{position:relative;margin-top:20px;height:100px}
  .s3-card .strip svg{position:absolute;left:0;top:0;overflow:visible}
  .s3-card .ends{display:flex;justify-content:space-between;margin-top:10px;font:600 48px/58px var(--body);color:#F8FAFC;padding:0 2px}
  .s3-chip{position:absolute;left:0;top:0;display:flex;align-items:center;gap:22px;padding:22px 40px 22px 32px;border-radius:64px;max-width:760px;
    background:rgba(15,23,42,.82);border:1px solid rgba(248,250,252,.18);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);
    box-shadow:0 30px 80px rgba(2,6,23,.55),inset 0 1px 0 rgba(248,250,252,.10)}
  .s3-chip .dot{flex:none;position:relative;width:22px;height:22px;border-radius:11px;background:#10B981}
  .s3-chip .dot b{position:absolute;inset:-9px;border-radius:50%;border:2px solid #10B981}
  .s3-chip .tx{font:600 56px/66px var(--body);color:#F8FAFC;letter-spacing:-.005em;white-space:nowrap}
  .s3-chip .tx span{display:inline-block}
  .s3-chip .tx .nm{color:#fff;font-weight:700;font-family:var(--head)}
  .s3-chip .tx .sp{color:#D4AF37;padding:0 .35em}
  .s3-chip .tx .ln{display:block}
  .s3-glow{position:absolute;left:0;top:0;width:760px;height:760px;border-radius:50%;
    background:radial-gradient(closest-side,rgba(212,175,55,.10),rgba(3,105,161,.12) 52%,rgba(3,105,161,0) 100%)}
  .s3-status{position:absolute;left:0;top:0;width:608px;height:56px;background:#111216}
  .s3-edge{position:absolute;right:0;top:56px;width:132px;height:1242px;background:linear-gradient(90deg,rgba(17,18,22,0),rgba(17,18,22,.92))}
  `);

  /* ───────── helpers ───────── */
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (w, h, inner, extra = '') => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('width', w); s.setAttribute('height', h); s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('fill', 'none'); if (extra) s.setAttribute('style', extra); s.innerHTML = inner; return s; };
  const set = (e, k, v) => e.setAttribute(k, typeof v === 'number' ? +v.toFixed(3) : v);
  const round2 = (v) => +v.toFixed(2);
  const snapGrid = (v) => Math.round(v / GRID) * GRID;

  /* ───────── metric schedule (generic: 1..n items; defaults are the 4 built-ins) ───────── */
  const items = (CFG.METRICS || []).filter(Boolean);
  const n = items.length;
  const IV = n <= 4 ? 1.5 : Math.max(0.75, Math.floor((5.75 / n) / GRID) * GRID);   // start-to-start; card is on screen for IV
  const starts = items.map((_, k) => START0 + k * IV);

  /* chips: first two config chips, one per live-proof beat, popped as the camera lands (13.5 Kadapa, 15.0 OCTO). They live in
     metric beats 2 and 3 (index 1, 2), on the side opposite that beat's card. With > 4 metrics the card cadence compresses
     and a chip would collide with a card swap, so chips are dropped (the live cards themselves are still on screen). */
  const chips = n <= 4 ? (CFG.resultChips || []).slice(0, 2) : [];
  const CHIP_AT = [13.5, 15.0];
  const CHIP_BEAT = [1, 2];                   // metric beat each chip lives in (parity decides the layout)
  const chipStart = (j) => CHIP_AT[j];
  const CHIP_LIFE = 1.25;                     // pop at S+0.25 (as the camera lands), leaves with its metric card (slide ease.in, last 0.25)

  /* ───────── chart builders: each returns {el, kind:'side'|'strip', update(u)} (u = seconds since the card started) ───────── */
  const CH = {};

  CH.bars6 = () => {
    const W = 288, H = 148, N = 6, bw = 36, gap = (W - N * bw) / (N - 1), rel = [0.30, 0.42, 0.56, 0.70, 0.85, 1.0];
    let inner = `<defs><linearGradient id="s3-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10B981"/><stop offset="1" stop-color="#0369A1" stop-opacity=".9"/></linearGradient></defs>`;
    for (let i = 0; i < N; i++) inner += `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${H}" width="${bw}" height="0" rx="12" fill="url(#s3-bg)"/>`;
    inner += `<rect x="0" y="${H + 8}" width="${W}" height="4" rx="2" fill="#334155"/>`;
    const el = svg(W, H + 12, inner, 'top:4px'), bars = [...el.querySelectorAll('rect')].slice(0, N);
    return { el, kind: 'side', update(u) {
      bars.forEach((b, i) => {
        const q = p(u, 0.25 + i * 0.083, 0.25 + i * 0.083 + 0.42, (x) => V.ease.back(x, 0.55));
        const h = Math.max(0, rel[i] * H * q);
        set(b, 'y', H - h); set(b, 'height', h);
      });
    } };
  };

  CH.curve = (item) => {
    const W = 712, H = 100, d = 'M 8 90 C 150 90, 270 80, 400 54 S 620 14, 700 10';
    const inner = `<defs><linearGradient id="s3-cg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0369A1"/><stop offset="1" stop-color="#10B981"/></linearGradient>
      <linearGradient id="s3-cf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10B981" stop-opacity=".26"/><stop offset="1" stop-color="#10B981" stop-opacity="0"/></linearGradient>
      <clipPath id="s3-cc"><rect x="0" y="0" width="0" height="${H + 10}"/></clipPath></defs>
      <rect x="0" y="${H + 2}" width="${W}" height="3" rx="1.5" fill="#334155"/>
      <path d="${d} L 700 ${H + 2} L 8 ${H + 2} Z" fill="url(#s3-cf)" clip-path="url(#s3-cc)"/>
      <path d="${d}" stroke="url(#s3-cg)" stroke-width="8" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>
      <circle cx="700" cy="10" r="0" fill="#10B981"/><circle cx="700" cy="10" r="0" stroke="#10B981" stroke-width="3" opacity="0"/>`;
    const el = svg(W, H + 6, inner);
    const line = el.querySelector('path[pathLength]'), clip = el.querySelector('clipPath rect'), dot = el.querySelectorAll('circle')[0], ring = el.querySelectorAll('circle')[1];
    return { el, kind: 'strip', ends: item.ends, update(u) {
      const q = p(u, 0.25, 1.05, V.ease.inOut);
      set(line, 'stroke-dashoffset', 1 - q); line.style.opacity = q < 0.003 ? '0' : '1'; set(clip, 'width', 8 + (700 - 8) * q);
      const dq = V.spring(u - 1.0, 260, 20), rq = p(u, 1.0, 1.6, V.ease.out);
      set(dot, 'r', 13 * clamp(dq, 0, 1.15)); set(ring, 'r', 13 + 22 * rq); set(ring, 'opacity', u > 1.0 ? 0.55 * (1 - rq) : 0);
    } };
  };

  CH.ring4 = () => {
    const S = 200, R = 76, SW = 26, C = 2 * Math.PI * R, cap = SW, gapPx = 30, seg = C / 4, dash = seg - gapPx - cap;
    let inner = '';
    for (let i = 0; i < 4; i++) {
      const rot = -90 + i * 90 + ((gapPx + cap) / 2 / C) * 360;
      inner += `<circle cx="100" cy="100" r="${R}" stroke="rgba(248,250,252,.08)" stroke-width="${SW}" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" transform="rotate(${rot.toFixed(2)} 100 100)"/>`;
    }
    for (let i = 0; i < 4; i++) {
      const rot = -90 + i * 90 + ((gapPx + cap) / 2 / C) * 360;
      inner += `<circle cx="100" cy="100" r="${R}" stroke="${i % 2 ? '#10B981' : '#0369A1'}" stroke-width="${SW}" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" stroke-dashoffset="${dash.toFixed(2)}" transform="rotate(${rot.toFixed(2)} 100 100)"/>`;
    }
    const el = svg(S, S, inner), arcs = [...el.querySelectorAll('circle')].slice(4);
    el.style.right = '40px'; el.style.top = '-12px';
    return { el, kind: 'side', update(u) {
      arcs.forEach((a, i) => { const q = p(u, 0.25 + i * 0.166, 0.25 + i * 0.166 + 0.42, V.ease.out); set(a, 'stroke-dashoffset', dash * (1 - q) + 0.001); a.style.opacity = q < 0.002 ? '0' : '1'; });
    } };
  };

  CH.badge = () => {
    const S = 200;
    const inner = `<path d="M100 14 L170 42 V98 C170 142 140 172 100 188 C60 172 30 142 30 98 V42 Z" fill="rgba(212,175,55,.10)" stroke="#D4AF37" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>
      <path d="M66 102 L91 128 L137 76" stroke="#10B981" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>`;
    const el = svg(S, S, inner), [shield, tick] = el.querySelectorAll('path');
    el.style.width = el.style.height = '172px'; el.style.right = '40px'; el.style.top = '2px';      /* viewBox keeps the 200-unit drawing; sized to the 176 px row so the tip stays clear of the label */
    return { el, kind: 'side', update(u) {
      const qs = p(u, 0.25, 0.8, V.ease.inOut), qt = p(u, 0.75, 1.1, V.ease.out);
      set(shield, 'stroke-dashoffset', 1 - qs); shield.style.opacity = qs < 0.003 ? '0' : '1';
      set(tick, 'stroke-dashoffset', 1 - qt); tick.style.opacity = qt < 0.003 ? '0' : '1';
      shield.setAttribute('fill', `rgba(212,175,55,${(0.10 * p(u, 0.6, 1.0, V.ease.out)).toFixed(3)})`);
    } };
  };

  /* unknown chart type: neutral progress sweep (implies no data) */
  CH.generic = () => {
    const W = 288, H = 176;
    const inner = `<rect x="0" y="${H / 2 - 10}" width="${W}" height="20" rx="10" fill="#334155" opacity=".55"/><rect x="0" y="${H / 2 - 10}" width="0" height="20" rx="10" fill="#10B981"/>`;
    const el = svg(W, H, inner), fill = el.querySelectorAll('rect')[1];
    return { el, kind: 'side', update(u) { set(fill, 'width', W * p(u, 0.25, 1.0, V.ease.out)); } };
  };

  /* ───────── scene state ───────── */
  const S3 = { cards: [], chips: [], status: null };

  /* ───────── camera: focus table (css px relative to the work segment) ───────── */
  const K = V.PHONE.k, SH = V.PHONE.sh, OFF = V.PHONE.statusH;
  const workCards = () => ((V.page.manifest && V.page.manifest.rects && V.page.manifest.rects.work && V.page.manifest.rects.work.cards) || []);
  const cardRect = (i, fallbackY) => workCards()[i] || { y: fallbackY, h: 400 };
  function focusTable() {
    const kad = cardRect(4, 1990.6), oct = cardRect(5, 2404.6);
    /* card top lands at screen y `sy` (stage y = sy + 351): Kadapa low in the free band under the upper metric card,
       OCTO high in the free band over the lower metric card; fx biases the zoom origin left so the card's left edge + text stay in frame */
    return {
      kad: { cy: kad.y, sy: 452, z: 1.4, fx: 0.07 },
      oct: { cy: oct.y, sy: 289, z: 1.4, fx: 0.1 },
    };
  }
  /** camera state (cy: strip-css-px relative to work top that sits at screen y `sy`; z; fx; navO) */
  function camera(t) {
    const F = focusTable();
    const sm = V.ease.smooth;
    const cy = track(t, [[11.5, 0], [13.5, F.kad.cy, sm], [14.25, F.kad.cy], [15.0, F.oct.cy, sm], [16.0, F.oct.cy], [17.8, 0, sm]]);
    const sy = track(t, [[11.5, OFF], [13.5, F.kad.sy, V.ease.inOut], [14.25, F.kad.sy], [15.0, F.oct.sy, V.ease.inOut], [16.0, F.oct.sy], [17.8, OFF, V.ease.inOut]]);
    const z = track(t, [[12.25, 1], [13.5, F.kad.z], [14.25, F.kad.z], [14.625, 1.28], [15.0, F.oct.z], [16.0, F.oct.z], [17.0, 1]]);
    const fx = track(t, [[12.25, 0.5], [13.5, F.kad.fx], [16.0, F.oct.fx], [17.0, 0.5]]);
    const navO = track(t, [[12.75, 1], [13.25, 0], [16.5, 0], [17.1, 1]]);
    return { cy, sy, z, fx, navO };
  }
  /** (cy, sy, z, fx) → page scroll y (abs strip css px) with fy = .5 */
  function camToY(c) {
    const S0y = OFF + 0.5 * (SH - OFF);
    const yRel = (S0y * (1 - c.z) + OFF * c.z - c.sy + c.cy * K * c.z) / (K * c.z);
    return V.page.abs('work') + yRel;
  }

  /* ───────── scene ───────── */
  V.scene({
    id: 3,

    init(ctx) {
      /* status-bar backing: Safari paints the page colour behind the status bar; hides the About CTA that bleeds under it */
      S3.status = V.el('div', { cls: 's3-status' }); ctx.screen.appendChild(S3.status);
      /* zoomed cards are wider than the screen: fade the cropped right edge instead of cutting words mid-glyph */
      S3.edge = V.el('div', { cls: 's3-edge' }); ctx.screen.appendChild(S3.edge);

      /* metric cards */
      items.forEach((it, k) => {
        const chartKey = it.chart && CH[it.chart] ? it.chart : 'generic';
        const chart = CH[chartKey](it);
        const num = V.el('div', { cls: 'num', text: '' });
        const row = V.el('div', { cls: 'row' }, num);
        const labelEl = V.el('div', { cls: 'label', text: it.label || '' });
        const card = V.el('div', { cls: 's3-card' }, row, labelEl);
        if (chart.kind === 'side') { const side = V.el('div', { cls: 'side' }); side.appendChild(chart.el); row.appendChild(side); }
        let ends = null;
        if (chart.kind === 'strip') {
          card.appendChild(V.el('div', { cls: 'strip' }, chart.el));
          ends = V.el('div', { cls: 'ends' }, ...(chart.ends || it.ends || []).map((s) => V.el('span', { text: s })));
          card.appendChild(ends);
        }
        card.style.visibility = 'hidden'; card.style.opacity = '0';
        ctx.root.appendChild(card);
        const glow = V.el('div', { cls: 's3-glow' }); glow.style.visibility = 'hidden'; ctx.back.appendChild(glow);
        const lower = k % 2 === 0, left = k % 2 === 0;       // 1 lower-left, 2 upper-right, 3 lower-left, 4 upper-right …
        S3.cards.push({ it, k, card, glow, num, chart, ends, lower, left, S: starts[k], w: 800 });
      });

      /* result chips */
      chips.forEach((c, j) => {
        /* "Name · fact · fact": one line when short, otherwise name on line 1, facts on line 2 */
        const parts = String(c.text).split(' · ');
        const tx = V.el('div', { cls: 'tx' });
        const stack = String(c.text).length > 26 && parts.length > 1;
        const mk = (arr, host) => arr.forEach((s, i) => { if (i) host.appendChild(V.el('span', { cls: 'sp', text: '·' })); host.appendChild(V.el('span', { cls: host === tx && i === 0 && !stack ? 'nm' : '', text: s })); });
        if (stack) {
          const l1 = V.el('span', { cls: 'ln nm', text: parts[0] }), l2 = V.el('span', { cls: 'ln' });
          mk(parts.slice(1), l2); tx.appendChild(l1); tx.appendChild(l2);
        } else mk(parts, tx);
        const dot = V.el('i', { cls: 'dot' }, V.el('b'));
        const el = V.el('div', { cls: 's3-chip' }, dot, tx);
        el.style.visibility = 'hidden'; el.style.opacity = '0';
        ctx.root.appendChild(el);
        S3.chips.push({ c, j, el, ring: dot.firstChild, S: chipStart(j) });
      });
    },

    frame(t, ctx) {
      if (!ctx.active) return;
      const pose = V.state.pose, pg = V.state.pageState;
      /* parallax: overlay cards travel 1.3× the phone's own drift */
      const px = (pose.x - 540) * 1.3, py = (pose.y - 1000) * 1.3;

      /* status strip fades with the scene */
      const sceneO = Math.min(p(t, 10.8, 11.0, V.ease.out), 1 - p(t, 17.9, 18.15, V.ease.in));
      V.vis(S3.status, sceneO);
      V.vis(S3.edge, sceneO * clamp((pg.z - 1.12) / 0.28));

      /* long values (real ad results added later): shrink the number to the room its chart leaves, measured once on the final string */
      if (!S3.fitted) {
        S3.fitted = true;
        S3.cards.forEach((c) => {
          const it = c.it, fin = it.display != null ? String(it.display) : (it.prefix || '') + V.fmt(it.value || 0, it.decimals || 0) + (it.suffix || '');
          c.num.textContent = fin;
          const room = c.chart.kind === 'side' ? 712 - 288 - 28 : 712, w = c.num.offsetWidth;
          if (w > room) c.num.style.fontSize = Math.floor(168 * room / w) + 'px';
        });
      }

      /* metric cards */
      S3.cards.forEach((c) => {
        const { S, card, it } = c, u = t - S, iv = IV;
        const o = Math.min(p(t, S, S + 0.2, V.ease.out), 1 - p(t, S + iv - 0.2, S + iv, V.ease.in));
        if (o <= 0.001 || t < S - 0.01 || t > S + iv + 0.01) { V.vis(card, 0); V.vis(c.glow, 0); return; }
        const inP = p(t, S, S + SLIDE, V.ease.outQuart), outP = p(t, S + iv - SLIDE, S + iv, V.ease.in);
        const dir = c.left ? 1 : -1;      // cards emerge from behind the phone and travel outward to their side (text never leaves the margins)
        const x0 = c.left ? 60 : 220, hgt = card.offsetHeight || 340;
        const y0 = c.lower ? 1632 - hgt : 248;
        const ox = dir * (1 - inP) * 150 + dir * outP * 150;
        const oy = (c.lower ? 1 : -1) * ((1 - inP) * 44 + outP * 44);
        V.xf(card, { x: round2(x0 + ox + px), y: round2(y0 + oy + py) });
        V.vis(card, o);
        /* soft light behind the active card; kept fully inside y ≤ 1688 (lower cards: centred on the card's top edge) */
        V.xf(c.glow, { x: round2(x0 + 400 - 380 + px * 0.6), y: round2(Math.min((c.lower ? y0 - 20 : y0 + hgt / 2) - 380, SAFE - 770) + py * 0.6) });
        V.vis(c.glow, o);
        /* number */
        if (it.display != null) c.num.textContent = String(it.display);
        else {
          const q = V.ease.out(clamp(u / 0.75));
          c.num.textContent = (it.prefix || '') + V.fmt((it.value || 0) * q, it.decimals || 0) + (it.suffix || '');
        }
        c.chart.update(u);
        if (c.ends) c.ends.style.opacity = String(+p(u, 0.25, 0.6, V.ease.out).toFixed(3));
      });

      /* chips */
      S3.chips.forEach((c) => {
        const u = t - c.S, el = c.el;
        const inQ = V.spring(u, 330, 22), outP = p(t, c.S + CHIP_LIFE - SLIDE, c.S + CHIP_LIFE, V.ease.in);
        const o = Math.min(p(t, c.S, c.S + 0.2, V.ease.out), 1 - outP);
        if (o <= 0.001 || u < 0 || u > CHIP_LIFE + 0.01) { V.vis(el, 0); return; }
        const beatK = CHIP_BEAT[c.j], cardK = S3.cards[beatK];
        const beatLower = beatK % 2 === 0;                      // same alternation as the cards: even beats = lower-left card
        const left = !beatLower;                                // chip sits on the side opposite that beat's card (lower-left card -> chip right)
        const w = el.offsetWidth || 520, h = el.offsetHeight || 92;
        const x0 = left ? 60 : 1020 - w;
        /* beat card lower → chip straddles the phone's top edge; beat card upper → chip right under it */
        const y0 = beatLower ? 264 : 248 + (cardK ? cardK.card.offsetHeight : 520) + 44;
        const sc = 0.88 + 0.12 * clamp(inQ, 0, 1.12);      // pop start .88 × 56 px text ≥ 48 px rendered
        V.xf(el, { x: round2(x0 + px * 1.1 + (left ? 1 : -1) * outP * 90), y: round2(y0 + py * 1.1), s: sc });
        el.style.transformOrigin = left ? '0% 50%' : '100% 50%';
        V.vis(el, o);
        const rq = p(u, 0.25, 1.05, V.ease.out);
        c.ring.style.opacity = String(+(0.6 * (1 - rq)).toFixed(3)); c.ring.style.transform = `scale(${(0.6 + 0.9 * rq).toFixed(3)})`;
      });
    },

    /* phone: only a gentle depth drift inside the scene; exactly {540,1000,1} at 11.2 and 17.8 */
    pose(t) {
      const u = clamp((t - T_IN) / (T_OUT - T_IN)), env = Math.sin(Math.PI * u), env2 = env * env;
      const sw = Math.sin(2 * Math.PI * u) * env;
      return { x: round2(540 + 12 * sw), y: round2(1000 - 8 * env2), s: +(1 + 0.012 * env2).toFixed(4), rx: 0, ry: +(1.6 * sw).toFixed(3), rz: 0 };
    },

    /* core's outgoing caption drifts 18 px up while it fades; finish the fade a hair early so no visible text sits above the top margin */
    captionOpacity(t) { return 1 - p(t, 17.8, 17.97, V.ease.in); },

    page(t) {
      const c = camera(t);
      return { y: +camToY(c).toFixed(3), z: +c.z.toFixed(4), fx: +c.fx.toFixed(4), fy: 0.5, bar: 0, navO: +c.navO.toFixed(4) };
    },

    sfx: (() => {
      const out = [];
      items.forEach((it, k) => {
        const S = starts[k];
        out.push({ t: S, type: 'slide' });
        if (it.display == null) out.push({ t: S, type: 'count' });
        else out.push({ t: S + (it.chart === 'badge' ? 0.75 : 0.25), type: 'pop' });   // badge: pop as the check lands
      });
      chips.forEach((c, j) => out.push({ t: chipStart(j), type: 'pop' }));
      /* camera whooshes, each peaking (start + dur/2) on the on-screen speed peak: fly-down ~12.8, Kadapa→OCTO hop ~14.8, pull-back ~16.55 (retreating sweep) */
      out.push({ t: 12.5, type: 'whoosh', dir: 'up', dur: 0.6 }, { t: 14.5, type: 'whoosh', dir: 'up', dur: 0.6 }, { t: 16.25, type: 'whoosh', dir: 'down', dur: 0.6 });
      return out.sort((a, b) => a.t - b.t);
    })(),
  });
})();
