// E1 MEDALLION — opening title + split (e1_open) and closing reunion (e1_close).
// One gold 8-fold interlaced star rosette (the whole Deen) in a midnight void under a single volumetric top beam.
// Geometry: an interlaced girih (over/under strands) is generated here in JS at import time, folded to one
// 45-degree wedge (C8 symmetry), radially binned, and emitted as unrolled GLSL. The relief is a heightfield
// ray-intersected with a short linear search + bisection; silhouettes get analytic coverage AA.

// ===================================================================================== geometry builder
const D2R = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], mul = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1], len = (a) => Math.hypot(a[0], a[1]), nrm = (a) => mul(a, 1 / len(a));
const rotp = (p, a) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
const polar = (r, deg) => [r * Math.cos(deg * D2R), r * Math.sin(deg * D2R)];
const mir = (p, deg) => { const d = polar(1, deg), k = 2 * dot(p, d); return [k * d[0] - p[0], k * d[1] - p[1]]; };

const G = {
  HW: 0.019,         // band half width
  GAP: 0.0090,       // interlace gap
  STAR_A: 0.25,      // central {8/3} star point radius
  SQ_R: 0.50,        // petal-tip radius (corners of the two squares)
  LANT_Q: 0.735,     // lantern cap start (axial)
  STUD_R: 0.665, STUD_SIZE: 0.102, BOSS_SIZE: 0.07,
  RING_IN: 0.872, RING_IN_HW: 0.0085, BEAD_R: 0.925, BEAD_N: 64, BEAD_SIZE: 0.0235, RIM_IN: 0.962,
  BINS: [0, 0.17, 0.33, 0.47, 0.6, 0.73, 0.86, 1.02],
  MARGIN: 0.05,
};

function designPolys() {
  const a = G.STAR_A;
  const P0 = polar(a, 0), P3 = polar(a, 135);
  const u = nrm(sub(P0, P3));               // chord direction (-22.5 deg)
  const ax = polar(1, -22.5);               // axis of the petal/lantern this chord flanks
  const t = (G.LANT_Q - dot(P0, ax)) / dot(u, ax);
  const Q = add(P0, mul(u, t));
  const v = rotp(u, -45 * D2R);             // cap turns 45 deg toward the axis
  const n = [-ax[1], ax[0]];
  const s = -dot(Q, n) / dot(v, n);
  const U = add(Q, mul(v, s));
  const Qf = mir(Q, 67.5), Uf = mir(U, 67.5);
  // closed lantern loop by successive mirroring about the cap tips
  const loop = [];
  let cur = [U, Q, Qf, Uf];
  for (let i = 0; i < 32; i++) {
    loop.push(cur[0], cur[1], cur[2]);
    const end = cur[3], ang = Math.atan2(end[1], end[0]) / D2R;
    cur = cur.map((p) => mir(p, ang)).reverse();
    if (len(sub(cur[0], U)) < 1e-6) { loop.push(cur[0]); break; }
  }
  const sq = [0, 1, 2, 3, 4].map((k) => polar(G.SQ_R, 22.5 + 90 * k));
  return { polys: [loop, sq], seeds: [mul(add(P0, P3), 0.5)] };
}

function d8(polys) {
  const out = [], keys = new Set();
  const kf = (v) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(4);
  for (const pl of polys) for (let k = 0; k < 8; k++) for (const m of [1, -1]) {
    const q = pl.map((p) => rotp([p[0], p[1] * m], k * 45 * D2R));
    const key = q.map((p) => kf(p[0]) + ',' + kf(p[1])).sort().filter((x, i, arr) => i === 0 || x !== arr[i - 1]).join('|');
    if (keys.has(key)) continue; keys.add(key); out.push(q);
  }
  return out;
}

function interlace(polys) {
  const HW = G.HW, GAP = G.GAP;
  const segs = [];
  polys.forEach((pl, pi) => {
    for (let i = 0; i < pl.length - 1; i++) {
      const A = pl[i], B = pl[i + 1], u = nrm(sub(B, A)), n = [u[1], -u[0]];
      segs.push({ A, B, u, n, c: dot(A, n), s0: dot(A, u), s1: dot(B, u), poly: pi, idx: i, last: i === pl.length - 2, X: [] });
    }
  });
  const polySegs = polys.map((_, pi) => segs.filter((s) => s.poly === pi));
  const recs = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j], den = dot(a.u, b.n);
    if (Math.abs(den) < 1e-6) continue;
    const s = (b.c - dot(a.A, b.n)) / den + dot(a.A, a.u);
    const x = add(a.A, mul(a.u, s - dot(a.A, a.u)));
    const sb = dot(x, b.u), e = 1e-5;
    if (s <= a.s0 + e || s >= a.s1 - e || sb <= b.s0 + e || sb >= b.s1 - e) continue;
    recs.push({ x, i, j, si: s, sj: sb });
  }
  for (const r of recs) { segs[r.i].X.push({ s: r.si, other: r.j, rec: r }); segs[r.j].X.push({ s: r.sj, other: r.i, rec: r }); }
  segs.forEach((s) => s.X.sort((a, b) => a.s - b.s));
  const plX = polySegs.map((ss) => ss.flatMap((s) => s.X));
  const phi = new Array(polys.length).fill(-1);
  const idxIn = (pi, rec) => plX[pi].findIndex((x) => x.rec === rec);
  for (let p0 = 0; p0 < polys.length; p0++) {
    if (phi[p0] >= 0) continue; phi[p0] = 0; const q = [p0];
    while (q.length) {
      const u = q.shift();
      plX[u].forEach((x, k) => {
        const v = segs[x.other].poly, kv = idxIn(v, x.rec), need = ((k + kv + 1) % 2) ^ phi[u];
        if (phi[v] < 0) { phi[v] = need; q.push(v); }
      });
    }
  }
  plX.forEach((xs, pi) => xs.forEach((x, k) => { x.over = (k + phi[pi]) % 2 === 0; }));
  const pieces = [];
  for (const sg of segs) {
    const pl = polySegs[sg.poly];
    const closed = len(sub(pl[0].A, pl[pl.length - 1].B)) < 1e-6;
    const prev = sg.idx > 0 ? pl[sg.idx - 1] : (closed ? pl[pl.length - 1] : null);
    const next = !sg.last ? pl[sg.idx + 1] : (closed ? pl[0] : null);
    let start = prev ? { type: 'miter', V: sg.A, m: nrm(add(prev.u, sg.u)) } : { type: 'end', s: sg.s0 };
    const ends = [...sg.X.filter((x) => !x.over).map((x) => ({ type: 'under', s: x.s, o: segs[x.other] })),
      next ? { type: 'miter', V: sg.B, m: nrm(add(sg.u, next.u)) } : { type: 'end', s: sg.s1 }];
    for (const e of ends) { pieces.push(makePiece(sg, start, e, HW, GAP)); start = e; }
  }
  return { segs, pieces };
}

function makePiece(sg, a, b, HW, GAP) {
  const hp = (e, dir) => {
    if (e.type === 'end') return { n: mul(sg.u, -dir), o: -dir * e.s + HW };
    if (e.type === 'miter') return { n: mul(e.m, -dir), o: -dir * dot(e.V, e.m) };
    const o = e.o, side = Math.sign(dir * dot(sg.u, o.n));
    return { n: mul(o.n, -side), o: -side * o.c - (HW + GAP) };
  };
  const eff = (e, dir) => {
    if (e.type === 'end') return e.s - dir * HW;
    if (e.type === 'miter') return dot(e.V, sg.u) - dir * HW * 1.5;
    return e.s + dir * (HW + GAP) / Math.max(Math.abs(dot(sg.u, e.o.n)), 0.05);
  };
  return { n: sg.n, u: sg.u, c: sg.c, h0: hp(a, 1), h1: hp(b, -1), sA: eff(a, 1), sB: eff(b, -1) };
}

// line-art: split segments at every node (vertex/crossing/seed), Dijkstra arrival distance from the seeds
function lineArt(segs, seedPts) {
  const nodes = []; const key = (p) => p[0].toFixed(5) + ',' + p[1].toFixed(5);
  const nodeId = new Map();
  const getNode = (p) => { const k = key(p); if (!nodeId.has(k)) { nodeId.set(k, nodes.length); nodes.push({ p, adj: [] }); } return nodeId.get(k); };
  const subs = [];
  for (const sg of segs) {
    const ss = [sg.s0, sg.s1, ...sg.X.map((x) => x.s)];
    for (const sp of seedPts) { const s = dot(sp, sg.u); const off = Math.abs(dot(sp, sg.n) - sg.c); if (off < 1e-5 && s > sg.s0 && s < sg.s1) ss.push(s); }
    ss.sort((a, b) => a - b);
    const P = (s) => add(mul(sg.n, sg.c), mul(sg.u, s));
    for (let i = 0; i < ss.length - 1; i++) {
      if (ss[i + 1] - ss[i] < 1e-6) continue;
      const A = P(ss[i]), B = P(ss[i + 1]), ia = getNode(A), ib = getNode(B), L = ss[i + 1] - ss[i];
      nodes[ia].adj.push([ib, L]); nodes[ib].adj.push([ia, L]);
      subs.push({ A, u: sg.u, L, ia, ib });
    }
  }
  const dist = nodes.map(() => Infinity);
  const seedSet = [];
  for (const sp of seedPts) nodes.forEach((n, i) => { if (len(sub(n.p, sp)) < 1e-4) seedSet.push(i); });
  seedSet.forEach((i) => { dist[i] = 0; });
  const done = new Set();
  for (;;) {
    let bi = -1, bd = Infinity;
    for (let i = 0; i < nodes.length; i++) if (!done.has(i) && dist[i] < bd) { bd = dist[i]; bi = i; }
    if (bi < 0) break; done.add(bi);
    for (const [j, L] of nodes[bi].adj) if (dist[bi] + L < dist[j]) dist[j] = dist[bi] + L;
  }
  return subs.map((s) => ({ A: s.A, u: s.u, L: s.L, dA: dist[s.ia], dB: dist[s.ib] }));
}

// distance from a 2D point to the region {|angle| <= 22.5deg} ∩ {r0 <= r <= r1}
function distToBinRegion(p, r0, r1) {
  const r = len(p), th = Math.atan2(p[1], p[0]);
  if (Math.abs(th) <= 22.5 * D2R) return Math.max(r0 - r, r - r1, 0);
  const e = polar(1, th > 0 ? 22.5 : -22.5);
  const s = Math.min(Math.max(dot(p, e), r0), r1);
  return len(sub(p, mul(e, s)));
}
function selectBin(items, sampler, r0, r1, margin) {
  return items.filter((it) => {
    const pts = sampler(it);
    let m = Infinity; for (const p of pts) m = Math.min(m, distToBinRegion(p, r0, r1));
    return m < margin;
  });
}
const f = (x) => (Math.abs(x) < 5e-7 ? '0.' : x.toFixed(5));
const v2 = (p) => `vec2(${f(p[0])},${f(p[1])})`;
const mo = (x) => (x >= 0 ? '-' : '+') + f(Math.abs(x));   // '- x' with sign folded

function buildGLSL() {
  const { polys, seeds } = designPolys();
  const all = d8(polys);
  const { segs, pieces } = interlace(all);
  const seedAll = d8([seeds]).map((s) => s[0]);
  const subs = lineArt(segs, seedAll);
  const maxArr = Math.max(...subs.map((s) => Math.max(s.dA, s.dB)));
  const pieceSampler = (pc) => { const out = []; for (let i = 0; i <= 48; i++) { const s = pc.sA + (pc.sB - pc.sA) * i / 48; out.push(add(mul(pc.n, pc.c), mul(pc.u, s))); } return out; };
  const subSampler = (sb) => { const out = []; for (let i = 0; i <= 24; i++) out.push(add(sb.A, mul(sb.u, sb.L * i / 24))); return out; };
  const B = G.BINS;
  let patD = '', patI = '', la = '';
  let maxPerBin = 0, maxSubPerBin = 0;
  for (let b = 0; b < B.length - 1; b++) {
    const ps = selectBin(pieces, pieceSampler, B[b], B[b + 1], G.MARGIN + G.HW + 0.012);
    const ss = selectBin(subs, subSampler, B[b], B[b + 1], 0.03);
    maxPerBin = Math.max(maxPerBin, ps.length); maxSubPerBin = Math.max(maxSubPerBin, ss.length);
    const cond = b === B.length - 2 ? '' : `if(r<${f(B[b + 1])})`;
    const pre = b === 0 ? '' : 'else ';
    let bd = '', bi = '', bl = '';
    for (const pc of ps) {
      const core = `abs(dot(p,${v2(pc.n)})${mo(pc.c)})`;
      const caps = `max(dot(p,${v2(pc.h0.n)})${mo(pc.h0.o)},dot(p,${v2(pc.h1.n)})${mo(pc.h1.o)})`;
      bd += `d=min(d,max(${core}-hw,${caps}));`;
      bi += `e=${core};t=max(e-hw,${caps});if(t<d){d=t;u=${v2(pc.u)};cl=e;}`;
    }
    for (const sb of ss) bl += `LA(p,${v2(sb.A)},${v2(sb.u)},${f(sb.L)},${f(sb.dA / maxArr)},${f(sb.dB / maxArr)},${f(1 / maxArr)});`;
    patD += `${pre}${cond}{${bd}}\n`;
    patI += `${pre}${cond}{${bi}}\n`;
    la += `${pre}${cond}{${bl}}\n`;
  }
  return { patD, patI, la, stats: { segs: segs.length, pieces: pieces.length, maxPerBin, subs: subs.length, maxSubPerBin, maxArr } };
}

const GEO = buildGLSL();
export const STATS = GEO.stats;

// ===================================================================================== shader
const FRAG = `
// ---------------------------------------------------------------- params
#define HB 0.034        // band relief height
#define BEV 0.0125      // bevel width
#define TH 0.11         // disc thickness behind base plane
#define ZTOP (-0.0515)  // top of relief slab (just above the tallest relief: rim 0.05)
#define MARGIN ${f(G.MARGIN)}
#define HWF ${f(G.HW)}
const vec3 VOIDC = vec3(0.006, 0.009, 0.016);
const vec3 GOLDL = vec3(1.0, 0.72, 0.38);
const vec3 STEELL = vec3(0.45, 0.62, 0.85);
const vec3 F0GOLD = vec3(1.0, 0.70, 0.30);
const vec3 F0STEEL = vec3(0.56, 0.64, 0.76);

// animated globals (from uK)
float gLineX, gLineA, gArtFront, gArtA;
float gRingAng, gGrow, gFill, gExt;
float gKey, gDim, gGlow, gBreath;
float gSweepP, gSweepI, gBeam, gHaze;
float gCrack, gCrackHeat, gSparkT, gGapGlow;
float gSplit, gSeam, gCoolL, gWarmFront;
vec4 gR, gL, gW;
float gPulseR, gPulseI, gDust, gTime, gCoolFront;
float gPixAng;
float gCool; // per-object coolness while shading

// ---------------------------------------------------------------- folding / pattern
mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }  // CCW
vec2 fold8(vec2 p){
  if (p.x < 0.) p = -p;
  if (p.y > p.x) p = vec2(p.y, -p.x);
  else if (-p.y > p.x) p = vec2(-p.y, p.x);
  const float T = 0.41421356, C = 0.70710678;
  if (p.y > T*p.x) p = vec2(C*(p.x + p.y), C*(p.y - p.x));
  else if (p.y < -T*p.x) p = vec2(C*(p.x - p.y), C*(p.x + p.y));
  return p;
}
// band SDF (negative inside), clamped to MARGIN. p is folded.
float patD(vec2 p, float hw){
  float r = length(p); float d = MARGIN;
  ${GEO.patD}
  return d;
}
// same, with nearest strand direction and centre-line distance
float patI(vec2 p, float hw, out vec2 u, out float cl){
  float r = length(p); float d = MARGIN, e, t; u = vec2(1,0); cl = 1.;
  ${GEO.patI}
  return d;
}
// 8-point star SDF (points along +x), local D8 fold
float sdStar8(vec2 p, float ro, float ri){
  p = abs(p); if (p.y > p.x) p = p.yx;
  const vec2 n = vec2(-0.38268343, 0.92387953);
  float k = dot(p, n); if (k > 0.) p -= 2.*k*n;
  vec2 a = vec2(ro, 0.), b = ri*vec2(0.92387953, 0.38268343);
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba)/dot(ba, ba), 0., 1.);
  float d = length(pa - ba*h);
  float s = (ba.x*pa.y - ba.y*pa.x);
  return s > 0. ? -d : d;
}
float bandProf(float d, float hw){
  float x = clamp(-d/hw, 0., 1.);                 // 0 at the band edge, 1 on the centre line
  float c = 1. - (1. - x)*(1. - x)*(1. - x);     // flattened cushion cross-section
  float a = smoothstep(0., 0.5, x);               // zero-slope, ~3px-wide foot at 4K: no shading crease / no sub-pixel glints
  return HB * c * a;
}

// fine border: inner fillet ring, bead channel with 64 pearls, outer rim
float borderH(vec2 q, float r, float eF){
  float h = 0.;
  float dIn = abs(r - ${f(G.RING_IN)}) - ${f(G.RING_IN_HW)};
  float xi = clamp(-dIn/0.008, 0., 1.);
  h = max(h, 0.026*xi*xi*(3.-2.*xi)*gExt);
  if (r > 0.885) {
    // channel floor
    float ch = smoothstep(0.882, 0.892, r) * 0.010;
    h = max(h, ch*eF);
    // pearls (C8-symmetric: 8 per folded wedge)
    float a = atan(q.y, q.x);
    float per = ${f(2 * Math.PI / G.BEAD_N)};
    float ac = (floor(a/per) + .5)*per;
    vec2 c = ${f(G.BEAD_R)}*vec2(cos(ac), sin(ac));
    float db = length(q - c);
    float bs = ${f(G.BEAD_SIZE)};
    float bx = max(0., 1. - (db*db)/(bs*bs));
    float hb = 0.010 + 0.030*sqrt(bx)*smoothstep(0., 0.22, bx);   // pearl with a soft foot (no shading crease)
    h = max(h, hb*eF);
    // outer rim: raised, rounded outer edge, fine milled notches on its outer slope
    float rr = min(r, 1.0);
    float x0 = clamp((rr - ${f(G.RIM_IN)})/0.012, 0., 1.);
    float rim = 0.050*x0*x0*(3.-2.*x0);
    float x1 = clamp((rr - 0.986)/0.014, 0., 1.);
    rim *= sqrt(max(0., 1. - x1*x1*0.92));
    h = max(h, rim*gExt);
  }
  return h;
}
// region of the border rings (for the bands-only phase)
float borderReg(float r, float hw){
  float d1 = abs(r - ${f(G.RING_IN)}) - max(hw*0.5, 0.003);
  float d2 = abs(r - 0.981) - max(hw*1.1, 0.003);
  return min(d1, d2);
}

// returns (height, region). region < 0 where solid exists (before outer disc clip)
vec2 medH(vec2 xy){
  float r = length(xy);
  vec2 q = fold8(xy);
  float hw = mix(0.0035, HWF, gGrow);
  float db = patD(q, hw);
  float eF = smoothstep(gFill, gFill - 0.16, r);
  float h = bandProf(db, hw) * gExt;
  // studs between the lanterns + central boss
  float ds = sdStar8(q - vec2(${f(G.STUD_R)}, 0.), ${f(G.STUD_SIZE)}, ${f(G.STUD_SIZE * 0.5)});
  h = max(h, clamp(-ds*0.62, 0., 0.042) * smoothstep(0., 0.006, -ds) * eF);
  vec2 qb = q * mat2(0.92387953, 0.38268343, -0.38268343, 0.92387953);
  float dc = sdStar8(qb, ${f(G.BOSS_SIZE)}, ${f(G.BOSS_SIZE * 0.5)});
  h = max(h, clamp(-dc*0.75, 0., 0.04) * smoothstep(0., 0.006, -dc) * eF);
  h = max(h, borderH(q, r, eF));
  float reg = min(min(db, borderReg(r, hw)), r - gFill);
  return vec2(h, reg);
}

// soft presence of raised relief at p (0..1), from SDFs with a wide smooth edge: used for cast shadows
float occl(vec2 xy, float hw){
  float r = length(xy); vec2 q = fold8(xy);
  float o = smoothstep(0.010, -0.014, patD(q, hw)) * gExt;
  float ds = sdStar8(q - vec2(${f(G.STUD_R)}, 0.), ${f(G.STUD_SIZE)}, ${f(G.STUD_SIZE * 0.5)});
  float eF = smoothstep(gFill, gFill - 0.16, r);
  o = max(o, smoothstep(0.012, -0.03, ds) * eF);
  o = max(o, smoothstep(0.008, -0.004, abs(r - ${f(G.RING_IN)}) - ${f(G.RING_IN_HW)}) * 0.8 * gExt);
  return o;
}

// ---------------------------------------------------------------- crack
float crackX(float y){
  float s = (y + 1.2) / 0.115;
  float i = floor(s), fr = s - i;
  float a = (hash11(i*7.31 + 3.1) - .5) * 0.075, b = (hash11((i+1.)*7.31 + 3.1) - .5) * 0.075;
  float x = mix(a, b, fr);
  float s2 = (y + 1.2) / 0.041;
  float i2 = floor(s2), f2 = s2 - i2;
  x += mix(hash11(i2*3.7 + 11.) - .5, hash11((i2+1.)*3.7 + 11.) - .5, f2) * 0.022;
  return x;
}

// ---------------------------------------------------------------- objects
// object: 0 whole, 1 right half, -1 left half. transform vec4 (offX, offY, roll, yaw)
vec3 toLocal(vec3 p, vec4 T, float side){
  vec3 piv = vec3(0.42*side, 0., 0.);
  p -= vec3(T.xy, 0.) + piv;
  p.xy = rot2(-T.z) * p.xy;          // undo roll
  p.xz = rot2(-T.w) * p.xz;          // undo yaw
  return p + piv;
}
vec3 dirLocal(vec3 d, vec4 T){ d.xy = rot2(-T.z)*d.xy; d.xz = rot2(-T.w)*d.xz; return d; }
vec3 dirWorld(vec3 d, vec4 T){ d.xz = rot2(T.w)*d.xz; d.xy = rot2(T.z)*d.xy; return d; }

// cx: crack x at this point (interpolated along the ray by the caller; the ray's y barely changes in the slab)
float objReg(vec2 xy, float side, float cx){
  float d = length(xy) - 1.0;
  if (side != 0.) d = max(d, side*(cx - xy.x) * 0.8);
  return d;
}

// heightfield + side-wall intersection. returns t (or -1); lp local hit point; cov coverage
float traceObj(vec3 ro, vec3 rd, vec4 T, float side, out vec3 lp, out float cov, out float wall){
  vec3 o = toLocal(ro, T, side), d = dirLocal(rd, T);
  cov = 0.; wall = 0.; lp = vec3(0);
  if (d.z <= 0.01) return -1.;
  float t0 = (ZTOP - o.z)/d.z, t1 = (TH - o.z)/d.z;
  vec2 a = o.xy + d.xy*t0, b = o.xy + d.xy*t1;
  // analytic coverage of the outer disc + crack edge (silhouette AA)
  float foot = t0 * gPixAng;
  vec2 ab = b - a; float hh = clamp(-dot(a, ab)/max(dot(ab, ab), 1e-8), 0., 1.);
  float rmin = length(a + ab*hh);
  float cv = clamp(0.5 - (rmin - 1.0)/foot, 0., 1.);
  float cxa = 0., cxb = 0.;
  if (side != 0.) {
    cxa = crackX(a.y); cxb = crackX(b.y);
    float ca = side*(a.x - cxa), cb = side*(b.x - cxb);
    cv = min(cv, clamp(0.5 + max(ca, cb)*0.85/foot, 0., 1.));
  }
  if (cv <= 0.) return -1.;
  float dil = 0.5*foot;
  // linear search (finer near the top)
  float tp = t0; bool hit = false; float th = t1;
  for (int i = 1; i <= 12; i++){
    float s = float(i)/12.; s = s*s*0.55 + s*0.45;
    float tt = mix(t0, t1, s);
    vec3 p = o + d*tt;
    float rg = objReg(p.xy, side, mix(cxa, cxb, s)) - dil;
    if (rg < 0.) {
      vec2 hr = medH(p.xy);
      if (hr.y < 0. && p.z >= -hr.x) { hit = true; th = tt; break; }
    }
    tp = tt;
  }
  if (!hit) return -1.;
  float lo = tp, hi = th;
  for (int i = 0; i < 6; i++){
    float tm = .5*(lo + hi); vec3 p = o + d*tm;
    bool ins = false;
    if (objReg(p.xy, side, mix(cxa, cxb, (tm - t0)/(t1 - t0))) - dil < 0.) { vec2 hr = medH(p.xy); ins = (hr.y < 0. && p.z >= -hr.x); }
    if (ins) hi = tm; else lo = tm;
  }
  lp = o + d*hi;
  vec2 hr = medH(lp.xy);
  wall = smoothstep(0.002, 0.006, lp.z + hr.x);   // well below the top surface -> side wall
  cov = cv;
  return hi;
}

// ---------------------------------------------------------------- lighting helpers
float beamW(float y){ return 0.60 + 0.19*(2.3 - y); }
float beamV(float y){ return smoothstep(-3.4, 0.6, y) * (0.5 + 0.5*smoothstep(-1., 2.6, y)); }
const vec2 BEAMC = vec2(0.0, -0.55);   // beam axis (x, z)
float beamDens(vec3 p){
  vec2 q = vec2(p.x, p.z) - BEAMC; float w = beamW(p.y);
  return beamV(p.y) * exp(-dot(q, q)/(w*w));
}
float erfA(float x){ float s = sign(x); x = abs(x); float t = 1./(1. + 0.47047*x); float y = 1. - t*(0.3480242 - t*(0.0958798 - t*0.7478556))*exp(-x*x); return s*y; }

// environment seen in reflections: warm overhead softbox (the beam source) + faint cool fill
vec3 envRefl(vec3 R, float cool, float blur){
  float up = max(R.y, 0.);
  vec3 warm = mix(GOLDL, STEELL, cool*0.85);
  float box = smoothstep(0.30 - blur, 0.85 + blur, R.y) * smoothstep(0.7 + blur, -0.2 - blur, R.z);   // overhead softbox (beam source)
  vec3 e = warm * (0.014 + 2.4*box + 0.22*up*up);
  e += vec3(0.25, 0.32, 0.45) * 0.03 * smoothstep(0.2, -0.9, R.y);
  return e;
}

// ---------------------------------------------------------------- medallion shading
vec3 shadeMed(vec3 lp, vec3 rdW, vec4 T, float side, float wall, float tHit){
  vec2 xy = lp.xy; float r = length(xy);
  vec2 q = fold8(xy);
  // normal
  vec3 nL;
  vec2 hr = medH(xy); float h0 = hr.x;
  float curv = 0.;   // slope variation across the pixel footprint (for specular anti-aliasing)
  if (wall > 0.5) {
    if (side != 0. && side*(crackX(xy.y) - xy.x) > length(xy) - 1.0) {
      float e = 0.004; float dx = (crackX(xy.y + e) - crackX(xy.y - e))/(2.*e);
      nL = normalize(vec3(-side, side*dx, 0.));
    } else nL = vec3(xy/max(r, 1e-4), 0.);
  } else {
    // central differences over ~one pixel footprint: pre-filters the normal field (no specular shimmer at 4K)
    float e = clamp(0.85*tHit*gPixAng, 0.0008, 0.004);
    float hxp = medH(xy + vec2(e, 0.)).x, hxm = medH(xy - vec2(e, 0.)).x;
    float hyp = medH(xy + vec2(0., e)).x, hym = medH(xy - vec2(0., e)).x;
    nL = normalize(vec3(-(hxp - hxm)/(2.*e), -(hyp - hym)/(2.*e), -1.));
    curv = (abs(hxp + hxm - 2.*h0) + abs(hyp + hym - 2.*h0))/e;
  }
  if (wall < 0.5) {
    // hand-hammered / matted recess: low-frequency normal perturbation, fading on the raised polish
    float rz = 1. - smoothstep(0.003, 0.012, h0);
    if (rz > 0.01) {
      vec2 hp = xy*46.;
      float n0 = noise2(hp), nx = noise2(hp + vec2(0.35, 0.)), ny = noise2(hp + vec2(0., 0.35));
      nL = normalize(nL + vec3(nx - n0, ny - n0, 0.)*0.2*rz);
    }
  }
  vec3 N = dirWorld(nL, T);
  vec3 V = -rdW;
  // strand info for brushing / glow / AO
  vec2 su; float cl;
  float hw = mix(0.0035, HWF, gGrow);
  float db = patI(q, hw, su, cl);
  // unfold strand direction: angle of fold = angle(q) - angle(xy)
  float ang = atan(xy.y, xy.x) - atan(q.y, q.x);
  su = rot2(ang) * su;    // undo fold
  float isBand = smoothstep(0.002, -0.004, db) * step(h0, 0.0345);
  // brushing direction: along the strand on band tops, concentric elsewhere; blended continuously (sign-aligned)
  vec2 conc = vec2(-xy.y, xy.x)/max(r, 1e-4);
  if (dot(su, conc) < 0.) su = -su;
  float wb = smoothstep(0.15, 0.6, clamp(-db/hw, 0., 1.)) * step(h0, 0.0345);
  vec3 tanL = vec3(normalize(mix(conc, su, wb) + vec2(1e-5, 0.)), 0.);
  vec3 Tn = normalize(dirWorld(tanL, T) - N*dot(dirWorld(tanL, T), N));
  vec3 Bn = cross(N, Tn);

  float cool = gCool;
  vec3 F0 = mix(F0GOLD, F0STEEL, cool);
  float raised = smoothstep(0.003, 0.014, h0);
  // recess: matte, darker; raised: brushed polish
  float rough = mix(0.6, 0.16, raised);
  vec3 alb = F0 * mix(0.30, 1.0, raised);
  float ao = mix(0.35, 1.0, smoothstep(0.0, 0.05, max(db, 0.)));
  ao = mix(ao, 1.0, raised);
  ao *= 0.72 + 0.28*smoothstep(0., 0.03, h0);
  if (wall > 0.5) ao = 0.8;

  vec3 lightC = mix(GOLDL, mix(GOLDL, STEELL, 0.9), cool);
  vec3 col = vec3(0);
  vec3 pW = dirWorld(lp - vec3(0.42*side,0.,0.), T) + vec3(0.42*side,0.,0.) + vec3(T.xy, 0.);
  // ---- key: the top beam (its pool partly follows the halves so they stay readable)
  vec3 L = normalize(vec3(-0.08, 1.0, -0.40));
  vec3 pB = pW - vec3(T.x*0.8, 0., 0.);
  float keyAmt = gKey * (0.12 + beamDens(pB + vec3(0., 0., -0.3))) * 2.8;
  float NL = max(dot(N, L), 0.);
  vec3 Ll = dirLocal(L, T);
  float sh = 1.;
  if (wall < 0.5) {
    vec2 ld = normalize(Ll.xy); float rise = -Ll.z/length(Ll.xy);
    // soft cast shadow of the relief onto the recess, from the smooth 2D SDFs (wide penumbra, alias-free)
    float hwN = mix(0.0035, HWF, gGrow);
    float o1 = occl(xy + ld*0.020, hwN), o2 = occl(xy + ld*0.048, hwN), o3 = occl(xy + ld*0.080, hwN);
    float occ = max(o1, max(o2*0.8, o3*0.5));
    sh = 1. - occ*(1. - smoothstep(0.004, 0.026, h0))*0.92;
  }
  vec3 Hh = normalize(L + V);
  float NH = max(dot(N, Hh), 1e-3), NV = max(dot(N, V), 1e-3);
  // anisotropic Ward: grooves run along Tn, so the lobe is wide across them (Bn)
  float aa = min(curv*0.35, 0.6);                 // specular AA: widen lobes where the surface bends within a pixel
  float at = rough*0.42 + aa, ab = rough*1.7 + aa;
  float th_ = dot(Hh, Tn)/at, bh = dot(Hh, Bn)/ab;
  float spec = exp(-(th_*th_ + bh*bh)/(NH*NH)) / (4.*PI*at*ab*sqrt(max(NL, 1e-3)*NV));
  vec3 Fr = F0 + (1. - F0)*pow(1. - max(dot(Hh, V), 0.), 5.);
  col += lightC * keyAmt * sh * NL * (Fr*min(spec, 30.)*0.6 + alb*0.22);
  // ---- reflections of the environment
  vec3 R = reflect(rdW, N);
  vec3 Fv = F0 + (1. - F0)*pow(1. - NV, 5.);
  col += envRefl(R, cool, aa*1.2) * Fv*(1. - 0.35*min(aa*2., 1.)) * ao * (0.35 + 0.65*sh) * mix(0.32, 1.0, raised) * (0.35 + 0.65*min(gKey, 1.5)) * (0.4 + 0.6*min(keyAmt, 2.));
  // ---- inter-reflection floor: warm bounce inside the carving, so down-facing feet never crush to black
  col += F0 * (0.022 + 0.022*max(-N.y, 0.)) * (0.6 + 0.4*ao) * (0.6 + 0.4*min(gKey, 1.5));
  // ---- soft cool fill from the front-left
  vec3 Lf = normalize(vec3(-0.55, -0.15, -1.0));
  col += vec3(0.30, 0.40, 0.56) * 0.05 * max(dot(N, Lf), 0.) * alb * ao;
  // ---- sweep light (a travelling highlight)
  if (gSweepI > 0.001) {
    float sa = gSweepP;
    vec3 Ls = normalize(vec3(sin(sa)*1.25, 0.45, -0.9));
    vec3 Hs = normalize(Ls + V);
    float NHs = max(dot(N, Hs), 1e-3);
    float ts = dot(Hs, Tn)/(at*0.55), bs = dot(Hs, Bn)/(ab*0.55);
    float sp = exp(-(ts*ts + bs*bs)/(NHs*NHs)) / (4.*PI*at*ab*0.3*sqrt(max(dot(N, Ls), 1e-3)*NV));
    col += mix(vec3(1.0, 0.86, 0.62), vec3(0.8, 0.9, 1.0), cool) * gSweepI * max(dot(N, Ls), 0.) * Fr * min(sp, 50.) * 0.4 * mix(0.25, 1., raised);
    // travelling sheen band (a long strip light reflected across the face), diagonal, left -> right
    float sx = dot(xy, vec2(0.857, -0.514)) - gSweepP*1.15;
    float sheen = exp(-sx*sx/0.022) + 0.35*exp(-sx*sx/0.12);
    float facing = 0.55 + 0.45*clamp(dot(N, normalize(vec3(0.35, 0.45, -1.))), 0., 1.);
    col += F0 * gSweepI * sheen * facing * mix(0.18, 1., raised) * ao * 0.9;
  }
  col *= gDim;
  // ---- emissive: breathing light in the bands (soft inlay glow along strand centres)
  float glowCore = exp(-cl*cl/(0.0042*0.0042)) * isBand;
  col += mix(GOLDL, STEELL, cool) * glowCore * gGlow * (0.7 + 0.3*gBreath) * 2.0;
  // fill front: molten edge
  float ff = exp(-pow((r - gFill)/0.022, 2.)) * step(0.001, gFill) * step(gFill, 1.08);
  col += vec3(1.0, 0.62, 0.25) * ff * 2.5;
  // crack light on the surface (whole medallion during the crack / healing seam)
  float dcx = abs(xy.x - crackX(xy.y));
  if (side == 0.) {
    float reach = step(abs(xy.y), gCrack*1.15);
    col += vec3(1.0, 0.86, 0.62) * (gCrackHeat*reach*(exp(-dcx*dcx/0.00010)*5.5 + exp(-dcx*dcx/0.003)*0.25) + gSeam*(exp(-dcx*dcx/0.00008)*6. + exp(-dcx*dcx/0.002)*1.0));
  } else {
    // glowing broken faces + hot rim along the crack edge, cooling
    float edge = exp(-dcx*dcx/0.0004);
    col += vec3(1.0, 0.62, 0.28) * gCrackHeat * (wall*1.8 + edge*1.3);
    // continuity with the whole-medallion crack line at the moment the halves part (7.17): hot core decays fast
    float burst = exp(-max(gTime - 7.17, 0.)*7.) * step(gTime, 9.4);
    col += vec3(1.0, 0.86, 0.62) * gCrackHeat * burst * exp(-dcx*dcx/0.0001) * 4.2;
    col += vec3(1.0, 0.80, 0.55) * gSeam * (wall*2.5 + edge*2.0);
  }
  // pulse ring crossing the surface
  if (gPulseI > 0.001) col += GOLDL * gPulseI * exp(-pow((r - gPulseR)/0.03, 2.)) * (0.4 + raised) * 2.5;
  return col;
}

// ---------------------------------------------------------------- line art (draw-on phase)
vec2 gLA; float gLAfront;
void LA(vec2 p, vec2 A, vec2 u, float L, float dA, float dB, float k){
  vec2 a = p - A; float s = clamp(dot(a, u), 0., L);
  float dd = length(a - u*s);
  float ar = min(dA + s*k, dB + (L - s)*k);
  float on = smoothstep(gLAfront + 0.004, gLAfront - 0.012, ar);
  float w = 0.0032;
  float cov = clamp((w - dd)/gPixAng*0.5 + 0.5, 0., 1.);  // gPixAng here holds world foot
  float glow = exp(-dd*dd/(0.0001));
  gLA.x = max(gLA.x, on*(cov*0.85 + 0.45*glow));
  float tipd = (gLAfront - ar)/0.03;
  gLA.y = max(gLA.y, on*exp(-tipd*tipd)*exp(-dd*dd/0.00006));
}
vec3 lineArt(vec2 xy, float foot){
  vec2 q = fold8(xy); float r = length(q);
  vec2 p = q;
  gLA = vec2(0); gLAfront = gArtFront;
  float keep = gPixAng; gPixAng = foot;
  ${GEO.la}
  // border circles drawing from angle 0 (where the horizontal line seeded them) both ways
  float a = abs(atan(xy.y, xy.x));
  float onR = smoothstep(gRingAng + 0.01, gRingAng - 0.04, a);
  for (int i = 0; i < 2; i++){
    float rc = i == 0 ? ${f(G.RING_IN)} : 0.985;
    float dd = abs(length(xy) - rc);
    float cov = clamp((0.003 - dd)/foot*0.5 + 0.5, 0., 1.);
    gLA.x = max(gLA.x, onR*(cov*0.85 + 0.45*exp(-dd*dd/0.0001)));
    float td = (gRingAng - a)/0.09;
    gLA.y = max(gLA.y, onR*exp(-td*td)*exp(-dd*dd/0.00006)*step(a, 3.1));
  }
  gPixAng = keep;
  return GOLDL*1.1*gLA.x*2.6 + vec3(1.0, 0.9, 0.75)*gLA.y*9.;
}

// ---------------------------------------------------------------- background: void, beam, dust, sparks
vec3 background(vec3 ro, vec3 rd, float tMax){
  vec2 sc = gl_FragCoord.xy/uRes - .5;
  vec3 col = VOIDC * (1.0 + 0.35*smoothstep(0.9, -0.2, length(sc*vec2(1.2, 1.6))));
  // volumetric beam: analytic gaussian line integral
  vec2 q0 = vec2(ro.x, ro.z) - BEAMC, v = vec2(rd.x, rd.z);
  float vv = max(dot(v, v), 1e-5);
  float ts = -dot(q0, v)/vv;
  vec2 qc = q0 + v*ts;
  float yS = ro.y + rd.y*ts;
  float w = beamW(yS);
  float dm2 = dot(qc, qc);
  float lat = (v.x*q0.y - v.y*q0.x)/sqrt(vv);
  float streak = 0.45 + 1.1*noise2(vec2(lat*2.6/w + 3.1, yS*0.16 - gTime*0.025)) * (0.55 + 0.45*noise2(vec2(lat*7.3/w, yS*0.35 + gTime*0.02)));
  float part = 0.5*(1. + erfA((tMax - ts)*sqrt(vv)/w));
  float I = beamV(yS) * exp(-dm2/(w*w)) * w * 1.7724539/sqrt(vv) * part;
  col += GOLDL * vec3(1.0, 0.93, 0.82) * I * streak * 0.042 * gBeam;
  // faint haze glow around the medallion (light scattered off the gold)
  col += GOLDL * gHaze * 0.006 * exp(-dot(sc*vec2(1.6, 1.0)+vec2(0,0.05), sc*vec2(1.6, 1.0)+vec2(0,0.05))*9.);
  // dust motes: layered planes, one mote per cell, lit by the beam
  for (int i = 0; i < 7; i++){
    float fi = float(i);
    float zl = -7.2 + fi*1.45 + (fi > 4.5 ? 0.8 : 0.);
    float tl = (zl - ro.z)/rd.z;
    if (tl <= 0. || tl > tMax) continue;
    vec3 p = ro + rd*tl;
    float cs = 0.30 + 0.05*fi;
    vec2 drift = vec2(0.011*sin(fi*1.7) , 0.018 + 0.006*fi) * gTime + vec2(fi*0.37, fi*0.71);
    vec2 g = (p.xy + drift)/cs;
    vec2 id = floor(g), fr = fract(g);
    vec3 hh = hash33(vec3(id, fi*13.1));
    if (hh.x > 0.45) continue;
    vec2 m = 0.25 + 0.5*hh.yz + 0.12*vec2(sin(gTime*0.35 + hh.x*30.), cos(gTime*0.29 + hh.y*40.));
    float dd = length(fr - m)*cs;
    float foot = tl*gPixAng;
    float sz = 0.0045 + 0.004*hh.z;
    float blur = abs(tl + ro.z)*0.0028;          // defocus away from the focal plane
    float s = max(sqrt(sz*sz + blur*blur), foot*0.9);
    float e = (sz*sz)/(s*s);
    float tw = 0.65 + 0.35*sin(gTime*(0.6 + hh.y) + hh.z*20.);
    float bd = beamDens(p);
    col += GOLDL*vec3(1.,.95,.85) * (bd*sqrt(bd)*3.0 + 0.0025) * e * exp(-dd*dd/(s*s)) * tw * 4.0 * gDust;
  }
  return col;
}

vec3 sparks(vec3 ro, vec3 rd, float foot0){
  vec3 col = vec3(0);
  if (gSparkT <= 0. || gSparkT > 2.6) return col;
  float tl = (-0.16 - ro.z)/rd.z; vec3 p = ro + rd*tl;
  if (abs(p.x - 0.5*(gR.x + gL.x)) > 1.25 || p.y > 1.3 || p.y < -2.8) return col;
  float foot = tl*gPixAng;
  for (int i = 0; i < 22; i++){
    float fi = float(i);
    vec4 h = vec4(hash11(fi*1.13 + .2), hash11(fi*2.71 + .5), hash11(fi*3.97 + .9), hash11(fi*5.31 + .3));
    float t0 = h.x*0.45;
    float age = gSparkT - t0;
    float life = 0.8 + 0.9*h.y;
    if (age <= 0. || age > life) continue;
    float y0 = (h.z - .5)*1.5;
    vec2 p0 = vec2(crackX(y0) + (h.w - .5)*0.05, y0);
    vec2 v0 = vec2((h.w - .5)*0.9, 0.15 + 0.55*h.y);
    vec2 a = p0 + v0*age + vec2(0., -1.9)*age*age*0.5;
    float ag2 = max(age - 0.035, 0.);
    vec2 b = p0 + v0*ag2 + vec2(0., -1.9)*ag2*ag2*0.5;
    vec2 pa = p.xy - b, ba = a - b;
    float hh = clamp(dot(pa, ba)/max(dot(ba, ba), 1e-8), 0., 1.);
    float d = length(pa - ba*hh);
    float s = max(0.0028, foot*0.8);
    float k = 1. - age/life;
    col += vec3(1.0, 0.72, 0.36) * exp(-d*d/(s*s)) * k*k * 9. * (0.0028*0.0028)/(s*s) * (0.6 + 0.4*hh);
  }
  return col;
}

// ---------------------------------------------------------------- main
void main(){
  gLineX = uK[0].x; gLineA = uK[0].y; gArtFront = uK[0].z; gArtA = uK[0].w;
  gRingAng = uK[1].x; gGrow = uK[1].y; gFill = uK[1].z; gExt = uK[1].w;
  gKey = uK[2].x; gDim = uK[2].y; gGlow = uK[2].z; gBreath = uK[2].w;
  gSweepP = uK[3].x; gSweepI = uK[3].y; gBeam = uK[3].z; gHaze = uK[3].w;
  gCrack = uK[4].x; gCrackHeat = uK[4].y; gSparkT = uK[4].z; gGapGlow = uK[4].w;
  gSplit = uK[5].x; gSeam = uK[5].y; gCoolL = uK[5].z; gWarmFront = uK[5].w;
  gR = uK[6]; gL = uK[7]; gW = uK[8];
  gPulseR = uK[9].x; gPulseI = uK[9].y; gDust = uK[9].z; gTime = uK[9].w; gCoolFront = uK[10].x;
  gPixAng = tan(radians(uFov)*.5)/uRes.y;   // camRay maps uv.y in [-.5,.5] to tan(fov/2)*uv.y

  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  ro.x = -ro.x; rd.x = -rd.x;   // engine camera looks +z with screen-right = -x; mirror so +x is screen right
  float tHit = 1e4; vec3 med = vec3(0); float cov = 0.;
  bool solid = gExt > 0.0005 || gFill > 0.0005;
  if (solid) {
    vec3 lp; float cv, wall;
    if (gSplit < 0.5) {
      float t = traceObj(ro, rd, gW, 0., lp, cv, wall);
      if (t > 0.) {
        // whole medallion: the former left half keeps its steel tint until the warming wave from the seam passes
        float leftSide = smoothstep(0.004, -0.004, lp.x - crackX(lp.y));
        float wf = smoothstep(gWarmFront + 0.22, gWarmFront - 0.22, -lp.x);
        gCool = gCoolL * leftSide * (1. - wf);
        med = shadeMed(lp, rd, gW, 0., wall, t); tHit = t; cov = cv;
      }
    } else {
      float t = traceObj(ro, rd, gR, 1., lp, cv, wall);
      if (t > 0.) { gCool = 0.; med = shadeMed(lp, rd, gR, 1., wall, t); tHit = t; cov = cv; }
      else {
        t = traceObj(ro, rd, gL, -1., lp, cv, wall);
        if (t > 0.) {
          // left half: Duniya steel, warming back to gold from the seam (close)
          float wf = smoothstep(gWarmFront + 0.25, gWarmFront - 0.25, -lp.x);
          float cf = smoothstep(gCoolFront + 0.3, gCoolFront - 0.3, -lp.x);   // cold spreads out from the crack
          gCool = gCoolL * cf * (1. - wf);
          med = shadeMed(lp, rd, gL, -1., wall, t); tHit = t; cov = cv;
        }
      }
    }
  }
  vec3 bg = background(ro, rd, cov > 0.999 ? tHit : 1e4);
  vec3 col = mix(bg, med, cov);
  // in-plane overlays at the medallion plane (z = -0.02): horizontal seed line + line-art + pulse ring
  float tz = (-0.02 - ro.z)/rd.z; vec3 pz = ro + rd*tz;
  float foot = tz*gPixAng;
  if (gLineA > 0.001) {
    float dy = abs(pz.y);
    float onx = smoothstep(gLineX - 0.02, gLineX + 0.06, pz.x);
    float core = clamp((0.0026 - dy)/foot*0.5 + 0.5, 0., 1.);
    float glo = exp(-dy*dy/0.00025)*0.35 + exp(-dy*dy/0.004)*0.06;
    float tip = exp(-pow((pz.x - gLineX)/0.05, 2.))*exp(-dy*dy/0.0004);
    vec3 lc = GOLDL*(core*2.4 + glo*2.0)*onx + vec3(1.0, 0.92, 0.8)*tip*14.*step(-2.6, gLineX);
    col += lc * gLineA * (1. - 0.6*cov*smoothstep(0.0, 0.02, gExt));
  }
  if (gArtA > 0.001 && length(pz.xy) < 1.06) {
    vec2 lxy = rot2(-gW.z) * pz.xy;
    col += lineArt(lxy, foot) * gArtA;
  }
  if (gPulseI > 0.001) {
    float rr = length(pz.xy);
    float ring = exp(-pow((rr - gPulseR)/0.03, 2.))*1.5 + exp(-pow((rr - gPulseR)/0.2, 2.))*0.1;
    col += GOLDL * ring * gPulseI * (1. - cov*0.7) * smoothstep(0.95, 1.05, rr);
  }
  // gap glow between the halves + sparks
  if (gGapGlow > 0.001) {
    float gx = pz.x - 0.5*(gR.x + gL.x);
    col += vec3(1.0, 0.7, 0.38) * gGapGlow * exp(-gx*gx/0.015) * exp(-pow(pz.y/1.0, 4.)) * 0.32 * (1. - cov);
  }
  col += sparks(ro, rd, foot);
  fragColor = vec4(max(col, 0.), 1.);
}
`;

// ===================================================================================== timing (JS)
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const sm = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const smr = (a, b, x) => sm((x - a) / (b - a));
const eio = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const eout = (x) => { x = clamp01(x); return 1 - Math.pow(1 - x, 3); };
const ein = (x) => { x = clamp01(x); return x * x * x; };
const lerp = (a, b, t) => a + (b - a) * t;
const pulse = (t, a, b, c) => smr(a, b, t) * (1 - smr(b, c, t));
// smooth organic drift (deterministic sum of sines), returns degrees
const drift = (t, s) => 0.11 * Math.sin(t * 0.31 + s) + 0.07 * Math.sin(t * 0.53 + 2.1 * s) + 0.04 * Math.sin(t * 0.87 + 3.7 * s);

const FOV = 40, ASPECT = 16 / 9;
const TANH = Math.tan(FOV * 0.5 * D2R);
// camera at distance D looking +z; medallion centre lands at screen y = 0.45 (from top)
function camFor(D, t, seed) {
  const H = D * TANH;          // (engine camRay: frame half-height = tan(fov/2)/2 at unit distance)
  const yc = -0.05 * H;
  const dx = drift(t, seed) * D2R * D, dy = drift(t, seed + 5.3) * D2R * D * 0.8;
  return { pos: [0, yc, -D], tgt: [dx, yc + dy, 0], fov: FOV, roll: drift(t, seed + 9.1) * D2R * 0.5 };
}
const frameW = (D) => D * TANH * ASPECT;

function baseK() {
  return {
    lineX: 9, lineA: 0, artFront: 0, artA: 0, ringAng: 0, grow: 1, fill: 1.1, ext: 1,
    key: 1, dim: 1, glow: 0.35, breath: 0, sweepP: 0, sweepI: 0, beam: 1, haze: 1,
    crack: 0, crackHeat: 0, sparkT: -1, gapGlow: 0, split: 0, seam: 0, coolL: 0, warmFront: -3,
    R: [0, 0, 0, 0], L: [0, 0, 0, 0], W: [0, 0, 0, 0], pulseR: 0, pulseI: 0, dust: 1, coolFront: 9,
  };
}
function packK(s, t) {
  return [
    [s.lineX, s.lineA, s.artFront, s.artA], [s.ringAng, s.grow, s.fill, s.ext], [s.key, s.dim, s.glow, s.breath],
    [s.sweepP, s.sweepI, s.beam, s.haze], [s.crack, s.crackHeat, s.sparkT, s.gapGlow], [s.split, s.seam, s.coolL, s.warmFront],
    s.R, s.L, s.W, [s.pulseR, s.pulseI, s.dust, t], [s.coolFront, 0, 0, 0],
  ];
}

// ---------------------------------------------------------------- e1_open
function updOpen(t) {
  const s = baseK();
  // camera: very slow eased push-in
  const D = lerp(10.6, 9.55, eio(t / 9.3));
  const cam = camFor(D, t, 0.7);
  // 0.6-2.4 horizontal light line draws right -> left across the frame
  const W = frameW(D);
  s.lineX = lerp(W * 0.56, -W * 0.56, eio((t - 0.6) / 1.8));
  s.lineA = smr(0.6, 0.75, t) * (1 - smr(2.5, 3.2, t));
  // line-art draws on 1.2-3.0 (strands from centre outward; rings from where the line crossed)
  s.artFront = 1.02 * (1 - Math.pow(1 - clamp01((t - 1.4) / 1.5), 1.8));
  s.ringAng = Math.PI * 1.02 * eio((t - 1.25) / 1.15);
  s.artA = smr(1.15, 1.3, t) * (1 - smr(2.75, 3.4, t));
  // 2.6-3.8 relief fills & extrudes
  s.grow = smr(2.6, 3.25, t);
  s.ext = eout((t - 2.65) / 0.75);
  s.fill = lerp(0, 1.12, eio((t - 2.85) / 0.85));
  if (t < 2.6) { s.ext = 0; s.fill = 0; }
  // specular sweep ~3.6
  s.sweepP = lerp(-1.25, 1.25, eio((t - 3.15) / 0.95));
  s.sweepI = pulse(t, 3.1, 3.6, 4.15) * 2.2;
  // a second, gentle sweep during the hold
  s.sweepP = t > 4.3 ? lerp(-1.2, 1.2, eio((t - 4.9) / 1.6)) : s.sweepP;
  if (t > 4.3) s.sweepI = pulse(t, 4.9, 5.7, 6.5) * 0.5;
  // light & breathing
  s.beam = smr(0.0, 1.4, t) * (0.85 + 0.15 * smr(2.6, 3.8, t));
  s.key = smr(2.6, 3.7, t) * (1 + 0.07 * Math.sin((t - 3.8) * 2.0));
  s.breath = Math.sin((t - 3.8) * 1.9) * smr(3.8, 4.6, t);
  s.glow = (0.05 + 0.3 * smr(3.0, 3.9, t)) * (1 - 0.6 * smr(5.6, 6.3, t)) + 0.9 * pulse(t, 2.8, 3.25, 3.9);
  // keep the medallion calmer under the Urdu words (5.94 / 6.42)
  s.dim = 1 - 0.5 * smr(5.6, 6.3, t);
  s.haze = smr(2.8, 4.0, t);
  s.dust = smr(0.0, 0.9, t);
  // gentle rotation during the hold (<= 6 deg total)
  const roll = -4.5 * D2R * eio((t - 3.2) / 6.0);
  s.W = [0, 0, roll, 0];
  // 7.08 crack; 7.08-8.6 halves separate
  s.crack = eout((t - 7.08) / 0.14);
  s.crackHeat = t < 7.08 ? 0 : (t < 7.24 ? smr(7.08, 7.12, t) * 1.6 : 1.6 * Math.exp(-(t - 7.24) * 1.6));
  const k = eio((t - 7.08) / 1.52);
  const tail = eio((t - 8.6) / 0.7) * 0.0 + (t > 8.6 ? (t - 8.6) * 0.025 : 0);
  const sep = 0.2 * W * k;
  if (t >= 7.17) {
    s.split = 1;
    const yawA = 9 * D2R * eio((t - 7.12) / 1.6), rollA = 3.2 * D2R * eio((t - 7.12) / 1.7);
    s.R = [sep + tail * W, 0.0, roll - rollA, yawA];
    s.L = [-sep - tail * W, 0.0, roll + rollA, -yawA];
    s.crackHeat = 1.6 * Math.exp(-(t - 7.24) * 1.4);
  }
  s.coolL = smr(7.2, 7.6, t);
  s.coolFront = lerp(-0.35, 1.45, eio((t - 7.25) / 1.35));
  s.sparkT = t >= 7.08 ? t - 7.08 : -1;
  s.gapGlow = t >= 7.17 ? 1.0 * smr(7.17, 7.4, t) * Math.exp(-(t - 7.3) * 1.8) : 0;
  const fade = smr(0.0, 0.8, t);
  return {
    cam, k: packK(s, t),
    grade: { exposure: 1.0, bloom: 0.7 + 0.15 * pulse(t, 7.0, 7.1, 7.6), fade, vignette: 0.6, grain: 0.02,
      flash: 0 },
  };
}

// ---------------------------------------------------------------- e1_close
function updClose(t) {
  const s = baseK();
  const lt = t - 165.4;
  const D = lerp(10.15, 9.5, eio(lt / 6.6));
  const cam = camFor(D, t, 2.3);
  const W = frameW(D);
  // halves drift back together 166.0 -> 168.2 and meet
  const kk = eio((t - 166.0) / 2.2);
  const sep = 0.2 * W * (1 - kk) * (1 + 0.04 * (1 - smr(165.4, 166.0, t)));
  const yawA = 8 * D2R * (1 - kk), rollA = 3 * D2R * (1 - kk);
  // whole medallion slowly rotates after fusion
  const roll = 7 * D2R * eio((t - 168.2) / 3.6);
  if (t < 168.2) {
    s.split = 1;
    s.R = [sep, 0, -rollA, yawA]; s.L = [-sep, 0, rollA, -yawA];
  } else {
    s.split = 0;
    s.W = [0, 0, roll, 0];
  }
  // seam heats as the halves approach, flares at contact, heals
  s.seam = t < 168.2 ? 1.4 * smr(167.2, 168.2, t) : 1.6 * Math.exp(-(t - 168.2) * 2.6) * (1 - smr(168.8, 169.25, t));
  s.coolL = 1;
  s.warmFront = t < 168.2 ? -0.3 : lerp(-0.3, 1.5, eout((t - 168.15) / 1.0));
  // ring pulse outward from the fusion
  s.pulseR = lerp(0.0, 2.6, eout((t - 168.2) / 1.7));
  s.pulseI = t > 168.2 ? Math.exp(-(t - 168.25) * 2.0) * smr(168.2, 168.3, t) * (1 - smr(168.9, 169.6, t)) * (1 - smr(1.5, 2.2, s.pulseR)) * 1.1 : 0;
  // light: flood at the flash, settle quickly
  const flood = 1 - smr(165.4, 166.1, t);
  s.beam = 1 + 1.2 * flood;
  s.key = 1 + 0.8 * flood + 0.3 * pulse(t, 168.1, 168.35, 169.2);
  s.glow = 0.35 + 0.8 * pulse(t, 168.0, 168.3, 169.4);
  s.breath = Math.sin((t - 168.2) * 1.9) * smr(168.5, 169.5, t);
  s.sweepP = lerp(-1.25, 1.25, eio((t - 169.2) / 1.3));
  s.sweepI = pulse(t, 169.2, 169.85, 170.5) * 1.8;
  s.haze = 1; s.dust = 1;
  const fade = 1 - smr(171.0, 172.0, t);
  return {
    cam, k: packK(s, t),
    grade: { exposure: 1.0 + 0.2 * flood, bloom: 0.7 + 0.3 * flood + 0.15 * pulse(t, 168.1, 168.25, 168.9), fade,
      flash: 0.10 * flood * flood, vignette: 0.6, grain: 0.02 },
  };
}

export const SCENES = [
  { id: 'e1_open', start: 0.0, end: 9.3, rs: 0.9, frag: FRAG, update: (t) => updOpen(t) },
  { id: 'e1_close', start: 165.4, end: 172.0, rs: 0.9, frag: FRAG, update: (t) => updClose(t) },
];
