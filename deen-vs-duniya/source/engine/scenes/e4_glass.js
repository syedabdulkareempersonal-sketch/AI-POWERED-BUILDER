// E4 GLASS — "separate panels" (youth's world) and "the distorting mirrors" (mutual misperception).
// Two scenes: e4_glass_youth [50.80, 63.20] and e4_glass_mirror [89.80, 102.90].
// Everything is a pure function of film time. Panels are analytic (ray/plane + rounded-rect SDF), so edges get
// exact analytic anti-aliasing, analytic depth-of-field and "seen-through-frost" blur at no marching cost.

// ---------------------------------------------------------------- JS helpers
const PI = Math.PI;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const s5 = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
const rotY = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
const rotX = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; };
const rotAxis = (v, k, a) => { // Rodrigues
  const c = Math.cos(a), s = Math.sin(a), kv = V.cross(k, v), kd = V.dot(k, v);
  return [0, 1, 2].map((i) => v[i] * c + kv[i] * s + k[i] * kd * (1 - c));
};
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// non-uniform Catmull-Rom (C1) through [time, [x,y,z]] keys; linear extrapolation outside
function spline(keys, t) {
  const n = keys.length;
  const tan = (i) => { const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)]; return V.mul(V.sub(b[1], a[1]), 1 / (b[0] - a[0])); };
  if (t <= keys[0][0]) return V.add(keys[0][1], V.mul(tan(0), t - keys[0][0]));
  if (t >= keys[n - 1][0]) return V.add(keys[n - 1][1], V.mul(tan(n - 1), t - keys[n - 1][0]));
  let i = 0; while (t > keys[i + 1][0]) i++;
  const [t0, p0] = keys[i], [t1, p1] = keys[i + 1], h = t1 - t0, s = (t - t0) / h;
  const m0 = tan(i), m1 = tan(i + 1), s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return [0, 1, 2].map((k) => h00 * p0[k] + h10 * h * m0[k] + h01 * p1[k] + h11 * h * m1[k]);
}
// organic drift: sum of incommensurate sines (deterministic), amplitude ~1
const wob = (t, s) => (Math.sin(t * 0.71 + s) * 0.6 + Math.sin(t * 1.37 + s * 2.3) * 0.3 + Math.sin(t * 2.13 + s * 4.1) * 0.1);
// The engine's camRay maps screen-right to world -x (camera looking +z). The youth scene is designed in a space
// where +x = screen-right; M() mirrors design space -> world on output.
const M = (v) => [-v[0], v[1], v[2]];
const f4 = (x) => (Math.abs(x) < 1e-6 ? '0.0' : x.toFixed(4));
const vec4s = (arr) => arr.map((v) => `vec4(${v.map(f4).join(',')})`).join(',\n  ');

// ================================================================ SCENE 1: YOUTH (panel field)
// NOTE: lib camRay uses rd = uv*basis + f*fw with uv in [-.5,.5]*(aspect,1), so the true vertical half-angle is
// atan(0.5*tan(fov/2)). fovParam() converts a wanted true vertical FOV to the engine parameter.
const fovParam = (deg) => 2 * Math.atan(2 * Math.tan(deg * PI / 360)) * 180 / PI;
const Y_FOV = 36, ASPECT = 16 / 9, TANH = Math.tan(Y_FOV * PI / 360);
const halfWidthFor = (D, frac) => frac * D * TANH * ASPECT; // half-width of a facing panel that spans `frac` of frame width

// camera path: glides right -> left (reading direction), slow during the five "active" beats, faster between.
const YCAM = [
  [50.80, [4.10, 0.40, -3.10]],
  [52.50, [2.62, 0.27, -2.28]],
  [54.20, [1.38, 0.17, -1.72]],
  [55.50, [0.84, 0.12, -1.44]],
  [56.92, [0.24, 0.08, -1.20]],
  [58.30, [-1.42, 0.01, -0.64]],
  [59.36, [-1.88, -0.02, -0.48]],
  [60.24, [-2.27, -0.03, -0.34]],
  [61.50, [-3.68, 0.00, 0.14]],
  [62.58, [-4.13, 0.04, 0.31]],
  [63.20, [-4.50, 0.07, 0.44]],
];
const camY = (t) => spline(YCAM, t);

// featured panels. act = start of active window, sep = separation beat (or exit), dur = drift duration
const FEAT = (() => {
  const W = 0.43, W2 = 0.52; // fraction of frame width (P2 carries the long Latin line)
  const F = [];
  const place = (tc, D, dir) => V.add(camY(tc), V.mul(V.norm(dir), D));
  // P1 'zindagi'
  const c1 = place(54.85, 3.4, [-0.10, -0.03, 1]);
  F.push({ c: c1, hw: halfWidthFor(3.4, W), act: 54.20, end: 55.50, sep: 55.22, dur: 0.95, cool: 0.45,
    drift: [2.4, 0.10, 0.5], yaw: 0.42, roll: 0.06, face0: 53.0 });
  // P2 'practical challenges' — sits exactly behind P1 on the line of sight at 55.50 (revealed as P1 slides away)
  const d2 = V.norm(V.sub(c1, camY(55.5)));
  const c2 = V.add(camY(55.5), V.mul(d2, 4.75));
  F.push({ c: c2, hw: halfWidthFor(4.75, W2), act: 55.50, end: 57.60, sep: 56.92, dur: 1.7, cool: 1,
    drift: [1.55, 0.18, 1.25], yaw: 0.36, roll: -0.08, face0: 54.4 });
  // P3 'zaban'
  const c3 = place(58.78, 3.3, [-0.06, -0.02, 1]);
  F.push({ c: c3, hw: halfWidthFor(3.3, W), act: 58.30, end: 59.30, sep: 59.04, dur: 0.95, cool: 1,
    drift: [2.3, 0.12, 0.45], yaw: 0.46, roll: 0.07, face0: 57.4 });
  // P4 'istilahat' — behind P3 on the line of sight at 59.36
  const d4 = V.norm(V.sub(c3, camY(59.36)));
  const c4 = V.add(camY(59.36), V.mul(d4, 4.55));
  F.push({ c: c4, hw: halfWidthFor(4.55, W), act: 59.40, end: 60.90, sep: 60.24, dur: 1.6, cool: 1,
    drift: [1.5, -0.15, 1.2], yaw: -0.34, roll: 0.08, face0: 58.5 });
  // P5 'tariqa-e-kaar'
  const c5 = place(62.25, 3.5, [-0.08, 0.0, 1]);
  F.push({ c: c5, hw: halfWidthFor(3.5, W), act: 61.50, end: 63.20, sep: 62.58, dur: 1.8, cool: 1,
    drift: [1.45, 0.16, 1.3], yaw: 0.38, roll: -0.07, face0: 60.6 });
  return F;
})();

function featAt(i, t) {
  const F = FEAT[i];
  const tf = Math.min(Math.max(t, F.face0), F.sep);
  let n = V.norm(V.sub(camY(tf), F.c));
  const e = s5(F.sep, F.sep + F.dur, t);
  const c = V.add(F.c, V.mul(F.drift, e));
  n = rotY(n, F.yaw * e);
  n = V.norm(V.add(n, [0, 0.08 * e, 0]));
  const roll = Math.sin(F.roll * e);
  const st = sstep(F.act - 0.7, F.act + 0.05, t) + F.cool * sstep(F.sep, F.sep + 1.3, t);
  return { c, n, roll, st, hw: F.hw };
}

// camera aim: hold each active panel exactly at frame centre, blend directions between beats
const AIM = [ // [tHoldStart, tHoldEnd, target]  (targets are rest positions of the featured panels)
  [54.20, 55.30, FEAT[0].c],
  [55.62, 56.92, FEAT[1].c],
  [58.30, 59.10, FEAT[2].c],
  [59.42, 60.24, FEAT[3].c],
  [61.50, 62.58, FEAT[4].c],
];
const DIR0 = V.norm([-0.30, -0.05, 1]), DIR_END = V.norm([-0.36, -0.03, 1]);
function aimDir(t, cp) {
  const to = (p) => V.norm(V.sub(p, cp));
  if (t < AIM[0][0]) return V.norm(V.mix(DIR0, to(AIM[0][2]), s5(52.5, AIM[0][0], t)));
  for (let i = 0; i < AIM.length; i++) {
    const [a, b, p] = AIM[i];
    if (t <= b) return to(p);
    const nx = AIM[i + 1];
    if (!nx) return V.norm(V.mix(to(p), DIR_END, s5(b, b + 1.3, t)));
    if (t < nx[0]) return V.norm(V.mix(to(p), to(nx[2]), s5(b, nx[0], t)));
  }
  return DIR_END;
}

// field panels: deterministic scatter, rejected where they would collide with the camera path,
// hide an active featured panel, or intersect another panel.
const NF = 25, NFG = 6;
const FIELD = (() => {
  const R = rng(91731);
  const out = [];
  const camS = []; for (let t = 50.5; t <= 63.5; t += 0.1) camS.push(camY(t));
  const checks = [];
  FEAT.forEach((F, i) => { for (let t = F.act - 0.3; t <= F.end; t += 0.2) checks.push({ cam: camY(t), c: featAt(i, Math.min(t, F.sep)).c, hw: F.hw }); });
  const featPts = []; FEAT.forEach((F, i) => { for (let t = F.act - 1; t <= 64; t += 0.4) featPts.push({ c: featAt(i, t).c, hw: F.hw }); });
  let tries = 0;
  while (out.length < NF && tries < 20000) {
    tries++;
    const fg = out.length < NFG; // first few: foreground slabs close to the camera path (big defocused shapes)
    let c, hw;
    if (fg) {
      // pass close to the lens during the glides (between featured beats)
      const GL = [[50.8, 53.9], [57.0, 58.25], [60.4, 61.45], [62.7, 63.3]];
      const g = GL[Math.floor(R() * GL.length) % GL.length];
      const tr = lerp(g[0], g[1], R());
      const side = R() < 0.5 ? -1 : 1;
      c = V.add(camY(tr), [side * lerp(0.6, 1.3, R()), lerp(-0.75, 0.75, R()), lerp(1.4, 2.7, R())]);
      hw = lerp(0.4, 0.8, R());
    } else {
      c = [lerp(-10.5, 7.5, R()), lerp(-2.6, 2.6, R()), lerp(-1.5, 13.0, R())];
      hw = lerp(0.32, 1.2, Math.pow(R(), 1.3));
    }
    const hh = hw * lerp(0.47, 0.53, R());
    let ok = true;
    const minD = fg ? hw * 0.5 + 0.55 : hw + 0.85;
    for (const cp of camS) if (V.len(V.sub(c, cp)) < minD) { ok = false; break; }
    if (!ok) continue;
    for (const k of checks) {
      const toF = V.sub(k.c, k.cam), dF = V.len(toF), dirF = V.mul(toF, 1 / dF);
      const toP = V.sub(c, k.cam), dP = V.dot(toP, dirF);
      if (dP > 0 && dP < dF + 0.3) {
        const perp = V.len(V.sub(toP, V.mul(dirF, dP)));
        if (Math.atan2(perp, dP) < Math.atan((k.hw * 1.22) / dF) + Math.atan((hw * 1.12) / dP)) { ok = false; break; }
      }
    }
    if (!ok) continue;
    for (const o of out) if (V.len(V.sub(c, o.c)) < (hw + o.hw) * 0.85) { ok = false; break; }
    if (!ok) continue;
    for (const o of featPts) if (V.len(V.sub(c, o.c)) < (hw + o.hw) * 0.8) { ok = false; break; }
    if (!ok) continue;
    const obl = !fg && R() < 0.45; // oblique slabs: show their polished thickness as slivers of light
    const yaw = (R() < 0.5 ? -1 : 1) * (obl ? lerp(0.75, 1.25, R()) : lerp(0.0, 0.5, R())), pitch = lerp(-0.3, 0.3, R()), roll = lerp(-0.25, 0.25, R());
    let n = [0, 0, -1], r = [1, 0, 0], u = [0, 1, 0];
    n = rotX(rotY(n, yaw), pitch); r = rotX(rotY(r, yaw), pitch); u = rotX(rotY(u, yaw), pitch);
    r = rotAxis(r, n, roll); u = rotAxis(u, n, roll);
    const ph = R() * PI * 2, amp = lerp(0.03, 0.07, R());
    out.push({ c, hw, hh, n, r, u, bob: [Math.cos(ph) * amp, Math.sin(ph) * amp], tone: lerp(0.55, 1.0, R()) });
  }
  return out;
})();

const FIELD_GLSL = `
#define NFP ${FIELD.length}
const vec4 PC[NFP] = vec4[NFP](
  ${vec4s(FIELD.map((p) => [...M(p.c), p.hw]))});
const vec4 PN[NFP] = vec4[NFP](
  ${vec4s(FIELD.map((p) => [...M(p.n), p.hh]))});
const vec4 PR[NFP] = vec4[NFP](
  ${vec4s(FIELD.map((p) => [...M(p.r), p.bob[0]]))});
const vec4 PU[NFP] = vec4[NFP](
  ${vec4s(FIELD.map((p) => [...M(p.u), p.bob[1]]))});
const float PT[NFP] = float[NFP](${FIELD.map((p) => f4(p.tone)).join(',')});
`;

const COMMON = `
const vec3 VOID = vec3(.006, .009, .016);
float sdRR(vec2 q, vec2 b, float r){ vec2 d = abs(q) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
// outward 2D normal of a rounded rect (b = half size, r = corner radius)
vec2 rrNormal(vec2 q, vec2 b, float r){
  vec2 d = abs(q) - b + r;
  vec2 g = (d.x > 0. && d.y > 0.) ? normalize(d) : (d.x > d.y ? vec2(1, 0) : vec2(0, 1));
  return g * sign(q + 1e-6);
}
// band-limited line: d = distance to line centre, hw = half width, w = blur (pixel + defocus) -> energy-conserving
float lineAA(float d, float hw, float w){ float W = max(hw, w); return (hw / W) * smoothstep(W + .5*w, max(W - .5*w, 0.), abs(d)); }
`;

const YOUTH_FRAG = FIELD_GLSL + COMMON + `
const vec3 TINT = vec3(.55, .75, .95);
const vec3 KEY  = vec3(.52, .70, 1.0);
vec3 LD, SU, SV; float PIX, FOC, APER;
float coc(float t){ return APER * abs(t - FOC) / FOC; }

struct Pan { vec3 c, n, r, u; vec2 b; float tone, st; };

Pan getPan(int id){
  Pan P;
  if (id < NFP) {
    vec4 a = PC[id], bn = PN[id], br = PR[id], bu = PU[id];
    P.c = a.xyz + vec3(0., dot(uK[12].xy, vec2(br.w, bu.w)), dot(uK[12].zw, vec2(br.w, bu.w)) * .6);
    P.n = bn.xyz; P.r = br.xyz; P.u = bu.xyz; P.b = vec2(a.w, bn.w); P.tone = PT[id]; P.st = -1.;
  } else {
    int k = id - NFP;
    vec4 a = uK[2*k], bb = uK[2*k + 1];
    P.c = a.xyz; P.n = bb.xyz; P.b = vec2(a.w, a.w * .5);
    vec3 r0 = normalize(cross(vec3(0, 1, 0), P.n)); vec3 u0 = cross(P.n, r0);
    float sr = bb.w, cr = sqrt(max(1. - sr*sr, 0.));
    P.r = r0*cr + u0*sr; P.u = u0*cr - r0*sr;
    P.tone = 1.;
    vec4 s4 = uK[10];
    P.st = k == 0 ? s4.x : k == 1 ? s4.y : k == 2 ? s4.z : k == 3 ? s4.w : uK[11].x;
  }
  return P;
}

// key light = a few soft cylindrical beams along LD (light through unseen high openings).
// BEAM: anchor point (world) + radius; BI: intensity. Shared by glass, dust and the analytic volumetric.
#define NB 7
const vec4 BEAM[NB] = vec4[NB](
  vec4(-3.0, 0., 3.5, .55), vec4(-.6, 0., 6.5, .95), vec4(1.7, 0., 2.6, .32), vec4(3.5, 0., 8.2, 1.15),
  vec4(5.3, 0., 4.0, .45), vec4(7.6, 0., 9.6, .85), vec4(.9, 0., 11.8, .65));
const float BI[NB] = float[NB](1.0, .75, 1.15, .6, 1.0, .75, .7);
float lightAt(vec3 p){
  float s = 0.;
  for (int i = 0; i < NB; i++){
    vec3 w = p - BEAM[i].xyz; w -= dot(w, LD)*LD;
    float r = BEAM[i].w;
    s += BI[i] * exp(-dot(w, w) / (r*r));
  }
  return s + .03;
}
float erfA(float x){ float e = exp(-x*x*(1.2732 + .147*x*x)/(1. + .147*x*x)); return sign(x)*sqrt(max(1. - e, 0.)); }
// closed-form in-scatter of beam i along a ray over [0, tEnd]; rs widens the beam (glossy blur)
float beamI(vec3 ro, vec3 rd, int i, float rs, float tEnd, out float ts){
  vec3 A = ro - BEAM[i].xyz; A -= dot(A, LD)*LD;
  vec3 B = rd - dot(rd, LD)*LD;
  float bb = max(dot(B, B), 1e-4), bl = sqrt(bb);
  ts = -dot(A, B) / bb;
  float d2 = max(dot(A, A) - dot(A, B)*dot(A, B)/bb, 0.);
  float r = BEAM[i].w * rs;
  return BI[i] * r * .8862 / bl * (erfA(bl*(tEnd - ts)/r) - erfA(-bl*ts/r)) * exp(-d2/(r*r)) / rs;
}

vec3 sky(vec3 rd){
  float mu = dot(rd, LD);
  vec3 c = VOID;
  c += vec3(.005, .010, .024) * pow(sat(mu*.5 + .5), 4.);
  c += vec3(.012, .024, .055) * pow(sat(mu), 4.);
  c += vec3(.003, .004, .010) * sat(rd.y*.8 + .3);
  return c;
}
const float SIG = .06;   // haze extinction

void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  vec2 uv = (gl_FragCoord.xy - .5*uRes) / uRes.y;
  PIX = tan(radians(uFov) * .5) / uRes.y;   // world size of one pixel at unit distance
  FOC = uK[11].y; APER = uK[11].z;
  LD = normalize(vec3(.50, .78, .38));
  SU = normalize(cross(LD, vec3(0, 1, 0))); SV = cross(SU, LD);

  // ---------------- gather the 4 nearest panel hits (analytic)
  float hT[4]; int hI[4];
  for (int k = 0; k < 4; k++){ hT[k] = 1e9; hI[k] = -1; }
  for (int id = 0; id < NFP + 5; id++){
    Pan P = getPan(id);
    vec3 oc = P.c - ro;
    float bb = dot(oc, rd);
    if (bb < .05) continue;
    float rr = length(P.b) + coc(bb) * 1.6 + .2;
    if (dot(oc, oc) - bb*bb > rr*rr) continue;
    float dn = dot(rd, P.n);
    if (abs(dn) < .03) continue;
    float t = dot(oc, P.n) / dn;
    if (t < .05) continue;
    vec3 p = rd*t - oc;
    vec2 q = vec2(dot(p, P.r), dot(p, P.u));
    float sd = sdRR(q, P.b, .075*P.b.y*2.);
    float w = t*PIX/max(abs(dn), .25) + coc(t);
    if (sd > 1.5*w + .12) continue;
    if (t < hT[3]){
      int j = 3;
      for (int m = 3; m > 0; m--){ if (hT[m-1] > t){ hT[m] = hT[m-1]; hI[m] = hI[m-1]; j = m - 1; } else break; }
      hT[j] = t; hI[j] = id;
    }
  }

  // ---------------- shade layers front to back
  vec3 col = vec3(0);
  float T = 1.;
  float S0 = 0., S1 = 0.;               // frost blur accumulators: blur(t) = S0*t - S1
  float lT[4], lA[4], lF[4];
  for (int k = 0; k < 4; k++){ lT[k] = 1e9; lA[k] = 0.; lF[k] = 0.; }
  for (int k = 0; k < 4; k++){
    int id = hI[k];
    if (id < 0) break;
    Pan P = getPan(id);
    float t = hT[k];
    float dn = dot(rd, P.n);
    vec3 pw = ro + rd*t;
    vec3 p = pw - P.c;
    vec2 q = vec2(dot(p, P.r), dot(p, P.u));
    float rad = .15*P.b.y;
    float sd = sdRR(q, P.b, rad);
    float blur = max(S0*t - S1, 0.);
    float cosv = abs(dn);
    float px = t*PIX/max(cosv, .25);
    float w = px + coc(t) + blur;
    float hw = P.b.x, hh = P.b.y;
    // slab thickness: the back face outline is the front outline shifted along the view ray -> polished side faces
    float thk = .032*hw;
    vec2 rdp = vec2(dot(rd, P.r), dot(rd, P.u));
    float sdb = sdRR(q + rdp * (thk / max(cosv, .2)), P.b, rad);
    float covF = smoothstep(w, -w, sd), covB = smoothstep(w, -w, sdb);
    float cov = max(covF, covB);
    if (cov < .002) continue;
    float side = max(covB - covF, 0.);
    vec3 nv = dn < 0. ? P.n : -P.n;
    float feat = P.st >= 0. ? 1. : 0.;
    float act = sat(P.st), sep = sat(P.st - 1.);
    float L = lightAt(pw);
    float back = sat(-dot(nv, LD));
    float inside = max(-sd, 0.);
    vec2 qs = q / hh;
    float tone = P.tone * mix(1., mix(.9, 1.2, act) * mix(1., .5, sep), feat);
    vec3 tint = mix(TINT, vec3(.30, .50, 1.), sep * .85);
    // calm, darker zone behind the director's word on featured panels
    vec2 cz = q / vec2(1.05*hw, .95*hh);
    float calm = 1. - feat * act * .45 * exp(-dot(cz, cz)*1.6);
    // frosted body: scattered haze light + diffuse transmission of the key + edge-lit glow + faint caustic filaments
    float fz = .5 + .5 * sin(qs.x*2.3 + sin(qs.y*1.9 + 1.3)*1.4) * sin(qs.y*2.9 + sin(qs.x*1.5 - .7)*1.2);
    float eg = exp(-inside / (.10*hh)), eg2 = exp(-inside / (.45*hh));
    float cs1 = sin(qs.x*4.6 + sin(qs.y*2.7 + uTime*.23)*1.9 + uTime*.13) * sin(qs.y*5.3 + sin(qs.x*2.3 - uTime*.19)*1.8);
    float caus = pow(max(1. - abs(cs1), 0.), 14.) * smoothstep(.5, .1, w/hh*14.) * (1. - .85*feat*act);
    float diffuse = L * (.12 + .55*back) * (.8 + .4*fz);
    vec2 ga = pow(max(abs(q) / P.b, 1e-4), vec2(3.)) / P.b;
    vec2 en2 = normalize(ga * sign(q + 1e-6));
    vec3 en = P.r*en2.x + P.u*en2.y;
    float face = sat(dot(en, normalize(LD + vec3(0, .6, 0)))*.5 + .5);
    vec3 hz = sky(rd) * 1.5 + vec3(.003, .006, .013);
    float f2 = face*face, f4 = f2*f2;
    // interior edge-lit glow summed per edge (each edge weighted by how much it faces the key) -> no diagonal creases
    vec3 LK = normalize(LD + vec3(0, .6, 0));
    vec4 ed = max(vec4(hh - q.y, hh + q.y, hw - q.x, hw + q.x), 0.);
    vec4 ef = vec4(dot(P.u, LK), -dot(P.u, LK), dot(P.r, LK), -dot(P.r, LK)) * .5 + .5;
    ef *= ef; ef *= ef;
    vec4 e1 = exp(-ed / (.10*hh)), e2 = exp(-ed / (.45*hh));
    float egF = dot(e1, ef), eg2F = dot(e2, sqrt(ef));
    vec3 body = tint * (diffuse*mix(.20, .035, feat)*calm + L*(.02*eg + .22*egF) + L*.03*eg2F + .010*eg2F + caus*L*.04) * tone
              + hz * mix(1.7, .35, feat) * (.85 + .3*fz) * calm;
    // broad soft sheen (blurred reflection of a high softbox) + fresnel
    vec3 rf = reflect(rd, nv);
    float F = .04 + .96*pow(max(1. - cosv, 0.), 5.);
    float sb = smoothstep(.30, .97, dot(rf, normalize(vec3(.35, .70, -.62))));
    body += vec3(.55, .70, 1.) * (sb*sb*.05 + F*.06) * tone * calm;
    // presentation glint: a soft diagonal sheen sweeps right->left across a featured panel as it activates
    float swp = mix(1.5, -1.5, act);
    float dd = q.x/hw + .45*q.y/hh - swp;
    float glint = feat * exp(-dd*dd*14.) * sin(PI*act) * (1. - sep);
    // rim (smooth superellipse edge normal -> no mitred corners)
    float rimI = (.10 + 3.2*f2*face) * (.35 + L) * tone * (1. + 1.5*(1. - cosv));
    float th = .007*hw;
    float wl = px + coc(t) + blur*.6;
    vec3 rim = vec3(lineAA(sd + th*.62, th*.5, wl), lineAA(sd + th*.5, th*.5, wl), lineAA(sd + th*.38, th*.5, wl));
    float halo = exp(-inside / (th*5.)) * covF * (th / max(th, wl)) * (.15 + .85*f2);
    vec3 rimCol = mix(vec3(.86, .94, 1.05), vec3(.32, .55, 1.15), sep);
    float boost = mix(1., mix(1., 1.9, act) * mix(1., .35, sep), feat);
    vec3 emis = (rim + halo*.2) * rimI * rimCol * boost * 1.3 + glint * covF * vec3(.55, .72, 1.) * .22;
    // glossy face: reflections of the light shafts slide across the glass as the camera travels (nearest layer)
    if (k == 0){
      float gr = 0., tsx;
      for (int i = 0; i < NB; i++) gr += beamI(pw, rf, i, 1.5, 25., tsx);
      emis += KEY * gr * .006 * (F*2.5 + .12) * covF * tone * calm;
    }
    // polished side face (visible thickness): catches the key, plus fresnel
    float sideI = (.10 + 1.6*pow(face, 3.)) * (.3 + L) * tone + .25*F;
    emis += side * sideI * rimCol * boost * .9;
    float opac = feat > .5 ? .80 : .30 + .18*P.tone;
    opac = mix(opac, .9, side);
    float frost = .085;
    vec3 lc = body * opac + emis;
    // haze between camera and this layer
    float fg = exp(-SIG*t);
    lc = lc*fg + sky(rd)*(1. - fg)*opac;
    col += T * cov * lc;
    lT[k] = t; lA[k] = cov*opac; lF[k] = cov*frost;
    S0 += cov*frost; S1 += cov*frost*t;
    T *= 1. - cov*opac;
  }

  // ---------------- background: haze sky + distant panel strata
  vec3 bg = sky(rd);
  // two far strata of small panels (cheap 2D cells on planes facing the camera path)
  for (int l = 0; l < 1; l++){
    float zf = 27.;
    if (rd.z <= .05) break;
    float t = (zf - ro.z) / rd.z;
    vec3 p = ro + rd*t;
    vec2 cs = vec2(3.1, 1.9);
    vec2 cid = floor(p.xy / cs);
    vec2 h = hash22(cid + float(l)*17.3);
    if (h.x > .30) continue;
    vec2 cc = (cid + .5) * cs + (h - .5) * cs * .25;
    float hw = mix(.16, .36, h.y*h.y) * cs.x;
    vec2 bsz = vec2(hw, hw*.5);
    float bob = .08*sin(uTime*.3 + h.x*40.);
    vec2 q = p.xy - cc - vec2(0., bob);
    float blur = max(S0*t - S1, 0.);
    float w = t*PIX + coc(t) + blur;
    float sd = sdRR(q, bsz, .15*bsz.y);
    float cv = smoothstep(w, -w, sd);
    float Lb = lightAt(p);
    float rimv = lineAA(sd + .01, .01, w) * (.6 + 1.5*Lb);
    vec3 pc = TINT * (.010 + .05*Lb*exp(-max(-sd,0.)/(.25*bsz.y))) * .7 + rimv * vec3(.6, .78, 1.) * .5;
    float fg = exp(-SIG*t*.9);
    bg = mix(bg, pc*fg + bg*(1. - fg), cv * .35);
  }
  col += T * bg;

  // ---------------- volumetric beams: closed-form Gaussian-cylinder in-scatter along the ray, attenuated by the
  // frosted layers in front of the closest-approach point (no sampling -> no banding, no crawl)
  vec3 vol = vec3(0);
  float tEnd = 40.;
  for (int i = 0; i < NB; i++){
    vec3 A = ro - BEAM[i].xyz; A -= dot(A, LD)*LD;
    vec3 B = rd - dot(rd, LD)*LD;
    float bb = max(dot(B, B), 1e-4), bl = sqrt(bb);
    float ts = -dot(A, B) / bb;
    float d2 = max(dot(A, A) - dot(A, B)*dot(A, B)/bb, 0.);
    float r = BEAM[i].w;
    float I = r * 0.8862 / bl * (erfA(bl*(tEnd - ts)/r) - erfA(bl*(0. - ts)/r)) * exp(-d2/(r*r));
    float tc = clamp(ts, 0., tEnd);
    // smooth occlusion: fraction of this beam's in-scatter lying behind each frosted layer (Gaussian CDF approx)
    float tr = 1.;
    for (int k = 0; k < 4; k++){ tr *= 1. - lA[k] * smoothstep(-1.6, 1.6, (ts - lT[k]) * bl / r); }
    vec3 pc = ro + rd*tc;
    float hf = exp(-.06*max(pc.y + 3., 0.));          // denser low haze
    vol += vec3(BI[i] * I * tr * exp(-SIG*tc) * hf);
  }
  float mu = dot(rd, LD);
  float phase = .45 + 1.0*pow(sat(mu*.5 + .5), 6.);
  col += vol * KEY * phase * .065;

  // ---------------- dust motes on world-fixed depth slices (parallax-correct, defocused)
  float camZ = ro.z;
  for (int l = 0; l < 5; l++){
    float sp = 1.25;
    float zk = (floor((camZ - .2) / sp) + float(l) + 1.) * sp + .2;
    if (rd.z <= .05) break;
    float t = (zk - ro.z) / rd.z;
    float fade = smoothstep(.35, .9, t) * smoothstep(6.8, 5.4, t);
    if (fade <= 0.) continue;
    vec3 p = ro + rd*t;
    vec2 cs = vec2(.42);
    vec2 cid = floor(p.xy / cs);
    vec3 h = hash33(vec3(cid, zk*3.1));
    if (h.z > .45) continue;
    vec2 mc = (cid + .5 + (h.xy - .5) * .5) * cs;
    mc += .05 * vec2(sin(uTime*.37 + h.x*30.), cos(uTime*.29 + h.y*30.));
    float r0 = mix(.002, .0055, h.x*h.y);
    float rb = max(max(r0, coc(t)*.9), t*PIX*2.4);
    rb = min(rb, .16);
    float d = length(p.xy - mc);
    if (d >= rb) continue;            // outside this mote: skip the light / transmittance work
    float disc = smoothstep(rb, rb*mix(.15, .75, smoothstep(t*PIX*2., t*PIX*6., rb)), d) * (r0*r0) / (rb*rb);
    float tr = 1.;
    for (int k = 0; k < 4; k++){ if (lT[k] < t) tr *= (1. - lA[k]) * (1. - lA[k]); }
    float Lm = lightAt(p);
    col += disc * tr * fade * (.12 + 4.0*Lm) * vec3(.65, .80, 1.) * .8;
  }

  fragColor = vec4(max(col, 0.), 1.);
}
`;

function youthUpdate(t, lt) {
  const cp = camY(t);
  // organic drift (≤0.15°) on the aim
  let d = aimDir(t, cp);
  const right = V.norm(V.cross(d, [0, 1, 0]));
  d = V.norm(V.add(d, V.add(V.mul(right, 0.0018 * wob(t, 1.3)), [0, 0.0014 * wob(t, 4.7), 0])));
  const k = [];
  let focus = 4.2;
  for (let i = 0; i < 5; i++) {
    const s = featAt(i, t);
    k.push([...M(s.c), s.hw], [...M(s.n), s.roll]);
  }
  // focus pulls to the active panel (distance from camera), blended
  const dists = FEAT.map((F, i) => V.len(V.sub(featAt(i, t).c, cp)));
  const w = FEAT.map((F) => sstep(F.act - 0.9, F.act - 0.1, t) * (1 - sstep(F.sep + 0.1, F.sep + 0.9, t)));
  let sw = 0, sf = 0; w.forEach((x, i) => { sw += x; sf += x * dists[i]; });
  focus = lerp(4.6, sw > 1e-4 ? sf / sw : 4.6, Math.min(1, sw));
  k[10] = FEAT.slice(0, 4).map((F, i) => featAt(i, t).st);
  k[11] = [featAt(4, t).st, focus, 0.07, 0];
  k[12] = [0.85 * Math.sin(0.31 * t), 0.85 * Math.cos(0.31 * t), Math.sin(0.23 * t + 1.0), Math.cos(0.23 * t + 1.0)];
  const tgt = V.add(cp, V.mul(d, 5));
  return {
    cam: { pos: M(cp), tgt: M(tgt), fov: fovParam(Y_FOV), roll: 0.0012 * wob(t, 7.1) },
    k,
    grade: { exposure: 1.05, bloom: 0.7, threshold: 0.95, contrast: 1.05, sat: 1.0, vignette: 0.6, grain: 0.02,
      shadowTint: [0.9, 0.97, 1.1], highTint: [0.98, 1.0, 1.05], ca: 0.014 },
  };
}

// ================================================================ SCENE 2: MIRROR (two facing slabs + frost)
// World: camera looks +z and world +x is SCREEN-LEFT. sg = +1 -> LEFT slab (cool, youth / modern),
// sg = -1 -> RIGHT slab (warm, Ulama). The slabs form an open book whose spine is the vertical line through SP.
const MIRROR_FRAG = COMMON + `
const vec3 SP = vec3(0., 0., 6.5);
const float SNB = .6691, CSB = .7431, TNB = .9004;    // half-opening angle 42 deg
const vec2 SEXT = vec2(.16, 3.7);                     // slab extent along its length, measured from the spine
const float SHY = 2.3;                                // slab half height
const float ZF = 4.5;                                 // frost sheet plane (z), spans the V between the slabs
const vec3 COOLC = vec3(.45, .66, 1.0);
const vec3 WARMC = vec3(1.0, .64, .30);
float PIX;
// uK[0] = (waveL, waveR, crackRadiusL, crackRadiusR)
// uK[1] = (tiltL, tiltR, frostTau, frostThick)
// uK[2] = (impactL.s, impactL.y, impactR.s, impactR.y)   (slab coords)
// uK[3] = (calmL, calmR, flashL, flashR)
// uK[4] = (phase, gapGlow, 0, 0)

vec3 sA(float sg){ return vec3(sg*SNB, 0., -CSB); }
vec3 sN(float sg){ return vec3(-sg*CSB, 0., -SNB); }

float hitSlab(float sg, vec3 ro, vec3 rd, out vec2 uv, out float sd){
  uv = vec2(0); sd = 1e3;
  vec3 n = sN(sg);
  float dn = dot(rd, n);
  if (dn > -1e-4) return -1.;
  float t = dot(SP - ro, n) / dn;
  if (t < 1e-3) return -1.;
  vec3 p = ro + rd*t - SP;
  uv = vec2(dot(p, sA(sg)), p.y);
  sd = sdRR(uv - vec2((SEXT.x + SEXT.y)*.5, 0.), vec2((SEXT.y - SEXT.x)*.5, SHY), .08);
  return t;
}

// ---- what each side radiates: modern rectilinear light grid (cool) / 8-fold girih lamplight (warm)
vec3 coolEmit(vec2 uv, float w){
  vec2 cell = vec2(.40, .25);
  vec2 f = uv / cell + vec2(.21, .5);
  vec2 dd = (.5 - abs(fract(f) - .5)) * cell;
  vec2 d4 = (.5 - abs(fract(f*.25) - .5)) * cell * 4.;
  float ln = lineAA(dd.x, .005, w) + lineAA(dd.y, .005, w);
  float lnM = lineAA(d4.x, .010, w) + lineAA(d4.y, .010, w);
  float halo = (exp(-dd.x/.05) + exp(-dd.y/.05)) * .04 * smoothstep(.15, .03, w);
  vec2 lc = (uv - vec2(2.0, .35)) / vec2(1.15, 1.35);
  float lamp = .03 + .97*exp(-dot(lc, lc));
  return COOLC * ((ln*.32 + lnM*.95 + halo*1.2) * lamp + .010);
}
vec3 warmEmit(vec2 uv, float w){
  float cell = .46;
  float d = starLines(uv / cell + vec2(.37, .5), 0.) * cell;
  float ln = lineAA(d, .008, w);
  float halo = exp(-abs(d) / .07) * .10 * smoothstep(.15, .03, w);
  vec2 lc = (uv - vec2(2.0, .45)) / vec2(1.15, 1.35);
  float lamp = .03 + .97*exp(-dot(lc, lc));
  return WARMC * ((ln*.85 + halo*.6) * lamp + .010);
}
vec3 slabEmit(float sg, vec2 uv, float w){ return sg > 0. ? coolEmit(uv, w) : warmEmit(uv, w); }

vec3 envM(vec3 rd){
  vec3 c = VOID;
  float up = sat(rd.y*.5 + .6);
  c += vec3(.008, .016, .036) * smoothstep(-.3, .7, rd.x) * up;
  c += vec3(.032, .017, .006) * smoothstep(.3, -.7, rd.x) * up;
  c += vec3(.010, .010, .013) * pow(sat(rd.y), 2.);
  // soft light leaking from beyond the spine (seen around/behind the slabs)
  vec3 bl = normalize(vec3(0., .05, 1.));
  float g = pow(sat(dot(rd, bl)), 14.);
  c += mix(vec3(.030, .020, .012), vec3(.012, .022, .045), smoothstep(-.15, .15, rd.x)) * g;
  return c;
}
// the sliver of light seen through the gap at the spine
vec3 gapLight(vec3 ro, vec3 rd, float widen){
  if (rd.z <= .01) return vec3(0);
  float t = (SP.z + .6 - ro.z) / rd.z;
  vec3 p = ro + rd*t;
  float wdt = .045 + widen;
  float ey = max(abs(p.y) - SHY*.85, 0.);
  float g = exp(-p.x*p.x / (wdt*wdt)) * exp(-ey*ey / .08) * (.035 / wdt);
  return vec3(.85, .9, 1.) * g * 1.1 * uK[4].y;
}

// ---- distortion: wavy funhouse bands + shattered-mirror facets (irregular radial sectors x rings around an impact)
vec2 distort(float sg, vec2 uv, float w, out float crack){
  bool L = sg > 0.;
  float wave = L ? uK[0].x : uK[0].y;
  float cr   = L ? uK[0].z : uK[0].w;
  float tilt = L ? uK[1].x : uK[1].y;
  vec2 O     = L ? uK[2].xy : uK[2].zw;
  float ph = uK[4].x + (L ? 0. : 2.1);
  vec2 tl;
  tl.x = wave * (sin(uv.y*2.6 + ph*1.3 + sin(uv.x*1.1 + ph*.4)*1.3) * .65 + sin(uv.y*6.1 - ph*.8 + uv.x*.9) * .25);
  tl.y = wave * sin(uv.x*2.1 - ph + sin(uv.y*1.5)) * .3;
  vec2 d = uv - O;
  float r = length(d) + 1e-4;
  float th = atan(d.y, d.x);
  // irregular sectors: monotonic angular warp (derivative stays > .4), arc distance uses the true derivative
  float thw = th + .12*sin(2.*th + 1.3) + .06*sin(5.*th + .7);
  float dth = 1. + .24*cos(2.*th + 1.3) + .30*cos(5.*th + .7);
  const float N = 7.;
  float fs = thw / TAU * N;
  float sec = floor(fs);
  float dsec = (.5 - abs(fract(fs) - .5)) * TAU / (N * dth) * r;
  float rw = r * (1. + .16*sin(3.*th + 2.) + .07*sin(8.*th + sec));
  float rk = pow(rw / .70, .62);
  float ring = floor(rk);
  float drg = (.5 - abs(fract(rk) - .5)) * (.70 / .62) * pow(max(rw / .70, .02), .38);
  // ring cracks are partial: a ring segment exists only in some sectors
  float rseg = step(.62, hash12(vec2(sec*1.7 + sg, floor(rk + .5))));
  drg = mix(1e3, drg, rseg);
  float inNet = smoothstep(cr, cr - .8, r);
  vec2 h = hash22(vec2(sec + 31.*sg, ring + 7.));
  tl += (h - .5) * tilt * inNet * smoothstep(.0, .25, r);
  float secOn = step(.18, hash12(vec2(sec + 5.*sg, 3.)));   // a few radial cracks missing
  float gl = .25 + .75*pow(hash12(vec2(sec*3.1 + sg, ring*1.7)), 3.);   // only some segments catch the light
  crack = lineAA(min(mix(1e3, dsec, secOn), drg), .0018, w) * inNet * smoothstep(.02, .2, r) * smoothstep(cr + .2, cr - 1.5, r) * gl;
  return tl;
}

// reflected ray from slab sg: sees the other slab (its radiance + polished rims), the frost sheet, or the void
vec3 reflLook(float sg, vec3 p, vec3 rr, float t1, float wx, float fth){
  vec2 uv2; float sd2;
  float t2 = hitSlab(-sg, p, rr, uv2, sd2);
  vec3 c = envM(rr);
  float w = (t1 + max(t2, 0.)) * PIX * 1.4 + wx;
  if (t2 > 0.){
    float cv = smoothstep(w, -w, sd2);
    vec3 em = slabEmit(-sg, uv2, w) + (sg > 0. ? WARMC : COOLC) * lineAA(sd2 + .012, .012, w) * .22;
    c = mix(c, em, cv);
  }
  // frost sheet between them (once it has formed) also shows up in the mirrors, milky
  if (fth > .01 && abs(rr.z) > .01){
    float tf = (ZF - p.z) / rr.z;
    if (tf > 0. && (t2 < 0. || tf < t2)){
      vec3 pf = p + rr*tf;
      float inside = smoothstep(.1, -.1, abs(pf.x) - TNB*(SP.z - ZF)) * smoothstep(.1, -.1, abs(pf.y) - SHY);
      c = mix(c, mix(vec3(.30, .42, .62), vec3(.62, .45, .30), smoothstep(1., -1., pf.x)) * .16, inside * fth * .7);
    }
  }
  return c;
}

// analytic beam in-scatter (Gaussian cylinder through A along direction D, radius r) for t in [0, tEnd]
float erfA(float x){ float e = exp(-x*x*(1.2732 + .147*x*x)/(1. + .147*x*x)); return sign(x)*sqrt(max(1. - e, 0.)); }
float beam(vec3 ro, vec3 rd, vec3 A, vec3 D, float r, float tEnd){
  vec3 a = ro - A; a -= dot(a, D)*D;
  vec3 b = rd - dot(rd, D)*D;
  float bb = max(dot(b, b), 1e-4), bl = sqrt(bb);
  float ts = -dot(a, b) / bb;
  float d2 = max(dot(a, a) - dot(a, b)*dot(a, b)/bb, 0.);
  return r * .8862 / bl * (erfA(bl*(tEnd - ts)/r) - erfA(-bl*ts/r)) * exp(-d2/(r*r));
}

vec3 shadeSlab(float sg, vec3 ro, vec3 rd, float t, vec2 uv, float sd, float blurX, float fth, vec2 suv, out float cov){
  vec3 p = ro + rd*t;
  float w = t*PIX + blurX;
  cov = smoothstep(w, -w, sd);
  float crack;
  vec2 tl = distort(sg, uv, w, crack);
  vec3 n = sN(sg), a = sA(sg);
  vec3 pert = a*tl.x + vec3(0, 1, 0)*tl.y;
  float cosv = abs(dot(rd, n));
  float F = .04 + .96*pow(max(1. - cosv, 0.), 5.);
  float R = mix(.42, .78, F) * (1. - .35*uK[4].z);
  // dispersion: each channel sees a slightly different amount of distortion
  float waveA = sg > 0. ? uK[0].x : uK[0].y;
  float wx = blurX + length(tl) * t * .02 + t*PIX * waveA * 22.;
  vec3 refl;
  refl.r = reflLook(sg, p, reflect(rd, normalize(n + pert*.95)), t, wx, fth).r;
  refl.g = reflLook(sg, p, reflect(rd, normalize(n + pert)), t, wx, fth).g;
  refl.b = reflLook(sg, p, reflect(rd, normalize(n + pert*1.05)), t, wx, fth).b;
  // keep the director's word zones mid-dark
  bool L = sg > 0.;
  vec2 tc = L ? vec2(.32, .52) : vec2(.68, .52);
  vec2 dz = (suv - tc) / vec2(.16, .11);
  float calm = 1. - (L ? uK[3].x : uK[3].y) * .62 * exp(-dot(dz, dz));
  float flash = L ? uK[3].z : uK[3].w;
  vec3 tint = L ? vec3(.008, .014, .028) : vec3(.026, .015, .008);
  vec3 own = slabEmit(sg, uv, w) * .035 + tint;
  vec3 col = own * (1. - R*.5) + refl * R * calm;
  vec3 sc = L ? COOLC : WARMC;
  col += crack * (refl*.9 + sc*.015 + vec3(.9, .95, 1.)*flash*.7) * calm * calm;
  // polished rims: top edge catches the key, the front vertical edge glows
  float th = .016;
  float rim = lineAA(sd + th*.5, th*.5, w);
  float topK = smoothstep(1.9, 2.55, uv.y) * (.25 + .75*smoothstep(.8, 3.6, uv.x)) + .30*smoothstep(3.2, 3.7, uv.x) * smoothstep(-2.6, 2.6, uv.y);
  col += rim * mix(sc, vec3(1.), .25) * (.025 + 1.9*topK);
  col += exp(-max(-sd, 0.) / .10) * cov * sc * .02 * topK;
  // broad soft sheen of the key on the glass face (slides as the camera moves)
  vec3 rfl = reflect(rd, n);
  col += sc * pow(sat(dot(rfl, normalize(vec3(-sg*.25, .85, -.45)))), 8.) * .05 * cov;
  return col;
}

// ---- frost: crystalline growth. A smooth six-armed arrival-time field from a few nucleation seeds, quantised into
// small Voronoi crystallites: each grain switches on (with a sparkle) when the front reaches its centre.
const vec4 FSEED[5] = vec4[5](vec4(0., .15, 0., .62), vec4(.55, -.95, .9, .45), vec4(-.60, 1.05, 1.3, .45),
                              vec4(-.50, -.70, 2.0, .40), vec4(.65, .90, 2.6, .40));
float frostArrival(vec2 q){
  float a = 1e3;
  for (int i = 0; i < 5; i++){
    vec4 S = FSEED[i];
    vec2 d = q - S.xy;
    float r = length(d);
    float th = atan(d.y, d.x) + S.x*3. + S.y;
    float arms = pow(abs(cos(3.*th)), 6.);
    a = min(a, S.z + pow(r, 1.25)*(1.30 - .55*arms)/S.w);
  }
  a += (noise2(q*2.3) - .5) * .9 + (noise2(q*6.1 + 4.) - .5) * .35;
  // the frost never quite reaches the slab junctions / top / bottom (no hard-edged sheet)
  float xw = TNB * (SP.z - ZF);
  a += 6. * smoothstep(xw - 1.0, xw + .1, abs(q.x)) + 6. * smoothstep(SHY - 1.1, SHY + .1, abs(q.y));
  return a;
}
const float FCELL = .048;
// returns rgb = frost radiance, a = opacity
vec4 frostSheet(vec2 q, float tau, float thickG, float w){
  vec2 x = q / FCELL;
  vec2 n = floor(x), f = fract(x);
  float d1 = 8., d2 = 8.;
  vec2 r1 = vec2(0), r2 = vec2(1), i1 = vec2(0), i2 = vec2(0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 g = vec2(float(i), float(j));
    vec2 o = hash22(n + g);
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < d1){ d2 = d1; r2 = r1; i2 = i1; d1 = d; r1 = r; i1 = n + g; }
    else if (d < d2){ d2 = d; r2 = r; i2 = n + g; }
  }
  float bd = dot(.5*(r1 + r2), normalize(r2 - r1 + 1e-5)) * FCELL;   // distance to the grain border
  vec2 c1 = (i1 + hash22(i1)) * FCELL, c2 = (i2 + hash22(i2)) * FCELL;
  // grain arrival = mix of the grain-centre and the pixel's own arrival: crystalline but not blocky
  float ap = frostArrival(q);
  float a1 = mix(ap, frostArrival(c1), .6) + (hash12(i1*.73) - .5)*.22;
  float a2 = mix(ap, frostArrival(c2), .6) + (hash12(i2*.73) - .5)*.22;
  float on1 = sat((tau - a1) / .22), on2 = sat((tau - a2) / .22);
  float cov = mix(.5*(on1 + on2), on1, smoothstep(0., w + .002, bd));
  if (cov <= 0.) return vec4(0);
  float age = max(tau - a1, 0.);
  float m = sat(age / 2.6);                                  // maturity: crisp crystal -> soft milk
  float flash = exp(-age * 4.5) * on1 * (.4 + .6*hash12(i1 + 9.7));   // sparkle as the grain forms
  float ang = hash12(i1 + 3.1) * PI;
  float st = dot(q, vec2(cos(ang), sin(ang))) / FCELL * 7.;
  float stri = pow(max(1. - abs(sin(st)), 0.), 6.) * smoothstep(.5, .12, w / FCELL * 7.) * (1. - m);
  float border = lineAA(bd, .0025, w) * on1 * on2 * (.35 + .65*(1. - m));
  // density falls off away from the nucleation centre -> feathered, translucent outer frost (no hard sheet edge)
  float dens = smoothstep(2.35, .5, length(q * vec2(1.0, .78)));
  float thick = (.22 + .78*m) * thickG * (.25 + .75*dens);
  // dendrite ribs: six arms from the main seed with feathery side branches (chevrons)
  vec2 dq = q - FSEED[0].xy;
  float rr = length(dq), ta = atan(dq.y, dq.x) + FSEED[0].y;
  float sa = floor(ta / 1.0472 + .5) * 1.0472;
  vec2 ax = vec2(cos(sa - FSEED[0].y), sin(sa - FSEED[0].y));
  float au = dot(dq, ax), av = dot(dq, vec2(-ax.y, ax.x));
  float rib = lineAA(av, .004 + .004*smoothstep(1.5, 0., au), w) * step(0., au);
  float fe = abs(fract((au - abs(av)*1.73) / .09) - .5) * .09 * .5;
  float fern2 = lineAA(fe, .0025, w) * smoothstep(.22 + .25*au, .0, abs(av)) * step(0., au) * smoothstep(.04, .015, w);
  float ribs = (rib*.6 + fern2*.55) * smoothstep(2.0, .9, rr) * smoothstep(.25, .8, rr) * on1 * (1. - .7*m);
  vec3 milk = mix(vec3(.50, .68, 1.), vec3(1., .74, .46), smoothstep(1.3, -1.3, q.x));
  float lit = .7 + .3*smoothstep(-2.5, 2.5, q.y);
  float soft = .85 + .3*noise2(q*1.3 + 7.);
  vec3 c = milk * ((.03 + .12*thick*soft + .04*stri + .05*border + .22*ribs) * lit) + vec3(.85, .92, 1.) * flash * .6 * (.3 + .7*dens);
  float al = cov * sat(thick*.95 + flash*.25*dens + border*.15 + ribs*.3);
  return vec4(c * cov, al);
}

void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  vec2 suv = gl_FragCoord.xy / uRes;
  PIX = tan(radians(uFov) * .5) / uRes.y;
  float tau = uK[1].z, fthG = uK[1].w;

  vec2 uvL, uvR; float sdL, sdR;
  float tL = hitSlab(1., ro, rd, uvL, sdL);
  float tR = hitSlab(-1., ro, rd, uvR, sdR);

  // frost sheet
  float fA = 0., fth = 0.; vec3 fcol = vec3(0); float tf = -1.;
  if (tau > -.5 && rd.z > .01){
    tf = (ZF - ro.z) / rd.z;
    vec3 pf = ro + rd*tf;
    vec2 q = pf.xy;
    float xw = TNB * (SP.z - ZF);
    float w = tf*PIX;
    float inside = smoothstep(w, -w, abs(q.x) - xw) * smoothstep(w, -w, abs(q.y) - SHY);
    if (inside > 0.){
      vec4 fs = frostSheet(q, tau, fthG, w);
      fcol = fs.rgb;
      fA = fs.a * inside;
      fth = fA;
    }
  }

  // slabs (behind the frost they are blurred by it)
  vec3 col = envM(rd) + gapLight(ro, rd, 0.) * (1. - fA);
  float tHit = 40.;
  float covL = 0., covR = 0.;
  vec3 cL = vec3(0), cR = vec3(0);
  float blurL = (tf > 0. && tL > tf) ? fth*.35*(tL - tf) : 0.;
  float blurR = (tf > 0. && tR > tf) ? fth*.35*(tR - tf) : 0.;
  if (tL > 0. && sdL < tL*PIX*3. + blurL + .02) cL = shadeSlab(1., ro, rd, tL, uvL, sdL, blurL, fthG*sat(tau), suv, covL);
  if (tR > 0. && sdR < tR*PIX*3. + blurR + .02) cR = shadeSlab(-1., ro, rd, tR, uvR, sdR, blurR, fthG*sat(tau), suv, covR);
  if (tL > 0. && (tR < 0. || tL > tR)){ col = mix(col, cR, covR); col = mix(col, cL, covL); }
  else { col = mix(col, cL, covL); col = mix(col, cR, covR); }
  if (covL > .5) tHit = min(tHit, tL);
  if (covR > .5) tHit = min(tHit, tR);

  // volumetric light: a cool shaft onto the left slab, a warm shaft onto the right one, haze between
  float vb = 0.;
  vec3 vol = vec3(0);
  vol += COOLC * beam(ro, rd, vec3(3.6, 0., 2.2), normalize(vec3(.45, .87, -.20)), 1.5, tHit) * .010;
  vol += WARMC * beam(ro, rd, vec3(-3.6, 0., 2.2), normalize(vec3(-.45, .87, -.20)), 1.5, tHit) * .010;
  vol += vec3(.8, .85, 1.) * beam(ro, rd, vec3(0., 0., 6.9), vec3(0, 1, 0), .35, tHit) * .010 * uK[4].y;
  // frost sheet in front of everything behind it
  if (tf > 0. && tf < tHit + .01){
    float behind = 0.;
    col = mix(col + vol*.5, fcol, fA) + vol*.5*(1. - fA*.3);
  } else col += vol;

  fragColor = vec4(max(col, 0.), 1.);
}
`;

// monotone cubic (Fritsch-Carlson) per component: C1, no overshoot -> eased, deliberate camera moves
function splineM(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1].slice();
  if (t >= keys[n - 1][0]) return keys[n - 1][1].slice();
  let i = 0; while (t > keys[i + 1][0]) i++;
  const out = [];
  for (let c = 0; c < keys[0][1].length; c++) {
    const sl = (j) => (keys[j + 1][1][c] - keys[j][1][c]) / (keys[j + 1][0] - keys[j][0]);
    const tanAt = (j) => {
      if (j === 0 || j === n - 1) return 0; // ease in/out at the very ends
      const a = sl(j - 1), b = sl(j);
      if (a * b <= 0) return 0;
      const ha = keys[j][0] - keys[j - 1][0], hb = keys[j + 1][0] - keys[j][0];
      const w1 = 2 * hb + ha, w2 = hb + 2 * ha;
      return (w1 + w2) / (w1 / a + w2 / b);
    };
    const t0 = keys[i][0], t1 = keys[i + 1][0], h = t1 - t0, s = (t - t0) / h;
    const p0 = keys[i][1][c], p1 = keys[i + 1][1][c], m0 = tanAt(i), m1 = tanAt(i + 1);
    const s2 = s * s, s3 = s2 * s;
    out.push((2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * h * m1);
  }
  return out;
}
// Composition-driven camera (screen-design space, x = screen-right; M() converts to world on output).
// Each key: camera position + an anchor point on a slab that must land at a given screen x (0..1).
const SNB = 0.6691, CSB = 0.7431; // half-opening angle 42 deg (must match MIRROR_FRAG)
const slabD = (sg, sAlong, y) => [-sg * SNB * sAlong, y, 6.5 - CSB * sAlong]; // design coords; sg=+1 left slab
const MKEYS = [ // [t, pos, anchor, screenX]
  [89.80, [1.20, 0.45, -4.40], slabD(1, 1.20, 0.10), 0.42],
  [91.40, [2.10, 0.40, -3.20], slabD(1, 2.00, 0.05), 0.33],
  [92.44, [2.45, 0.36, -2.75], slabD(1, 2.05, 0.05), 0.32],
  [93.60, [2.55, 0.34, -2.60], slabD(1, 2.05, 0.05), 0.325],
  [94.98, [-2.50, 0.32, -2.70], slabD(-1, 2.05, 0.05), 0.68],
  [96.40, [-2.35, 0.28, -2.55], slabD(-1, 2.00, 0.05), 0.675],
  [98.40, [-0.10, 0.16, -3.30], [0, 0.0, 5.6], 0.5],
  [102.90, [0.0, 0.10, -2.40], [0, 0.0, 5.6], 0.5],
];
const MCAMK = MKEYS.map((k) => [k[0], k[1]]);
const MANCK = MKEYS.map((k) => [k[0], [...k[2], k[3]]]);
function mirrorCam(t) {
  const pos = splineM(MCAMK, t);
  const an = splineM(MANCK, t);
  const f = 1 / Math.tan(fovParam(36) * PI / 360);
  const phi = Math.atan((0.5 - an[3]) * ASPECT / f);
  let d = V.norm(V.sub(an.slice(0, 3), pos));
  d = rotY(d, phi);
  return { pos, tgt: V.add(pos, V.mul(d, 8)) };
}
const spikeEnv = (t, t0, rise = 0.12, decay = 1.4) => (t < t0 ? 0 : (1 - Math.exp(-(t - t0) / rise)) * Math.exp(-(t - t0) / decay));
function mirrorUpdate(t) {
  const mc = mirrorCam(t);
  const cp = mc.pos;
  const tgt = V.add(mc.tgt, [0.035 * wob(t, 2.2), 0.03 * wob(t, 5.1), 0]);
  const spL = spikeEnv(t, 92.44), spR = spikeEnv(t, 94.98);
  const ramp = sstep(89.8, 96.4, t);
  const still = s5(96.6, 99.5, t); // the mirrors calm as the frost takes over
  const waveL = (0.018 + 0.016 * ramp + 0.065 * spL + 0.012 * sstep(92.44, 93.2, t)) * (1 - 0.55 * still);
  const waveR = (0.014 + 0.016 * ramp + 0.065 * spR + 0.012 * sstep(94.98, 95.7, t)) * (1 - 0.55 * still);
  const crackL = 0.9 + 0.5 * sstep(89.8, 92.3, t) + 6.0 * Math.pow(sstep(92.40, 92.95, t), 0.7);
  const crackR = 0.6 + 0.5 * sstep(90.5, 94.8, t) + 6.0 * Math.pow(sstep(94.94, 95.50, t), 0.7);
  const tiltL = 0.025 + 0.07 * sstep(92.40, 92.75, t) + 0.05 * spL;
  const tiltR = 0.02 + 0.07 * sstep(94.94, 95.30, t) + 0.05 * spR;
  const calmL = sstep(92.25, 92.55, t) * (1 - sstep(93.5, 93.95, t));
  const calmR = sstep(94.80, 95.10, t) * (1 - sstep(96.0, 96.45, t));
  const tau = t - 96.40;
  const thick = s5(96.4, 99.2, t) * 0.55 + s5(98.5, 102.5, t) * 0.45;
  return {
    cam: { pos: M(cp), tgt: M(tgt), fov: fovParam(36), roll: 0.0015 * wob(t, 3.3) },
    k: [
      [waveL, waveR, crackL, crackR],
      [tiltL, tiltR, tau, thick],
      [1.25, 1.35, 1.35, -1.15],
      [calmL, calmR, spL, spR],
      [t * 0.55, 1.0 - 0.85 * s5(96.3, 98.0, t), still, 0],
    ],
    grade: { exposure: 1.05, bloom: 0.7, threshold: 0.95, contrast: 1.05, vignette: 0.6, grain: 0.02,
      shadowTint: [0.95, 0.97, 1.04], highTint: [1.03, 1.0, 0.96], ca: 0.014 },
  };
}

export const SCENES = [
  { id: 'e4_glass_youth', start: 50.80, end: 63.20, rs: 0.8, frag: YOUTH_FRAG, update: youthUpdate },
  { id: 'e4_glass_mirror', start: 89.80, end: 102.90, rs: 1.0, frag: MIRROR_FRAG, update: (t) => mirrorUpdate(t) },
];
