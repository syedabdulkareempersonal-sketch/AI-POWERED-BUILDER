/*
 * Typography engine: the six KAREEM letterforms, made of the reference's own glass.
 *
 *  - body       letters-glass.webp (built offline by tools/build_assets.py, build_glass):
 *               the reference's letter glass for the band of the frame the word occupies.
 *               Visible glass is the reference as it is (swirl specks inpainted); the parts
 *               the figure hides are rebuilt from the visible glass (exact-geometry copies,
 *               then the group's mean glass by depth below the outline / normal / height).
 *               A stamped letter at rest therefore looks exactly like the reference letter.
 *  - clipping   each quad covers its letter's box; the aux map's owner channel keeps only
 *               this letter's glass (neighbours never fly in with it)
 *  - animation  additive layers only, all zero at rest: studio reflections in an inflated
 *               bevel normal (signed-distance + baked height atlases) that slide over the
 *               glass while the letter flies and fade as it settles, the impact flash, the
 *               pre-stamp edge glint, the travelling sheen on the finished word; rebuilt
 *               glass gets suspended glitter and a slow shimmer so it lives like the rest
 *  - stamping   each letter flies along its own view ray (fixed on-screen anchor,
 *               growing with perspective), so it lands exactly on its final
 *               coordinates; sub-frame samples give true motion blur
 */
import * as THREE from '../../vendor/three.module.min.js';
import { BEATS, CAMERA, COMPOSITION, PALETTE, TUNING, refToWorld } from '../config.js';
import { letterPose } from '../timeline.js';
import { HASH, NOISE } from './glsl.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform sampler2D uHeight;  // inflation height atlas (same layout)
uniform float uHMax;        // its encoded range (reference px)
uniform sampler2D uGlass;   // the reference's letter glass (sRGB), band of the frame
uniform sampler2D uAux;     // R: rebuilt weight, G: owning letter * 40 / 255
uniform vec4 uGlassRect;    // band (x0, y0, width, height), reference px
uniform float uIndex;       // this letter
uniform vec4 uRect;       // atlas uv rect (x0, y0, x1, y1), y down
uniform vec4 uBox;        // reference-pixel box (x0, y0, x1, y1), y down
uniform vec2 uTexel;      // atlas texel size
uniform float uSpread;    // encoded distance range (reference px)
uniform vec3 uRimCol;
uniform float uCyan;      // glass: 0 crimson (K A R), 1 cyan (E E M)
uniform float uAlpha;
uniform float uWeight;
uniform float uGlint;
uniform float uGlintPos;
uniform float uFlash;
uniform float uLive;      // flight energy: 1 while the letter travels, 0 once it has settled
uniform vec2 uTilt;       // the card's rotation (rx, ry): reflections slide with it
uniform float uDim;
uniform float uSheen;     // sheen band centre (reference px)
uniform float uSheenAmt;
uniform float uTime;
uniform float uSeed;
uniform float uBevel;     // bevel width (reference px)
varying vec2 vUv;
${HASH}
${NOISE}

// 16-bit distance in two channels (R high byte, G low byte), exact under bilinear filtering
float sdAt(vec2 uv) {
  vec2 t = texture2D(uAtlas, uv).rg;
  return ((t.x * 65280.0 + t.y * 255.0) / 65535.0 - 0.5) * 2.0 * uSpread;
}

// inflation height (reference px), same 16-bit encoding
float hAt(vec2 uv) {
  vec2 t = texture2D(uHeight, uv).rg;
  return (t.x * 65280.0 + t.y * 255.0) / 65535.0 * uHMax;
}

vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

// studio seen along a reflected direction r (x right, y up, z to the viewer): a ring light
// round the lens and a two-panel softbox overhead. Only lit while the letter travels.
vec3 studio(vec3 r, vec3 glassHi, float frr) {
  float rr = length(r.xy);
  vec2 dir = r.xy / max(rr, 1e-4);
  float dr = (rr - 0.84) / (0.028 + max(0.05, 1.5 * frr));
  float ring = exp(-dr * dr);
  vec3 rc = mix(mix(vec3(0.78, 0.55, 0.78) * 1.5, vec3(0.5, 0.78, 1.0) * 2.0, smoothstep(-0.5, 0.5, dir.x)),
                vec3(0.4, 0.87, 1.0) * 2.6, uCyan);
  rc = mix(rc, vec3(0.9, 0.97, 1.0) * 3.0, smoothstep(0.45, 0.95, dir.y) * 0.6);
  vec3 c = rc * ring;
  float sb = smoothstep(0.5, 0.72, r.y) * (1.0 - smoothstep(0.9, 0.965, r.y));
  c += mix(vec3(0.78, 0.92, 1.0), mix(vec3(0.75, 0.95, 1.0), glassHi, 0.3), uCyan) * sb * 1.9;
  return c;
}

void main() {
  vec2 L = vec2(vUv.x, 1.0 - vUv.y);
  vec2 uv = mix(uRect.xy, uRect.zw, L);
  vec2 p = mix(uBox.xy, uBox.zw, L);
  float d = sdAt(uv);                                   // + inside, reference px
  float fw = max(fwidth(d), 0.3);

  // ---- body: this letter's glass exactly as the reference shows it (edge glow included)
  vec2 guv = (p - uGlassRect.xy) / uGlassRect.zw;
  vec4 aux = texture2D(uAux, guv);
  float mine = 1.0 - smoothstep(0.3, 0.6, abs(aux.g * 6.375 - uIndex));
  float cover = mine * smoothstep(-8.5, -6.0, d);
  vec3 glass = toLinear(texture2D(uGlass, guv).rgb);
  float syn = aux.r;                                    // 0 = reference glass, 1 = rebuilt
  vec3 col = glass;
  vec3 glassHi = mix(vec3(1.0, 0.1, 0.16), vec3(0.12, 0.78, 1.0), uCyan);
  float sharp = 1.0 - smoothstep(1.6, 3.2, fw);         // detail finer than a pixel fades out

  // rebuilt glass lives like the rest: a slow liquid shimmer and suspended glitter
  if (syn > 0.004) {
    vec3 q = vec3(p.x * 0.0042, p.y * 0.003, uSeed + uTime * 0.03);
    float liquid = snoise(q + vec3(snoise(q * 1.7), snoise(q * 1.7 + 4.3), 0.0) * 0.5);
    col *= 1.0 + syn * 0.12 * liquid;
    float drift = smoothstep(-0.3, 0.7, snoise(vec3(p * 0.005, uSeed * 2.0 + 11.0)));
    float pc = mix(mix(0.03, 0.16, drift), mix(0.006, 0.035, drift), uCyan);
    float sz = max(0.55, 0.42 * fw);
    vec2 g = p / 4.0;
    vec2 base = floor(g) + step(0.5, fract(g)) - 1.0;
    float glit = 0.0;
    for (int j = 0; j < 4; j++) {
      vec2 cid = base + vec2(float(j - (j / 2) * 2), float(j / 2));
      vec4 hh = hash42(cid + uSeed * 17.0);
      if (hh.x < pc) {
        vec2 dp = (g - cid - 0.5 - (hh.yz - 0.5) * 0.6) * 4.0;
        float tw = 0.6 + 0.4 * sin(uTime * (1.5 + 4.0 * hh.w) + hh.y * 40.0);
        glit += exp(-dot(dp, dp) / (2.0 * sz * sz)) * (0.3 / (sz * sz)) * (0.2 + 1.6 * hh.w * hh.w * hh.w) * tw;
      }
    }
    col += mix(vec3(1.0, 0.95, 0.93), glassHi, 0.2) * glit * syn * smoothstep(4.0, 12.0, d) * mix(0.5, 1.0, sharp);
  }

  // ---- shape for the animated light: a quarter-round bevel framing an inflated face
  vec2 ex = vec2(uTexel.x * 1.5, 0.0);
  vec2 ey = vec2(0.0, uTexel.y * 1.5);
  vec2 gu = vec2(sdAt(uv + ex) - sdAt(uv - ex), sdAt(uv + ey) - sdAt(uv - ey));
  float glen = length(gu);
  gu = glen > 1e-4 ? gu / glen : vec2(0.0, 1.0);
  vec2 gs = vec2(gu.x, -gu.y);                          // inward, y up
  vec2 outN = -gs;
  float bevel = 1.0 - smoothstep(uBevel * 0.75, uBevel, d);
  vec3 lineCol = mix(vec3(0.8, 0.92, 1.0), uRimCol, 0.3);

  // ---- flight: studio reflections slide over the glass as the card turns and nears
  if (uLive > 0.002) {
    vec2 hg = vec2(hAt(uv + ex) - hAt(uv - ex), hAt(uv - ey) - hAt(uv + ey)) / 6.0;
    float m = length(hg);
    vec2 gF = m > 1e-4 ? hg / m : gs;
    float ub = 1.0 - clamp(d / uBevel, 0.0, 1.0);
    float sB = ub / sqrt(max(1.0 - ub * ub, 0.03));
    vec2 sv = gs * sB + gF * (0.12 * m);
    sv *= min(1.0, 5.5 / max(length(sv), 1e-4));
    vec3 n = normalize(vec3(-sv + vec2(uTilt.y, -uTilt.x) * 1.6, 1.0));
    vec3 r = vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0);
    vec3 env = studio(r, glassHi, fwidth(length(r.xy)));
    float F = mix(0.04, 0.45, bevel) + 0.4 * pow(1.0 - n.z, 3.0);
    vec3 Hk = normalize(vec3(-0.35, 0.55, 1.0) + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, Hk), 0.0), 120.0);
    col += (env * F * 0.7 + vec3(1.0) * spec * bevel) * uLive * step(0.0, d);
  }

  // word dimming while the swarm draws its energy
  col *= uDim;

  // travelling sheen on the finished word: it runs along the rims
  float sx = (p.x + p.y * 0.42 - uSheen) / 24.0;
  float sh = exp(-sx * sx) * uSheenAmt;
  float glum = dot(glass, vec3(0.2126, 0.7152, 0.0722));
  col += mix(lineCol, vec3(0.85, 0.95, 1.0), 0.5) * sh * (1.2 * bevel + 1.6 * glum) * step(0.0, d);

  // impact flash: white-hot rims, the glass lit from within, then it cools
  float rim = exp(-pow(max(d - 2.0, 0.0) / 6.0, 2.0)) * step(-1.0, d);
  col += (lineCol * rim * 2.2 + glass * 0.7 + glassHi * 0.08 * (1.0 - bevel)) * uFlash;

  vec3 outc = col * cover * uAlpha;

  // pre-stamp glint: a cold reflection running along the far-away letter's edge
  if (uGlint > 0.0) {
    float ed = d / (1.2 * fw + 0.6);
    float edge = exp(-ed * ed);
    float fc2 = smoothstep(0.3, 0.9, dot(outN, normalize(vec2(-0.45, 0.9))));
    float rn = ((p.x - uBox.x) / (uBox.z - uBox.x) + (p.y - uBox.y) / (uBox.w - uBox.y) * 0.6 - uGlintPos) / 0.05;
    float run = exp(-rn * rn);
    outc += mix(lineCol, vec3(1.0), 0.6) * edge * (0.02 + 2.4 * run) * fc2 * uGlint * 1.6;
  }
  gl_FragColor = vec4(outc * uWeight, 0.0);
}
`;

function smooth01(x) {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function createLetters(meta, atlasImage, heightImage, glassImage, auxImage, opts = {}) {
  const tex = (img, mip = false) => {
    const t = new THREE.Texture(img);
    t.flipY = false;
    t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = mip;
    t.needsUpdate = true;
    return t;
  };
  const atlas = tex(atlasImage);
  const heightTex = tex(heightImage);
  // mipmapped where the context allows it (WebGL2: non-power-of-two mipmaps), so a letter far
  // away in its flight is a filtered, not aliased, copy of the glass
  const glassTex = tex(glassImage, !!opts.mipmaps);
  if (opts.mipmaps && opts.anisotropy) glassTex.anisotropy = opts.anisotropy;
  const auxTex = tex(auxImage);
  const G = meta.glass;

  const group = new THREE.Group();
  const N = TUNING.letterMotionSamples;
  const D = CAMERA.distance;
  const shared = {
    uAtlas: { value: atlas },
    uHeight: { value: heightTex },
    uHMax: { value: meta.atlas.heightMax },
    uGlass: { value: glassTex },
    uAux: { value: auxTex },
    uGlassRect: { value: new THREE.Vector4(G.x0, G.y0, G.width, G.height) },
    uTexel: { value: new THREE.Vector2(1 / meta.atlas.width, 1 / meta.atlas.height) },
    uSpread: { value: meta.atlas.spread },
    uTime: { value: 0 },
    uDim: { value: 1 },
    uSheen: { value: -1000 },
    uSheenAmt: { value: 0 },
    uBevel: { value: TUNING.bevel },
  };

  const letters = meta.letters.map((L, i) => {
    const [bx0, by0, bx1, by1] = L.box;
    const w = (bx1 - bx0) / 1000;
    const h = (by1 - by0) / 1000;
    const [cx, cy] = refToWorld((bx0 + bx1) / 2, (by0 + by1) / 2);
    const geo = new THREE.PlaneGeometry(w, h);
    const rimCol = new THREE.Vector3(...PALETTE.letterRim[i].map(srgbToLinear));
    const samples = [];
    for (let k = 0; k < N; k++) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uRect: { value: new THREE.Vector4(...L.atlas) },
          uBox: { value: new THREE.Vector4(bx0, by0, bx1, by1) },
          uRimCol: { value: rimCol },
          uIndex: { value: i },
          uCyan: { value: i >= 3 ? 1 : 0 },
          uSeed: { value: i * 3.7 + 1.3 },
          uAlpha: { value: 0 },
          uWeight: { value: 0 },
          uGlint: { value: 0 },
          uGlintPos: { value: 0 },
          uFlash: { value: 0 },
          uLive: { value: 0 },
          uTilt: { value: new THREE.Vector2() },
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        extensions: { derivatives: true },
      });
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 20;
      mesh.visible = false;
      group.add(mesh);
      samples.push(mesh);
    }
    const reach = Math.max(...[[bx0, by0], [bx1, by0], [bx0, by1], [bx1, by1]].map(([x, y]) => Math.hypot(...refToWorld(x, y))));
    return { index: i, cx, cy, reach, samples };
  });

  const pose = {};
  const pose1 = {};
  const poseK = {};
  const shutter = TUNING.letterShutter;

  function placeSample(mesh, L, ps, weight, live) {
    // move along the view ray through the final anchor: same on-screen position,
    // perspective scale from depth
    const s = (D - ps.z) / D;
    mesh.position.set(L.cx * s + ps.ox + ps.vx, L.cy * s + ps.oy + ps.vy, ps.z);
    mesh.rotation.set(ps.rx, ps.ry, 0);
    const u = mesh.material.uniforms;
    u.uAlpha.value = ps.alpha;
    u.uFlash.value = ps.flash;
    u.uLive.value = live;
    u.uTilt.value.set(ps.rx, ps.ry);
    u.uWeight.value = weight;
    mesh.visible = true;
  }

  function update(state, t, view) {
    shared.uTime.value = t;
    shared.uDim.value = state.wordDim;
    shared.uSheen.value = state.wordSheen * (COMPOSITION.width + 600) - 300;
    shared.uSheenAmt.value = state.wordSheenAmt;
    for (const L of letters) {
      const i = L.index;
      letterPose(i, t, pose);
      for (const m of L.samples) m.visible = false;
      if (!pose.visible) continue;
      const a = t - BEATS.impacts[i];
      const moving = a > -BEATS.approach - shutter && a < 0.3;
      const glint = pose.glint;
      const glintPos = Math.min(1.4, Math.max(-0.4, (a + BEATS.glintLead) / (BEATS.glintLead - BEATS.approach + 0.08) * 1.8 - 0.4));
      // flight energy: the studio reflections ride the letter in and fade as it settles
      const live = a < -BEATS.approach ? 0 : 1 - smooth01((a + 0.02) / 0.3);
      if (!moving) {
        placeSample(L.samples[0], L, pose, 1, live);
        const u = L.samples[0].material.uniforms;
        u.uGlint.value = glint;
        u.uGlintPos.value = glintPos;
        continue;
      }
      // motion blur: integrate the pose over the shutter interval, with as many samples
      // as the letter's farthest edge needs to move smoothly (about one per 1.5 px), but no
      // more glass fragments (samples x quad pixels) than the engine's budget: adaptive
      // quality tightens it on slow devices, capture mode leaves it unbounded. Never fewer
      // than two while it moves: a budget set for a smaller canvas, or the overshoot at
      // impact, would otherwise leave one sharp copy stepping from frame to frame
      letterPose(i, t - shutter, pose1);
      const sNow = D / (D - pose.z);
      const sOpen = D / (D - (pose1.visible ? pose1.z : pose.z));
      const pxPerWorld = (view ? view.height : 1080) / (2 * 0.765);
      const travel = (Math.abs(sNow - sOpen) * L.reach + Math.hypot(pose.ox - pose1.ox + pose.vx - pose1.vx, pose.oy - pose1.oy + pose.vy - pose1.vy)) * pxPerWorld;
      const quad = L.samples[0].geometry.parameters;
      const quadPx = quad.width * quad.height * Math.max(sNow, sOpen) ** 2 * pxPerWorld * pxPerWorld;
      const budget = view && view.letterBudget > 0 ? view.letterBudget : Infinity;
      const want = Math.max(1, Math.min(N, Math.ceil(travel / 1.5)));
      const n = Math.max(Math.min(2, want), Math.min(want, Math.floor(budget / quadPx)));
      // stratified, deterministic jitter: leftover banding becomes grain
      const jit = Math.abs(Math.sin(t * 12.9898 + i * 78.233) * 43758.5453) % 1;
      for (let k = 0; k < n; k++) {
        const tk = t - ((k + jit) / n) * shutter;
        const pk = letterPose(i, tk, poseK);
        placeSample(L.samples[k], L, pk.visible ? pk : pose, 1 / n, live);
        const u = L.samples[k].material.uniforms;
        u.uGlint.value = glint;           // each sample carries 1/n of the glint
        u.uGlintPos.value = glintPos;
      }
    }
  }

  function dispose() {
    for (const L of letters) for (const m of L.samples) m.material.dispose();
    for (const L of letters) L.samples[0].geometry.dispose();
    atlas.dispose();
    heightTex.dispose();
    glassTex.dispose();
    auxTex.dispose();
  }

  return { group, update, dispose, atlas, letters };
}
