/*
 * KAREEM — Canvas2D fallback renderer (tier "canvas").
 *
 * Plays the complete sequence with the same timeline and beats as the WebGL tiers, at lower
 * fidelity, without WebGL. Every frame is a pure function of (state, t): there is no simulation
 * state, every random quantity is an integer hash of an index, and the few caches (haze levels,
 * vignette, the completed mosaic) are keyed by their inputs only, so any time can be rendered in
 * any order (capture / scrubbing) with identical pixels.
 *
 * Frame pipeline (canvas backing-store pixels; the 16:9 composition always fills the canvas):
 *   1  black + ambient haze (cached gradient levels, cross-faded) + impact pulse
 *   2  intro light sweep + anamorphic streak
 *   3  impact rings (on the plane, behind the stamped letter)
 *   4  glass letters: sprites shaded once per size from the signed-distance atlas and the vector
 *      outlines, perspective scale from depth, motion-blur copies in flight, glint, impact flash;
 *      word sheen clipped to the letters
 *   5  landed particles: one texel per particle in a grid-sized mosaic, nearest-neighbour upscaled,
 *      opaque so the forming portrait occludes the letters behind it
 *   6  point layer: dust, sparks and airborne particles splatted additively in JS into a persistent
 *      RGBA buffer, uploaded once and added onto the frame ('lighter'); far cheaper than thousands of
 *      draw calls, allocation-free, and the frame is never read back (GPU canvases stay fast)
 *   7  vignette (multiply)
 *   8  portrait refinement (reference inside the person matte), restore sweep (reference with a
 *      feathered front) and its light band on the visible letters
 *   9  final hold: exactly the reference image plus faint floating dust
 *
 * Interactive playback only (never with opts.capture): the backing store is bounded to 1920x1080
 * pixels, and adapt(fps) (called by main.js) lowers the internal resolution in steps (x0.84, x0.7,
 * x0.58) if playback stays below ~28 fps; the browser scales the canvas up to its CSS size.
 *
 * Optional: opts.profile = true records per-section times (ms) in engine.stats.sections.
 */
import { COMPOSITION, CAMERA, BEATS, PALETTE, TUNING, refToWorld } from '../config.js';
import { letterPose, createTimeline, silhouetteGlow } from '../timeline.js';

const REF_W = COMPOSITION.width;
const REF_H = COMPOSITION.height;
const D = CAMERA.distance;
const TWO_PI = Math.PI * 2;
const WHITE = [1, 1, 1];

const FEATHER = 0.22;               // the restore sweep completes the reference this far behind its light
const [CX, CY] = refToWorld(1385, 900); // figure centre (world) — the vortex axis
const OMEGA_GAIN = 1.1;             // vortex angle = OMEGA_GAIN * integral(state.vortex)
const SWIRL = 0.9;                  // differential rotation numerator
const SWIRL_CORE = 0.35;            // ... and softening radius
const DUST_COUNT = 800;
const SPARKS = 120;                 // per impact
const SPARK_MAX_AGE = 1.0;
const RING_MAX_AGE = 1.2;
const LAND_FADE = 0.16;             // landed square fade-in (s)
const AFTERGLOW = 0.32;             // airborne glow lingering on the target after landing (s)
const EMERGE_FADE = 0.6;            // airborne fade-in after emergence (s)
const TURB_W = [0.93, 1.61, 1.17, 2.03]; // turbulence angular frequencies (rad/s)
const LAND_A = 4.5;                 // landing curve: damped spring, ~6 % overshoot near u = 0.63
const LAND_B = 5.0;

// Interpolated lookup tables for the per-particle hot loop (continuous, deterministic, and far
// cheaper than Math.sin/cos/exp): sin over one period (cos(x) = sin(x + pi/2)), |error| < 3e-7.
const TRIG_N = 4096;
const TRIG_MASK = TRIG_N - 1;
const TRIG_Q = TRIG_N >> 2;
const TRIG_K = TRIG_N / (2 * Math.PI);
const SIN_T = new Float64Array(TRIG_N + 1);
for (let i = 0; i <= TRIG_N; i++) SIN_T[i] = Math.sin((i / TRIG_N) * 2 * Math.PI);
// landing curve w(u), u in [0, 1]: damped spring with ~6 % overshoot, eased to exactly 1 at u = 1
function landingCurve(u) {
  let w = 1 - Math.exp(-LAND_A * u) * (Math.cos(LAND_B * u) + (LAND_A / LAND_B) * Math.sin(LAND_B * u));
  if (u > 0.82) {
    const k = Math.min(1, (u - 0.82) / 0.18);
    w += (1 - w) * k * k * (3 - 2 * k);
  }
  return w;
}
const LAND_N = 1024;
const LAND_T = new Float64Array(LAND_N + 2);
for (let i = 0; i <= LAND_N + 1; i++) LAND_T[i] = landingCurve(Math.min(1, i / LAND_N));

/* ------------------------------------------------------------------ small helpers */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// integer hash (identical on every JS engine), -> [0, 1)
function hash32(x) {
  x |= 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
function rnd(stream, i, k) {
  return hash32(hash32(hash32(stream * 0x632be5ab + 0x1b873593) ^ i) + Math.imul(k + 1, 0x9e3779b1)) / 4294967296;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
function css(c, a = 1, m = 1) {
  const r = Math.round(clamp01(c[0] * m) * 255);
  const g = Math.round(clamp01(c[1] * m) * 255);
  const b = Math.round(clamp01(c[2] * m) * 255);
  return `rgba(${r},${g},${b},${clamp01(a).toFixed(4)})`;
}

/* ------------------------------------------------------------------ vortex integral */
// fallback only (used if GSAP is unavailable): the same keyframes as timeline.js
function closedFormVortex(t) {
  const [a, b] = BEATS.vortex;
  const io = (x) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x));
  if (t <= a) return 0;
  if (t < a + 2.2) return io((t - a) / 2.2);
  if (t < b - 1.2) return 1;
  if (t < b) return 1 - io((t - (b - 1.2)) / 1.2);
  return 0;
}

/**
 * Cumulative integral of the vortex envelope, tabulated once at start-up by sampling a private
 * copy of the real master timeline (so the swirl follows exactly the authored envelope).
 */
function buildVortexTable() {
  const t0 = BEATS.vortex[0];
  const t1 = BEATS.vortex[1];
  const dt = 1 / 200;
  const n = Math.ceil((t1 - t0) / dt);
  const cum = new Float64Array(n + 1);
  let sample = closedFormVortex;
  let tl = null;
  try {
    if (typeof window !== 'undefined' && window.gsap) {
      tl = createTimeline(window.gsap);
      sample = (t) => tl.seek(t).vortex;
    }
  } catch (e) {
    tl = null;
    sample = closedFormVortex;
  }
  let prev = sample(t0);
  for (let i = 1; i <= n; i++) {
    const v = sample(t0 + i * dt);
    cum[i] = cum[i - 1] + 0.5 * (prev + v) * dt;
    prev = v;
  }
  // ambient haze level held during the portrait assembly (used to align the haze cache levels)
  let hazeHold = 0.22;
  try {
    if (tl) hazeHold = tl.seek(0.5 * (BEATS.stages[0][0] + BEATS.stages[6][1])).haze;
  } catch (e) {
    hazeHold = 0.22;
  }
  if (tl && tl.timeline && tl.timeline.kill) tl.timeline.kill();
  return { t0, dt, n, cum, hazeHold };
}

/* ------------------------------------------------------------------ point splats (additive) */
// d: Uint8ClampedArray RGBA frame; values are added (and clamped) per channel.

// bilinear point (footprint 2x2 px)
function splatPoint(d, W, H, x, y, r, g, b) {
  x -= 0.5;
  y -= 0.5;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= H - 1) return;
  const fx = x - ix;
  const fy = y - iy;
  const w11 = fx * fy;
  const w10 = fx - w11;
  const w01 = fy - w11;
  const w00 = 1 - fx - fy + w11;
  let o = (iy * W + ix) << 2;
  d[o] += r * w00; d[o + 1] += g * w00; d[o + 2] += b * w00;
  d[o + 4] += r * w10; d[o + 5] += g * w10; d[o + 6] += b * w10;
  o += W << 2;
  d[o] += r * w01; d[o + 1] += g * w01; d[o + 2] += b * w01;
  d[o + 4] += r * w11; d[o + 5] += g * w11; d[o + 6] += b * w11;
}

// box of width s (1 < s <= 3 px), exact area coverage; total energy = colour
function splatBox(d, W, H, x, y, s, r, g, b) {
  const h = s * 0.5;
  const x0 = x - h;
  const x1 = x + h;
  const y0 = y - h;
  const y1 = y + h;
  const i0 = Math.floor(x0);
  const i1 = Math.floor(x1);
  const j0 = Math.floor(y0);
  const j1 = Math.floor(y1);
  if (i0 < 0 || j0 < 0 || i1 >= W || j1 >= H) return;
  const inv = 1 / (s * s);
  for (let j = j0; j <= j1; j++) {
    const cy = (j + 1 < y1 ? j + 1 : y1) - (j > y0 ? j : y0);
    if (cy <= 0) continue;
    let o = (j * W + i0) << 2;
    for (let i = i0; i <= i1; i++, o += 4) {
      const cx = (i + 1 < x1 ? i + 1 : x1) - (i > x0 ? i : x0);
      if (cx <= 0) continue;
      const w = cx * cy * inv;
      d[o] += r * w;
      d[o + 1] += g * w;
      d[o + 2] += b * w;
    }
  }
}

// soft disc of radius rad (> 1.3 px), parabolic falloff; total energy = colour
function splatDisc(d, W, H, x, y, rad, r, g, b) {
  const r2 = rad * rad;
  const norm = 2 / (Math.PI * r2);
  const i0 = Math.max(0, Math.floor(x - rad));
  const i1 = Math.min(W - 1, Math.floor(x + rad));
  const j0 = Math.max(0, Math.floor(y - rad));
  const j1 = Math.min(H - 1, Math.floor(y + rad));
  for (let j = j0; j <= j1; j++) {
    const dy = j + 0.5 - y;
    const dy2 = dy * dy;
    let o = (j * W + i0) << 2;
    for (let i = i0; i <= i1; i++, o += 4) {
      const dx = i + 0.5 - x;
      const q = 1 - (dx * dx + dy2) / r2;
      if (q <= 0) continue;
      const w = q * norm;
      d[o] += r * w;
      d[o + 1] += g * w;
      d[o + 2] += b * w;
    }
  }
}

/* ================================================================== engine */
export function createCanvasEngine(canvas, assets, opts = {}) {
  const meta = assets.meta;
  // The frame is never read back (the point layer is composited from its own buffer), so the
  // context may stay GPU-accelerated where the browser offers it.
  const ctxOpts = { alpha: false };
  let ctx = canvas.getContext('2d', ctxOpts);
  let twin = null;
  if (!ctx) {
    // the element already carries a WebGL context (a GPU tier failed on it): draw on a fresh twin
    twin = document.createElement('canvas');
    twin.id = canvas.id;
    twin.className = canvas.className;
    for (const a of ['aria-label', 'role', 'style']) if (canvas.hasAttribute(a)) twin.setAttribute(a, canvas.getAttribute(a));
    canvas.replaceWith(twin);
    canvas = twin;
    ctx = canvas.getContext('2d', ctxOpts);
  }
  if (!ctx) throw new Error('Canvas2D is not available');

  /* -------------------------------------------------------------- static data (size independent) */
  const VT = buildVortexTable();
  function omegaAt(t) {
    if (t <= VT.t0) return 0;
    const f = (t - VT.t0) / VT.dt;
    if (f >= VT.n) return OMEGA_GAIN * VT.cum[VT.n];
    const i = f | 0;
    return OMEGA_GAIN * (VT.cum[i] + (VT.cum[i + 1] - VT.cum[i]) * (f - i));
  }

  // letter outlines (reference px) as Path2D, holes are counters (even-odd)
  const letterPath = meta.letters.map((L) => {
    const p = new Path2D();
    for (const poly of L.paths) {
      const pts = poly.pts;
      p.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) p.lineTo(pts[k][0], pts[k][1]);
      p.closePath();
    }
    return p;
  });
  const letterCenterW = meta.letters.map((L) => refToWorld(L.center[0], L.center[1]));

  /* ---- masks: grey PNGs -> alpha canvases */
  function maskToAlpha(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const c = makeCanvas(w, h);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    const id = x.getImageData(0, 0, w, h);
    const a = new Uint8Array(w * h);
    for (let i = 0, p = 0; p < a.length; i += 4, p++) {
      a[p] = id.data[i];
      id.data[i] = 255;
      id.data[i + 1] = 255;
      id.data[i + 2] = 255;
      id.data[i + 3] = a[p];
    }
    x.putImageData(id, 0, 0);
    return { canvas: c, alpha: a, w, h };
  }
  const personMask = maskToAlpha(assets.personMask);
  const lettersMask = maskToAlpha(assets.lettersMask);
  // letters that stay visible in the final frame (not hidden behind the person)
  const visLetters = (() => {
    const { w, h } = lettersMask;
    const c = makeCanvas(w, h);
    const x = c.getContext('2d', { willReadFrequently: true });
    const id = x.createImageData(w, h);
    const pa = personMask.w === w && personMask.h === h ? personMask.alpha : null;
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
      id.data[i] = id.data[i + 1] = id.data[i + 2] = 255;
      id.data[i + 3] = pa ? (lettersMask.alpha[p] * (255 - pa[p])) / 255 : lettersMask.alpha[p];
    }
    x.putImageData(id, 0, 0);
    return c;
  })();

  /* ---- person field (coarse, blurred matte + outward direction) used to repel free particles */
  const FW = 170;
  const FH = 96;
  const pfield = (() => {
    const c = makeCanvas(FW, FH);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(personMask.canvas, 0, 0, FW, FH);
    const id = x.getImageData(0, 0, FW, FH).data;
    let m = new Float32Array(FW * FH);
    for (let p = 0; p < FW * FH; p++) m[p] = id[p * 4 + 3] / 255;
    // two box-blur passes (radius 2)
    const tmp = new Float32Array(FW * FH);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < FH; y++) {
        for (let xx = 0; xx < FW; xx++) {
          let s = 0;
          let n = 0;
          for (let k = -2; k <= 2; k++) {
            const q = xx + k;
            if (q >= 0 && q < FW) { s += m[y * FW + q]; n++; }
          }
          tmp[y * FW + xx] = s / n;
        }
      }
      for (let y = 0; y < FH; y++) {
        for (let xx = 0; xx < FW; xx++) {
          let s = 0;
          let n = 0;
          for (let k = -2; k <= 2; k++) {
            const q = y + k;
            if (q >= 0 && q < FH) { s += tmp[q * FW + xx]; n++; }
          }
          m[y * FW + xx] = s / n;
        }
      }
    }
    // interleaved (m, outward unit x, outward unit y), world orientation (y up)
    const f = new Float32Array(FW * FH * 3);
    for (let y = 0; y < FH; y++) {
      for (let xx = 0; xx < FW; xx++) {
        const p = y * FW + xx;
        const gx = m[y * FW + Math.min(FW - 1, xx + 1)] - m[y * FW + Math.max(0, xx - 1)];
        const gyImg = m[Math.min(FH - 1, y + 1) * FW + xx] - m[Math.max(0, y - 1) * FW + xx];
        const ox = -gx;
        const oy = gyImg; // outward = -grad; image y is down, world y is up
        const l = Math.hypot(ox, oy) || 1;
        f[p * 3] = m[p];
        f[p * 3 + 1] = ox / l;
        f[p * 3 + 2] = oy / l;
      }
    }
    m = null;
    return f;
  })();

  /* ---- particles: per-particle constants, precomputed once */
  const PA = assets.particles;
  const N = PA.count;
  const step = PA.step || 8;
  const GW = Math.floor(REF_W / step);
  const GH = Math.floor(REF_H / step);
  const pTx = new Float32Array(N);
  const pTy = new Float32Array(N);
  const pSx = new Float32Array(N);
  const pSy = new Float32Array(N);
  const pNx = new Float32Array(N);
  const pNy = new Float32Array(N);
  const pHx = new Float32Array(N);
  const pHy = new Float32Array(N);
  const pZh = new Float32Array(N);
  const pTe = new Float32Array(N);   // emergence
  const pTl = new Float32Array(N);   // landing
  const pTs = new Float32Array(N);   // flight start
  const pIf = new Float32Array(N);   // 1 / flight
  const pPhT = new Float32Array(N);  // frame angle at landing (rotating-frame flight)
  const pQx = new Float32Array(N);   // target expressed in that frame (relative to C)
  const pQy = new Float32Array(N);
  const pTurb = new Float32Array(N * 8);
  const pCol = new Float32Array(N * 3);  // in-flight arrival colour 0..1 (target colour, rim-lit floor)
  const pEn = new Float32Array(N * 3);   // energy colour 0..1
  const pCell = new Int32Array(N);
  const pPack = new Uint32Array(N);      // ABGR (no alpha) for the mosaic
  let tEmMin = Infinity;
  let tLandMin = Infinity;
  let tLandMax = 0;
  const silList = [];                    // particles of the silhouette outline
  const silColList = [];                 // and their rim-light glow colour
  {
    const [e0, e1] = BEATS.emerge;
    const [f0, f1] = BEATS.flight;
    const energy = [PALETTE.crimson, PALETTE.cyan, PALETTE.silver, PALETTE.white];
    const tg = PA.target;
    const sp = PA.spawn;
    const info = PA.info;
    const col = PA.color;
    for (let j = 0; j < N; j++) {
      const h0 = rnd(1, j, 0);
      const h1 = rnd(1, j, 1);
      const h2 = rnd(1, j, 2);
      const h3 = rnd(1, j, 3);
      const h4 = rnd(1, j, 4);
      const h5 = rnd(1, j, 5);
      const h6 = rnd(1, j, 6);
      const h7 = rnd(1, j, 7);
      const stage = Math.min(6, Math.max(0, Math.round(info[j * 4])));
      const rank = info[j * 4 + 1];
      const letter = info[j * 4 + 2];
      const phi = info[j * 4 + 3];
      pTx[j] = tg[j * 2];
      pTy[j] = tg[j * 2 + 1];
      pSx[j] = sp[j * 2];
      pSy[j] = sp[j * 2 + 1];
      pNx[j] = Math.cos(phi);
      pNy[j] = Math.sin(phi);
      const te = e0 + (e1 - e0) * (0.55 * (letter / 5) + 0.45 * h0);
      const win = BEATS.stages[stage];
      const tl = win[0] + Math.max(0.05, win[1] - win[0] - 0.12) * rank + 0.1 * h1;
      const fl = mix(f0, f1, h2);
      pTe[j] = te;
      pTl[j] = tl;
      pTs[j] = tl - fl;
      pIf[j] = 1 / fl;
      pHx[j] = mix(-1.45, 1.45, h3);
      pHy[j] = mix(-0.82, 0.82, h4);
      pZh[j] = -1.4 + 2.2 * Math.pow(h5, 1.6);
      // turbulence phases: smooth in the home position (coherent drift) + a little per-particle jitter
      const hx = pHx[j];
      const hy = pHy[j];
      const ph = [
        2.3 * hx + 1.7 * hy + 1.9 * h6,
        -1.9 * hx + 2.9 * hy + 4.1 * h7,
        1.6 * hx - 2.4 * hy + 2.7 * h6,
        3.1 * hx + 1.2 * hy + 3.3 * h7,
      ];
      for (let k = 0; k < 4; k++) {
        pTurb[j * 8 + k * 2] = Math.sin(ph[k]);
        pTurb[j * 8 + k * 2 + 1] = Math.cos(ph[k]);
      }
      // colours
      const r = col[j * 4];
      const g = col[j * 4 + 1];
      const b = col[j * 4 + 2];
      // in flight a particle takes on its target colour, but never darker than the rim light,
      // so particles bound for the dark suit and beard stay visible until they land
      {
        const side = smoothstep(-0.3, 0.3, pTx[j] - 0.025);
        pCol[j * 3] = Math.max(r / 255, 0.07 + 0.25 * mix(1.0, 0.22, side));
        pCol[j * 3 + 1] = Math.max(g / 255, 0.07 + 0.25 * mix(0.1, 0.82, side));
        pCol[j * 3 + 2] = Math.max(b / 255, 0.07 + 0.25 * mix(0.18, 1.0, side));
      }
      pPack[j] = (r | (g << 8) | (b << 16)) >>> 0;
      if (stage === 0) {
        // the outline glows with the reference's rim lights: crimson from the left, cyan from the right
        const side = smoothstep(-0.3, 0.3, pTx[j] - 0.025);
        const sc = [mix(1.0, 0.22, side) * 1.5 + 0.5, mix(0.1, 0.82, side) * 1.5 + 0.55, mix(0.18, 1.0, side) * 1.5 + 0.6];
        silList.push(j);
        silColList.push(sc[0], sc[1], sc[2]);
        // particles bound for the outline already carry its glow in flight
        pCol[j * 3] += 0.5 * sc[0];
        pCol[j * 3 + 1] += 0.5 * sc[1];
        pCol[j * 3 + 2] += 0.5 * sc[2];
      }
      const warm = letter < 2.5;
      const u = rnd(1, j, 8);
      const ec = u < 0.5 ? energy[warm ? 0 : 1] : u < 0.6 ? energy[warm ? 1 : 0] : u < 0.84 ? energy[2] : energy[3];
      pEn[j * 3] = ec[0];
      pEn[j * 3 + 1] = ec[1];
      pEn[j * 3 + 2] = ec[2];
      // mosaic cell (targets sit on the centres of a step-px grid)
      const gx = Math.round((pTx[j] + REF_W / 2000) * (1000 / step) - 0.5);
      const gy = Math.round((REF_H / 2000 - pTy[j]) * (1000 / step) - 0.5);
      pCell[j] = gx >= 0 && gx < GW && gy >= 0 && gy < GH ? gy * GW + gx : -1;
      if (te < tEmMin) tEmMin = te;
      if (tl < tLandMin) tLandMin = tl;
      if (tl > tLandMax) tLandMax = tl;
    }
  }

  // free swarm position (pre-rotation, relative to C) at time t — same formula as the frame loop
  const turbTime = new Float64Array(8);
  function setTurbTime(t) {
    for (let k = 0; k < 4; k++) {
      turbTime[k * 2] = Math.sin(TURB_W[k] * t);
      turbTime[k * 2 + 1] = Math.cos(TURB_W[k] * t);
    }
  }
  function freeVec(j, t, out) {
    const tau = t > pTe[j] ? t - pTe[j] : 0;
    const lift = 0.05 * (1 - Math.exp(-tau * 2));
    const p1x = pSx[j] + pNx[j] * lift;
    const p1y = pSy[j] + pNy[j] * lift + 0.02 * tau;
    let e = (tau - 0.15) / 3.05;
    e = e < 0 ? 0 : e > 1 ? 1 : e;
    e = e * e * (3 - 2 * e);
    const ee = e * e * (3 - 2 * e);
    const amp = 0.06 * (0.3 + 0.7 * e);
    const o = j * 8;
    const T = turbTime;
    const ux = 0.62 * (T[0] * pTurb[o + 1] + T[1] * pTurb[o]) + 0.38 * (T[2] * pTurb[o + 3] + T[3] * pTurb[o + 2]);
    const uy = 0.62 * (T[4] * pTurb[o + 5] + T[5] * pTurb[o + 4]) + 0.38 * (T[6] * pTurb[o + 7] + T[7] * pTurb[o + 6]);
    out[0] = p1x + (pHx[j] - p1x) * ee + amp * ux - CX;
    out[1] = p1y + (pHy[j] - p1y) * ee + amp * uy - CY;
    out[2] = ee;
    out[3] = e;
  }
  // flight constants: rotating-frame interpolation (continuous by construction, no angle wrapping
  // at run time). Travel counter-clockwise with the vortex unless that is more than ~5 rad.
  {
    const v = new Float64Array(4);
    for (let j = 0; j < N; j++) {
      const ts = pTs[j];
      setTurbTime(ts);
      freeVec(j, ts, v);
      const r0 = Math.hypot(v[0], v[1]);
      const rot0 = (omegaAt(ts) * SWIRL) / (SWIRL_CORE + r0);
      const aF0 = Math.atan2(v[1], v[0]) + rot0;
      const tx = pTx[j] - CX;
      const ty = pTy[j] - CY;
      const aT = Math.atan2(ty, tx);
      let da = (aT - aF0) % TWO_PI;
      if (da < 0) da += TWO_PI;
      if (da > 5.0) da -= TWO_PI;
      const phT = rot0 + da;
      pPhT[j] = phT;
      const c = Math.cos(-phT);
      const s = Math.sin(-phT);
      pQx[j] = tx * c - ty * s;
      pQy[j] = tx * s + ty * c;
    }
  }

  /* ---- ambient dust */
  const dust = new Float32Array(DUST_COUNT * 16);
  for (let i = 0; i < DUST_COUNT; i++) {
    const o = i * 16;
    const z = -1.2 + 1.7 * rnd(2, i, 2);
    const sMin = D / (D + 0.35 - z);
    dust[o] = mix(-1.6, 1.6, rnd(2, i, 0));
    dust[o + 1] = mix(-0.95, 0.95, rnd(2, i, 1));
    dust[o + 2] = z;
    dust[o + 3] = (rnd(2, i, 3) - 0.5) * 0.024;                 // drift x (world/s)
    dust[o + 4] = (rnd(2, i, 4) - 0.35) * 0.016;                // drift y (slightly up)
    dust[o + 5] = 0.008 + 0.022 * rnd(2, i, 5);                 // wobble amplitude
    dust[o + 6] = 0.25 + 0.6 * rnd(2, i, 6);                    // wobble freq
    dust[o + 7] = TWO_PI * rnd(2, i, 7);                        // phase
    dust[o + 8] = 0.25 + 0.75 * Math.pow(rnd(2, i, 8), 2.2);   // brightness
    dust[o + 9] = 0.6 + 2.2 * rnd(2, i, 9);                     // twinkle freq
    dust[o + 10] = TWO_PI * rnd(2, i, 10);
    dust[o + 11] = (1.42 / sMin) + 0.03;                        // wrap half-extent x (always off-screen)
    dust[o + 12] = (0.83 / sMin) + 0.03;                        // wrap half-extent y
    const tint = rnd(2, i, 11);
    dust[o + 13] = tint < 0.7 ? 0 : tint < 0.85 ? 1 : 2;       // silver / crimson / cyan
    dust[o + 14] = rnd(2, i, 12) < 0.15 ? 1 : 0;                // soft larger speck
  }
  const dustTint = [PALETTE.silver, mixc(PALETTE.crimson, WHITE, 0.25), mixc(PALETTE.cyan, WHITE, 0.25)];

  /* ---- impact sparks: emitted from the rim samples of each letter */
  const sparks = meta.letters.map((L, li) => {
    const rim = L.rim;
    const a = new Float32Array(SPARKS * 8);
    for (let k = 0; k < SPARKS; k++) {
      const idx = Math.floor(((k + 0.9 * rnd(3, li * 1000 + k, 0)) / SPARKS) * rim.length) % rim.length;
      const [rx, ry, nx, ny] = rim[idx];
      const [wx, wy] = refToWorld(rx, ry);
      const sp = 0.32 + 1.15 * Math.pow(rnd(3, li * 1000 + k, 1), 1.6);
      const tj = (rnd(3, li * 1000 + k, 2) - 0.5) * 0.7;
      let dx = nx - ny * tj;
      let dy = ny + nx * tj + 0.55 + 0.35 * rnd(3, li * 1000 + k, 3);
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      const o = k * 8;
      a[o] = wx;
      a[o + 1] = wy;
      a[o + 2] = dx * sp;
      a[o + 3] = dy * sp;
      a[o + 4] = 0.42 + 0.48 * rnd(3, li * 1000 + k, 4);      // life
      a[o + 5] = 0.05 * rnd(3, li * 1000 + k, 5);             // emission delay
      a[o + 6] = 0.55 + 0.45 * rnd(3, li * 1000 + k, 6);      // heat / brightness
    }
    return a;
  });

  /* -------------------------------------------------------------- size dependent resources */
  let W = 0;
  let H = 0;
  let kx = 1;  // canvas px per reference px
  let ky = 1;
  let kxw = 1; // canvas px per world unit
  let kyw = 1;
  let dirty = true;
  let refCanvas = null;
  let refMasked = null;
  let vignetteCanvas = null;
  let vignetteKey = -1;
  let featherCanvas = null;
  let bandCanvas = null;
  // point layer (dust, sparks, airborne particles): persistent RGBA buffer, cleared every frame,
  // uploaded with putImageData and added onto the frame ('lighter')
  let ptsImg = null;
  let pts32 = null;
  let ptsCanvas = null;
  let ptsCtx = null;
  // black background + ambient haze: two cached levels (see drawBackground)
  const hazeSlots = [{ canvas: null, level: -1 }, { canvas: null, level: -1 }];
  let sprites = null;
  let glowSprite = null;
  let starSprite = null;
  let streakSprite = null;
  const mosaicCanvas = makeCanvas(GW, GH);
  const mosaicCtx = mosaicCanvas.getContext('2d');
  const mosaicImg = mosaicCtx.createImageData(GW, GH);
  const mosaic32 = new Uint32Array(mosaicImg.data.buffer);
  let mosaicFinal = false;
  // coverage of every landed cell (the refinement resolves exactly what was assembled,
  // including the atmosphere specks outside the person)
  const cellCover = makeCanvas(GW, GH);
  {
    const cg = cellCover.getContext('2d');
    const img = cg.createImageData(GW, GH);
    const c32 = new Uint32Array(img.data.buffer);
    for (let j = 0; j < N; j++) if (pCell[j] >= 0) c32[pCell[j]] = 0xffffffff;
    cg.putImageData(img, 0, 0);
  }

  function buildGenericSprites() {
    // soft round glow
    glowSprite = makeCanvas(64, 64);
    {
      const g = glowSprite.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.2, 'rgba(255,255,255,0.5)');
      gr.addColorStop(0.5, 'rgba(255,255,255,0.14)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
    }
    // 4-point star
    starSprite = makeCanvas(128, 128);
    {
      const g = starSprite.getContext('2d');
      g.globalCompositeOperation = 'lighter';
      const spike = (len, thick, alpha, rot) => {
        g.save();
        g.translate(64, 64);
        g.rotate(rot);
        const gr = g.createLinearGradient(-len, 0, len, 0);
        gr.addColorStop(0, 'rgba(190,225,255,0)');
        gr.addColorStop(0.5, `rgba(235,248,255,${alpha})`);
        gr.addColorStop(1, 'rgba(190,225,255,0)');
        g.fillStyle = gr;
        g.fillRect(-len, -thick / 2, 2 * len, thick);
        g.restore();
      };
      spike(64, 3, 1, 0);
      spike(64, 3, 1, Math.PI / 2);
      spike(30, 2, 0.5, Math.PI / 4);
      spike(30, 2, 0.5, -Math.PI / 4);
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 22);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.3, 'rgba(210,235,255,0.45)');
      gr.addColorStop(1, 'rgba(160,210,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    }
    // anamorphic streak (horizontal, long tails)
    streakSprite = makeCanvas(512, 32);
    {
      const g = streakSprite.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 512, 0);
      gr.addColorStop(0, 'rgba(150,200,255,0)');
      gr.addColorStop(0.22, 'rgba(150,200,255,0.06)');
      gr.addColorStop(0.4, 'rgba(180,220,255,0.3)');
      gr.addColorStop(0.5, 'rgba(240,250,255,1)');
      gr.addColorStop(0.6, 'rgba(180,220,255,0.3)');
      gr.addColorStop(0.78, 'rgba(150,200,255,0.06)');
      gr.addColorStop(1, 'rgba(150,200,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 512, 32);
      g.globalCompositeOperation = 'destination-in';
      const gv = g.createLinearGradient(0, 0, 0, 32);
      gv.addColorStop(0, 'rgba(0,0,0,0)');
      gv.addColorStop(0.38, 'rgba(0,0,0,0.25)');
      gv.addColorStop(0.5, 'rgba(0,0,0,1)');
      gv.addColorStop(0.62, 'rgba(0,0,0,0.25)');
      gv.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gv;
      g.fillRect(0, 0, 512, 32);
    }
  }

  function halfOf(src) {
    const c = makeCanvas(src.width / 2, src.height / 2);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  /* ---- letters: per-pixel glass shading from the signed distance atlas, coverage from the outlines */
  const atlas = (() => {
    const img = assets.atlas;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const c = makeCanvas(w, h);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const id = x.getImageData(0, 0, w, h).data;
    const a = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) a[p] = id[p * 4];
    c.width = c.height = 0;
    return { w, h, a, spread: (meta.atlas && meta.atlas.spread) || 96 };
  })();

  // signed distance (reference px, negative inside) of letter i at reference point (X, Y)
  function sdfSampler(i) {
    const L = meta.letters[i];
    const [u0, v0, u1, v1] = L.atlas;
    const [bx0, by0, bx1, by1] = L.box;
    const ax0 = u0 * atlas.w;
    const ay0 = v0 * atlas.h;
    const aw = (u1 - u0) * atlas.w;
    const ah = (v1 - v0) * atlas.h;
    const sx = aw / (bx1 - bx0);
    const sy = ah / (by1 - by0);
    const lo = [Math.round(ax0), Math.round(ay0)];
    const hi = [Math.round(ax0 + aw) - 1.001, Math.round(ay0 + ah) - 1.001];
    const k = (2 * atlas.spread) / 255;
    const A = atlas.a;
    const AW = atlas.w;
    return (X, Y) => {
      let ax = ax0 + (X - bx0) * sx - 0.5;
      let ay = ay0 + (Y - by0) * sy - 0.5;
      ax = ax < lo[0] ? lo[0] : ax > hi[0] ? hi[0] : ax;
      ay = ay < lo[1] ? lo[1] : ay > hi[1] ? hi[1] : ay;
      const ix = ax | 0;
      const iy = ay | 0;
      const fx = ax - ix;
      const fy = ay - iy;
      const o = iy * AW + ix;
      const e = (A[o] * (1 - fx) + A[o + 1] * fx) * (1 - fy) + (A[o + AW] * (1 - fx) + A[o + AW + 1] * fx) * fy;
      return (127.5 - e) * k;
    };
  }

  // separable blur of a scalar field (three box passes ~ Gaussian of the given sigma, in px)
  function blurField(a, w, h, sigma) {
    const r = Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2);
    if (r < 1) return;
    const tmp = new Float32Array(a.length);
    const inv = 1 / (2 * r + 1);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let acc = 0;
        for (let k = -r; k <= r; k++) acc += a[row + (k < 0 ? 0 : k > w - 1 ? w - 1 : k)];
        for (let x = 0; x < w; x++) {
          tmp[row + x] = acc * inv;
          acc += a[row + (x + r + 1 < w ? x + r + 1 : w - 1)] - a[row + (x - r > 0 ? x - r : 0)];
        }
      }
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) acc += tmp[(k < 0 ? 0 : k > h - 1 ? h - 1 : k) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = acc * inv;
          acc += tmp[(y + r + 1 < h ? y + r + 1 : h - 1) * w + x] - tmp[(y - r > 0 ? y - r : 0) * w + x];
        }
      }
    }
  }

  function buildLetterSprites() {
    // lighting (image space: x right, y down, z toward the viewer)
    const norm3 = (x, y, z) => {
      const l = Math.hypot(x, y, z);
      return [x / l, y / l, z / l];
    };
    const L1 = norm3(-0.42, -0.8, 0.55);
    const H1 = norm3(L1[0], L1[1], L1[2] + 1);
    const L2 = norm3(0.78, 0.2, 0.5);
    const H2 = norm3(L2[0], L2[1], L2[2] + 1);
    const FRAME = 21;        // clear glass rim (tube) width, reference px
    const GROOVE = 5;        // dark seam between the rim and the coloured glass
    const GLASS_W = 64;      // coloured glass relief width
    const HF = 8;            // rim tube height
    const HG = 30;           // glass relief height
    const ROUND = 9;         // relief rounding (reference px): no mitre creases along the strokes

    sprites = meta.letters.map((L, i) => {
      const core = PALETTE.letterCore[i];
      const rim = PALETTE.letterRim[i];
      // measured body colours of the reference glass (top / middle / bottom thirds), if provided
      const pal = PALETTE.letterBody && PALETTE.letterBody[i];
      const glowC = mixc(core, rim, 0.45);
      // saturated highlight tint (light travelling inside the coloured glass)
      const cm = Math.max(core[0], core[1], core[2]) || 1;
      const hl = [core[0] / cm, core[1] / cm, core[2] / cm];
      const envC = mixc(rim, hl, 0.35);
      const [bx0, by0, bx1, by1] = L.box;
      const [ix0, iy0, ix1, iy1] = L.ink;
      const ox = Math.floor(bx0 * kx);
      const oy = Math.floor(by0 * ky);
      const w = Math.ceil(bx1 * kx) - ox + 1;
      const h = Math.ceil(by1 * ky) - oy + 1;
      const n = w * h;
      const sdf = sdfSampler(i);
      // distance on the sprite grid
      const dist = new Float32Array(n);
      for (let py = 0, p = 0; py < h; py++) {
        const Y = (py + oy + 0.5) / ky;
        for (let px = 0; px < w; px++, p++) dist[p] = sdf((px + ox + 0.5) / kx, Y);
      }
      // coverage from the vector outline (even-odd: holes are counters)
      const covC = makeCanvas(w, h);
      const cg = covC.getContext('2d', { willReadFrequently: true });
      cg.setTransform(kx, 0, 0, ky, -ox, -oy);
      cg.fillStyle = '#fff';
      cg.fill(letterPath[i], 'evenodd');
      const cov = cg.getImageData(0, 0, w, h).data;
      covC.width = covC.height = 0;
      // relief of the coloured glass, rounded by a blur
      const hgt = new Float32Array(n);
      for (let p = 0; p < n; p++) {
        const q = -dist[p] - FRAME - GROOVE;
        if (q > 0) {
          const tg = q < GLASS_W ? q / GLASS_W : 1;
          hgt[p] = HG * (1 - (1 - tg) * (1 - tg));
        }
      }
      blurField(hgt, w, h, ROUND * kx);

      const bodyImg = new ImageData(w, h);
      const flashImg = new ImageData(w, h);
      const rimImg = new ImageData(w, h);
      const B = bodyImg.data;
      const F = flashImg.data;
      const R = rimImg.data;
      const flashC = mixc(rim, WHITE, 0.55);
      const rimC = mixc(rim, WHITE, 0.5);
      // diagonal specular streaks (per letter)
      const st0 = 0.3 + 0.15 * rnd(4, i, 0);
      const st1 = 0.62 + 0.12 * rnd(4, i, 1);
      const iw = ix1 - ix0;
      const ih = iy1 - iy0;
      const base = [0, 0, 0];
      const dx2 = 2 / kx;
      const dy2 = 2 / ky;
      for (let py = 0, p = 0; py < h; py++) {
        const Y = (py + oy + 0.5) / ky;
        const v = (Y - iy0) / ih;
        // body colour down the cap height
        if (pal) {
          const x = clamp(v, 1 / 6, 5 / 6);
          const lo = x < 0.5 ? pal[0] : pal[1];
          const hi = x < 0.5 ? pal[1] : pal[2];
          let k = (x < 0.5 ? x - 1 / 6 : x - 0.5) * 3;
          k = k * k * (3 - 2 * k);
          for (let c = 0; c < 3; c++) base[c] = lo[c] + (hi[c] - lo[c]) * k;
        } else {
          const vert = 0.8 + 0.4 * smoothstep(0.0, 0.36, v) - 0.92 * smoothstep(0.42, 1.04, v);
          for (let c = 0; c < 3; c++) base[c] = core[c] * vert * 0.6;
        }
        for (let px = 0; px < w; px++, p++) {
          const d = dist[p];
          const c = cov[p * 4 + 3] / 255;
          const o = p * 4;
          const dOut = d > 0 ? d : 0;
          // outer glow (kept modest: the reference glass has very little halo)
          const glowA = 0.22 * Math.exp(-dOut / 20) + 0.16 * Math.exp(-dOut / 5);
          let cr = 0;
          let cgn = 0;
          let cb = 0;
          if (c > 0) {
            const q = d < 0 ? -d : 0;
            let nx;
            let ny;
            let zone;
            if (q < FRAME + GROOVE) {
              // rim tube (analytic profile across the outline) and the flat seam
              const xl = px > 0 ? dist[p - 1] : d;
              const xr = px < w - 1 ? dist[p + 1] : d;
              const yu = py > 0 ? dist[p - w] : d;
              const yd = py < h - 1 ? dist[p + w] : d;
              let gx = (xr - xl) * kx;
              let gy = (yd - yu) * ky;
              const gl = Math.hypot(gx, gy);
              if (gl > 1e-6) {
                gx /= gl;
                gy /= gl;
              } else {
                gx = 0;
                gy = 0;
              }
              const slope = q < FRAME ? ((HF * Math.PI) / FRAME) * Math.cos((Math.PI * q) / FRAME) : 0;
              nx = slope * gx;
              ny = slope * gy;
              zone = q < FRAME ? 0 : 1;
            } else {
              // rounded glass relief: normal from the blurred height field
              const hl = px > 0 ? hgt[p - 1] : hgt[p];
              const hr = px < w - 1 ? hgt[p + 1] : hgt[p];
              const hu = py > 0 ? hgt[p - w] : hgt[p];
              const hd = py < h - 1 ? hgt[p + w] : hgt[p];
              nx = -(hr - hl) / dx2;
              ny = -(hd - hu) / dy2;
              zone = 2;
            }
            let nz = 1;
            const nl = Math.hypot(nx, ny, nz);
            nx /= nl;
            ny /= nl;
            nz /= nl;
            const s1 = Math.pow(Math.max(0, nx * H1[0] + ny * H1[1] + nz * H1[2]), 46);
            const s2 = Math.pow(Math.max(0, nx * H2[0] + ny * H2[1] + nz * H2[2]), 22);
            const dif = Math.max(0, nx * L1[0] + ny * L1[1] + nz * L1[2]);
            // studio environment seen in the reflection vector: bright above, a side light on the right
            const ry = 2 * nz * ny;
            const rx = 2 * nz * nx;
            const env = 0.06 + 0.9 * smoothstep(0.1, -0.85, ry) + 0.3 * smoothstep(0.45, 0.95, rx);
            const fres = 0.04 + 0.96 * Math.pow(1 - nz, 3);
            if (zone === 0) {
              // clear glass rim: pale, bright along its crest
              const k = 0.42 + 0.85 * env * (0.55 + 0.45 * dif);
              cr = rim[0] * k + 1.1 * s1 + rim[0] * 0.6 * s2;
              cgn = rim[1] * k + 1.1 * s1 + rim[1] * 0.6 * s2;
              cb = rim[2] * k + 1.1 * s1 + rim[2] * 0.6 * s2;
            } else if (zone === 1) {
              cr = base[0] * 0.3 + rim[0] * 0.05;
              cgn = base[1] * 0.3 + rim[1] * 0.05;
              cb = base[2] * 0.3 + rim[2] * 0.05;
            } else {
              const hn = hgt[p] / HG;
              // tinted glass: light gathers toward the edges, saturated glow on the slopes facing
              // the key light, environment reflections at grazing angles, white speculars
              const edge = (1 - hn) * (1 - hn);
              const kb = (0.85 + 0.55 * edge) * (1 - fres);
              const kh = 1.35 * Math.pow(dif, 6) + 0.18 * edge;
              const sx = (((Y - iy0) * 0.6 + (((px + ox + 0.5) / kx) - ix0) * 0.8) / (0.6 * ih + 0.8 * iw));
              const strk = 0.16 * Math.exp(-(((sx - st0) / 0.035) ** 2)) + 0.1 * Math.exp(-(((sx - st1) / 0.02) ** 2));
              const line = 0.5 * Math.exp(-(((q - FRAME - GROOVE - 3) / 2.2) ** 2));
              const envG = 0.06 + 0.9 * smoothstep(0.1, -0.85, ry) + 0.12 * smoothstep(0.45, 0.95, rx);
              const ke = envG * fres * 0.55;
              const kl = kh + line + 0.25 * s2;
              const glint = rnd(5, i * 4000000 + py * 4000 + px, 0) < 0.0015 ? 0.35 : 0;
              const add = 0.9 * s1 + (strk + glint) * (0.4 + 0.6 * hn);
              cr = base[0] * kb + hl[0] * kl + envC[0] * ke + add;
              cgn = base[1] * kb + hl[1] * kl + envC[1] * ke + add;
              cb = base[2] * kb + hl[2] * kl + envC[2] * ke + add;
            }
          }
          // composite glass over its own glow (premultiplied maths, stored straight)
          const ga = (1 - c) * glowA;
          const A = c + ga;
          if (A > 0.001) {
            B[o] = (255 * (c * cr + ga * glowC[0])) / A;
            B[o + 1] = (255 * (c * cgn + ga * glowC[1])) / A;
            B[o + 2] = (255 * (c * cb + ga * glowC[2])) / A;
            B[o + 3] = 255 * A;
          }
          // flash: bright silhouette + glow
          const fa = c * 0.9 + (1 - c) * 0.7 * Math.exp(-dOut / 14);
          if (fa > 0.002) {
            F[o] = 255 * flashC[0];
            F[o + 1] = 255 * flashC[1];
            F[o + 2] = 255 * flashC[2];
            F[o + 3] = 255 * fa;
          }
          // rim only (cold glint far away)
          const ra = Math.min(1, Math.exp(-((d / 2.8) ** 2)) + 0.3 * Math.exp(-Math.abs(d) / 9));
          if (ra > 0.002) {
            R[o] = 255 * rimC[0];
            R[o + 1] = 255 * rimC[1];
            R[o + 2] = 255 * rimC[2];
            R[o + 3] = 255 * ra;
          }
        }
      }
      const toCanvas = (img) => {
        const c = makeCanvas(w, h);
        c.getContext('2d').putImageData(img, 0, 0);
        return c;
      };
      const body = toCanvas(bodyImg);
      const flash = toCanvas(flashImg);
      const rimSp = toCanvas(rimImg);
      const body1 = halfOf(body);
      const flash1 = halfOf(flash);
      const rim1 = halfOf(rimSp);
      return {
        ox, oy, w, h,
        cx: L.center[0] * kx,
        cy: L.center[1] * ky,
        // glint anchor: just inside the top-left corner of the ink box
        gx: (ix0 + 0.06 * iw) * kx,
        gy: (iy0 + 0.04 * ih) * ky,
        body: [body, body1, halfOf(body1)],
        flash: [flash, flash1, halfOf(flash1)],
        rim: [rimSp, rim1, halfOf(rim1)],
      };
    });
  }

  function buildSizeDependent() {
    kx = W / REF_W;
    ky = H / REF_H;
    kxw = kx * 1000;
    kyw = ky * 1000;
    // reference, pre-scaled once (blitted 1:1 every frame)
    refCanvas = makeCanvas(W, H);
    {
      const g = refCanvas.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(assets.reference, 0, 0, W, H);
    }
    refMasked = makeCanvas(W, H);
    {
      // refinement mask: the person matte plus every landed cell
      const m = makeCanvas(W, H);
      const mg = m.getContext('2d');
      mg.imageSmoothingEnabled = true;
      mg.imageSmoothingQuality = 'high';
      mg.drawImage(personMask.canvas, 0, 0, W, H);
      mg.imageSmoothingEnabled = false;
      mg.drawImage(cellCover, 0, 0, GW, GH, 0, 0, GW * step * kx, GH * step * ky);
      const g = refMasked.getContext('2d');
      g.drawImage(refCanvas, 0, 0);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(m, 0, 0);
    }
    // vignette: rendered on demand for the current strength (see drawVignette)
    vignetteCanvas = makeCanvas(W, H);
    vignetteKey = -1;
    featherCanvas = makeCanvas(Math.ceil(W * FEATHER) + 4, H);
    // light bands (sheen / restore) are confined to the rows of the word
    const wy0 = Math.max(0, Math.floor((meta.capHeight[0] - 40) * ky));
    const wy1 = Math.min(H, Math.ceil((meta.capHeight[1] + 40) * ky));
    bandCanvas = makeCanvas(Math.ceil(W * 0.36), wy1 - wy0);
    bandCanvas.y0 = wy0;
    ptsCanvas = makeCanvas(W, H);
    ptsCtx = ptsCanvas.getContext('2d');
    ptsImg = ptsCtx.createImageData(W, H);
    pts32 = new Uint32Array(ptsImg.data.buffer);
    buildLetterSprites();
    for (const sl of hazeSlots) {
      if (sl.canvas) sl.canvas.width = sl.canvas.height = 0;
      sl.canvas = null;
      sl.level = -1;
    }
    mosaicFinal = false;
    dirty = false;
  }

  buildGenericSprites();

  /* -------------------------------------------------------------- per-frame camera */
  const cam = { push: 0, s0: 1, cx: 0, cy: 0, roll: false, cr: 1, sr: 0, shx: 0, shy: 0 };
  function setCamera(state) {
    cam.push = state.camPush || 0;
    cam.s0 = D / (D + cam.push);
    cam.cx = W * 0.5;
    cam.cy = H * 0.5;
    const sh = state.shake || { x: 0, y: 0, roll: 0 };
    cam.shx = (sh.x || 0) * kxw;
    cam.shy = -(sh.y || 0) * kyw;
    const roll = sh.roll || 0;
    cam.cr = Math.cos(roll);
    cam.sr = Math.sin(roll);
    cam.roll = roll !== 0 || cam.shx !== 0 || cam.shy !== 0;
  }
  // world point at depth z -> canvas px (writes out[0], out[1], returns perspective scale)
  const tmp2 = [0, 0];
  function project(x, y, z, out) {
    const s = D / (D + cam.push - z);
    let X = cam.cx + x * kxw * s;
    let Y = cam.cy - y * kyw * s;
    if (cam.roll) {
      const dx = X - cam.cx;
      const dy = Y - cam.cy;
      X = cam.cx + dx * cam.cr - dy * cam.sr + cam.shx;
      Y = cam.cy + dx * cam.sr + dy * cam.cr + cam.shy;
    }
    out[0] = X;
    out[1] = Y;
    return s;
  }
  // canvas px (picture plane) -> screen px with perspective scale s about the centre, plus shake
  function screenOf(X, Y, s, out) {
    let x = cam.cx + (X - cam.cx) * s;
    let y = cam.cy + (Y - cam.cy) * s;
    if (cam.roll) {
      const dx = x - cam.cx;
      const dy = y - cam.cy;
      x = cam.cx + dx * cam.cr - dy * cam.sr + cam.shx;
      y = cam.cy + dx * cam.sr + dy * cam.cr + cam.shy;
    }
    out[0] = x;
    out[1] = y;
  }

  /* -------------------------------------------------------------- layers */
  // Background: black plus the ambient haze, soft crimson (left) and cyan (right) glows.
  // The glows are gradients (the rasteriser dithers gradients, which keeps these very dark ramps
  // free of banding), rendered into cached canvases at discrete levels (HAZE_STEP apart); a frame
  // cross-fades the two levels around the current one, so a cache is re-rendered only when the
  // haze crosses a level. The impact pulse is a brief additive boost of the same layer. Every cache
  // depends only on its level, so frames stay a pure function of the timeline state.
  // ~1/160 of full intensity (< 1.5 LSB at the peak), aligned so that the long hold during the
  // portrait assembly sits exactly on a level (one cached blit per frame there)
  const HAZE_STEP = (() => {
    const a = clamp01((VT.hazeHold || 0) * 0.35);
    const n = Math.round(a * 160);
    return a > 0.01 && n > 0 ? a / n : 1 / 160;
  })();
  function hazeLevel(level) {
    for (const sl of hazeSlots) if (sl.level === level && sl.canvas) return sl.canvas;
    return null;
  }
  function renderHazeLevel(level, keep) {
    const sl = hazeSlots[0].canvas === keep && keep ? hazeSlots[1] : hazeSlots[0];
    if (!sl.canvas) sl.canvas = makeCanvas(W, H);
    sl.level = level;
    const g = sl.canvas.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const a = level * HAZE_STEP;
    if (a > 0) {
      g.globalCompositeOperation = 'lighter';
      const blob = (fx, fy, fr, c) => {
        const x = fx * W;
        const y = fy * H;
        const r = fr * W;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, css(c, a));
        gr.addColorStop(0.3, css(c, a * 0.55));
        gr.addColorStop(0.65, css(c, a * 0.16));
        gr.addColorStop(1, css(c, 0));
        g.fillStyle = gr;
        const x0 = Math.max(0, Math.floor(x - r));
        const x1 = Math.min(W, Math.ceil(x + r));
        const y0 = Math.max(0, Math.floor(y - r));
        const y1 = Math.min(H, Math.ceil(y + r));
        g.fillRect(x0, y0, x1 - x0, y1 - y0);
      };
      blob(0.25, 0.45, 0.48, PALETTE.crimson);
      blob(0.75, 0.45, 0.48, PALETTE.cyan);
      g.globalCompositeOperation = 'source-over';
    }
    return sl.canvas;
  }
  function drawBackground(state) {
    const x = clamp01((state.haze || 0) * 0.35) / HAZE_STEP;
    const k = Math.floor(x + 0.002);
    let f = x - k;
    if (f < 0.002) f = 0;
    let c0 = hazeLevel(k);
    let c1 = f > 0.002 ? hazeLevel(k + 1) : null;
    if (!c0) c0 = renderHazeLevel(k, c1);
    if (f > 0.002 && !c1) c1 = renderHazeLevel(k + 1, c0);
    ctx.drawImage(c0, 0, 0);
    if (c1) {
      ctx.globalAlpha = f;
      ctx.drawImage(c1, 0, 0);
    }
    const p = Math.min(1, 0.45 * (state.pulse || 0));
    if (p > 0.004 && x > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = p * (1 - f);
      ctx.drawImage(c0, 0, 0);
      if (c1) {
        ctx.globalAlpha = p * f;
        ctx.drawImage(c1, 0, 0);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
  }

  function drawSweep(state) {
    const amt = state.sweepAmt || 0;
    if (amt < 0.002) return;
    const X = state.sweep * W;
    ctx.globalCompositeOperation = 'lighter';
    // soft vertical band
    const bw = 0.24 * W;
    const g = ctx.createLinearGradient(X - bw / 2, 0, X + bw / 2, 0);
    g.addColorStop(0, 'rgba(120,170,255,0)');
    g.addColorStop(0.32, `rgba(140,185,255,${0.035 * amt})`);
    g.addColorStop(0.5, `rgba(215,232,255,${0.11 * amt})`);
    g.addColorStop(0.68, `rgba(140,185,255,${0.035 * amt})`);
    g.addColorStop(1, 'rgba(120,170,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(X - bw / 2, 0, bw, H);
    // anamorphic streak across the letters' centre line
    project(0, refToWorld(0, 704)[1], 0, tmp2);
    const Y = tmp2[1];
    ctx.globalAlpha = clamp01(0.55 * amt);
    ctx.drawImage(streakSprite, X - 0.75 * W, Y - 0.022 * H, 1.5 * W, 0.044 * H);
    ctx.globalAlpha = clamp01(0.9 * amt);
    ctx.drawImage(streakSprite, X - 0.42 * W, Y - 0.005 * H, 0.84 * W, 0.01 * H);
    // a small hot spot where band and streak cross
    ctx.globalAlpha = clamp01(0.5 * amt);
    const r = 0.05 * W;
    ctx.drawImage(glowSprite, X - r, Y - r, 2 * r, 2 * r);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  const poseTmp = {};
  const order = [0, 1, 2, 3, 4, 5];
  const place = { x: 0, y: 0, w: 0, h: 0, s: 1, lvl: 0 };
  function placeLetter(i, pose, out) {
    const sp = sprites[i];
    const s = D / (D + cam.push - (pose.z || 0));
    const offX = ((pose.ox || 0) + (pose.vx || 0)) * kxw;
    const offY = -((pose.oy || 0) + (pose.vy || 0)) * kyw;
    const fx = Math.cos(pose.ry || 0);
    const fy = Math.cos(pose.rx || 0);
    screenOf(sp.cx + offX, sp.cy + offY, s, tmp2);
    const sw = s * fx;
    const sh = s * fy;
    if (!cam.roll && Math.abs(s - 1) < 2e-4 && Math.abs(offX) < 0.02 && Math.abs(offY) < 0.02 && fx > 0.99999 && fy > 0.99999) {
      out.x = sp.ox;
      out.y = sp.oy;
      out.w = sp.w;
      out.h = sp.h;
    } else {
      out.x = tmp2[0] - (sp.cx - sp.ox) * sw;
      out.y = tmp2[1] - (sp.cy - sp.oy) * sh;
      out.w = sp.w * sw;
      out.h = sp.h * sh;
    }
    out.s = s;
    const m = Math.min(sw, sh);
    out.lvl = m < 0.3 ? 2 : m < 0.6 ? 1 : 0;
    out.gx = tmp2[0] + (sp.gx - sp.cx) * sw;
    out.gy = tmp2[1] + (sp.gy - sp.cy) * sh;
  }

  function drawLetters(state, t) {
    const L = state.letters;
    const dim = state.wordDim == null ? 1 : state.wordDim;
    // far letters first (in-flight letters pass behind the landed ones)
    for (let a = 1; a < 6; a++) {
      const v = order[a];
      let b = a - 1;
      while (b >= 0 && (L[order[b]].z || 0) > (L[v].z || 0)) {
        order[b + 1] = order[b];
        b--;
      }
      order[b + 1] = v;
    }
    for (let n = 0; n < 6; n++) {
      const i = order[n];
      const pose = L[i];
      if (!pose || !pose.visible) continue;
      const sp = sprites[i];
      const alpha = (pose.alpha || 0) * dim;
      // motion blur: fainter copies at slightly earlier poses while in flight
      if (!pose.landed && alpha > 0.002) {
        for (let k = 3; k >= 1; k--) {
          const q = letterPose(i, t - k * 0.008, poseTmp);
          const qa = (q.alpha || 0) * dim * (0.62 - 0.14 * k);
          if (!q.visible || qa < 0.003) continue;
          placeLetter(i, q, place);
          ctx.globalAlpha = qa;
          ctx.drawImage(sp.body[place.lvl], place.x, place.y, place.w, place.h);
        }
      }
      placeLetter(i, pose, place);
      if (alpha > 0.002) {
        ctx.globalAlpha = clamp01(alpha);
        ctx.drawImage(sp.body[place.lvl], place.x, place.y, place.w, place.h);
      }
      const glint = pose.glint || 0;
      const flash = pose.flash || 0;
      if (glint > 0.003 || flash > 0.004) {
        ctx.globalCompositeOperation = 'lighter';
        if (flash > 0.004) {
          ctx.globalAlpha = clamp01(flash * 0.85 * dim);
          ctx.drawImage(sp.flash[place.lvl], place.x, place.y, place.w, place.h);
        }
        if (glint > 0.003) {
          // a cold reflection along the rim while the body is still invisible, plus a star
          ctx.globalAlpha = clamp01(glint * 0.55 * (1 - alpha));
          ctx.drawImage(sp.rim[place.lvl], place.x, place.y, place.w, place.h);
          const size = (120 + 140 * glint) * kx * (0.55 + 0.45 * place.s);
          ctx.globalAlpha = clamp01(glint);
          ctx.drawImage(starSprite, place.gx - size / 2, place.gy - size / 2, size, size);
          const gs = size * 0.6;
          ctx.globalAlpha = clamp01(glint * 0.5);
          ctx.drawImage(glowSprite, place.gx - gs / 2, place.gy - gs / 2, gs, gs);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.globalAlpha = 1;
  }

  // additive light band clipped to a letter mask (word sheen / restore sweep)
  function drawBand(maskCanvas, xCenter, halfWidth, slant, amt, colA, colB) {
    const bc = bandCanvas;
    const bw = bc.width;
    const bh = bc.height;
    const y0 = bc.y0;
    const extent = halfWidth + Math.abs(slant) * bh * 0.5 + 2;
    const x0 = Math.floor(xCenter - extent);
    const w = Math.min(bw, Math.ceil(2 * extent) + 2);
    if (x0 + w <= 0 || x0 >= W || amt < 0.003) return;
    const g = bc.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, bh);
    // band axis: perpendicular to a line slanted by `slant` (dx per dy)
    const cxl = xCenter - x0;
    const cyl = bh * 0.5;
    const nx = 1 / Math.hypot(1, slant);
    const ny = -slant * nx;
    const gr = g.createLinearGradient(cxl - nx * halfWidth, cyl - ny * halfWidth, cxl + nx * halfWidth, cyl + ny * halfWidth);
    gr.addColorStop(0, colA + '0)');
    gr.addColorStop(0.3, colA + '0.35)');
    gr.addColorStop(0.5, colB + '1)');
    gr.addColorStop(0.7, colA + '0.35)');
    gr.addColorStop(1, colA + '0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, bh);
    g.globalCompositeOperation = 'destination-in';
    const mw = maskCanvas.width / REF_W; // mask px per reference px
    const mh = maskCanvas.height / REF_H;
    g.drawImage(maskCanvas, (x0 / kx) * mw, (y0 / ky) * mh, (w / kx) * mw, (bh / ky) * mh, 0, 0, w, bh);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp01(amt);
    ctx.drawImage(bc, 0, 0, w, bh, x0, y0, w, bh);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawSheen(state) {
    const amt = (state.wordSheenAmt || 0) * (state.wordDim == null ? 1 : state.wordDim);
    if (amt < 0.003) return;
    const L = meta.letters;
    const xr = mix(L[0].ink[0], L[5].ink[2], state.wordSheen);
    drawBand(lettersMask.canvas, xr * kx, 0.055 * W, 0.36, amt * 0.6, 'rgba(225,238,255,', 'rgba(255,255,255,');
  }

  function drawRings(state, t) {
    let any = false;
    for (let i = 0; i < 6; i++) {
      const a = t - BEATS.impacts[i];
      if (a < 0 || a > RING_MAX_AGE) continue;
      if (!any) {
        ctx.globalCompositeOperation = 'lighter';
        any = true;
      }
      const fade = Math.exp(-a / 0.35) * (1 - smoothstep(0.85, RING_MAX_AGE, a)) * (i === 5 ? 1.2 : 1);
      const c = PALETTE.letterCore[i];
      const [wx, wy] = letterCenterW[i];
      const s = project(wx, wy, 0, tmp2);
      const R = 0.9 * a * kxw * s;
      const th = (0.012 + 0.06 * a) * kxw * s;
      const hot = mixc(c, WHITE, 0.45);
      ctx.beginPath();
      ctx.arc(tmp2[0], tmp2[1], Math.max(0.5, R), 0, TWO_PI);
      ctx.lineWidth = th * 2.4;
      ctx.strokeStyle = css(c, 0.16 * fade);
      ctx.stroke();
      ctx.lineWidth = th;
      ctx.strokeStyle = css(c, 0.32 * fade);
      ctx.stroke();
      ctx.lineWidth = Math.max(1, th * 0.22);
      ctx.strokeStyle = css(hot, 0.55 * fade);
      ctx.stroke();
      // impact light at the centre of the ring
      const fl = Math.exp(-a / 0.12);
      if (fl > 0.01) {
        const r = 0.42 * kxw * s;
        ctx.globalAlpha = clamp01(0.4 * fl);
        ctx.drawImage(glowSprite, tmp2[0] - r, tmp2[1] - r, 2 * r, 2 * r);
        ctx.globalAlpha = 1;
      }
    }
    if (any) ctx.globalCompositeOperation = 'source-over';
  }

  /* ---- landed particle mosaic (one texel per particle, opaque) */
  function drawMosaic(t) {
    if (t < tLandMin) return;
    const final = t >= tLandMax + LAND_FADE;
    if (!(final && mosaicFinal)) {
      mosaic32.fill(0);
      for (let j = 0; j < N; j++) {
        const tl = pTl[j];
        if (t < tl) continue;
        const cell = pCell[j];
        if (cell < 0) continue;
        const age = t - tl;
        let a = 255;
        if (age < LAND_FADE) {
          const u = age / LAND_FADE;
          a = (u * u * (3 - 2 * u) * 255) | 0;
        }
        mosaic32[cell] = (pPack[j] | (a << 24)) >>> 0;
      }
      mosaicCtx.putImageData(mosaicImg, 0, 0);
      mosaicFinal = final;
    }
    screenOf(0, 0, cam.s0, tmp2);
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mosaicCanvas, 0, 0, GW, GH, tmp2[0], tmp2[1], GW * step * kx * cam.s0, GH * step * ky * cam.s0);
    ctx.imageSmoothingEnabled = prev;
  }

  /* ---- point layer: dust */
  function splatDust(d, state, t, opacity, withFx) {
    if (opacity < 0.002) return;
    const sweepAmt = withFx ? state.sweepAmt || 0 : 0;
    const sweepX = (state.sweep || 0) * W;
    const sweepW = 0.075 * W;
    const res = W / 1280;
    const gain = 255 * 0.55 * opacity;
    // active ripples (world centres, radii)
    let nr = 0;
    const rip = rippleTmp;
    if (withFx) {
      for (let i = 0; i < 6; i++) {
        const a = t - BEATS.impacts[i];
        if (a <= 0 || a > RING_MAX_AGE) continue;
        rip[nr * 4] = letterCenterW[i][0];
        rip[nr * 4 + 1] = letterCenterW[i][1];
        rip[nr * 4 + 2] = 0.9 * a;
        rip[nr * 4 + 3] = 0.045 * Math.exp(-a / 0.45) * (i === 5 ? 1.25 : 1);
        nr++;
      }
    }
    for (let i = 0; i < DUST_COUNT; i++) {
      const o = i * 16;
      const ax = dust[o + 5];
      let x = dust[o] + dust[o + 3] * t + ax * Math.sin(dust[o + 6] * t + dust[o + 7]);
      let y = dust[o + 1] + dust[o + 4] * t + ax * 0.8 * Math.cos(dust[o + 6] * 0.83 * t + dust[o + 7] * 1.7);
      const ex = dust[o + 11];
      const ey = dust[o + 12];
      x = ((((x + ex) % (2 * ex)) + 2 * ex) % (2 * ex)) - ex;
      y = ((((y + ey) % (2 * ey)) + 2 * ey) % (2 * ey)) - ey;
      for (let r = 0; r < nr; r++) {
        const dx = x - rip[r * 4];
        const dy = y - rip[r * 4 + 1];
        const dd = Math.sqrt(dx * dx + dy * dy) + 1e-6;
        const q = (dd - rip[r * 4 + 2]) / 0.07;
        const push = rip[r * 4 + 3] * Math.exp(-q * q);
        x += (dx / dd) * push;
        y += (dy / dd) * push;
      }
      const z = dust[o + 2];
      const s = project(x, y, z, tmp2);
      const X = tmp2[0];
      const Y = tmp2[1];
      if (X < -4 || Y < -4 || X > W + 4 || Y > H + 4) continue;
      let b = dust[o + 8] * (0.62 + 0.38 * Math.sin(dust[o + 9] * t + dust[o + 10])) * gain * (0.55 + 0.45 * s);
      if (sweepAmt > 0) {
        const q = (X - sweepX) / sweepW;
        b *= 1 + 3.2 * sweepAmt * Math.exp(-q * q);
      }
      const c = dustTint[dust[o + 13]];
      if (dust[o + 14] > 0) splatDisc(d, W, H, X, Y, 1.6 * s * res + 0.4, c[0] * b * 1.3, c[1] * b * 1.3, c[2] * b * 1.3);
      else if (res > 1.2) splatBox(d, W, H, X, Y, res * s, c[0] * b, c[1] * b, c[2] * b);
      else splatPoint(d, W, H, X, Y, c[0] * b, c[1] * b, c[2] * b);
    }
  }
  const rippleTmp = new Float64Array(6 * 4);

  /* ---- point layer: impact sparks (closed-form ballistic flight with drag) */
  function splatSparks(d, t) {
    const res = W / 1280;
    const drag = 3.0;
    const grav = 1.35;
    for (let i = 0; i < 6; i++) {
      const a0 = t - BEATS.impacts[i];
      if (a0 <= 0 || a0 > SPARK_MAX_AGE) continue;
      const S = sparks[i];
      const rim = PALETTE.letterRim[i];
      const core = PALETTE.letterCore[i];
      const boost = i === 5 ? 1.25 : 1;
      for (let k = 0; k < SPARKS; k++) {
        const o = k * 8;
        const a = a0 - S[o + 5];
        const life = S[o + 4];
        if (a <= 0 || a >= life) continue;
        const u = a / life;
        const fade = Math.pow(1 - u, 1.6) * S[o + 6] * boost;
        // head and tail of the streak
        const ta = Math.max(0, a - 0.03);
        const e1 = 1 - Math.exp(-drag * a);
        const e0 = 1 - Math.exp(-drag * ta);
        const vx = S[o + 2];
        const vy = S[o + 3] + grav / drag;
        const hx = S[o] + (vx * e1) / drag;
        const hy = S[o + 1] + (vy * e1) / drag - (grav / drag) * a;
        const qx = S[o] + (vx * e0) / drag;
        const qy = S[o + 1] + (vy * e0) / drag - (grav / drag) * ta;
        project(hx, hy, 0, tmp2);
        const X1 = tmp2[0];
        const Y1 = tmp2[1];
        project(qx, qy, 0, tmp2);
        const X0 = tmp2[0];
        const Y0 = tmp2[1];
        const heat = clamp01(1 - u * 1.4);
        const cr = mix(mix(rim[0], core[0], 0.35), 1, heat);
        const cg = mix(mix(rim[1], core[1], 0.35), 1, heat);
        const cb = mix(mix(rim[2], core[2], 0.35), 1, heat);
        const I = 255 * 1.1 * fade;
        // 4 samples along the streak, brightest at the head
        for (let m = 0; m < 4; m++) {
          const f = m / 3;
          const w = (1 - 0.7 * f) * 0.42;
          const X = mix(X1, X0, f);
          const Y = mix(Y1, Y0, f);
          if (res > 1.2) splatBox(d, W, H, X, Y, res, cr * I * w, cg * I * w, cb * I * w);
          else splatPoint(d, W, H, X, Y, cr * I * w, cg * I * w, cb * I * w);
        }
      }
    }
  }

  /* ---- point layer: airborne nano-particles */
  function splatParticles(d, state, t) {
    if (t <= tEmMin) return;
    if (t >= tLandMax + AFTERGLOW) return;
    const Om = omegaAt(t);
    const rep = state.repel || 0;
    const swarm = state.swarm == null ? 1 : state.swarm;
    setTurbTime(t);
    const T0 = turbTime[0];
    const T1 = turbTime[1];
    const T2 = turbTime[2];
    const T3 = turbTime[3];
    const T4 = turbTime[4];
    const T5 = turbTime[5];
    const T6 = turbTime[6];
    const T7 = turbTime[7];
    const push = cam.push;
    const hcx = cam.cx;
    const hcy = cam.cy;
    const rollOn = cam.roll;
    const cr = cam.cr;
    const sr = cam.sr;
    const shx = cam.shx;
    const shy = cam.shy;
    const res = W / 1280;
    const glow = TUNING.flightGlow || 1.35;
    const gainAir = 255 * 1.6 * glow * swarm;
    const twT = t * 7.3;
    const pf = pfield;
    for (let j = 0; j < N; j++) {
      const tl = pTl[j];
      let px;
      let py;
      let z;
      let mixE;
      let I;
      let sparkle = 0;
      if (t >= tl) {
        // landed: the airborne glow lingers briefly on the target while the square fades in
        const age = t - tl;
        if (age >= AFTERGLOW) continue;
        const u = age / AFTERGLOW;
        px = pTx[j];
        py = pTy[j];
        z = 0;
        mixE = 0;
        I = gainAir * (1 - u) * (1 - u);
        sparkle = 0.6 * Math.sin(Math.PI * u) * (1 - u);
      } else {
        const te = pTe[j];
        if (t <= te) continue;
        const tau = t - te;
        let alpha = tau >= EMERGE_FADE ? 1 : smoothstep(0, EMERGE_FADE, tau);
        // free swarm (pre-rotation vector from C)
        const lift = tau < 6 ? 0.05 * (1 - Math.exp(-tau * 2)) : 0.05;
        const p1x = pSx[j] + pNx[j] * lift;
        const p1y = pSy[j] + pNy[j] * lift + 0.02 * tau;
        let e = (tau - 0.15) / 3.05;
        e = e < 0 ? 0 : e > 1 ? 1 : e;
        e = e * e * (3 - 2 * e);
        const ee = e * e * (3 - 2 * e);
        const amp = 0.06 * (0.3 + 0.7 * e);
        const o = j * 8;
        const ux = 0.62 * (T0 * pTurb[o + 1] + T1 * pTurb[o]) + 0.38 * (T2 * pTurb[o + 3] + T3 * pTurb[o + 2]);
        const uy = 0.62 * (T4 * pTurb[o + 5] + T5 * pTurb[o + 4]) + 0.38 * (T6 * pTurb[o + 7] + T7 * pTurb[o + 6]);
        let vx = p1x + (pHx[j] - p1x) * ee + amp * ux - CX;
        let vy = p1y + (pHy[j] - p1y) * ee + amp * uy - CY;
        const rv = Math.sqrt(vx * vx + vy * vy);
        const rot = (Om * SWIRL) / (SWIRL_CORE + rv);
        let ta = rot * TRIG_K;
        let tf = Math.floor(ta);
        let tr = ta - tf;
        let ti = tf & TRIG_MASK;
        let s = SIN_T[ti] + (SIN_T[ti + 1] - SIN_T[ti]) * tr;
        ti = (ti + TRIG_Q) & TRIG_MASK;
        let c = SIN_T[ti] + (SIN_T[ti + 1] - SIN_T[ti]) * tr;
        // free position (rotated) — needed for the repulsion lookup
        let fx = CX + vx * c - vy * s;
        let fy = CY + vx * s + vy * c;
        let pushx = 0;
        let pushy = 0;
        if (rep > 0.001) {
          const gx = (fx + 1.36) * (FW / 2.72) - 0.5;
          const gy = (0.765 - fy) * (FH / 1.53) - 0.5;
          if (gx > 0 && gy > 0 && gx < FW - 1 && gy < FH - 1) {
            const ix = gx | 0;
            const iy = gy | 0;
            const ax = gx - ix;
            const ay = gy - iy;
            const q = (iy * FW + ix) * 3;
            const q2 = q + FW * 3;
            const w00 = (1 - ax) * (1 - ay);
            const w10 = ax * (1 - ay);
            const w01 = (1 - ax) * ay;
            const w11 = ax * ay;
            const m = pf[q] * w00 + pf[q + 3] * w10 + pf[q2] * w01 + pf[q2 + 3] * w11;
            if (m > 0.01) {
              const dx = pf[q + 1] * w00 + pf[q + 4] * w10 + pf[q2 + 1] * w01 + pf[q2 + 4] * w11;
              const dy = pf[q + 2] * w00 + pf[q + 5] * w10 + pf[q2 + 2] * w01 + pf[q2 + 5] * w11;
              const band = 4 * m * (1 - m);
              pushx = dx * band * rep * 0.045;
              pushy = dy * band * rep * 0.045;
              alpha *= 1 - 0.8 * rep * smoothstep(0.45, 0.95, m);
            }
          }
        }
        z = pZh[j] * ee;
        const ts = pTs[j];
        if (t > ts) {
          // flight: interpolate in a frame rotating from the live vortex angle to the landing angle
          const u = (t - ts) * pIf[j];
          const lx = u * LAND_N;
          const li = lx | 0;
          const w = LAND_T[li] + (LAND_T[li + 1] - LAND_T[li]) * (lx - li);
          const iw = 1 - w;
          const phi = rot + w * (pPhT[j] - rot) + 0.9 * w * iw;
          ta = phi * TRIG_K;
          tf = Math.floor(ta);
          tr = ta - tf;
          ti = tf & TRIG_MASK;
          s = SIN_T[ti] + (SIN_T[ti + 1] - SIN_T[ti]) * tr;
          ti = (ti + TRIG_Q) & TRIG_MASK;
          c = SIN_T[ti] + (SIN_T[ti + 1] - SIN_T[ti]) * tr;
          const mx = iw * vx + w * pQx[j];
          const my = iw * vy + w * pQy[j];
          px = CX + mx * c - my * s + pushx * iw;
          py = CY + mx * s + my * c + pushy * iw;
          z *= iw;
          mixE = iw > 0 ? 0.65 * iw : 0;
          alpha = mix(alpha, 1, w > 1 ? 1 : w);
        } else {
          px = fx + pushx;
          py = fy + pushy;
          mixE = 0.65;
        }
        I = gainAir * alpha;
        if (I < 0.5) continue;
      }
      // perspective + camera
      const sp = D / (D + push - z);
      let X = hcx + px * kxw * sp;
      let Y = hcy - py * kyw * sp;
      if (rollOn) {
        const dx = X - hcx;
        const dy = Y - hcy;
        X = hcx + dx * cr - dy * sr + shx;
        Y = hcy + dx * sr + dy * cr + shy;
      }
      if (X < -8 || Y < -8 || X > W + 8 || Y > H + 8) continue;
      const j3 = j * 3;
      const atten = sp < 1 ? 0.45 + 0.55 * sp : 1;
      const ka = (twT * (0.6 + pTurb[j * 8]) + j) * TRIG_K;
      const kf = Math.floor(ka);
      const kt = kf & TRIG_MASK;
      const k = I * atten * (0.78 + 0.22 * (SIN_T[kt] + (SIN_T[kt + 1] - SIN_T[kt]) * (ka - kf)));
      let r = (pCol[j3] + (pEn[j3] - pCol[j3]) * mixE) * k;
      let g = (pCol[j3 + 1] + (pEn[j3 + 1] - pCol[j3 + 1]) * mixE) * k;
      let b = (pCol[j3 + 2] + (pEn[j3 + 2] - pCol[j3 + 2]) * mixE) * k;
      if (sparkle > 0) {
        const ks = sparkle * gainAir;
        r += pEn[j3] * ks;
        g += pEn[j3 + 1] * ks;
        b += pEn[j3 + 2] * ks;
      }
      const size = res * (z > 0 ? 1.6 + 7 * z : 1.6 * sp);
      if (size <= 1.75) splatPoint(d, W, H, X, Y, r, g, b);
      else {
        // particles closer than the picture plane grow into soft bokeh discs; they gain some energy
        // with their size so that they stay visible instead of fading into a faint blur
        const eb = z > 0 ? 1 + 4 * z : 1;
        if (size <= 2.8) splatBox(d, W, H, X, Y, size, r * eb, g * eb, b * eb);
        else splatDisc(d, W, H, X, Y, size * 0.62, r * eb, g * eb, b * eb);
      }
    }
  }

  /* ---- point layer: the landed silhouette outline glows until the figure has filled in */
  const silIdx = Int32Array.from(silList);
  const silRGB = Float32Array.from(silColList);
  const silPt = [0, 0];
  function splatSilhouette(d, t) {
    const g = silhouetteGlow(t);
    if (g < 0.002 || t < tLandMin) return;
    const res = W / 1280;
    const rad = 3.2 * res;
    // energy per particle scales with the area of the line so it looks the same at every size
    const gain = 255 * 6 * g * res * res;
    for (let k = 0; k < silIdx.length; k++) {
      const j = silIdx[k];
      const age = t - pTl[j];
      if (age < 0) continue;
      project(pTx[j], pTy[j], 0, silPt);
      const X = silPt[0];
      const Y = silPt[1];
      if (X < -8 || Y < -8 || X > W + 8 || Y > H + 8) continue;
      const q = gain * (age < LAND_FADE ? smoothstep(0, LAND_FADE, age) : 1);
      const k3 = k * 3;
      if (rad > 1.4) splatDisc(d, W, H, X, Y, rad, silRGB[k3] * q, silRGB[k3 + 1] * q, silRGB[k3 + 2] * q);
      else splatBox(d, W, H, X, Y, Math.max(1.05, 2 * rad), silRGB[k3] * q, silRGB[k3 + 1] * q, silRGB[k3 + 2] * q);
    }
  }

  function pointPass(state, t, final) {
    pts32.fill(0xff000000); // opaque black: adds nothing where no point lands
    const d = ptsImg.data;
    lap('pp.clear');
    if (final) {
      splatDust(d, state, t, (state.finalDust || 0) * 0.5, false);
    } else {
      splatDust(d, state, t, state.dust || 0, true);
      lap('pp.dust');
      splatSparks(d, t);
      lap('pp.sparks');
      splatParticles(d, state, t);
      splatSilhouette(d, t);
      lap('pp.particles');
    }
    ptsCtx.putImageData(ptsImg, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(ptsCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }

  function scenePointsActive(state, t) {
    if ((state.dust || 0) > 0.002) return true;
    if (t > tEmMin && t < tLandMax + AFTERGLOW) return true;
    for (let i = 0; i < 6; i++) {
      const a = t - BEATS.impacts[i];
      if (a > 0 && a < SPARK_MAX_AGE) return true;
    }
    return false;
  }

  /* ---- final refinement and restore sweep */
  function drawRefine(state) {
    const a = state.refine || 0;
    if (a < 0.002) return;
    ctx.globalAlpha = clamp01(a);
    ctx.drawImage(refMasked, 0, 0);
    ctx.globalAlpha = 1;
  }

  function drawRestore(state) {
    const front = (state.restore == null ? -1 : state.restore) * W;
    const f = FEATHER * W;
    const xa = front - f;
    const xb = front;
    if (xb > 0) {
      const hard = Math.floor(clamp(xa, 0, W));
      if (hard > 0) ctx.drawImage(refCanvas, 0, 0, hard, H, 0, 0, hard, H);
      const x1 = Math.min(W, Math.ceil(xb));
      if (x1 > hard) {
        const fw = x1 - hard;
        const g = featherCanvas.getContext('2d');
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, featherCanvas.width, H);
        g.drawImage(refCanvas, hard, 0, fw, H, 0, 0, fw, H);
        g.globalCompositeOperation = 'destination-in';
        const gr = g.createLinearGradient(xa - hard, 0, xb - hard, 0);
        gr.addColorStop(0, 'rgba(0,0,0,1)');
        gr.addColorStop(0.25, 'rgba(0,0,0,0.84)');
        gr.addColorStop(0.5, 'rgba(0,0,0,0.5)');
        gr.addColorStop(0.75, 'rgba(0,0,0,0.16)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, fw, H);
        ctx.drawImage(featherCanvas, 0, 0, fw, H, hard, 0, fw, H);
      }
    }
    const amt = state.restoreAmt || 0;
    if (amt > 0.003) {
      drawBand(visLetters, front, 0.045 * W, 0, amt * 0.9, 'rgba(170,215,255,', 'rgba(255,255,255,');
    }
  }

  // Elliptical vignette with a smooth (kink-free) falloff, applied as a multiply by an opaque
  // white-to-grey layer: white is an exact identity, so the untouched centre keeps its exact values
  // (a black layer at tiny alpha would knock dark pixels down by one level along its inner edge).
  // Rendered at its final strength (gradient dithering survives), re-rendered only if it changes.
  function drawVignette(state) {
    const v = clamp01(state.vignette || 0);
    if (v < 0.002) return;
    const key = Math.round(v * 1000);
    if (key !== vignetteKey) {
      const g = vignetteCanvas.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      g.setTransform(1, 0, 0, H / W, 0, 0);
      const R = W * 0.5 * Math.SQRT2;
      const k = key / 1000;
      const gr = g.createRadialGradient(W / 2, W / 2, R * 0.28, W / 2, W / 2, R);
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        // smooth ease-in from 0 (no visible inner edge) to 0.92 at the corners
        const dark = k * 0.92 * u * u * (1.6 - 0.6 * u);
        const c = Math.round(255 * (1 - dark));
        gr.addColorStop(u, `rgb(${c},${c},${c})`);
      }
      g.fillStyle = gr;
      g.fillRect(0, 0, W, W);
      g.setTransform(1, 0, 0, 1, 0, 0);
      vignetteKey = key;
    }
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(vignetteCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }

  /* -------------------------------------------------------------- engine API */
  // Interactive playback only (never in capture mode): the backing store is bounded to
  // MAX_PIXELS, and adapt() lowers the internal resolution in steps while the measured frame
  // rate stays below ~28 fps (the browser scales the canvas up to its CSS size). It only ever
  // steps down, so the picture cannot oscillate; at any resolution a frame is still a pure
  // function of (state, t).
  const MAX_PIXELS = 1920 * 1080;
  const SCALE_STEPS = [1, 0.84, 0.7, 0.58];
  let scaleStep = 0;
  let slowReports = 0;
  let lastSize = null;
  function resize(cssWidth, cssHeight, dpr = 1) {
    lastSize = [cssWidth, cssHeight, dpr];
    let k = dpr || 1;
    if (!opts.capture) {
      const px = cssWidth * cssHeight * k * k;
      if (px > MAX_PIXELS) k *= Math.sqrt(MAX_PIXELS / px);
      k *= SCALE_STEPS[scaleStep];
    }
    const w = Math.max(2, Math.round(cssWidth * k));
    const h = Math.max(2, Math.round(cssHeight * k));
    if (twin) {
      twin.style.width = `${Math.round(cssWidth)}px`;
      twin.style.height = `${Math.round(cssHeight)}px`;
    }
    if (w === W && h === H && !dirty) return;
    W = w;
    H = h;
    canvas.width = W;
    canvas.height = H;
    dirty = true;
  }

  const stats = { ms: 0, sections: opts.profile ? {} : null };
  // optional per-section profiling (?profile in a harness): flushes the canvas after each
  // section so that deferred rasterisation is attributed to the right step
  let lapT = 0;
  function lap(name) {
    const sec = stats.sections;
    if (!sec) return;
    ctx.getImageData(0, 0, 1, 1);
    const now = performance.now();
    sec[name] = (sec[name] || 0) + (now - lapT);
    lapT = now;
  }
  function render(state, t) {
    const t0 = performance.now();
    lapT = t0;
    if (!W || !H) resize(canvas.width || 1280, canvas.height || 720, 1);
    if (dirty) buildSizeDependent();
    if (typeof t !== 'number') t = state.t || 0;
    setCamera(state);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';

    const restore = state.restore == null ? -1 : state.restore;
    const covered = t >= BEATS.restoreSweep[1] || restore * W - FEATHER * W >= W;
    if (covered) {
      // the final composition is exactly the reference frame
      ctx.drawImage(refCanvas, 0, 0);
    } else {
      drawBackground(state);
      drawSweep(state);
      lap('bg');
      drawRings(state, t);   // the shock wave spreads across the plane behind the stamped letter
      lap('rings');
      drawLetters(state, t);
      lap('letters');
      drawSheen(state);
      lap('sheen');
      drawMosaic(t);
      lap('mosaic');
      if (scenePointsActive(state, t)) pointPass(state, t, false);
      lap('points');
      drawVignette(state);
      drawRefine(state);
      drawRestore(state);
      lap('post');
    }
    if ((state.finalDust || 0) * 0.5 > 0.002) pointPass(state, t, true);
    lap('final');
    stats.ms = performance.now() - t0;
  }

  // main.js reports the playback frame rate about every 0.5 s
  function adapt(fps) {
    if (opts.capture || !(fps > 0)) return;
    if (fps < 28) slowReports++;
    else slowReports = Math.max(0, slowReports - 1);
    if (slowReports < 4 || scaleStep >= SCALE_STEPS.length - 1 || !lastSize) return;
    slowReports = 0;
    scaleStep++;
    resize(lastSize[0], lastSize[1], lastSize[2]);
  }

  function finish() {
    return Promise.resolve();
  }

  function dispose() {
    for (const c of [refCanvas, refMasked, vignetteCanvas, featherCanvas, bandCanvas, mosaicCanvas, ptsCanvas, hazeSlots[0].canvas, hazeSlots[1].canvas]) {
      if (c) c.width = c.height = 0;
    }
    if (sprites) {
      for (const s of sprites) for (const c of [...s.body, ...s.flash, ...s.rim]) c.width = c.height = 0;
    }
    sprites = null;
    refCanvas = refMasked = vignetteCanvas = featherCanvas = bandCanvas = ptsCanvas = null;
    ptsImg = pts32 = ptsCtx = null;
    for (const sl of hazeSlots) {
      sl.canvas = null;
      sl.level = -1;
    }
  }

  return { tier: 'canvas', resize, render, finish, adapt, dispose, stats, capture: !!opts.capture };
}
