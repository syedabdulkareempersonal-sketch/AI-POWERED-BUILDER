/*
 * Nano-particle system.
 *
 *  full tier  GPU position pass: every frame a fragment shader evaluates the motion
 *             model of all particles into a float render target (now and one shutter
 *             earlier); instanced quads read both and draw velocity-stretched glows
 *             with depth-of-field, and opaque landed cells that rebuild the portrait.
 *  lite tier  the same GLSL motion model evaluated per vertex, drawn as point sprites.
 *
 * Two draws per frame: landed cells (opaque, premultiplied over) first, airborne glow
 * (additive) on top.
 */
import * as THREE from '../../vendor/three.module.min.js';
import { BEATS, HALF_H, HALF_W, TUNING, refToWorld } from '../config.js';
import { HASH, NOISE, MOTION, FULLSCREEN_VERT } from './glsl.js';
import { STREAK, STREAK_FRAG, quadGeometry } from './fx.js';

const TEX_W = 512;
const VORTEX_CENTER = refToWorld(1385, 900);
const VORTEX_GAIN = 0.62;
// every particle is at rest on its target from here on
export const T_STATIC = BEATS.stages[6][1] + BEATS.flight[1] * 0.2 + 0.05;

const COLOR_CHUNK = /* glsl */ `
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
// energy colour of an airborne particle: born crimson on K-A-R, cyan on E-E-M, silver everywhere
vec3 energyColor(float letter, vec4 r) {
  vec3 crimson = vec3(1.0, 0.075, 0.12);
  vec3 cyan = vec3(0.16, 0.74, 1.0);
  vec3 silver = mix(vec3(0.78, 0.85, 1.0), vec3(1.0), r.x);
  float side = letter / 5.0;
  vec3 tint = r.z < mix(0.88, 0.12, side) ? crimson : cyan;
  return r.w < 0.36 ? silver : tint;
}
float twinkle(vec4 r, float t) {
  if (r.y < 0.91) return 1.0;
  return 1.0 + 3.0 * pow(0.5 + 0.5 * sin(t * (2.5 + 6.0 * r.x) + 6.2831853 * r.z), 14.0);
}
`;

function motionUniforms(sdf) {
  const v2 = (a) => new THREE.Vector2(a[0], a[1]);
  const S = BEATS.stages;
  const u = {
    uEmerge: { value: v2(BEATS.emerge) },
    uFlight: { value: v2(BEATS.flight) },
    uCenter: { value: new THREE.Vector2(VORTEX_CENTER[0], VORTEX_CENTER[1]) },
    uVortexWin: { value: new THREE.Vector4(BEATS.vortex[0], 2.2, BEATS.vortex[1], 1.2) },
    uVortexK: { value: VORTEX_GAIN },
    uRepelWin: { value: new THREE.Vector4(S[0][0] - 0.4, S[0][1], S[6][1] - 0.4, S[6][1] + 0.2) },
    uTime: { value: 0 },
  };
  S.forEach((w, i) => {
    u['uWin' + i] = { value: v2(w) };
  });
  if (sdf) {
    u.uPersonSDF = { value: sdf.texture };
    u.uSdfMap = { value: new THREE.Vector4(-HALF_W, HALF_H, 1 / (2 * HALF_W), -1 / (2 * HALF_H)) };
    u.uSdfRange = { value: sdf.range };
  }
  return u;
}

const PREMULT_OVER = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

/* ================================================================== full tier */
const SIM_FRAG = /* glsl */ `
#define USE_PERSON_SDF
${HASH}
${NOISE}
${MOTION}
uniform sampler2D uTS;
uniform sampler2D uInfo;
uniform vec2 uSize;
uniform float uCount;
uniform float uTime;
uniform float uMode;     // 0: now (pack flags in w), 1: previous (flight progress in w)
varying vec2 vUv;
void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  float idx = cell.y * uSize.x + cell.x;
  if (idx >= uCount) { gl_FragColor = vec4(0.0, 0.0, -40.0, 0.0); return; }
  vec2 uv = (cell + 0.5) / uSize;
  vec4 ts = texture2D(uTS, uv);
  vec4 info = texture2D(uInfo, uv);
  vec4 h = hash42(cell + vec2(0.37, 0.71));
  vec4 g = hash42(cell * 1.731 + vec2(19.19, 7.13));
  Motion m = particleMotion(ts.xy, ts.zw, info, h, g, uTime);
  float vis = clamp(m.alpha * m.fade, 0.0, 1.0);
  float packed = floor(clamp(m.air, 0.0, 1.0) * 255.0 + 0.5)
               + floor(clamp(m.land, 0.0, 1.0) * 255.0 + 0.5) * 256.0
               + floor(vis * 255.0 + 0.5) * 65536.0;
  gl_FragColor = vec4(m.pos, uMode < 0.5 ? packed : m.u);
}
`;

const RENDER_VERT = /* glsl */ `
attribute float aIndex;
attribute vec4 aColor;
attribute vec2 aMeta;          // letter, stage
uniform sampler2D uPosNow;
uniform sampler2D uPosPrev;
uniform vec2 uSize;
uniform float uPass;           // 0 landed cells, 1 airborne glow
uniform float uCellPx;
uniform float uPxScale;
uniform float uDof;
uniform float uMaxCoc;
uniform float uTime;
uniform float uGlow;
uniform float uSwarm;
${HASH}
${STREAK}
${COLOR_CHUNK}
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
vec3 unpack3(float a) {
  float c = floor(a / 65536.0);
  a -= c * 65536.0;
  float b = floor(a / 256.0);
  a -= b * 256.0;
  return vec3(a, b, c) / 255.0;
}
void main() {
  vec2 key = vec2(mod(aIndex, uSize.x), floor(aIndex / uSize.x));
  vec2 uv = (key + 0.5) / uSize;
  vec4 pn = texture2D(uPosNow, uv);
  vec3 st = unpack3(pn.w);
  float air = st.x, land = st.y, vis = st.z;
  vec3 tgt = srgbToLinear(aColor.rgb);
  if (uPass < 0.5) {
    float a = land * vis;
    if (a < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 cN = projectionMatrix * viewMatrix * vec4(pn.xyz, 1.0);
    vec2 sN = (cN.xy / cN.w * 0.5 + 0.5) * uViewport;
    vec2 s = sN + position.xy * (0.5 * uCellPx);
    gl_Position = vec4((s / uViewport * 2.0 - 1.0) * cN.w, cN.z, cN.w);
    vColor = tgt;
    vAmp = a;
    vSoft = 0.0;
    vLocal = vec2(0.0);
    vHalf = vec2(1.0);
    return;
  }
  float a = air * vis * uSwarm;
  if (a < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 pp = texture2D(uPosPrev, uv);
  vec4 r = hash42(key + vec2(31.7, 11.3));
  // sizes are authored at 1080p and scaled; energy is normalised by footprint so
  // the swarm has the same brightness at every resolution
  float size = 0.55 + 1.5 * r.x * r.x * r.x;
  // focus on the picture plane: particles in front of it bloom into bokeh, those
  // behind it only soften a little and fade with distance
  float zf = pn.z;
  float cap = r.y < 0.06 ? uMaxCoc : 1.6;
  float coc = min(uDof * (zf > 0.0 ? zf * 1.6 : -zf * 0.22), cap);
  float hw0 = 0.5 * size + coc + 0.6;
  float hw = max(hw0 * uPxScale, 0.7);
  float far = mix(1.0, 0.4, smoothstep(0.0, -1.5, zf));
  gl_Position = streakQuad(pn.xyz, pp.xyz, hw, position.xy);
  float energy = max(pow((0.5 * size + 0.6) / hw0, 2.0), 0.03) * pow(hw0 * uPxScale / hw, 2.0);
  float spread = 1.0 + (vHalf.x - vHalf.y) / (1.6 * vHalf.y);
  vSoft = clamp(coc / hw0, 0.0, 1.0);
  float toward = smoothstep(0.3, 0.84, pp.w);
  vec3 e = energyColor(aMeta.x, r);
  vColor = mix(e, max(tgt * 1.6, vec3(0.015)), toward);
  vAmp = uGlow * a * energy / spread * twinkle(r, uTime) * (0.16 + 2.4 * pow(r.w, 5.0)) * far;
}
`;

const RENDER_FRAG = /* glsl */ `
uniform float uPass;
${STREAK_FRAG}
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
void main() {
  if (uPass < 0.5) {
    gl_FragColor = vec4(vColor * vAmp, vAmp);
    return;
  }
  float r = streakDist();
  if (r > 1.0) discard;
  float core = exp(-r * r * 4.5);
  float disc = smoothstep(1.0, 0.82, r) * (0.72 + 0.28 * smoothstep(0.45, 0.95, r));
  gl_FragColor = vec4(vColor * vAmp * mix(core, disc, vSoft), 0.0);
}
`;

function createFull(renderer, P, sdf) {
  const N = P.count;
  const H = Math.ceil(N / TEX_W);
  const ts = new Float32Array(TEX_W * H * 4);
  const info = new Float32Array(TEX_W * H * 4);
  for (let i = 0; i < N; i++) {
    ts[i * 4] = P.target[i * 2];
    ts[i * 4 + 1] = P.target[i * 2 + 1];
    ts[i * 4 + 2] = P.spawn[i * 2];
    ts[i * 4 + 3] = P.spawn[i * 2 + 1];
    info[i * 4] = P.info[i * 4];
    info[i * 4 + 1] = P.info[i * 4 + 1];
    info[i * 4 + 2] = P.info[i * 4 + 2];
    info[i * 4 + 3] = P.info[i * 4 + 3];
  }
  const dataTex = (arr) => {
    const t = new THREE.DataTexture(arr, TEX_W, H, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  const tsTex = dataTex(ts);
  const infoTex = dataTex(info);
  const rtOpts = {
    type: THREE.FloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  const posNow = new THREE.WebGLRenderTarget(TEX_W, H, rtOpts);
  const posPrev = new THREE.WebGLRenderTarget(TEX_W, H, rtOpts);

  const simMat = new THREE.ShaderMaterial({
    uniforms: {
      ...motionUniforms(sdf),
      uTS: { value: tsTex },
      uInfo: { value: infoTex },
      uSize: { value: new THREE.Vector2(TEX_W, H) },
      uCount: { value: N },
      uMode: { value: 0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: SIM_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const simScene = new THREE.Scene();
  const simQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMat);
  simQuad.frustumCulled = false;
  simScene.add(simQuad);
  const simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // instanced quads
  const index = new Float32Array(N);
  for (let i = 0; i < N; i++) index[i] = i;
  const metaArr = new Uint8Array(N * 2);
  for (let i = 0; i < N; i++) {
    metaArr[i * 2] = P.info[i * 4 + 2];
    metaArr[i * 2 + 1] = P.info[i * 4];
  }
  const aIndex = new THREE.InstancedBufferAttribute(index, 1);
  const aColor = new THREE.InstancedBufferAttribute(P.color, 4, true);
  const aMeta = new THREE.InstancedBufferAttribute(metaArr, 2);
  const makeGeo = () => {
    const g = quadGeometry();
    g.setAttribute('aIndex', aIndex);
    g.setAttribute('aColor', aColor);
    g.setAttribute('aMeta', aMeta);
    g.instanceCount = N;
    return g;
  };
  const shared = {
    uPosNow: { value: posNow.texture },
    uPosPrev: { value: posPrev.texture },
    uSize: { value: new THREE.Vector2(TEX_W, H) },
    uCellPx: { value: 2 },
    uPxScale: { value: 1 },
    uDof: { value: TUNING.dofStrength },
    uMaxCoc: { value: TUNING.maxBokehPx },
    uTime: { value: 0 },
    uGlow: { value: 1 },
    uSwarm: { value: 0 },
    uViewport: { value: new THREE.Vector2(1, 1) },
  };
  const opaqueMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uPass: { value: 0 } },
    vertexShader: RENDER_VERT,
    fragmentShader: RENDER_FRAG,
    ...PREMULT_OVER,
  });
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uPass: { value: 1 } },
    vertexShader: RENDER_VERT,
    fragmentShader: RENDER_FRAG,
    ...PREMULT_OVER,
  });
  const opaqueGeo = makeGeo();
  const glowGeo = makeGeo();
  const opaque = new THREE.Mesh(opaqueGeo, opaqueMat);
  const glow = new THREE.Mesh(glowGeo, glowMat);
  opaque.frustumCulled = glow.frustumCulled = false;
  opaque.renderOrder = 40;
  glow.renderOrder = 41;
  const group = new THREE.Group();
  group.add(opaque, glow);

  let lastSim = -1;
  function simulate(t) {
    if (t >= T_STATIC && lastSim >= T_STATIC) return;
    const prevTarget = renderer.getRenderTarget();
    simMat.uniforms.uMode.value = 1;
    simMat.uniforms.uTime.value = Math.max(0, t - TUNING.trailShutter);
    renderer.setRenderTarget(posPrev);
    renderer.render(simScene, simCam);
    simMat.uniforms.uMode.value = 0;
    simMat.uniforms.uTime.value = t;
    renderer.setRenderTarget(posNow);
    renderer.render(simScene, simCam);
    renderer.setRenderTarget(prevTarget);
    lastSim = t;
  }

  return {
    group,
    shared,
    simulate,
    setGlowFraction(f) {
      glowGeo.instanceCount = Math.max(1, Math.floor(N * f));
    },
    dispose() {
      [posNow, posPrev, tsTex, infoTex, simMat, opaqueMat, glowMat, opaqueGeo, glowGeo].forEach((o) => o.dispose());
    },
  };
}

/* ================================================================== lite tier */
const LITE_VERT = (useSdf) => /* glsl */ `
${useSdf ? '#define USE_PERSON_SDF' : ''}
attribute vec4 aTS;
attribute vec4 aInfo;
attribute vec4 aColor;
attribute vec2 aKey;
uniform float uTime;
uniform float uPass;
uniform float uCellPx;
uniform float uPxScale;
uniform float uDof;
uniform float uMaxCoc;
uniform float uGlow;
uniform float uSwarm;
${HASH}
${NOISE}
${MOTION}
${COLOR_CHUNK}
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
void main() {
  vec4 h = hash42(aKey + vec2(0.37, 0.71));
  vec4 g = hash42(aKey * 1.731 + vec2(19.19, 7.13));
  Motion m = particleMotion(aTS.xy, aTS.zw, aInfo, h, g, uTime);
  float vis = clamp(m.alpha * m.fade, 0.0, 1.0);
  float a = uPass < 0.5 ? m.land * vis : m.air * vis * uSwarm;
  if (a < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(m.pos, 1.0);
  vec3 tgt = srgbToLinear(aColor.rgb);
  if (uPass < 0.5) {
    gl_PointSize = uCellPx;
    vColor = tgt;
    vAmp = a;
    vSoft = 0.0;
    return;
  }
  vec4 r = hash42(aKey + vec2(31.7, 11.3));
  float size = 0.7 + 1.6 * r.x * r.x * r.x;
  float zf = m.pos.z;
  float cap = r.y < 0.06 ? uMaxCoc : 1.6;
  float coc = min(uDof * (zf > 0.0 ? zf * 1.6 : -zf * 0.22), cap);
  float far = mix(1.0, 0.4, smoothstep(0.0, -1.5, zf));
  float diam0 = size + 2.0 * coc + 1.0;
  float diam = max(diam0 * uPxScale, 1.5);
  gl_PointSize = diam;
  vSoft = clamp(2.0 * coc / diam0, 0.0, 1.0);
  float toward = smoothstep(0.3, 0.84, m.u);
  vColor = mix(energyColor(aInfo.z, r), max(tgt * 1.6, vec3(0.015)), toward);
  vAmp = uGlow * a * max(pow((size + 1.0) / diam0, 2.0), 0.03) * pow(diam0 * uPxScale / diam, 2.0)
       * twinkle(r, uTime) * (0.16 + 2.4 * pow(r.w, 5.0)) * far;
}
`;

const LITE_FRAG = /* glsl */ `
uniform float uPass;
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
void main() {
  if (uPass < 0.5) {
    gl_FragColor = vec4(vColor * vAmp, vAmp);
    return;
  }
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  if (r > 1.0) discard;
  float core = exp(-r * r * 4.5);
  float disc = smoothstep(1.0, 0.82, r) * (0.72 + 0.28 * smoothstep(0.45, 0.95, r));
  gl_FragColor = vec4(vColor * vAmp * mix(core, disc, vSoft), 0.0);
}
`;

function createLite(renderer, P, sdf) {
  const N = P.count;
  const tsArr = new Float32Array(N * 4);
  const keys = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    tsArr[i * 4] = P.target[i * 2];
    tsArr[i * 4 + 1] = P.target[i * 2 + 1];
    tsArr[i * 4 + 2] = P.spawn[i * 2];
    tsArr[i * 4 + 3] = P.spawn[i * 2 + 1];
    keys[i * 2] = i % TEX_W;
    keys[i * 2 + 1] = Math.floor(i / TEX_W);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('aTS', new THREE.BufferAttribute(tsArr, 4));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(P.info, 4));
  geo.setAttribute('aColor', new THREE.BufferAttribute(P.color, 4, true));
  geo.setAttribute('aKey', new THREE.BufferAttribute(keys, 2));
  const glowGeo = geo.clone();
  const useSdf = !!sdf;
  const shared = {
    ...motionUniforms(sdf),
    uCellPx: { value: 2 },
    uPxScale: { value: 1 },
    uDof: { value: TUNING.dofStrength },
    uMaxCoc: { value: TUNING.maxBokehPx * 0.6 },
    uGlow: { value: 1 },
    uSwarm: { value: 0 },
    uViewport: { value: new THREE.Vector2(1, 1) },
  };
  const make = (pass) =>
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uPass: { value: pass } },
      vertexShader: LITE_VERT(useSdf),
      fragmentShader: LITE_FRAG,
      ...PREMULT_OVER,
    });
  const opaqueMat = make(0);
  const glowMat = make(1);
  const opaque = new THREE.Points(geo, opaqueMat);
  const glow = new THREE.Points(glowGeo, glowMat);
  opaque.frustumCulled = glow.frustumCulled = false;
  opaque.renderOrder = 40;
  glow.renderOrder = 41;
  const group = new THREE.Group();
  group.add(opaque, glow);
  return {
    group,
    shared,
    simulate() {},
    setGlowFraction(f) {
      glowGeo.setDrawRange(0, Math.max(1, Math.floor(N * f)));
    },
    dispose() {
      [geo, glowGeo, opaqueMat, glowMat].forEach((o) => o.dispose());
    },
  };
}

/* ================================================================== facade */
export function createParticles(renderer, assets, tier, sdf) {
  const P = assets.particles;
  const impl = tier === 'full' ? createFull(renderer, P, sdf) : createLite(renderer, P, sdf);
  const u = impl.shared;
  function update(state, t, view) {
    u.uTime.value = t;
    u.uSwarm.value = state.swarm;
    u.uPxScale.value = view.pxScale;
    u.uCellPx.value = view.cellPx;
    u.uViewport.value.set(view.width, view.height);
    u.uGlow.value = 0.95 * TUNING.flightGlow;
    impl.group.visible = t >= BEATS.emerge[0];
  }
  return {
    object: impl.group,
    update,
    simulate: (t) => (t >= BEATS.emerge[0] ? impl.simulate(t) : null),
    setGlowFraction: impl.setGlowFraction,
    dispose: impl.dispose,
    count: P.count,
  };
}
