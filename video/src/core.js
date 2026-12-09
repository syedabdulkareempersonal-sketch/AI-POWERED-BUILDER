/* ══════════════════════════════════════════════════════════════════════════
   core.js — deterministic frame engine.  EVERYTHING is a pure function of t.

   window.__frame(t)  → paints frame at time t (seconds). Idempotent, order-independent.
   No timers, no rAF, no CSS animation/transition, no Date.now, no Math.random.

   ── Scene authoring API ────────────────────────────────────────────────────
   V.scene({
     id, start, end,                  // from timing.json (core fills them in)
     init(ctx),                       // build DOM once. ctx.root (front overlay layer, 1080x1920, abs),
                                      //   ctx.back (behind phone), ctx.screen (inside phone screen, above the
                                      //   page strip, 608x1298), ctx.assets, ctx.cfg, ctx.T (timing)
     frame(t, ctx),                   // set styles for time t. Called for EVERY t (any order, any scene); ctx.active is true
                                      //   while t ∈ [start−0.2, end+0.2] — your root/back/screen layers are display:none
                                      //   outside it, so private DOM may early-return when !ctx.active. Anything you mutate
                                      //   that is SHARED (page imgs, #bar-url, caption…) must be correct for every t
                                      //   (clamped progress → before = initial state, after = final state).
     pose(t)  → {x,y,s,rx,ry,rz,o},   // phone pose (partial ok; defaults filled). Valid for the scene's steady range
                                      //   AND exactly at start+0.2 / end−0.2 (the rig samples those for blending).
     page(t)  → {y,z,fx,fy,bar,navO}, // what the phone screen shows: scroll y (site CSS px), zoom z about screen
                                      //   fraction (fx,fy), browser-bar expansion bar∈[0,1], pill-nav opacity.
     springIn: true,                  // optional: transition INTO this scene uses a tiny-overshoot ease
     captionOpacity(t) → 0..1,        // optional multiplier on this scene's caption
     sfx: [{t, type}],                // optional extra sound cues (pop|whoosh|swell|count|slide|tick|click|tap)
   })

   Transitions: for each boundary T the rig blends state(prev, T−0.2) → state(next, T+0.2) over those 12 frames.
   Helpers below: ease.*, p(), track(), spring(), typed(), fmt(), rand(), el(), vis(), xf(), css().
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const V = window.V = { scenes: [], cfg: window.CONFIG, state: {} };

  /* ───────── math & easing ───────── */
  const clamp = V.clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = V.lerp = (a, b, p) => a + (b - a) * p;
  const ease = V.ease = {
    inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),          // cubic in-out
    inOutQuint: (p) => (p < 0.5 ? 16 * Math.pow(p, 5) : 1 - Math.pow(-2 * p + 2, 5) / 2),
    out: (p) => 1 - Math.pow(1 - p, 3),                                                  // cubic out
    outQuart: (p) => 1 - Math.pow(1 - p, 4),
    outExpo: (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
    in: (p) => p * p * p,                                                                // cubic in
    back: (p, s = 1.0) => { const c3 = s + 1; return 1 + c3 * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2); }, // out-back, ends exactly at 1
    smooth: (p) => p * p * (3 - 2 * p),
  };
  /** zero start slope (cubic ease-in), then out-back tail (~1.9 % overshoot): used for transitions INTO a springIn scene. */
  ease.springInOut = (x) => (x < 0.5 ? 0.5 * Math.pow(2 * x, 3) : 0.5 + 0.5 * ease.back(2 * x - 1, 1.0));
  /** eased progress of t over [a,b] (clamped 0..1). */
  const p = V.p = (t, a, b, e = ease.inOut) => (b === a ? (t >= b ? 1 : 0) : e(clamp((t - a) / (b - a))));
  /** keyframes: track(t, [[t0,v0],[t1,v1,easeFn?],...]) — eased between keys (ease taken from the LATER key, default inOut). */
  V.track = (t, keys) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const [t0, v0] = keys[i - 1], [t1, v1, e] = keys[i];
        return lerp(v0, v1, (e || ease.inOut)(clamp((t - t0) / (t1 - t0))));
      }
    }
    return keys[keys.length - 1][1];
  };
  /** closed-form damped spring step response; dt = seconds since trigger. 0 before, →1 after (overshoots if underdamped). */
  V.spring = (dt, k = 170, c = 22) => {
    if (dt <= 0) return 0;
    const w0 = Math.sqrt(k), z = c / (2 * w0);
    if (z < 1) { const wd = w0 * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w0 * dt) * (Math.cos(wd * dt) + (z * w0 / wd) * Math.sin(wd * dt)); }
    return 1 - Math.exp(-w0 * dt) * (1 + w0 * dt);
  };
  /** seeded PRNG (mulberry32) → function returning [0,1). Deterministic. */
  V.rand = (seed) => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  V.typed = (str, prog) => str.slice(0, Math.round(clamp(prog) * str.length));
  V.fmt = (n, decimals = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  V.beat = (n) => n * 0.5;           // beat index → seconds
  V.eighth = (n) => n * 0.25;
  V.snap = (t, grid = 0.25) => Math.round(t / grid) * grid;

  /* ───────── DOM helpers ───────── */
  V.el = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    if (props.cls) e.className = props.cls;
    if (props.id) e.id = props.id;
    if (props.text != null) e.textContent = props.text;
    if (props.html != null) e.innerHTML = props.html;
    if (props.style) { if (typeof props.style === 'string') e.style.cssText = props.style; else Object.assign(e.style, props.style); }
    if (props.attrs) for (const k in props.attrs) e.setAttribute(k, props.attrs[k]);
    for (const k of kids.flat()) if (k) e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
    return e;
  };
  /** opacity + visibility (hidden when ~0 so verifiers/rasteriser skip it). */
  V.vis = (e, o) => { o = clamp(o); e.style.opacity = o < 0.0005 ? '0' : String(+o.toFixed(4)); e.style.visibility = o < 0.0005 ? 'hidden' : 'visible'; };
  /** transform builder: x,y,z px · r (deg, z-rotation) · rx,ry · s / sx,sy scale. */
  V.xf = (e, o = {}) => {
    const { x = 0, y = 0, z = 0, rx = 0, ry = 0, r = 0, rz = r, s = 1, sx = s, sy = s } = o;
    e.style.transform = `translate3d(${+x.toFixed(2)}px,${+y.toFixed(2)}px,${+z.toFixed(2)}px) rotateX(${+rx.toFixed(3)}deg) rotateY(${+ry.toFixed(3)}deg) rotateZ(${+rz.toFixed(3)}deg) scale(${+sx.toFixed(4)},${+sy.toFixed(4)})`;
  };
  V.css = (text) => { const s = document.createElement('style'); s.textContent = text; document.head.appendChild(s); };
  const $ = (id) => document.getElementById(id);

  /* ───────── constants ───────── */
  V.PHONE = { w: 640, h: 1330, sw: 608, sh: 1298, k: 608 / 390, barTop: 62, barH: 68, statusH: 56 };
  const DEF_POSE = { x: 540, y: 1000, s: 1, rx: 0, ry: 0, rz: 0, o: 1 };
  const DEF_PAGE = { y: 0, z: 1, fx: 0.5, fy: 0.5, bar: 1, navO: 1 };
  V.DEF_POSE = DEF_POSE; V.DEF_PAGE = DEF_PAGE;

  V.scene = (def) => { V.scenes.push(def); V.scenes.sort((a, b) => a.id - b.id); return def; };

  /* ───────── page strip (real site screenshots) ───────── */
  V.page = { anchors: {}, heights: {}, total: 0, imgs: {}, manifest: null,
    /** absolute strip-y (site CSS px) of a point `rel` px below the top of segment `id` */
    abs(id, rel = 0) { return (V.page.anchors[id] || 0) + rel; },
    /** rect inside a segment, from manifest.rects, as absolute strip coords: rect('work','cards.2') */
    rect(id, path) {
      let o = V.page.manifest && V.page.manifest.rects && V.page.manifest.rects[id];
      for (const k of String(path).split('.')) { if (o == null) break; o = o[k]; }
      if (!o) return null;
      return { x: o.x || 0, y: V.page.abs(id, o.y || 0), w: o.w || 390, h: o.h || 0, rel: o };
    },
  };
  V.buildPage = (manifest) => {
    const inner = $('page-inner');
    V.page.manifest = manifest;
    let y = 0;
    for (const id of manifest.order) {
      const seg = manifest.segments[id];
      V.page.anchors[id] = y; V.page.heights[id] = seg.cssH;
      const img = document.createElement('img');
      img.alt = ''; img.dataset.seg = id;
      img.style.top = y + 'px'; img.style.height = seg.cssH + 'px';
      if (seg.placeholder) { img.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="390" height="${seg.cssH}"><rect width="390" height="${seg.cssH}" fill="#14161c"/><rect x="20" y="20" width="350" height="${seg.cssH - 40}" rx="24" fill="none" stroke="#e0ba5c" stroke-opacity=".4" stroke-width="2"/><text x="195" y="${seg.cssH / 2}" font-size="40" fill="#e0ba5c" text-anchor="middle" font-family="sans-serif">${id}</text></svg>`); }
      else img.src = 'assets/' + seg.file;
      inner.appendChild(img); V.page.imgs[id] = img;
      y += seg.cssH;
    }
    V.page.total = y;
    if (manifest.segments.nav && !manifest.segments.nav.placeholder) { const n = $('page-nav'); n.src = 'assets/' + manifest.segments.nav.file; n.style.height = manifest.segments.nav.cssH + 'px'; }
  };

  /* ───────── rig: scene state, transition blending ───────── */
  const stateOf = (sc, t) => ({
    pose: Object.assign({}, DEF_POSE, sc.pose ? sc.pose(t) : {}),
    page: Object.assign({}, DEF_PAGE, sc.page ? sc.page(t) : {}),
  });
  const blendObj = (a, b, q) => { const o = {}; for (const k in a) o[k] = (typeof a[k] === 'number' && typeof b[k] === 'number') ? lerp(a[k], b[k], q) : a[k]; return o; };
  const sceneIndex = (t) => { const S = V.scenes; for (let i = S.length - 1; i >= 0; i--) if (t >= S[i].start) return i; return 0; };
  V.rig = (t) => {
    const S = V.scenes, W = V.T.transitionWindow;
    for (let i = 0; i < S.length - 1; i++) {
      const T = S[i].end;
      if (t >= T - W && t <= T + W) {
        const a = stateOf(S[i], T - W), b = stateOf(S[i + 1], T + W);
        const q = p(t, T - W, T + W, S[i + 1].springIn ? ease.springInOut : ease.inOut);
        const pose = blendObj(a.pose, b.pose, q);
        pose.o = lerp(a.pose.o, b.pose.o, ease.smooth(clamp((t - (T - W)) / (2 * W))));   // opacity dissolves evenly over the 12 frames (not with the pose's fast middle)
        return { pose, page: blendObj(a.page, b.page, q), blending: true, from: i, q };
      }
    }
    const i = sceneIndex(t);
    return Object.assign(stateOf(S[i], t), { blending: false, from: i, q: 0 });
  };

  /* ───────── hit accents (visual) ───────── */
  const HIT_COLORS = ['3,105,161', '3,105,161', '3,105,161', '3,105,161'];   // all primary blue: gold over navy turned murky olive
  const gamma = (dt, peak) => (dt <= 0 ? 0 : (dt / peak) * Math.exp(1 - dt / peak));
  V.hitFx = (t) => {
    let pulse = 0, flash = 0, color = HIT_COLORS[0];
    V.T.hits.forEach((T, i) => {
      const dt = t - T;
      pulse += 0.025 * gamma(dt, 0.07);                       // phone scale pulse +2.5 % peak ~2 frames after T
      { const dv = dt + 1 / 30;                                   // flash starts 1 frame before the beat, 3-frame attack, 8-frame decay (no single-frame jump)
        if (dv >= 0 && dv < 0.3) { const att = ease.out(clamp(dv / 0.1)); const f = 0.34 * att * Math.pow(1 - clamp((dv - 0.033) / 0.267), 2); if (f > flash) { flash = f; color = HIT_COLORS[i] || HIT_COLORS[0]; } } }
    });
    return { pulse, flash, color };
  };

  /* ───────── applying state to DOM ───────── */
  function applyBg(t, pose) {
    const fade = p(t, 0, 0.4, ease.out);
    const dx = (pose.x - 540), dy = (pose.y - 1000);
    const place = (id, cx, cy, size, par, ax, ay, ph) => {
      const e = $(id);
      e.style.transform = `translate3d(${(cx - size / 2 - dx * par + Math.sin(t * ax + ph) * 36).toFixed(1)}px,${(cy - size / 2 - dy * par + Math.cos(t * ay + ph) * 28).toFixed(1)}px,0)`;
    };
    place('glow-a', 280, 520, 1500, 0.16, 0.33, 0.27, 0);
    place('glow-b', 900, 1480, 1200, 0.10, 0.25, 0.31, 1.7);
    place('glow-c', 760, 260, 1100, 0.22, 0.29, 0.23, 3.1);
    const boost = clamp(V.state.glow || 0);
    $('glow-a').style.opacity = String(fade);
    { const d = $('glow-d'); d.style.transform = `translate3d(${(pose.x - 750).toFixed(1)}px,${(pose.y - 750).toFixed(1)}px,0)`; d.style.opacity = String(+(boost * fade).toFixed(4)); }
    $('glow-b').style.opacity = String(fade);
    $('glow-c').style.opacity = String(fade * 0.9);
    $('grid').style.transform = `translate3d(${(-dx * 0.30 + Math.sin(t * 0.2) * 14).toFixed(1)}px,${(-dy * 0.30 + Math.sin(t * 0.35) * 24).toFixed(1)}px,0)`;
    $('grid').style.opacity = String(fade);
  }
  function applyPhone(pose, hit) {
    const ph = $('phone');
    const s = pose.s * (1 + hit.pulse);
    ph.style.transform = `translate3d(${(pose.x - 320).toFixed(2)}px,${(pose.y - 665).toFixed(2)}px,0) rotateX(${pose.rx.toFixed(3)}deg) rotateY(${pose.ry.toFixed(3)}deg) rotateZ(${pose.rz.toFixed(3)}deg) scale(${s.toFixed(4)})`;
    V.vis(ph, pose.o);
    // glint slides with yaw (parallax on glass)
    $('gloss').style.backgroundPosition = `${(pose.ry * 6).toFixed(1)}px 0`;
    $('gloss').style.opacity = String(0.8 + clamp(Math.abs(pose.ry) / 30) * 0.2);
    const hg = $('hitglow');
    const size = 1500;
    hg.style.width = hg.style.height = size + 'px';
    hg.style.transform = `translate3d(${(pose.x - size / 2).toFixed(1)}px,${(pose.y - size / 2).toFixed(1)}px,0)`;
    hg.style.background = `radial-gradient(closest-side,rgba(${hit.color},${hit.flash.toFixed(3)}),rgba(${hit.color},0) 100%)`;
    hg.style.opacity = hit.flash > 0.002 ? '1' : '0';
  }
  function applyPage(pg) {
    const P = V.PHONE, k = P.k, z = pg.z;
    const offset = lerp(P.statusH, P.barTop + P.barH + 0, clamp(pg.bar));           // page top inside screen (56 → 130)
    const S0x = pg.fx * P.sw, S0y = offset + pg.fy * (P.sh - offset);
    const tx = S0x * (1 - z), ty = S0y * (1 - z) + (offset - pg.y * k) * z;
    $('page-inner').style.transform = `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) scale(${(k * z).toFixed(5)})`;
    // browser bar collapse
    const bar = $('bar'), b = clamp(pg.bar);
    bar.style.transform = `translate3d(0,${(-(1 - b) * 150).toFixed(1)}px,0)`;
    bar.style.opacity = String(clamp((b - 0.55) * 3.3));   // gone before it slides over the clock / island
    // fixed pill-nav (site's own floating nav), sits under the bar
    const nav = $('page-nav');
    nav.style.transform = `translate3d(0,${(offset + 6).toFixed(1)}px,0) scale(${k})`;
    V.vis(nav, pg.navO);
  }
  function buildCaptions() {
    const host = $('caption'); V.captionEls = [];
    V.T.scenes.forEach((s, i) => {
      const e = V.el('div', { cls: 'cap' }, V.el('div', { cls: 'pill' }, V.el('span', { cls: 'no', text: String(s.id).padStart(2, '0') }), V.el('i', { cls: 'sep' }), V.el('span', { cls: 'tx', text: s.caption })));
      e.style.visibility = 'hidden'; e.style.opacity = '0'; host.appendChild(e); V.captionEls.push(e);
    });
  }
  function applyCaption(t) {
    const W = V.T.transitionWindow;
    V.T.scenes.forEach((s, i) => {
      const e = V.captionEls[i];
      const sc = V.scenes[i];
      // 12-frame budget per boundary: outgoing fades over [T−W, T], incoming over [T, T+W] (6 f each, no muddy overlap)
      const PAD = 0.035;  // 1.5-frame overlap so the caption slot is never empty on the beat
      const inP = i === 0 ? p(t, 0.5, 0.8, ease.out) : p(t, s.start - PAD, s.start + W, ease.out);
      const outP = i === V.T.scenes.length - 1 ? 0 : p(t, s.end - W, s.end + PAD, ease.in);
      let o = inP * (1 - outP);
      if (sc && sc.captionOpacity) o *= clamp(sc.captionOpacity(t));
      V.vis(e, o);
      const dy = (1 - inP) * 18 - outP * 10;   // outgoing lifts only 10 px so its top never crosses the 96 px margin while visible
      e.style.transform = `translate3d(0,${dy.toFixed(1)}px,0)`;
    });
  }

  /* ───────── scene wiring ───────── */
  V.initScenes = (assets) => {
    const front = $('front'), back = $('back'), screenFront = $('screen-front');
    V.scenes.forEach((sc, i) => {
      const ts = V.T.scenes.find((x) => x.id === sc.id) || V.T.scenes[i];
      sc.start = ts.start; sc.end = ts.end;
      sc.root = V.el('div', { cls: 'scene-root', id: 'sc' + sc.id + '-front' });
      sc.backRoot = V.el('div', { cls: 'scene-root', id: 'sc' + sc.id + '-back' });
      sc.screenRoot = V.el('div', { style: 'position:absolute;inset:0' , id: 'sc' + sc.id + '-screen' });
      front.appendChild(sc.root); back.appendChild(sc.backRoot); screenFront.appendChild(sc.screenRoot);
      sc.ctx = { V, root: sc.root, back: sc.backRoot, screen: sc.screenRoot, assets, cfg: V.cfg, T: V.T, scene: sc };
      if (sc.init) sc.init(sc.ctx);
    });
    buildCaptions();
  };
  V.collectSfx = () => {
    const out = [];
    V.scenes.forEach((sc) => (sc.sfx || []).forEach((c) => out.push(Object.assign({ scene: sc.id }, c))));
    return out.sort((a, b) => a.t - b.t);
  };

  /* ───────── coordinate helpers (valid inside scene.frame: phone/page are already applied for this t) ───────── */
  /** page strip point (x,y in site CSS px) → phone-screen coords (608×1298) for the CURRENT page state. */
  V.pageToScreen = (px, py, pg = V.state.pageState) => {
    const P = V.PHONE, k = P.k, z = pg.z, offset = lerp(P.statusH, P.barTop + P.barH, clamp(pg.bar));
    const S0x = pg.fx * P.sw, S0y = offset + pg.fy * (P.sh - offset);
    return { x: S0x * (1 - z) + px * k * z, y: S0y * (1 - z) + (offset - pg.y * k) * z + py * k * z };
  };
  /** phone-screen coords → stage px for the CURRENT pose (exact for rx=ry=0; ignores perspective otherwise). */
  V.screenToStage = (sx, sy, pose = V.state.pose) => {
    const P = V.PHONE, s = pose.s * (1 + (V.state.pulse || 0)), r = pose.rz * Math.PI / 180;
    const lx = 16 + sx - P.w / 2, ly = 16 + sy - P.h / 2;
    return { x: pose.x + s * (lx * Math.cos(r) - ly * Math.sin(r)), y: pose.y + s * (lx * Math.sin(r) + ly * Math.cos(r)) };
  };
  /** convenience: page point → stage px */
  V.pageToStage = (px, py) => { const q = V.pageToScreen(px, py); return V.screenToStage(q.x, q.y); };

  /* ───────── the frame function ───────── */
  V.frame = (t) => {
    t = clamp(t, 0, V.T.duration);
    V.state.glow = 0;
    const st = V.rig(t);
    const hit = V.hitFx(t);
    V.state.t = t; V.state.pose = st.pose; V.state.pageState = st.page; V.state.pulse = hit.pulse;
    // phone / page / caption first, so scenes can read the settled state of THIS frame
    applyPhone(st.pose, hit);
    applyPage(st.page);
    applyCaption(t);
    const W = V.T.transitionWindow;
    V.scenes.forEach((sc) => {
      const a0 = sc.id === 1 ? -1 : sc.start - W, a1 = sc.id === V.scenes.length ? 1e9 : sc.end + W;
      const active = t >= a0 && t <= a1;
      const d = active ? 'block' : 'none';
      if (sc.root.style.display !== d) { sc.root.style.display = d; sc.backRoot.style.display = d; sc.screenRoot.style.display = d; }
      sc.ctx.active = active;
      if (sc.frame) sc.frame(t, sc.ctx);   // ALWAYS called (shared DOM it mutates must be right for ANY t); gate on ctx.active for private DOM
    });
    applyBg(t, st.pose);   // last: scenes may set V.state.glow
  };
})();
