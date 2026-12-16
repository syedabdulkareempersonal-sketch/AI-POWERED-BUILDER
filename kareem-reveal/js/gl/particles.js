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
import { silhouetteGlow } from '../timeline.js';
import { STREAK, STREAK_FRAG, quadGeometry } from './fx.js';

const TEX_W = 512;
const VORTEX_CENTER = refToWorld(1385, 900);
const VORTEX_GAIN = 0.3;
// every particle is at rest on its target from here on
export const T_STATIC = BEATS.stages[6][1] + BEATS.flight[1] * 0.2 + 0.05;

const COLOR_CHUNK = /* glsl */ `
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
// energy colour of an airborne particle: mostly silver-white glitter, with crimson
// accents born on K-A-R and cyan on E-E-M; twinkling glints burn white
vec3 energyColor(float letter, vec4 r) {
  vec3 crimson = vec3(1.0, 0.075, 0.12);
  vec3 cyan = vec3(0.16, 0.74, 1.0);
  vec3 silver = mix(vec3(0.78, 0.85, 1.0), vec3(1.0), r.x);
  float side = letter / 5.0;
  vec3 tint = r.z < mix(0.88, 0.12, side) ? crimson : cyan;
  vec3 c = r.w < 0.58 ? silver : tint;
  return r.y > 0.91 ? mix(c, vec3(1.0), 0.75) : c;
}
// brightness of an airborne particle: most are faint, a few are bright glints
float glintGain(vec2 key) {
  float b = hash42(key + vec2(71.3, 5.9)).x;
  return 0.05 + 2.6 * b * b * b * b * b * b;
}
// world point -> letters-mask uv, along the view ray onto the picture plane. GPUs without
// vertex texture units (some WebGL1 devices) cannot sample the mask in the lite vertex
// shader: there the swarm simply stays in front of the glass
#ifdef NO_VTF
float behindGlass(vec3 p) {
  return 1.0;
}
#else
uniform sampler2D uLetters;
float behindGlass(vec3 p) {
  float k = cameraPosition.z / max(cameraPosition.z - p.z, 1e-3);
  vec2 q = cameraPosition.xy + (p.xy - cameraPosition.xy) * k;
  float m = texture2D(uLetters, vec2(q.x / ${(2 * HALF_W).toFixed(4)} + 0.5, 0.5 - q.y / ${(2 * HALF_H).toFixed(4)})).r;
  return 1.0 - 0.85 * m * smoothstep(0.0, -0.06, p.z);
}
#endif
// the silhouette outline lands first and catches the reference's rim lights (crimson
// from the left, cyan from the right) until the face has landed
uniform float uSilGlow;
vec3 rimTint(float x) {
  return mix(vec3(1.0, 0.1, 0.18), vec3(0.22, 0.82, 1.0), smoothstep(-0.3, 0.3, x - 0.025));
}
// kept under the 0.8 tone-curve shoulder and the bloom threshold (max channel 0.7)
vec3 silColor(float x) {
  return rimTint(x) * 0.5 + vec3(0.167, 0.183, 0.2);
}
// share of that light on one landed outline cell: discrete glints, not a stroke. Every cell
// keeps a faint share, a few burn brighter (h^6), and those twinkle on their own phase
float silGlint(vec4 r, float t) {
  float h2 = r.x * r.x;
  float s = 0.5 + 0.5 * sin(t * (1.3 + 2.4 * r.y) + 6.2831853 * r.z);
  float s2 = s * s;
  return 0.15 + 0.85 * h2 * h2 * h2 * (0.3 + 0.7 * s2 * s2);
}
// colour a particle takes on as it nears its target: the target colour, but never darker
// than the rim light, so particles bound for the dark suit and beard stay visible until
// they land
vec3 arrivalColor(vec3 tgt, float x) {
  return max(tgt * 1.6, 0.12 * rimTint(x) + 0.03);
}
// a short rim-lit flash while a landed cell fades in
vec3 landFlash(float land, float x) {
  return 4.0 * land * (1.0 - land) * (0.25 * rimTint(x) + vec3(0.08));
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
varying float vHead;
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
    float sil = aMeta.y < 0.5 ? uSilGlow * silGlint(hash42(key + vec2(53.1, 17.7)), uTime) : 0.0;
    vec4 cN = projectionMatrix * viewMatrix * vec4(pn.xyz, 1.0);
    vec2 sN = (cN.xy / cN.w * 0.5 + 0.5) * uViewport;
    vec2 s = sN + position.xy * (0.5 * uCellPx);
    gl_Position = vec4((s / uViewport * 2.0 - 1.0) * cN.w, cN.z, cN.w);
    vColor = tgt + sil * silColor(pn.x) + landFlash(land, pn.x);
    vAmp = a;
    vHead = 0.0;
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
  float size = 0.6 + 2.6 * r.x * r.x * r.x * r.x * r.x;
  // focus on the picture plane: particles in front of it bloom into bokeh, those
  // behind it soften and fade with distance
  float zf = pn.z;
  float cap = r.y < 0.06 ? uMaxCoc : 2.5;
  float coc = min(uDof * (zf > 0.0 ? zf * 1.6 : -zf * 0.5), cap);
  float hw0 = 0.5 * size + coc + 0.6;
  float hw = max(hw0 * uPxScale, 0.7);
  float far = mix(1.0, 0.4, smoothstep(0.0, -1.5, zf));
  gl_Position = streakQuad(pn.xyz, pp.xyz, hw, position.xy);
  float energy = max(pow((0.5 * size + 0.6) / hw0, 1.3), 0.06) * pow(hw0 * uPxScale / hw, 2.0);
  float spread = 1.0 + (vHalf.x - vHalf.y) / (1.6 * vHalf.y);
  vSoft = clamp(coc / hw0, 0.0, 1.0);
  float toward = smoothstep(0.3, 0.84, pp.w);
  vec3 e = energyColor(aMeta.x, r);
  vec3 dest = arrivalColor(tgt, pn.x) + (aMeta.y < 0.5 ? 0.5 * uSilGlow : 0.0) * silColor(pn.x);
  vColor = mix(e, dest, toward);
  float amp = uGlow * a * energy * twinkle(r, uTime) * glintGain(key) * far * behindGlass(pn.xyz);
  // half of the light sits in a glint at the head, the rest is spread along the trail
  vAmp = 0.5 * amp / spread;
  vHead = 0.5 * amp;
}
`;

const RENDER_FRAG = /* glsl */ `
uniform float uPass;
${STREAK_FRAG}
varying vec3 vColor;
varying float vAmp;
varying float vSoft;
varying float vHead;
void main() {
  if (uPass < 0.5) {
    gl_FragColor = vec4(vColor * vAmp, vAmp);
    return;
  }
  float r = streakDist();
  if (r > 1.0) discard;
  float core = exp(-r * r * 4.5);
  float disc = smoothstep(1.0, 0.82, r) * (0.72 + 0.28 * smoothstep(0.45, 0.95, r));
  // the trail tapers from the head (now, at +x) to its faint tail (one shutter ago)
  float run = vHalf.x - vHalf.y;
  float taper = mix(1.0, mix(0.12, 1.0, smoothstep(-run, run, vLocal.x)), clamp(run / vHalf.y, 0.0, 1.0));
  vec2 hd = vec2(vLocal.x - run, vLocal.y) / vHalf.y;
  float head = exp(-dot(hd, hd) * 4.5);
  gl_FragColor = vec4(vColor * (vAmp * taper * mix(core, disc, vSoft) + vHead * mix(head, disc * step(dot(hd, hd), 1.0), vSoft)), 0.0);
}
`;

function createFull(renderer, P, sdf, lettersTex) {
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
    uSilGlow: { value: 0 },
    uLetters: { value: lettersTex },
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
    // the position targets no longer hold the last simulation (a restored context)
    invalidate() {
      lastSim = -1;
    },
    setGlowFraction(f) {
      glowGeo.instanceCount = Math.max(1, Math.floor(N * f));
    },
    dispose() {
      [posNow, posPrev, tsTex, infoTex, simMat, opaqueMat, glowMat, opaqueGeo, glowGeo].forEach((o) => o.dispose());
    },
  };
}

/* ================================================================== lite tier */
// vtf: the GPU can sample textures in the vertex stage (MAX_VERTEX_TEXTURE_IMAGE_UNITS > 0);
// without it the program must not touch a sampler, or it fails to link
const LITE_VERT = (useSdf, vtf) => /* glsl */ `
${useSdf ? '#define USE_PERSON_SDF' : ''}
${vtf ? '' : '#define NO_VTF'}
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
    float sil = aInfo.x < 0.5 ? uSilGlow * silGlint(hash42(aKey + vec2(53.1, 17.7)), uTime) : 0.0;
    gl_PointSize = uCellPx;
    vColor = tgt + sil * silColor(m.pos.x) + landFlash(m.land, m.pos.x);
    vAmp = a;
    vSoft = 0.0;
    return;
  }
  vec4 r = hash42(aKey + vec2(31.7, 11.3));
  float size = 0.7 + 2.6 * r.x * r.x * r.x * r.x * r.x;
  float zf = m.pos.z;
  float cap = r.y < 0.06 ? uMaxCoc : 2.5;
  float coc = min(uDof * (zf > 0.0 ? zf * 1.6 : -zf * 0.5), cap);
  float far = mix(1.0, 0.4, smoothstep(0.0, -1.5, zf));
  float diam0 = size + 2.0 * coc + 1.0;
  float diam = max(diam0 * uPxScale, 1.5);
  gl_PointSize = diam;
  vSoft = clamp(2.0 * coc / diam0, 0.0, 1.0);
  float toward = smoothstep(0.3, 0.84, m.u);
  vec3 dest = arrivalColor(tgt, m.pos.x) + (aInfo.x < 0.5 ? 0.5 * uSilGlow : 0.0) * silColor(m.pos.x);
  vColor = mix(energyColor(aInfo.z, r), dest, toward);
  vAmp = uGlow * a * max(pow((size + 1.0) / diam0, 1.3), 0.06) * pow(diam0 * uPxScale / diam, 2.0)
       * twinkle(r, uTime) * glintGain(aKey) * far * behindGlass(m.pos);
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

function createLite(renderer, P, sdf, lettersTex, vertexTextures) {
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
    uSilGlow: { value: 0 },
    uLetters: { value: lettersTex },
    uViewport: { value: new THREE.Vector2(1, 1) },
  };
  const make = (pass) =>
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uPass: { value: pass } },
      vertexShader: LITE_VERT(useSdf, vertexTextures),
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

export function createParticles(renderer, assets, tier, sdf, lettersTex, vertexTextures = true) {
  const P = assets.particles;
  // the letters mask (shared) lets particles behind the picture plane pass behind the glass
  const impl = tier === 'full' ? createFull(renderer, P, sdf, lettersTex) : createLite(renderer, P, sdf, lettersTex, vertexTextures);
  const u = impl.shared;
  function update(state, t, view) {
    u.uTime.value = t;
    u.uSwarm.value = state.swarm;
    u.uPxScale.value = view.pxScale;
    u.uCellPx.value = view.cellPx;
    u.uViewport.value.set(view.width, view.height);
    u.uGlow.value = 0.95 * TUNING.flightGlow;
    u.uSilGlow.value = silhouetteGlow(t);
    impl.group.visible = t >= BEATS.emerge[0];
  }
  return {
    object: impl.group,
    update,
    simulate: (t) => (t >= BEATS.emerge[0] ? impl.simulate(t) : null),
    invalidate: () => impl.invalidate && impl.invalidate(),
    setGlowFraction: impl.setGlowFraction,
    dispose: impl.dispose,
    count: P.count,
  };
}
