// Procedural white 7-seat MPV (Ertiga-class) built from one smooth lofted cross-section sweep
// that also closes the nose and tail (plan-view corner rounding, then the loop collapses to the
// centre line on a sculpted face). Car local frame: +x forward, +y up, z sideways. Metres.
import * as THREE from 'three';

// ---------------- math helpers ----------------
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
export function mono(pts) {
  const n = pts.length, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = (d[i - 1] * d[i] <= 0) ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const tau = 3 / Math.sqrt(s); m[i] = tau * a * d[i]; m[i + 1] = tau * b * d[i]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (xs[i + 1] < x) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
function cubic(p0, p1, p2, p3, t) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { z: a * p0.z + b * p1.z + c * p2.z + d * p3.z, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}
const gauss = (y, c, w) => Math.exp(-(((y - c) / w) ** 2));

// ---------------- body design parameters ----------------
export const DIM = {
  xR: -2.10, xF: 2.30, axleF: 1.46, axleR: -1.28,
  hubY: 0.32, tyreR: 0.32, tyreW: 0.195, rimR: 0.195,
  archR: 0.365, archCy: 0.315, trackZ: 0.705, wellZ: 0.56,
  cornerF: 0.115, cornerR: 0.12, topF: 0.05, botF: 0.06, topR: 0.075, botR: 0.06,
};
const YTOP = mono([[-2.10, 1.60], [-1.98, 1.64], [-1.75, 1.672], [-1.2, 1.688], [-0.4, 1.692], [0.3, 1.682], [0.72, 1.655], [0.95, 1.60],
  [1.30, 1.33], [1.62, 1.09], [1.74, 1.05], [1.90, 1.025], [2.10, 1.0], [2.24, 0.975], [2.30, 0.955]]);
const YBELT = mono([[-2.10, 1.07], [-1.6, 1.03], [-0.6, 0.985], [0.5, 0.965], [1.2, 0.97], [1.55, 0.985], [1.78, 0.955], [1.98, 0.87], [2.15, 0.79], [2.30, 0.75]]);
const ZBELT = mono([[-2.10, 0.79], [-1.95, 0.82], [-1.6, 0.845], [-0.5, 0.855], [0.8, 0.853], [1.5, 0.848], [1.95, 0.845], [2.18, 0.835], [2.30, 0.825]]);
const ZR = mono([[-2.10, 0.60], [-1.5, 0.615], [-0.2, 0.625], [0.75, 0.62], [1.05, 0.645], [1.35, 0.70], [1.62, 0.755], [1.85, 0.775], [2.10, 0.76], [2.30, 0.72]]);
const RC = mono([[-2.10, 0.10], [0.5, 0.10], [1.0, 0.095], [1.6, 0.075], [1.9, 0.055], [2.30, 0.05]]);
const YB = mono([[-2.10, 0.30], [-1.95, 0.27], [-1.7, 0.245], [-0.6, 0.235], [1.0, 0.235], [1.8, 0.245], [2.1, 0.27], [2.30, 0.30]]);
const CROWN = mono([[-2.1, 0.018], [-0.5, 0.028], [0.9, 0.03], [1.3, 0.02], [1.8, 0.015], [2.3, 0.012]]);
export { YTOP, YBELT, ZBELT, YB };

// longitudinal shift of a station point as a function of height: tailgate lean + bumper bulges
export function xShift(x, y) {
  const wR = smoothstep(-1.3, -2.1, x), wF = smoothstep(1.6, 2.3, x);
  const fR = -0.10 * (y - 0.6) - 0.045 * gauss(y, 0.52, 0.14) + 0.03 * smoothstep(0.45, 0.3, y);
  const fF = -0.07 * (y - 0.62) + 0.055 * gauss(y, 0.50, 0.14) - 0.03 * smoothstep(0.42, 0.3, y) + 0.01 * smoothstep(0.80, 0.95, y);
  return wR * fR + wF * fF;
}

const SEG = [['A', 4], ['B', 4], ['C', 6], ['D', 16], ['E', 20], ['G', 9]];
const SEGSTART = {}; { let s = 0; for (const [k, n] of SEG) { SEGSTART[k] = s; s += n; } }
export const LHALF = SEG.reduce((a, s) => a + s[1], 0);
export function V(seg, s) { const n = SEG.find(q => q[0] === seg)[1]; const idx = SEGSTART[seg] + s * (seg === 'G' ? n - 1 : n); return idx / (LHALF - 1); }

export function archH(x, yb) {
  let h = yb;
  for (const xa of [DIM.axleF, DIM.axleR]) { const dx = x - xa; if (Math.abs(dx) < DIM.archR) h = Math.max(h, DIM.archCy + Math.sqrt(DIM.archR * DIM.archR - dx * dx)); }
  return h;
}
function halfLoop(x) {
  const yb = YB(x), yBelt = YBELT(x), zB = ZBELT(x), zr = ZR(x), yT = YTOP(x), rc = RC(x), crown = CROWN(x);
  const h = archH(x, yb), zi = DIM.wellZ, zSill = zB - 0.05;
  const pts = [];
  const seg = (n, f, inclEnd) => { for (let j = 0; j < n; j++) pts.push(f(inclEnd ? j / (n - 1) : j / n)); };
  seg(4, s => ({ z: s * zi, y: yb }));
  seg(4, s => ({ z: zi, y: lerp(yb, h, s) }));
  seg(6, s => ({ z: lerp(zi, zSill, s), y: h }));
  const dP0 = { z: zSill, y: h }, dP1 = { z: zB - 0.008, y: h + 0.22 * (yBelt - h) }, dP2 = { z: zB + 0.010, y: yBelt - 0.3 * (yBelt - h) }, dP3 = { z: zB, y: yBelt };
  seg(16, s => cubic(dP0, dP1, dP2, dP3, s));
  const eP0 = dP3, eP1 = { z: zB - 0.012, y: yBelt + 0.42 * (yT - yBelt) }, eP2 = { z: zr + 0.35 * rc, y: yT }, eP3 = { z: zr - rc, y: yT };
  seg(20, s => cubic(eP0, eP1, eP2, eP3, s));
  const zg = zr - rc;
  seg(9, s => { const z = zg * (1 - s); return { z, y: yT + crown * (1 - (z / zg) * (z / zg)) }; }, true);
  return pts;
}
function loopNormals(h) {
  const n = h.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = i === 0 ? { z: -h[1].z, y: h[1].y } : h[i - 1];
    const q = i === n - 1 ? { z: -h[n - 2].z, y: h[n - 2].y } : h[i + 1];
    let tz = q.z - p.z, ty = q.y - p.y; const l = Math.hypot(tz, ty) || 1; tz /= l; ty /= l;
    out.push({ z: ty, y: -tz });
  }
  return out;
}

// station parameter list: rear face (centre -> corner), rear corner, main body, front corner, front face (corner -> centre)
function buildStationParams() {
  const st = [], nF = 10, nC = 12;
  for (let k = 0; k < nF; k++) st.push({ x: DIM.xR, zf: k / nF, end: -1 });
  for (let k = 0; k <= nC; k++) { const th = Math.PI / 2 * (1 - k / nC); st.push({ x: DIM.xR + DIM.cornerR * (1 - Math.sin(th)), cth: Math.cos(th), end: -1 }); }
  const xs = [];
  for (let x = DIM.xR + DIM.cornerR + 0.02; x < DIM.xF - DIM.cornerF - 0.01; x += 0.022) xs.push(x);
  for (const xa of [DIM.axleF, DIM.axleR]) for (const s of [-1, 1]) for (const d of [-0.03, -0.015, -0.005, 0.005, 0.015, 0.03]) xs.push(xa + s * DIM.archR + d);
  xs.sort((a, b) => a - b);
  let last = -1e9; for (const x of xs) { if (x - last > 0.003) { st.push({ x, end: 0 }); last = x; } }
  for (let k = 0; k <= nC; k++) { const th = Math.PI / 2 * (k / nC); st.push({ x: DIM.xF - DIM.cornerF * (1 - Math.sin(th)), cth: Math.cos(th), end: 1 }); }
  for (let k = nF - 1; k >= 0; k--) st.push({ x: DIM.xF, zf: k / nF, end: 1 });
  return st;
}
export class BodySurface {
  constructor() {
    this.params = buildStationParams();
    this.halves = []; this.u = []; this.zSide = [];
    const circ = (d, r) => { if (d >= r) return 0; const q = r - d; return r - Math.sqrt(Math.max(0, r * r - q * q)); };
    for (const sp of this.params) {
      const x = sp.x, h = halfLoop(x), nrm = loopNormals(h), zB = ZBELT(x);
      const R = sp.end > 0 ? DIM.cornerF : DIM.cornerR;
      let zs; if (sp.zf !== undefined) zs = (zB - R) / zB * sp.zf; else if (sp.cth !== undefined) zs = (zB - R * (1 - sp.cth)) / zB; else zs = 1;
      const d = sp.end === 0 ? 1 : (sp.end > 0 ? DIM.xF - x : x - DIM.xR);
      const oTop = circ(d, sp.end > 0 ? DIM.topF : DIM.topR), oBot = circ(d, sp.end > 0 ? DIM.botF : DIM.botR);
      const pts = h.map((p, i) => {
        const ny = nrm[i].y, o = ny > 0 ? oTop * ny : -oBot * ny;
        const y = p.y - o * nrm[i].y, z = (p.z - o * nrm[i].z) * zs;
        return new THREE.Vector3(x + xShift(x, y), y, z);
      });
      this.halves.push(pts); this.zSide.push(zB * zs);
    }
    const S = this.params.length, bi = SEGSTART.D + 15; let acc = 0; this.u.push(0);
    for (let i = 1; i < S; i++) { acc += this.halves[i][bi].distanceTo(this.halves[i - 1][bi]) + 1e-4; this.u.push(acc); }
    this.u = this.u.map(v => v / acc);
  }
  sOfX(x) {
    const P = this.params; let lo = P.findIndex(p => p.zf === undefined), hi = P.length - 1; while (P[hi].zf !== undefined) hi--;
    x = clamp(x, P[lo].x, P[hi].x);
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].x <= x) lo = m; else hi = m; }
    return lo + (x - P[lo].x) / ((P[hi].x - P[lo].x) || 1);
  }
  sOfFaceZ(front, z) {
    const P = this.params; const arr = []; for (let i = 0; i < P.length; i++) if (P[i].end === (front ? 1 : -1)) arr.push([i, this.zSide[i]]);
    arr.sort((a, b) => a[1] - b[1]);
    z = clamp(Math.abs(z), arr[0][1], arr[arr.length - 1][1]);
    for (let k = 0; k < arr.length - 1; k++) if (z >= arr[k][1] && z <= arr[k + 1][1]) { const t = (z - arr[k][1]) / ((arr[k + 1][1] - arr[k][1]) || 1); return lerp(arr[k][0], arr[k + 1][0], t); }
    return arr[arr.length - 1][0];
  }
  uOfS(s) { const i = Math.floor(s), j = Math.min(this.params.length - 1, i + 1); return lerp(this.u[i], this.u[j], s - i); }
  uOfX(x) { return this.uOfS(this.sOfX(x)); }
  uOfFaceZ(front, z) { return this.uOfS(this.sOfFaceZ(front, z)); }
  pointS(i, v) { const h = this.halves[i]; const fi = clamp(v, 0, 1) * (LHALF - 1), a = Math.floor(fi), b = Math.min(LHALF - 1, a + 1); return h[a].clone().lerp(h[b], fi - a); }
  atS(s, v, side = 1) {
    const S = this.params.length; s = clamp(s, 0, S - 1); const i = Math.floor(s), j = Math.min(S - 1, i + 1), t = s - i;
    const p = this.pointS(i, v).lerp(this.pointS(j, v), t);
    const vv = clamp(v, 0.005, 0.995);
    const du = this.pointS(i, vv + 0.005).lerp(this.pointS(j, vv + 0.005), t).sub(this.pointS(i, vv - 0.005).lerp(this.pointS(j, vv - 0.005), t));
    const i0 = Math.max(0, i - 1), j0 = Math.min(S - 1, j + 1);
    const dx = this.pointS(j0, v).sub(this.pointS(i0, v));
    const n = new THREE.Vector3().crossVectors(du, dx).normalize();
    const ref = new THREE.Vector3(this.params[i].end * 1.0, p.y - 0.85, p.z);
    if (n.dot(ref) < 0) n.negate();
    if (side < 0) { p.z = -p.z; n.z = -n.z; }
    return { p, n };
  }
  at(x, v, side = 1) { return this.atS(this.sOfX(x), v, side); }
  faceAt(front, z, y) { const s = this.sOfFaceZ(front, z); return this.atS(s, this.vAtYS(s, y), z >= 0 ? 1 : -1); }
  vAtYS(s, y) {
    const h = this.halves[Math.round(clamp(s, 0, this.params.length - 1))]; const s0 = SEGSTART.D;
    for (let k = s0; k < LHALF - 1; k++) { if (h[k + 1].y >= y) { const t = (y - h[k].y) / ((h[k + 1].y - h[k].y) || 1e-6); return (k + clamp(t, 0, 1)) / (LHALF - 1); } }
    return 1;
  }
  vAtY(x, y) { return this.vAtYS(this.sOfX(x), y); }
  buildGeometry() {
    const S = this.params.length, L = LHALF * 2 - 1;
    const pos = new Float32Array(S * L * 3), uv = new Float32Array(S * L * 2);
    for (let i = 0; i < S; i++) {
      const h = this.halves[i], u = this.u[i];
      for (let j = 0; j < L; j++) {
        const left = j < LHALF, k = left ? j : L - 1 - j, p = h[k], o = i * L + j;
        pos[o * 3] = p.x; pos[o * 3 + 1] = p.y; pos[o * 3 + 2] = left ? -p.z : p.z; uv[o * 2] = u; uv[o * 2 + 1] = k / (LHALF - 1);
      }
    }
    const idx = [];
    for (let i = 0; i < S - 1; i++) for (let j = 0; j < L - 1; j++) { const a = i * L + j, b = a + 1, c = a + L, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const nrm = g.attributes.normal;
    for (let i = 0; i < S; i++) { const b0 = i * L, b1 = i * L + L - 1; const nx = (nrm.getX(b0) + nrm.getX(b1)) / 2, ny = (nrm.getY(b0) + nrm.getY(b1)) / 2; nrm.setXYZ(b0, nx, ny, 0); nrm.setXYZ(b1, nx, ny, 0); }
    return g;
  }
  patchS(s0, s1, v0f, v1f, offf, ns, nv, side) {
    const pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= ns; i++) {
      const tx = i / ns, s = lerp(s0, s1, tx), v0 = v0f(s, tx), v1 = v1f(s, tx);
      for (let j = 0; j <= nv; j++) {
        const tv = j / nv, v = lerp(v0, v1, tv), { p, n } = this.atS(s, v, side), o = offf(tx, tv);
        pos.push(p.x + n.x * o, p.y + n.y * o, p.z + n.z * o); nor.push(n.x, n.y, n.z); uv.push(tx, tv);
      }
    }
    for (let i = 0; i < ns; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + 1, c = a + nv + 1, d = c + 1; if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); return g;
  }
}

// ---------------- canvas texture painting ----------------
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb) { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
const PAINT = { col: '#f7f7f4', pr: [255, 80, 26], cr: 14 };
const GLASS = { col: '#1a2028', pr: [255, 0, 90], cr: 0 };
const PLASTIC = { col: '#1c1c1e', pr: [0, 150, 0], cr: 200 };
const GLOSSBLK = { col: '#050506', pr: [140, 60, 0], cr: 30 };
const RUBBER = { col: '#111214', pr: [0, 200, 0], cr: 200 };
const UNDER = { col: '#141416', pr: [0, 240, 0], cr: 240 };
const CAVITY = { col: '#0a0a0c', pr: [60, 120, 0], cr: 120 };
class Painter {
  constructor(w, h, toPx) {
    this.col = makeCanvas(w, h); this.pr = makeCanvas(w, h); this.cr = makeCanvas(w, h); this.bump = makeCanvas(w, h); this.emi = makeCanvas(w, h);
    this.c = [this.col, this.pr, this.cr, this.bump, this.emi].map(c => c.getContext('2d'));
    this.toPx = toPx; this.w = w; this.h = h;
    this.c[3].fillStyle = '#808080'; this.c[3].fillRect(0, 0, w, h);
    this.c[4].fillStyle = '#000'; this.c[4].fillRect(0, 0, w, h);
  }
  styles(mat) { return [mat.col, `rgb(${mat.pr[0]},${mat.pr[1]},${mat.pr[2]})`, `rgb(0,${mat.cr},0)`]; }
  path(ctx, pts, close = true) { ctx.beginPath(); pts.forEach((p, i) => { const q = this.toPx(p); if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]); }); if (close) ctx.closePath(); }
  fill(pts, mat, r = 0) { const st = this.styles(mat); for (let k = 0; k < 3; k++) { const ctx = this.c[k]; ctx.fillStyle = st[k]; ctx.strokeStyle = st[k]; ctx.lineJoin = 'round'; ctx.lineWidth = r * 2; this.path(ctx, pts); ctx.fill(); if (r > 0) ctx.stroke(); } }
  rect(p0, p1, mat, r = 0) { this.fill([p0, { x: p1.x, y: p0.y }, p1, { x: p0.x, y: p1.y }], mat, r); }
  stroke(pts, mat, wpx, close = false) { const st = this.styles(mat); for (let k = 0; k < 3; k++) { const ctx = this.c[k]; ctx.strokeStyle = st[k]; ctx.lineWidth = wpx; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; this.path(ctx, pts, close); ctx.stroke(); } }
  line(pts, wpx, depth = 1, close = false) {
    const ctx = this.c[0]; ctx.strokeStyle = `rgba(20,22,26,${0.85 * depth})`; ctx.lineWidth = wpx; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; this.path(ctx, pts, close); ctx.stroke();
    const b = this.c[3]; b.strokeStyle = '#3a3a3a'; b.lineWidth = wpx * 2.2; b.lineCap = 'round'; this.path(b, pts, close); b.stroke(); b.strokeStyle = '#282828'; b.lineWidth = wpx; this.path(b, pts, close); b.stroke();
    const p = this.c[1]; p.strokeStyle = 'rgb(255,200,0)'; p.lineWidth = wpx; p.lineCap = 'round'; this.path(p, pts, close); p.stroke();
  }
  bumpLine(pts, wpx, col) { const b = this.c[3]; b.strokeStyle = col; b.lineWidth = wpx; b.lineCap = 'round'; b.lineJoin = 'round'; this.path(b, pts, false); b.stroke(); }
  emissive(pts, color, r = 0) { const ctx = this.c[4]; ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineWidth = r * 2; this.path(ctx, pts); ctx.fill(); if (r > 0) ctx.stroke(); }
  textures() { return { map: tex(this.col, true), props: tex(this.pr), cr: tex(this.cr), bump: tex(this.bump), emi: tex(this.emi, true) }; }
}
function applyMaps(m, t) {
  m.map = t.map; m.roughnessMap = t.props; m.metalnessMap = t.props; m.clearcoatMap = t.props; m.clearcoatRoughnessMap = t.cr; m.bumpMap = t.bump; m.emissiveMap = t.emi;
  m.roughness = 1; m.metalness = 1; m.clearcoat = 1; m.clearcoatRoughness = 1; m.needsUpdate = true;
}
function orientTo(obj, n) { const m = new THREE.Matrix4().lookAt(n.clone().normalize(), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)); obj.quaternion.setFromRotationMatrix(m); }

// ---------------- the car ----------------
export function buildCar() {
  const surf = new BodySurface();
  const g = new THREE.Group(); g.name = 'car';
  const body = new THREE.Group(); g.add(body);
  const mats = {};
  const paintParams = { color: 0xffffff, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 1, bumpScale: 0.0045, envMapIntensity: 1.0, emissive: 0xffffff, emissiveIntensity: 0, sheen: 0.12, sheenRoughness: 0.5, sheenColor: 0xdde6ff, ior: 1.9, specularIntensity: 1.0 };
  mats.body = new THREE.MeshPhysicalMaterial(paintParams);
  mats.paint = new THREE.MeshPhysicalMaterial({ color: 0xf7f7f4, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.12, sheenRoughness: 0.5, sheenColor: 0xdde6ff, ior: 1.9 });
  mats.chrome = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.08, envMapIntensity: 1.2 });
  mats.satin = new THREE.MeshStandardMaterial({ color: 0xbfc3c8, metalness: 0.9, roughness: 0.35 });
  mats.alloy = new THREE.MeshStandardMaterial({ color: 0xd4d6da, metalness: 0.9, roughness: 0.25 });
  mats.alloyDark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.7, roughness: 0.45 });
  mats.reflBowl = new THREE.MeshStandardMaterial({ color: 0xb4b9c0, metalness: 1.0, roughness: 0.18 });
  mats.plastic = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.6, metalness: 0.0 });
  mats.glossBlack = new THREE.MeshPhysicalMaterial({ color: 0x08090b, roughness: 0.12, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.05 });
  mats.tyre = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.85, metalness: 0.0 });
  mats.lens = new THREE.MeshPhysicalMaterial({ color: 0x14181e, roughness: 0.0, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.0, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 0.9 });
  mats.tailLens = new THREE.MeshPhysicalMaterial({ color: 0x2a0407, roughness: 0.02, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0xff2010, emissiveIntensity: 0, envMapIntensity: 0.9 });
  mats.tailInner = new THREE.MeshStandardMaterial({ color: 0x3a0608, roughness: 0.35, metalness: 0.3, emissive: 0xff2a14, emissiveIntensity: 0 });
  mats.drl = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, emissive: 0xe8f2ff, emissiveIntensity: 0 });
  mats.beam = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, emissive: 0xfff2dc, emissiveIntensity: 0 });
  mats.glassMirror = new THREE.MeshPhysicalMaterial({ color: 0x9aa4b0, metalness: 1, roughness: 0.02 });

  const bodyMesh = new THREE.Mesh(surf.buildGeometry(), mats.body); bodyMesh.castShadow = true; bodyMesh.receiveShadow = true; body.add(bodyMesh);

  // ---- paint the body texture (u along the unwrapped belt line, v around the half loop) ----
  const TW = 6144, TH = 1024;
  const P = new Painter(TW, TH, p => [p.x * TW, (1 - p.y) * TH]);
  const pt = (x, v) => ({ x: surf.uOfX(x), y: v });
  const fp = (front, z, y) => ({ x: surf.uOfFaceZ(front, z), y: surf.vAtYS(surf.sOfFaceZ(front, z), y) });
  const fpoly = (front, zy) => zy.map(([z, y]) => fp(front, z, y));
  const vB = V('D', 1), vRC = V('E', 1);
  P.rect({ x: -0.1, y: 0 }, { x: 1.1, y: 1 }, PAINT);
  P.rect({ x: -0.1, y: 0 }, { x: 1.1, y: V('D', 0.09) }, UNDER);
  P.rect(pt(-1.9, V('D', 0.0)), pt(2.1, V('D', 0.16)), PLASTIC);
  P.rect(pt(-1.98, vB), pt(1.72, V('E', 0.93)), GLOSSBLK);
  P.fill([pt(1.78, 1), pt(0.88, 1), pt(0.92, V('E', 0.97)), pt(1.02, V('E', 0.88)), pt(1.33, V('E', 0.45)), pt(1.60, V('E', 0.14)), pt(1.70, V('E', 0.10)), pt(1.78, V('E', 0.2))], GLASS, 3);
  P.fill([pt(1.52, V('E', 0.10)), pt(1.26, V('E', 0.45)), pt(0.98, V('E', 0.80)), pt(0.90, V('E', 0.87)), pt(0.10, V('E', 0.87)), pt(0.10, V('E', 0.10))], GLASS, 3);
  P.fill([pt(0.00, V('E', 0.10)), pt(0.00, V('E', 0.87)), pt(-1.02, V('E', 0.87)), pt(-1.02, V('E', 0.10))], GLASS, 3);
  P.fill([pt(-1.12, V('E', 0.12)), pt(-1.12, V('E', 0.87)), pt(-1.84, V('E', 0.87)), pt(-1.94, V('E', 0.55)), pt(-1.80, V('E', 0.18))], GLASS, 3);
  P.fill([pt(1.56, V('E', 0.22)), pt(1.33, V('E', 0.46)), pt(1.03, V('E', 0.86)), pt(0.95, V('E', 0.99)), pt(1.11, V('E', 0.99)), pt(1.27, V('E', 0.62)), pt(1.55, V('E', 0.24)), pt(1.62, V('E', 0.22))], PAINT, 1);
  P.rect(pt(-2.3, vB), pt(-1.97, V('E', 0.93)), PAINT);
  P.rect(pt(1.82, vB - 0.02), { x: 1.1, y: 1 }, PAINT);
  const hlLow = x => lerp(YTOP(1.99) - 0.012, 0.765, Math.pow(smoothstep(1.99, 2.30, x), 0.55));
  { const poly = []; for (let k = 0; k <= 10; k++) { const x = lerp(1.97, 2.30, k / 10); poly.push(pt(x, surf.vAtY(x, hlLow(x)))); }
    poly.push(fp(true, 0.62, 0.765), fp(true, 0.36, 0.765), fp(true, 0.36, 0.89), fp(true, 0.62, 0.89));
    for (let k = 10; k >= 0; k--) { const x = lerp(1.97, 2.30, k / 10); poly.push(pt(x, surf.vAtY(x, YTOP(x) - 0.012))); } P.fill(poly, CAVITY, 2); }
  P.fill(fpoly(true, [[0, 0.30], [0.9, 0.30], [0.9, 0.40], [0, 0.40]]), PLASTIC, 2);
  P.fill(fpoly(true, [[0, 0.40], [0.46, 0.40], [0.42, 0.53], [0, 0.53]]), CAVITY, 3);
  P.fill(fpoly(true, [[0.50, 0.41], [0.67, 0.415], [0.67, 0.55], [0.49, 0.545]]), GLOSSBLK, 3);
  P.fill(fpoly(true, [[0, 0.70], [0.45, 0.70], [0.48, 0.80], [0.41, 0.895], [0, 0.895]]), CAVITY, 3);
  P.line(fpoly(true, [[0, 0.67], [0.9, 0.67]]), 4, 0.5);
  P.fill(fpoly(true, [[0, 0.555], [0.27, 0.555], [0.27, 0.655], [0, 0.655]]), { col: '#dadad7', pr: [255, 120, 20], cr: 20 }, 3);
  const tlPoly = []; for (let k = 0; k <= 6; k++) { const x = lerp(-1.93, -2.10, k / 6); tlPoly.push(pt(x, surf.vAtY(x, lerp(0.72, 0.64, k / 6)))); }
  tlPoly.push(fp(false, 0.50, 0.64), fp(false, 0.50, 1.06)); for (let k = 6; k >= 0; k--) { const x = lerp(-1.93, -2.10, k / 6); tlPoly.push(pt(x, surf.vAtY(x, lerp(1.0, 1.06, k / 6)))); }
  P.fill(tlPoly, GLOSSBLK, 2);
  const tlE = []; for (let k = 0; k <= 6; k++) { const x = lerp(-1.95, -2.10, k / 6); tlE.push(pt(x, surf.vAtY(x, lerp(0.74, 0.68, k / 6)))); }
  tlE.push(fp(false, 0.52, 0.68), fp(false, 0.52, 1.03)); for (let k = 6; k >= 0; k--) { const x = lerp(-1.95, -2.10, k / 6); tlE.push(pt(x, surf.vAtY(x, lerp(0.98, 1.03, k / 6)))); }
  P.emissive(tlE, '#ff2a12', 1);
  P.fill(fpoly(false, [[0, 0.30], [0.9, 0.30], [0.9, 0.48], [0, 0.48]]), PLASTIC, 2);
  P.fill(fpoly(false, [[0, 1.09], [0.62, 1.09], [0.57, 1.50], [0, 1.50]]), GLOSSBLK, 5);
  P.fill(fpoly(false, [[0, 1.115], [0.585, 1.115], [0.54, 1.465], [0, 1.465]]), GLASS, 4);
  P.fill(fpoly(false, [[0, 0.70], [0.30, 0.70], [0.30, 0.86], [0, 0.86]]), { col: '#dadad7', pr: [255, 120, 20], cr: 20 }, 3);
  P.line(fpoly(false, [[0, 0.62], [0.9, 0.62]]), 4, 0.6);
  P.fill(fpoly(false, [[0.44, 0.53], [0.60, 0.53], [0.60, 0.575], [0.44, 0.575]]), { col: '#7a1010', pr: [255, 40, 0], cr: 10 }, 2);
  P.emissive(fpoly(false, [[0.44, 0.53], [0.60, 0.53], [0.60, 0.575], [0.44, 0.575]]), '#ff2a12');
  const sill = V('D', 0.16);
  P.line([pt(1.47, sill), pt(1.47, V('D', 0.75)), pt(1.50, V('E', 0.06))], 6);
  P.line([pt(0.05, sill), pt(0.05, V('E', 0.06))], 6);
  P.line([pt(-1.07, sill), pt(-1.07, V('D', 0.6)), pt(-1.10, V('E', 0.06))], 6);
  P.line([pt(1.82, V('E', 0.0)), pt(1.84, vRC + 0.01), pt(2.26, vRC + 0.012)], 5, 0.8);
  P.line([pt(1.82, V('E', 0.0)), pt(1.82, 1)], 5, 0.6);
  P.line([pt(-2.0, V('E', 0.02)), pt(-2.0, 1)], 5, 0.7);
  P.stroke([pt(1.6, V('E', 0.06)), pt(-1.95, V('E', 0.06))], RUBBER, 6);
  P.bumpLine([pt(-1.9, V('D', 0.93)), pt(1.75, V('D', 0.93))], 12, '#9a9a9a'); P.bumpLine([pt(-1.9, V('D', 0.88)), pt(1.75, V('D', 0.88))], 7, '#6a6a6a');
  P.bumpLine([pt(-1.9, V('D', 0.42)), pt(1.6, V('D', 0.46))], 16, '#949494'); P.bumpLine([pt(-1.9, V('D', 0.37)), pt(1.6, V('D', 0.41))], 8, '#6e6e6e');
  for (const xa of [DIM.axleF, DIM.axleR]) {
    P.rect(pt(xa - DIM.archR - 0.01, 0), pt(xa + DIM.archR + 0.01, V('C', 1)), UNDER);
    const lip = []; for (let k = 0; k <= 24; k++) { const a = k / 24 * Math.PI; const x = xa + DIM.archR * Math.cos(a); lip.push(pt(x, surf.vAtY(x, archH(x, YB(x)) + 0.02))); }
    lip.push(pt(xa - DIM.archR - 0.02, V('C', 0.9)), pt(xa + DIM.archR + 0.02, V('C', 0.9)));
    P.fill(lip, PLASTIC, 2);
  }
  applyMaps(mats.body, P.textures());

  // ---- lamps (surface patches wrapping the corners) ----
  const lampGroup = new THREE.Group(); body.add(lampGroup);
  const sHl0 = surf.sOfX(1.98), sHl1 = surf.sOfFaceZ(true, 0.36);
  const stX = s => surf.params[Math.round(clamp(s, 0, surf.params.length - 1))].x;
  const hlTop = s => Math.min(YTOP(stX(s)) - 0.012, 0.895);
  for (const side of [-1, 1]) {
    const lens = new THREE.Mesh(surf.patchS(sHl0, sHl1, s => surf.vAtYS(s, hlLow(stX(s))), s => surf.vAtYS(s, hlTop(s)),
      (tx, tv) => 0.0015 + 0.007 * smoothstep(0, 0.5, tx) * Math.sin(Math.PI * tv) ** 0.6, 28, 10, side), mats.lens);
    lampGroup.add(lens);
    const inner = new THREE.Mesh(surf.patchS(sHl0 + 2, sHl1, s => surf.vAtYS(s, hlLow(stX(s)) + 0.015), s => surf.vAtYS(s, hlTop(s) - 0.034), () => 0.001, 24, 4, side), mats.reflBowl);
    lampGroup.add(inner);
    const drl = new THREE.Mesh(surf.patchS(sHl0 + 2, sHl1, s => surf.vAtYS(s, hlTop(s) - 0.03), s => surf.vAtYS(s, hlTop(s) - 0.016), () => 0.0025, 24, 2, side), mats.drl);
    lampGroup.add(drl);
    for (const [zz, rr] of [[0.46, 0.046], [0.58, 0.036]]) {
      const f = surf.faceAt(true, side * zz, 0.825);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.006, 10, 32), mats.chrome); orientTo(ring, f.n); ring.position.copy(f.p).addScaledVector(f.n, 0.004); lampGroup.add(ring);
      const core = new THREE.Mesh(new THREE.CircleGeometry(rr - 0.005, 24), mats.beam); orientTo(core, f.n); core.position.copy(f.p).addScaledVector(f.n, 0.001); lampGroup.add(core);
    }
    const sT0 = surf.sOfX(-1.92), sT1 = surf.sOfFaceZ(false, 0.50);
    const tl = new THREE.Mesh(surf.patchS(sT0, sT1, (s, tx) => surf.vAtYS(s, lerp(0.72, 0.64, Math.min(1, tx * 1.6))), (s, tx) => surf.vAtYS(s, lerp(1.0, 1.06, Math.min(1, tx * 1.6))), (tx, tv) => 0.002 + 0.004 * smoothstep(0, 0.5, tx) * Math.sin(Math.PI * tv) ** 0.5, 20, 8, side), mats.tailLens);
    lampGroup.add(tl);
    const fb = surf.faceAt(false, side * 0.60, 0.85);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.30, 0.004), mats.tailInner); orientTo(bar, fb.n); bar.position.copy(fb.p).addScaledVector(fb.n, 0.002); lampGroup.add(bar);
  }

  // ---- grille: chrome frame + slats + mesh backing; lower intake; fog rings ----
  {
    const f0 = surf.faceAt(true, 0, 0.80); const nrm = f0.n.clone();
    const holder = new THREE.Group(); holder.position.copy(f0.p).addScaledVector(nrm, 0.002); orientTo(holder, nrm); body.add(holder);
    const outer = new THREE.Shape([[-0.46, -0.095], [0.46, -0.095], [0.49, 0.0], [0.42, 0.095], [-0.42, 0.095], [-0.49, 0.0]].map(p => new THREE.Vector2(p[0], p[1])));
    outer.holes.push(new THREE.Path([[-0.43, -0.075], [0.43, -0.075], [0.46, 0.0], [0.40, 0.075], [-0.40, 0.075], [-0.46, 0.0]].map(p => new THREE.Vector2(p[0], p[1]))));
    const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3 }), mats.chrome); frame.castShadow = true; holder.add(frame);
    for (let i = 0; i < 3; i++) {
      const y = -0.05 + i * 0.05; const hw = 0.45 - Math.abs(y) * 0.5;
      const sl = new THREE.Shape(); const sh = 0.017; sl.moveTo(-hw, y - sh); sl.lineTo(hw, y - sh); sl.lineTo(hw, y + sh); sl.lineTo(-hw, y + sh); sl.closePath();
      const slat = new THREE.Mesh(new THREE.ExtrudeGeometry(sl, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 3 }), mats.chrome); slat.position.z = 0.002; slat.castShadow = true; holder.add(slat);
    }
    const mc = makeCanvas(512, 256); const mx = mc.getContext('2d'); mx.fillStyle = '#101012'; mx.fillRect(0, 0, 512, 256);
    mx.strokeStyle = '#3a3b3f'; mx.lineWidth = 2.5; const R = 9;
    for (let row = 0; row < 18; row++) for (let col = 0; col < 40; col++) { const cx = col * R * 1.5, cy = row * R * 1.732 + (col % 2 ? R * 0.866 : 0); mx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; const px = cx + R * Math.cos(a), py = cy + R * Math.sin(a); if (k === 0) mx.moveTo(px, py); else mx.lineTo(px, py); } mx.closePath(); mx.stroke(); }
    const meshTex = tex(mc, true); meshTex.wrapS = meshTex.wrapT = THREE.RepeatWrapping;
    const meshMat = new THREE.MeshStandardMaterial({ map: meshTex, roughness: 0.6, metalness: 0.4, bumpMap: meshTex, bumpScale: 0.002 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.19), meshMat); back.position.z = -0.012; holder.add(back);
    const fl = surf.faceAt(true, 0, 0.465); const lowHolder = new THREE.Group(); lowHolder.position.copy(fl.p).addScaledVector(fl.n, -0.01); orientTo(lowHolder, fl.n); body.add(lowHolder);
    lowHolder.add(new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.11), meshMat));
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.012, 0.012), mats.chrome); lip.position.z = 0.014; lip.position.y = 0.07; lowHolder.add(lip);
    for (const s of [-1, 1]) {
      const ff = surf.faceAt(true, s * 0.58, 0.48);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 10, 28), mats.chrome); orientTo(ring, ff.n); ring.position.copy(ff.p).addScaledVector(ff.n, 0.004); body.add(ring);
      const fog = new THREE.Mesh(new THREE.CircleGeometry(0.04, 24), mats.lens); orientTo(fog, ff.n); fog.position.copy(ff.p).addScaledVector(ff.n, 0.002); body.add(fog);
    }
  }

  // ---- mirrors, handles, roof rails, spoiler, antenna, wipers ----
  const roofY = x => { const zg = ZR(x) - RC(x); return YTOP(x) + CROWN(x) * (1 - (0.56 / zg) ** 2); };
  for (const s of [-1, 1]) {
    const m = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.SphereGeometry(0.085, 28, 18), mats.paint); housing.scale.set(0.95, 0.62, 1.15); housing.castShadow = true;
    const mp = surf.at(1.40, surf.vAtY(1.40, 1.0), s); m.position.set(1.40, 1.03, mp.p.z + s * 0.125);
    m.add(housing);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.07, 24), mats.glassMirror); glass.scale.set(1.0, 0.7, 1); glass.rotation.y = -Math.PI / 2; glass.position.x = -0.076; m.add(glass);
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.10), mats.plastic); stalk.position.set(0.0, -0.025, -s * 0.10); m.add(stalk);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, 0.03), mats.plastic); base.position.set(0.0, -0.01, -s * 0.135); m.add(base);
    body.add(m);
    for (const hx of [0.70, -0.42]) {
      const hp = surf.at(hx, surf.vAtY(hx, 0.905), s);
      const h = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.14, 6, 14), mats.paint); h.rotation.z = Math.PI / 2; h.position.copy(hp.p).addScaledVector(hp.n, 0.008); h.castShadow = true; body.add(h);
    }
    const railPts = []; for (let k = 0; k <= 16; k++) { const t = k / 16, x = lerp(-1.94, 0.80, t); const e = Math.min(1, Math.min(t, 1 - t) * 10); railPts.push(new THREE.Vector3(x, roofY(x) + 0.012 + 0.036 * Math.sqrt(e), s * 0.56)); }
    const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 40, 0.022, 10, false), mats.satin); rail.castShadow = true; body.add(rail);
    for (const fx of [-1.7, -0.5, 0.6]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.045, 0.04), mats.plastic); f.position.set(fx, roofY(fx) + 0.02, s * 0.56); body.add(f); }
  }
  {
    const sp = new THREE.Shape(); sp.moveTo(-1.98, 1.57); sp.lineTo(-2.20, 1.555); sp.lineTo(-2.24, 1.58); sp.lineTo(-2.0, 1.645); sp.lineTo(-1.80, 1.672); sp.lineTo(-1.80, 1.60); sp.closePath();
    const g2 = new THREE.ExtrudeGeometry(sp, { depth: 1.20, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 4 }); g2.translate(0, 0, -0.60);
    const spoiler = new THREE.Mesh(g2, mats.paint); spoiler.castShadow = true; body.add(spoiler);
    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.015, 0.3), mats.tailInner); brake.position.set(-2.215, 1.572, 0); body.add(brake);
  }
  { const fin = new THREE.Shape(); fin.moveTo(-1.55, 0); fin.lineTo(-1.30, 0); fin.lineTo(-1.42, 0.045); fin.lineTo(-1.53, 0.055); fin.closePath(); const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3 }); fg.translate(0, 0, -0.025); const f = new THREE.Mesh(fg, mats.glossBlack); f.position.y = YTOP(-1.45) + CROWN(-1.45) - 0.004; body.add(f); }
  for (const [zc, len, ang] of [[0.22, 0.60, 0.18], [-0.40, 0.48, 0.16]]) {
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, len), mats.plastic); bl.position.set(1.715, 1.065, zc); bl.rotation.y = ang; bl.rotation.z = -0.1; body.add(bl);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.16), mats.plastic); arm.position.set(1.74, 1.052, zc + (zc > 0 ? -0.26 : -0.2)); arm.rotation.y = ang; body.add(arm);
  }
  { const ub = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.06, 1.2), mats.plastic); ub.position.set(0.1, 0.22, 0); body.add(ub); const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 16), mats.satin); ex.rotation.z = Math.PI / 2; ex.position.set(-2.0, 0.27, -0.45); body.add(ex); }

  // ---- wheels ----
  const wheels = [];
  function tyreGeo() {
    const R = DIM.tyreR, w = DIM.tyreW / 2, rr = DIM.rimR, prof = [];
    const add = (r, z) => prof.push(new THREE.Vector2(r, z));
    add(rr - 0.01, -w * 0.84); add(rr + 0.015, -w * 0.92); add(R - 0.05, -w); add(R - 0.018, -w * 0.98); add(R - 0.004, -w * 0.9); add(R, -w * 0.8);
    add(R, w * 0.8); add(R - 0.004, w * 0.9); add(R - 0.018, w * 0.98); add(R - 0.05, w); add(rr + 0.015, w * 0.92); add(rr - 0.01, w * 0.84);
    const g = new THREE.LatheGeometry(prof, 72); g.rotateX(Math.PI / 2); return g;
  }
  function rimGeo() {
    const rr = DIM.rimR, w = DIM.tyreW / 2;
    const prof = [new THREE.Vector2(rr - 0.004, w * 0.84), new THREE.Vector2(rr - 0.012, w * 0.88), new THREE.Vector2(rr - 0.022, w * 0.84), new THREE.Vector2(rr - 0.028, w * 0.6), new THREE.Vector2(rr - 0.03, 0.0), new THREE.Vector2(rr - 0.03, -w * 0.7), new THREE.Vector2(rr - 0.02, -w * 0.75), new THREE.Vector2(rr - 0.004, -w * 0.7)];
    const g = new THREE.LatheGeometry(prof, 56); g.rotateX(Math.PI / 2); return g;
  }
  const tG = tyreGeo(), rG = rimGeo();
  const spokeShape = new THREE.Shape(); { const r0 = 0.04, r1 = 0.175, w0 = 0.026, w1 = 0.05; spokeShape.moveTo(-w0, r0); spokeShape.lineTo(w0, r0); spokeShape.lineTo(w1 * 0.55, r1 * 0.55); spokeShape.lineTo(w1 * 0.5, r1); spokeShape.lineTo(-w1 * 0.5, r1); spokeShape.lineTo(-w1 * 0.55, r1 * 0.55); spokeShape.closePath(); }
  const spokeGeo = new THREE.ExtrudeGeometry(spokeShape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3 });
  const nutGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.01, 6);
  mats.spinBlur = new THREE.MeshStandardMaterial({ color: 0x9fa3a8, metalness: 0.6, roughness: 0.5, transparent: true, opacity: 0, depthWrite: false });
  const blurDiscs = [];
  for (const [xa, side] of [[DIM.axleF, 1], [DIM.axleF, -1], [DIM.axleR, 1], [DIM.axleR, -1]]) {
    const pivot = new THREE.Group(); pivot.position.set(xa, DIM.hubY, side * DIM.trackZ);
    const spin = new THREE.Group(); pivot.add(spin);
    const tyre = new THREE.Mesh(tG, mats.tyre); tyre.castShadow = true; tyre.receiveShadow = true; spin.add(tyre);
    const rim = new THREE.Mesh(rG, mats.alloy); spin.add(rim);
    const face = new THREE.Group(); face.position.z = side * DIM.tyreW * 0.5 * 0.72; if (side < 0) face.rotation.y = Math.PI; spin.add(face);
    for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(spokeGeo, mats.alloy); sp.rotation.z = k * Math.PI * 2 / 5; sp.position.z = -0.028; sp.castShadow = true; face.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.02, 32), mats.alloy); hub.rotation.x = Math.PI / 2; hub.position.z = -0.006; face.add(hub);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 12), mats.alloyDark); cap.scale.set(1, 1, 0.4); cap.position.z = 0.006; face.add(cap);
    for (let k = 0; k < 5; k++) { const a = k * Math.PI * 2 / 5 + Math.PI / 5; const nut = new THREE.Mesh(nutGeo, mats.satin); nut.rotation.x = Math.PI / 2; nut.position.set(Math.cos(a) * 0.042, Math.sin(a) * 0.042, 0.004); face.add(nut); }
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.03, 40), mats.alloyDark); disc.rotation.x = Math.PI / 2; disc.position.z = -0.06; face.add(disc);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 32, 1, true), mats.plastic); drum.rotation.x = Math.PI / 2; drum.position.z = -0.13; drum.material.side = THREE.DoubleSide; face.add(drum);
    const cal = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.05), mats.alloyDark); cal.position.set(0.10, 0.05, -0.05); face.add(cal);
    const bd = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.168, 40), mats.spinBlur); bd.position.z = 0.004; bd.visible = false; face.add(bd); blurDiscs.push(bd);
    g.add(pivot);
    wheels.push({ pivot, spin, side, front: xa === DIM.axleF });
  }

  const api = {
    group: g, body, mats, surf, wheels, DIM,
    setSpin(a) { for (const w of wheels) w.spin.rotation.z = -a; },
    setSteer(a) { for (const w of wheels) if (w.front) w.pivot.rotation.y = a; },
    setWheelBlur(k) { mats.spinBlur.opacity = 0.6 * clamp(k, 0, 1); for (const b of blurDiscs) b.visible = k > 0.02; },
    setSuspension(pitch, roll, bob) { body.rotation.set(0, 0, 0); body.position.set(0, bob, 0); body.rotateZ(pitch); body.rotateX(roll); },
    setLights({ drl = 0, head = 0, tail = 0 }) {
      mats.drl.emissiveIntensity = drl * 6; mats.beam.emissiveIntensity = head * 10;
      mats.tailInner.emissiveIntensity = tail * 2.5; mats.tailLens.emissiveIntensity = tail * 0.35;
      mats.body.emissiveIntensity = tail * 0.9;
    },
    setEnv(envMap, intensity = 1) {
      for (const k in mats) { const m = mats[k]; if ('envMap' in m) { m.envMap = envMap; m.envMapIntensity = (k === 'chrome' || k === 'lens') ? intensity * 1.2 : intensity; } }
    },
  };
  api.setLights({});
  return api;
}
