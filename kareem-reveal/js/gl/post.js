/*
 * Post-processing and final composition.
 *
 *  scene (HDR) -> bloom mip chain -> composite:
 *    impact ripple distortion, chromatic aberration (impact pulses), bloom,
 *    soft shoulder (identity below 0.8, so assembled colours stay exact),
 *    linear -> sRGB, vignette (not over the glass letters), grain
 *  then the reference blueprint is resolved in:
 *    refine   wherever a particle has landed (the person and the specks of the
 *             surrounding atmosphere), the particle mosaic resolves into the
 *             full-detail portrait (sub-cell detail only)
 *    restore  a light sweep restores the glass reflections of KAREEM and the
 *             exact reference frame in its wake (a wide, soft front)
 *  Post effects act on the scene only, so the last frame is the reference itself.
 */
import * as THREE from '../../vendor/three.module.min.js';
import { COMPOSITION } from '../config.js';
import { letterColumns, vignetteSpare } from '../timeline.js';

/**
 * Coverage of the landed particle cells at half the reference resolution: every target
 * fills the cell its particle draws (step x 1.12 reference px, plus a pixel of margin), so
 * the refinement resolves exactly the cells that were assembled, including the specks of
 * the atmosphere outside the person and the outline cells that overhang the matte.
 */
function cellCoverage(P, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  const k = w / COMPOSITION.width;
  const s = ((P.step || 3) * 1.12 + 1.5) * k;
  const W2 = COMPOSITION.width / 2;
  const H2 = COMPOSITION.height / 2;
  for (let i = 0; i < P.count; i++) {
    const x = (P.target[i * 2] * 1000 + W2) * k;
    const y = (H2 - P.target[i * 2 + 1] * 1000) * k;
    g.fillRect(x - s / 2, y - s / 2, s, s);
  }
  return c;
}
import { FULLSCREEN_VERT, HASH } from './glsl.js';

const PREFILTER = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
void main() {
  vec3 c = 0.25 * (texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb);
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
  gl_FragColor = vec4(min(c * contrib, vec3(40.0)), 1.0);
}
`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = 0.25 * (texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb);
  gl_FragColor = vec4(c, 1.0);
}
`;

const UP = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tCur;
uniform vec2 uTexel;
uniform float uScatter;
varying vec2 vUv;
void main() {
  vec2 o = uTexel;
  vec3 s = texture2D(tLow, vUv + vec2(-o.x, -o.y)).rgb
         + texture2D(tLow, vUv + vec2(0.0, -o.y)).rgb * 2.0
         + texture2D(tLow, vUv + vec2(o.x, -o.y)).rgb
         + texture2D(tLow, vUv + vec2(-o.x, 0.0)).rgb * 2.0
         + texture2D(tLow, vUv).rgb * 4.0
         + texture2D(tLow, vUv + vec2(o.x, 0.0)).rgb * 2.0
         + texture2D(tLow, vUv + vec2(-o.x, o.y)).rgb
         + texture2D(tLow, vUv + vec2(0.0, o.y)).rgb * 2.0
         + texture2D(tLow, vUv + vec2(o.x, o.y)).rgb;
  gl_FragColor = vec4(texture2D(tCur, vUv).rgb + uScatter * s / 16.0, 1.0);
}
`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tRef;
uniform sampler2D tPerson;
uniform sampler2D tLetters;
uniform sampler2D tCells;     // coverage of the landed particle cells
uniform vec2 uRes;
uniform vec2 uRefRes;      // reference frame size (px)
uniform float uAspect;
uniform float uBloom;
uniform float uCA;         // constant lens fringe
uniform float uCAPulse;    // impact pulse, kept off the glass letters
uniform float uGrain;
uniform float uVignette;
uniform float uSplit[5];   // reference u between neighbouring letters' ink
uniform float uSpare[6];   // how far the vignette spares each letter (0 in flight, 1 stamped)
uniform float uTime;
uniform float uRefine;
uniform float uRestore;
uniform float uRestoreAmt;
uniform float uSceneOn;
uniform vec4 uRings[6];
varying vec2 vUv;
${HASH}
vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 shoulder(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  if (m <= 0.8) return c;
  float k = 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.2));
  vec3 s = c * (k / m);
  // very hot cores burn toward white
  float burn = clamp((m - 1.2) / 6.0, 0.0, 0.6);
  return mix(s, vec3(k), burn);
}
void main() {
  vec2 uv = vUv;
  vec2 ruv = vec2(uv.x, 1.0 - uv.y);
  vec3 col = vec3(0.0);
  if (uSceneOn > 0.5) {
    // radial energy ripples from the impacts
    vec2 off = vec2(0.0);
    for (int i = 0; i < 6; i++) {
      vec4 r = uRings[i];
      if (r.z <= 0.0 || r.z > 1.5) continue;
      vec2 d = vec2((uv.x - r.x) * uAspect, uv.y - r.y);
      float dist = length(d) + 1e-5;
      float R = 0.03 + r.z * 0.85 - 0.25 * r.z * r.z;
      float w = 0.012 + 0.03 * r.z;
      float x = (dist - R) / w;
      off += (d / dist) * x * exp(-x * x) * 0.0045 * exp(-r.z / 0.3) * r.w;
    }
    off.x /= uAspect;
    // the ripple and the impact fringe act only on the space around the glass: both fade
    // out well before any letter edge (dilated mask, wider than the largest offset), so a
    // stamped letter never warps or splits
    float guard = 0.0;
    if (dot(off, off) > 2.5e-9 || uCAPulse > 1e-6) {
      vec2 o1 = vec2(0.0035, 0.0035 * uAspect);
      guard = texture2D(tLetters, ruv).r;
      for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.78539816;
        vec2 dir = vec2(cos(a), sin(a));
        guard = max(guard, texture2D(tLetters, ruv + dir * o1).r);
        guard = max(guard, 0.55 * texture2D(tLetters, ruv + dir * o1 * 2.0).r);
        guard = max(guard, 0.2 * texture2D(tLetters, ruv + dir * o1 * 3.0).r);
      }
      guard = smoothstep(0.0, 1.0, guard);
      off *= 1.0 - guard;
    }
    vec2 suv = uv + off;
    vec2 cd = suv - 0.5;
    float ca = uCA + uCAPulse * (1.0 - guard);
    vec3 sc;
    sc.r = texture2D(tScene, suv - cd * ca).r;
    sc.g = texture2D(tScene, suv).g;
    sc.b = texture2D(tScene, suv + cd * ca).b;
    vec3 bl = texture2D(tBloom, suv).rgb;
    col = linearToSrgb(shoulder(sc + bl * uBloom));
    float vr = length((uv - 0.5) * vec2(uAspect, 1.0)) / length(vec2(uAspect, 1.0) * 0.5);
    // the glass letters are the reference's own: the vignette darkens only the space around
    // them. The mask is their landed footprint, so a letter is spared once it is stamped; in
    // flight it is darkened like the space it crosses.
    float spare = uSpare[0];
    for (int i = 0; i < 5; i++) {
      if (ruv.x > uSplit[i]) spare = uSpare[i + 1];
    }
    col *= 1.0 - uVignette * smoothstep(0.42, 1.08, vr) * (1.0 - texture2D(tLetters, ruv).r * spare);
    float gn = hash12(floor(uv * uRes) + fract(uTime * 7.31) * 517.0) - 0.5;
    col += gn * uGrain * (0.4 + 0.6 * (1.0 - col));
  }
  // the reference blueprint, area-filtered to the output resolution: four bilinear taps
  // spread over the output pixel's footprint minus one reference texel, so a frame at the
  // reference size (or larger) samples it exactly and a 2x smaller one averages 2x2 texels.
  // Beyond 2x four taps cannot cover the footprint: there the spread stays at a quarter of an
  // output pixel (about the box filter's variance) instead of blurring further
  vec2 o = min(0.5 * max(1.0 / uRes - 1.0 / uRefRes, vec2(0.0)), 0.25 / uRes);
  vec3 ref = 0.25 * (texture2D(tRef, ruv + o * vec2(-1.0, -1.0)).rgb
                   + texture2D(tRef, ruv + o * vec2(1.0, -1.0)).rgb
                   + texture2D(tRef, ruv + o * vec2(-1.0, 1.0)).rgb
                   + texture2D(tRef, ruv + o * vec2(1.0, 1.0)).rgb);
  float person = texture2D(tPerson, ruv).r;
  float onPerson = smoothstep(0.0, 0.55, person);
  float wP = uRefine * max(onPerson, texture2D(tCells, ruv).r);
  float x = uv.x + (ruv.y - 0.5) * 0.12;
  // the restore front: the reference is complete 0.22 behind the light
  float wR = 1.0 - smoothstep(uRestore - 0.22, uRestore + 0.004, x);
  float w = max(wP, wR);
  vec3 outc = mix(col, ref, w);
  // the restore sweep: a glint travelling over the visible glass letters (never the
  // letters hidden behind the figure, and no light on the figure itself)
  float lm = texture2D(tLetters, ruv).r * (1.0 - onPerson);
  float gx = (x - uRestore) / 0.02;
  float g = exp(-gx * gx) * uRestoreAmt;
  outc += g * (0.42 * lm + 0.035 * (1.0 - onPerson)) * mix(vec3(1.0, 0.62, 0.66), vec3(0.66, 0.95, 1.0), smoothstep(0.3, 0.7, uv.x));
  gl_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;

function imageTexture(img) {
  const t = new THREE.Texture(img);
  t.flipY = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export function createPost(renderer, assets, opts) {
  const type = opts.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const rtOpts = {
    type,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, rtOpts);
  let levels = opts.bloomLevels;
  const down = [];
  const up = [];
  for (let i = 0; i < 8; i++) {
    down.push(new THREE.WebGLRenderTarget(4, 4, rtOpts));
    up.push(new THREE.WebGLRenderTarget(4, 4, rtOpts));
  }

  const refTex = imageTexture(assets.reference);
  const personTex = imageTexture(assets.personMask);
  const lettersTex = imageTexture(assets.lettersMask);
  const cellsTex = imageTexture(cellCoverage(assets.particles, assets.personMask.width, assets.personMask.height));

  const mk = (frag, uniforms) =>
    new THREE.ShaderMaterial({ uniforms, vertexShader: FULLSCREEN_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
  const prefilter = mk(PREFILTER, {
    tSrc: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uThreshold: { value: opts.hdr ? 1.0 : 0.7 },
    uKnee: { value: 0.35 },
  });
  const downMat = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const upMat = mk(UP, {
    tLow: { value: null },
    tCur: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uScatter: { value: 0.85 },
  });
  const rings = [];
  for (let i = 0; i < 6; i++) rings.push(new THREE.Vector4(0, 0, -1, 0));
  const compMat = mk(COMPOSITE, {
    tScene: { value: sceneRT.texture },
    tBloom: { value: null },
    tRef: { value: refTex },
    tPerson: { value: personTex },
    tLetters: { value: lettersTex },
    tCells: { value: cellsTex },
    uRes: { value: new THREE.Vector2(1, 1) },
    uRefRes: { value: new THREE.Vector2(assets.meta.reference.width, assets.meta.reference.height) },
    uAspect: { value: COMPOSITION.aspect },
    uBloom: { value: 0.4 },
    uCA: { value: 0.0 },
    uCAPulse: { value: 0 },
    uGrain: { value: 0.04 },
    uVignette: { value: 0.3 },
    uSplit: { value: letterColumns(assets.meta.letters).map((x) => x / assets.meta.reference.width) },
    uSpare: { value: [0, 0, 0, 0, 0, 0] },
    uTime: { value: 0 },
    uRefine: { value: 0 },
    uRestore: { value: -1 },
    uRestoreAmt: { value: 0 },
    uSceneOn: { value: 1 },
    uRings: { value: rings },
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compMat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  };

  let W = 4;
  let H = 4;
  function resize(w, h) {
    W = w;
    H = h;
    sceneRT.setSize(w, h);
    let lw = Math.max(1, w >> 1);
    let lh = Math.max(1, h >> 1);
    for (let i = 0; i < 8; i++) {
      down[i].setSize(lw, lh);
      up[i].setSize(lw, lh);
      lw = Math.max(1, lw >> 1);
      lh = Math.max(1, lh >> 1);
    }
    compMat.uniforms.uRes.value.set(w, h);
  }

  function bloom() {
    prefilter.uniforms.tSrc.value = sceneRT.texture;
    prefilter.uniforms.uTexel.value.set(1 / W, 1 / H);
    pass(prefilter, down[0]);
    for (let i = 1; i < levels; i++) {
      downMat.uniforms.tSrc.value = down[i - 1].texture;
      downMat.uniforms.uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
      pass(downMat, down[i]);
    }
    let low = down[levels - 1];
    for (let i = levels - 2; i >= 0; i--) {
      upMat.uniforms.tLow.value = low.texture;
      upMat.uniforms.tCur.value = down[i].texture;
      upMat.uniforms.uTexel.value.set(1 / low.width, 1 / low.height);
      pass(upMat, up[i]);
      low = up[i];
    }
    return low.texture;
  }

  function render(state, t, ringSrc, sceneOn) {
    const u = compMat.uniforms;
    if (sceneOn && levels > 0) u.tBloom.value = bloom();
    const pulse = Math.min(state.pulse, 1.6);
    u.uBloom.value = (opts.hdr ? 0.24 : 0.32) + 0.2 * pulse;
    u.uCAPulse.value = 0.0012 * Math.min(pulse, 1.2);
    u.uGrain.value = state.grain;
    u.uVignette.value = state.vignette;
    for (let i = 0; i < 6; i++) u.uSpare.value[i] = vignetteSpare(i, t);
    u.uTime.value = t;
    u.uRefine.value = state.refine;
    u.uRestore.value = state.restore;
    u.uRestoreAmt.value = state.restoreAmt;
    u.uSceneOn.value = sceneOn ? 1 : 0;
    for (let i = 0; i < 6; i++) rings[i].copy(ringSrc[i]);
    pass(compMat, null);
  }

  return {
    sceneRT,
    resize,
    render,
    personTex,
    setBloomLevels(n) {
      levels = Math.max(2, Math.min(8, n));
    },
    get bloomLevels() {
      return levels;
    },
    dispose() {
      sceneRT.dispose();
      down.concat(up).forEach((r) => r.dispose());
      [refTex, personTex, lettersTex, cellsTex].forEach((t2) => t2.dispose());
      [prefilter, downMat, upMat, compMat].forEach((m) => m.dispose());
    },
  };
}
