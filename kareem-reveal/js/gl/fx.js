/*
 * Atmosphere: background light (haze, intro light sweep, impact energy rings),
 * floating dust and metallic impact sparks. All motion is closed-form in the
 * shaders, so any frame can be rendered at any time.
 */
import * as THREE from '../../vendor/three.module.min.js';
import { BEATS, CAMERA, COMPOSITION, PALETTE, TUNING, refToWorld } from '../config.js';
import { HASH, FULLSCREEN_VERT } from './glsl.js';

/* ------------------------------------------------------------------ shared chunks */
export const STREAK = /* glsl */ `
uniform vec2 uViewport;
varying vec2 vLocal;
varying vec2 vHalf;
// Camera-facing streak between the projections of p (now) and q (one shutter earlier).
vec4 streakQuad(vec3 p, vec3 q, float halfW, vec2 corner) {
  vec4 cN = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vec4 cP = projectionMatrix * viewMatrix * vec4(q, 1.0);
  vec2 sN = (cN.xy / cN.w * 0.5 + 0.5) * uViewport;
  vec2 sP = (cP.xy / cP.w * 0.5 + 0.5) * uViewport;
  vec2 dd = sN - sP;
  float len = length(dd);
  vec2 ax = len > 1e-3 ? dd / len : vec2(1.0, 0.0);
  vec2 bx = vec2(-ax.y, ax.x);
  float hl = 0.5 * len + halfW;
  vec2 c = 0.5 * (sN + sP);
  vec2 s = c + ax * (corner.x * hl) + bx * (corner.y * halfW);
  vLocal = vec2(corner.x * hl, corner.y * halfW);
  vHalf = vec2(hl, halfW);
  return vec4((s / uViewport * 2.0 - 1.0) * cN.w, cN.z, cN.w);
}
`;

export const STREAK_FRAG = /* glsl */ `
varying vec2 vLocal;
varying vec2 vHalf;
// 0 at the streak axis, 1 at its rim
float streakDist() {
  float hx = max(abs(vLocal.x) - (vHalf.x - vHalf.y), 0.0);
  return length(vec2(hx, vLocal.y)) / vHalf.y;
}
`;

const CULL = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;';

function quadGeometry() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ADDITIVE = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

/* ------------------------------------------------------------------ background */
export function createBackground(meta, lettersTex) {
  const ringCenters = meta.letters.map((L) => new THREE.Vector4(L.center[0] / COMPOSITION.width, 1 - L.center[1] / COMPOSITION.height, -1, 0));
  const ringColors = PALETTE.letterCore.map((c) => new THREE.Vector3(...c.map((v) => v * 0.6 + 0.4)));
  // uv x just past each letter's ink, to tell stamped glass from empty space
  const stampEdges = meta.letters.map((L) => (L.ink[2] + 6) / COMPOSITION.width);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHaze: { value: 0 },
      uSweep: { value: -1 },
      uSweepAmt: { value: 0 },
      uAspect: { value: COMPOSITION.aspect },
      uRings: { value: ringCenters },
      uRingCol: { value: ringColors },
      uTime: { value: 0 },
      uLetters: { value: lettersTex },
      uStampEdge: { value: -1 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform float uHaze;
      uniform float uSweep;
      uniform float uSweepAmt;
      uniform float uAspect;
      uniform vec4 uRings[6];
      uniform vec3 uRingCol[6];
      uniform float uTime;
      uniform sampler2D uLetters;
      uniform float uStampEdge;   // right edge of the last stamped letter (uv x)
      varying vec2 vUv;
      void main() {
        vec2 p = vUv;
        vec3 col = vec3(0.0);
        // light spilled by the glass word: crimson on the left, cyan on the right
        // Gaussians as d * d: pow() is undefined for a negative base
        float by = (p.y - 0.53) / 0.36;
        float lx = (p.x - 0.12) / 0.34;
        float rx = (p.x - 0.88) / 0.34;
        float band = exp(-by * by);
        col += vec3(0.62, 0.015, 0.05) * exp(-lx * lx) * band * uHaze * 0.011;
        col += vec3(0.02, 0.26, 0.55) * exp(-rx * rx) * band * uHaze * 0.011;
        // intro: a controlled horizontal light sweep
        if (uSweepAmt > 0.0) {
          float dx = (p.x - uSweep) * uAspect;
          float dy = p.y - 0.535;
          vec3 tint = mix(vec3(1.0, 0.16, 0.2), vec3(0.25, 0.82, 1.0), smoothstep(0.25, 0.75, uSweep));
          float beam = exp(-dx * dx / 0.006) * exp(-dy * dy / 0.11);
          float streak = exp(-dx * dx / 0.22) * exp(-dy * dy / 0.000018);
          float halo = exp(-dx * dx / 0.05) * exp(-dy * dy / 0.0012);
          float hot = exp(-dx * dx / 0.00035) * exp(-dy * dy / 0.00035);
          col += uSweepAmt * (tint * beam * 0.035 + mix(tint, vec3(1.0), 0.45) * streak * 0.55
                 + tint * halo * 0.05 + vec3(1.0, 0.97, 0.95) * hot * 0.9);
        }
        // impact energy rings
        float glass = texture2D(uLetters, vec2(p.x, 1.0 - p.y)).r * step(p.x, uStampEdge);
        for (int i = 0; i < 6; i++) {
          vec4 r = uRings[i];
          if (r.z <= 0.0 || r.z > 1.5) continue;
          vec2 d = vec2((p.x - r.x) * uAspect, p.y - r.y);
          float dist = length(d);
          float R = 0.03 + r.z * 0.85 - 0.25 * r.z * r.z;
          float w = 0.008 + 0.03 * r.z;
          float rd = (dist - R) / w;
          float ring = exp(-rd * rd) * exp(-r.z / 0.3);
          col += uRingCol[i] * ring * 0.05 * r.w * (1.0 - glass);
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;

  function update(state, t) {
    const u = material.uniforms;
    u.uHaze.value = state.haze;
    u.uSweep.value = state.sweep;
    u.uSweepAmt.value = state.sweepAmt;
    u.uTime.value = t;
    let edge = -1;
    for (let i = 0; i < 6; i++) {
      const a = t - BEATS.impacts[i];
      ringCenters[i].z = a;
      ringCenters[i].w = i === 5 ? 1.3 : 1.0;
      if (a >= 0) edge = stampEdges[i];
    }
    u.uStampEdge.value = edge;
  }
  return { mesh, material, update, ringCenters };
}

/* ------------------------------------------------------------------ dust */
const DUST_VERT = /* glsl */ `
attribute vec4 aSeed;
attribute vec4 aSeed2;
uniform float uTime;
uniform float uAmount;
uniform float uPxScale;
uniform float uSweep;
uniform float uSweepAmt;
uniform float uDof;
uniform float uCamD;
uniform float uOverlay;
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
void main() {
  float D = uCamD;
  float z = mix(-2.8, 1.05, pow(aSeed.z, 1.25));
  // final-hold specks float close to the picture plane: few, fine and in focus
  if (uOverlay > 0.5) z = mix(-0.35, 0.25, aSeed.z);
  float sc = (D - z) / D;
  float hx = 1.36 * sc + 0.12;
  float hy = 0.765 * sc + 0.12;
  vec2 vel = vec2((aSeed2.x - 0.5) * 0.03, 0.003 + 0.011 * aSeed2.y);
  vec2 base = vec2(mix(-hx, hx, aSeed.x), mix(-hy, hy, aSeed.y));
  float ph = 6.2831853 * aSeed2.z;
  vec2 p = base + vel * uTime + vec2(0.018 * sin(uTime * 0.29 + ph), 0.014 * cos(uTime * 0.23 + ph * 1.7));
  p.x = mod(p.x + hx, 2.0 * hx) - hx;
  p.y = mod(p.y + hy, 2.0 * hy) - hy;
  vec4 clip = projectionMatrix * viewMatrix * vec4(p, z, 1.0);
  gl_Position = clip;
  float size = 0.7 + 1.5 * aSeed.w * aSeed.w;              // at 1080p
  float coc = min(uDof * abs(z), aSeed2.w < 0.05 ? 12.0 : 3.5);
  float diam0 = size + 2.0 * coc + 1.0;
  float diam = max(diam0 * uPxScale, 1.5);
  gl_PointSize = diam;
  vSoft = 2.0 * coc / diam0;
  float resNorm = pow(diam0 * uPxScale / diam, 2.0);
  // light: the intro sweep catches the dust it passes
  float sx = clip.x / clip.w * 0.5 + 0.5;
  float cx = (sx - uSweep) * 1.7778 / 0.11;
  float catchLight = exp(-cx * cx) * uSweepAmt;
  float twinkle = 0.6 + 0.4 * sin(uTime * (0.7 + 2.3 * aSeed2.y) + ph * 3.0);
  float energy = pow((size + 1.0) / diam0, 2.0) * resNorm;
  vAmp = uAmount * (0.07 + 0.2 * aSeed2.x) * twinkle * (1.0 + 4.0 * catchLight) * max(energy, 0.02 * resNorm);
  if (uOverlay > 0.5) vAmp = uAmount * (0.35 + 0.45 * aSeed2.x) * twinkle * max(energy, 0.08 * resNorm);
  vec3 silver = vec3(0.8, 0.86, 0.95);
  vec3 crimson = vec3(1.0, 0.18, 0.22);
  vec3 cyan = vec3(0.3, 0.8, 1.0);
  float side = clamp(p.x / (2.0 * hx) + 0.5, 0.0, 1.0);
  vColor = aSeed2.z < 0.62 ? silver : (aSeed2.w < side ? cyan : crimson);
}
`;

const DUST_FRAG = /* glsl */ `
uniform float uOverlay;
uniform sampler2D uMask;
uniform vec2 uViewport;
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  if (r > 1.0) discard;
  float core = exp(-r * r * 5.0);
  float disc = smoothstep(1.0, 0.8, r) * (0.7 + 0.3 * smoothstep(0.4, 0.95, r));
  float shape = mix(core, disc, clamp(vSoft, 0.0, 1.0));
  float a = vAmp * shape;
  if (uOverlay > 0.5) {
    vec2 uv = gl_FragCoord.xy / uViewport;
    float person = texture2D(uMask, vec2(uv.x, 1.0 - uv.y)).r;
    a *= 1.0 - smoothstep(0.1, 0.6, person);
  }
  gl_FragColor = vec4(vColor * a, 0.0);
}
`;

export function createDust(count, overlay, maskTexture) {
  const rnd = mulberry32(overlay ? 977 : 4242);
  const seeds = new Float32Array(count * 4);
  const seeds2 = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) {
    seeds[i] = rnd();
    seeds2[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('aSeed2', new THREE.BufferAttribute(seeds2, 4));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uPxScale: { value: 1 },
      uSweep: { value: -1 },
      uSweepAmt: { value: 0 },
      uDof: { value: TUNING.dofStrength },
      uCamD: { value: CAMERA.distance },
      uOverlay: { value: overlay ? 1 : 0 },
      uMask: { value: maskTexture || null },
      uViewport: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    ...ADDITIVE,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 10;

  function update(state, t, view) {
    const u = material.uniforms;
    u.uTime.value = t;
    u.uAmount.value = overlay ? state.finalDust : state.dust;
    u.uSweep.value = state.sweep;
    u.uSweepAmt.value = state.sweepAmt;
    u.uPxScale.value = view.pxScale;
    u.uViewport.value.set(view.width, view.height);
    points.visible = u.uAmount.value > 0.002;
  }
  function setCount(n) {
    geo.setDrawRange(0, Math.min(count, n));
  }
  return { object: points, material, update, setCount };
}

/* ------------------------------------------------------------------ sparks */
const SPARK_VERT = /* glsl */ `
attribute vec4 aRim;     // world position + outward normal of the letter rim
attribute vec4 aSeed;
attribute vec3 aImpact;  // spawn time, letter index, kind (0 streak, 1 flake)
uniform float uTime;
uniform float uPxScale;
uniform float uShutter;
${STREAK}
varying vec3 vColor;
varying float vAmp;
vec3 sparkPos(float a) {
  float k = 3.2;
  vec2 n = aRim.zw;
  vec2 tang = vec2(-n.y, n.x);
  vec3 v0 = vec3(n * (0.22 + 0.95 * aSeed.x) + tang * (aSeed.y - 0.5) * 0.55, 0.1 + 0.9 * aSeed.z);
  float e = (1.0 - exp(-k * a)) / k;
  vec3 p = vec3(aRim.xy, 0.0) + v0 * e;
  p.y -= 0.9 * (a - e) / k;     // gravity with drag
  return p;
}
void main() {
  float a = uTime - aImpact.x;
  float life = 0.32 + 0.85 * aSeed.w;
  if (a <= 0.0 || a >= life) { ${CULL} }
  vec3 p = sparkPos(a);
  // streaks open their shutter gradually (no full-length dash on the first frame);
  // flakes are tumbling metal chips: round, with a fast specular twinkle
  float flake = aImpact.z;
  vec3 q = flake > 0.5 ? p : sparkPos(max(a - uShutter * smoothstep(0.0, 0.06, a), 0.0));
  float hw0 = mix(0.45 + 0.6 * aSeed.y + 0.6, 0.7 + 0.9 * aSeed.y, flake);   // at 1080p
  float hw = max(hw0 * uPxScale, 0.7);
  gl_Position = streakQuad(p, q, hw, position.xy);
  float k = a / life;
  float flick = flake > 0.5 ? pow(0.5 + 0.5 * sin(a * (40.0 + 60.0 * aSeed.z) + aSeed.x * 40.0), 6.0) * 2.4 + 0.15
                            : 0.75 + 0.25 * sin(a * 90.0 + aSeed.x * 40.0);
  vAmp = (1.0 - k) * (1.0 - k) * flick * 2.2 / (1.0 + vHalf.x / (3.0 * vHalf.y)) * pow(hw0 * uPxScale / hw, 2.0);
  float side = aImpact.y / 5.0;
  vec3 tint = mix(vec3(1.0, 0.3, 0.32), vec3(0.45, 0.88, 1.0), side);
  vColor = mix(vec3(1.0, 0.97, 0.92), tint, smoothstep(0.0, 0.5, k) * 0.7);
}
`;

const SPARK_FRAG = /* glsl */ `
${STREAK_FRAG}
varying vec3 vColor;
varying float vAmp;
void main() {
  float r = streakDist();
  if (r > 1.0) discard;
  gl_FragColor = vec4(vColor * vAmp * exp(-r * r * 3.5), 0.0);
}
`;

export function createSparks(meta) {
  const per = TUNING.sparksPerImpact;
  const n = per * 6;
  const rnd = mulberry32(1337);
  const rim = new Float32Array(n * 4);
  const seed = new Float32Array(n * 4);
  const impact = new Float32Array(n * 3);
  let o = 0;
  meta.letters.forEach((L, li) => {
    // favour the contact edges underneath and the corners, where a stamp chips metal
    const samples = L.rim;
    const cdf = [];
    let acc = 0;
    for (const sm of samples) {
      acc += Math.max(0, -sm[3]) + 0.3 + 0.3 * (1 - Math.abs(Math.abs(sm[2]) - Math.abs(sm[3])));
      cdf.push(acc);
    }
    for (let j = 0; j < per; j++) {
      const x = rnd() * acc;
      let lo = 0;
      let hi = cdf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cdf[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      const sm = samples[lo];
      const [wx, wy] = refToWorld(sm[0], sm[1]);
      // spread along the rim (+-10 ref px) and just inside it (0-8 px), so no two sparks
      // share a point and the edge never grows a regular fringe
      const along = (rnd() - 0.5) * 0.02;
      const inward = rnd() * 0.008;
      rim[o * 4] = wx - sm[3] * along - sm[2] * inward;
      rim[o * 4 + 1] = wy + sm[2] * along - sm[3] * inward;
      rim[o * 4 + 2] = sm[2];
      rim[o * 4 + 3] = sm[3];
      for (let k = 0; k < 4; k++) seed[o * 4 + k] = rnd();
      impact[o * 3] = BEATS.impacts[li] + rnd() * rnd() * 0.08;
      impact[o * 3 + 1] = li;
      impact[o * 3 + 2] = rnd() < 0.5 ? 1 : 0;
      o++;
    }
  });
  const geo = quadGeometry();
  geo.setAttribute('aRim', new THREE.InstancedBufferAttribute(rim, 4));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute('aImpact', new THREE.InstancedBufferAttribute(impact, 3));
  geo.instanceCount = n;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPxScale: { value: 1 },
      uShutter: { value: 1 / 60 },
      uViewport: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: SPARK_VERT,
    fragmentShader: SPARK_FRAG,
    ...ADDITIVE,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  const lastImpact = BEATS.impacts[5] + 1.3;
  function update(state, t, view) {
    const u = material.uniforms;
    u.uTime.value = t;
    u.uPxScale.value = view.pxScale;
    u.uViewport.value.set(view.width, view.height);
    mesh.visible = t > BEATS.impacts[0] && t < lastImpact;
  }
  return { object: mesh, material, update };
}

export { quadGeometry, mulberry32, ADDITIVE, CULL };
export { HASH };
