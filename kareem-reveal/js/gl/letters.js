/*
 * Typography engine: the six KAREEM letterforms as thick, inflated glass-metal
 * slabs rendered from a signed-distance atlas.
 *
 *  - geometry   one quad per letter covering its reference box; the normal is a
 *               quarter-round bevel of width uBevel driven by the distance-field
 *               gradient (mitred corners, as in the reference), blended into a
 *               gently domed face whose slope comes from a baked inflation height
 *  - material   coated glass: a ring-light environment whose reflection in the
 *               bevel draws the reference's double ice outline, a two-panel
 *               softbox above, fresnel F = mix(0.04, 0.45, bevel) + grazing term;
 *               the glass body takes its colour from a low-pass map of the
 *               reference's own letter faces (letters-tint.png, built offline),
 *               modulated by liquid noise, swirl lines, micro-grain and glitter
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
uniform sampler2D uTint;    // low-pass colour of the reference glass faces (sRGB, frame space)
uniform vec4 uRect;       // atlas uv rect (x0, y0, x1, y1), y down
uniform vec4 uBox;        // reference-pixel box (x0, y0, x1, y1), y down
uniform vec2 uTexel;      // atlas texel size
uniform float uSpread;    // encoded distance range (reference px)
uniform vec3 uRimCol;
uniform float uSide;      // 0 = left (crimson) ... 1 = right (cyan)
uniform float uCyan;      // glass: 0 crimson (K A R), 1 cyan (E E M)
uniform float uAlpha;
uniform float uWeight;
uniform float uGlint;
uniform float uGlintPos;
uniform float uFlash;
uniform float uDim;
uniform float uSheen;     // sheen band centre (reference px)
uniform float uSheenAmt;
uniform float uTime;
uniform float uSeed;
uniform float uBevel;     // bevel width (reference px)
float uRingVar = 1.0;     // set per fragment: the ring's brightness wanders along the outline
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

// studio environment seen along a reflected direction r (x right, y up, z to the viewer).
// A ring light round the lens draws the reference's double outline: the quarter-round
// bevel reflects it twice, once where the rim is steep and once where it flattens out.
// Between and inside the two beads the studio is dark, so the rim reads as glass.
vec3 studio(vec3 r, vec3 glassHi, float frr, out float ringOut) {
  float rr = length(r.xy);
  vec2 dir = r.xy / max(rr, 1e-4);
  // flat-topped beads with crisp shoulders, antialiased by the reflection's own footprint
  float ring = 1.0 - smoothstep(0.028, 0.028 + max(0.05, 1.5 * frr), abs(rr - 0.84));
  float right = smoothstep(-0.5, 0.5, dir.x);
  // cyan glass: ice-cyan all round; crimson glass: lavender-ice, warmed by the crimson key
  // on its left flanks and cold on the right
  vec3 cyanRing = vec3(0.4, 0.87, 1.0) * 2.6;
  vec3 redRing = mix(vec3(0.78, 0.55, 0.78) * 1.5, vec3(0.5, 0.78, 1.0) * 2.0, right);
  vec3 rc = mix(redRing, cyanRing, uCyan);
  rc = mix(rc, vec3(max(rc.r, max(rc.g, rc.b))), 0.3);          // white-hot cores
  // overhead the ring and the softbox burn white
  rc = mix(rc, vec3(0.9, 0.97, 1.0) * 3.0, smoothstep(0.45, 0.95, dir.y) * 0.6);
  float ri = mix(0.8, 1.0, smoothstep(-0.9, 0.1, dir.y)) * uRingVar;   // dimmer underneath, uneven along the rim
  ringOut = ring * ri;
  vec3 c = rc * ring * ri;
  // the overhead softbox: two panels either side of a dark zenith seam, so the letter
  // tops read as curved glass rather than a painted band
  float sb = smoothstep(0.5, 0.72, r.y) * (1.0 - smoothstep(0.9, 0.965, r.y)) + 0.35 * smoothstep(0.985, 0.998, r.y);
  c += mix(vec3(0.78, 0.92, 1.0), mix(vec3(0.75, 0.95, 1.0), glassHi, 0.3), uCyan) * sb * 1.9;
  // dim glass-coloured ambience (the tinted rim between the beads)
  c += mix(vec3(1.0, 0.05, 0.35) * 0.03, glassHi * 0.12, uCyan);
  return c;
}

void main() {
  vec2 L = vec2(vUv.x, 1.0 - vUv.y);
  vec2 uv = mix(uRect.xy, uRect.zw, L);
  vec2 p = mix(uBox.xy, uBox.zw, L);
  float d = sdAt(uv);                                   // + inside, reference px
  float fw = max(fwidth(d), 0.3);
  float cover = clamp(d / fw + 0.5, 0.0, 1.0);

  // distance-field gradient -> inward direction (y up): exact along the outline
  vec2 ex = vec2(uTexel.x * 1.5, 0.0);
  vec2 ey = vec2(0.0, uTexel.y * 1.5);
  vec2 gu = vec2(sdAt(uv + ex) - sdAt(uv - ex), sdAt(uv + ey) - sdAt(uv - ey));
  float glen = length(gu);
  gu = glen > 1e-4 ? gu / glen : vec2(0.0, 1.0);
  vec2 gs = vec2(gu.x, -gu.y);
  vec2 outN = -gs;                                      // outward direction

  // baked inflation (Poisson pillow): smooth through corners, stroke ends and junctions
  vec2 hg = vec2(hAt(uv + ex) - hAt(uv - ex), hAt(uv - ey) - hAt(uv + ey)) / 6.0;   // dH / px, y up
  float m = length(hg);
  vec2 gF = m > 1e-4 ? hg / m : gs;

  // ---- shape: a quarter-round glass bevel (uBevel px) frames a gently domed face;
  // the bevel follows the outline, so its corners mitre like the reference's frames
  float ub = 1.0 - clamp(d / uBevel, 0.0, 1.0);
  float sB = ub / sqrt(max(1.0 - ub * ub, 0.03));
  vec2 sv = gs * sB + gF * (0.12 * m);
  sv *= min(1.0, 5.5 / max(length(sv), 1e-4));
  vec3 n = normalize(vec3(-sv, 1.0));
  vec3 r = vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0);   // reflect(-view, n)
  float bevel = 1.0 - smoothstep(uBevel * 0.75, uBevel, d);
  float face = smoothstep(uBevel * 0.8, uBevel * 1.3, d);

  // ---- body: tinted glass (calibrated reference colours, vertical gradient)
  // the reference's own glass colour, low-passed (filled behind the figure)
  vec3 core = pow(texture2D(uTint, p / vec2(${COMPOSITION.width}.0, ${COMPOSITION.height}.0)).rgb, vec3(2.2));
  vec3 glassHi = mix(vec3(1.0, 0.1, 0.16), vec3(0.12, 0.78, 1.0), uCyan);
  // marbled liquid suspended in the glass (domain-warped noise)
  vec3 q = vec3(p.x * 0.0042, p.y * 0.003, uSeed + uTime * 0.03);
  float w1 = snoise(q * 1.7 + vec3(0.0, 0.0, 3.1));
  float w2 = snoise(q * 1.7 + vec3(4.3, 1.7, 7.7));
  vec3 qw = q + vec3(w1, w2, 0.0) * 0.5;
  float n1 = snoise(qw);
  float n2 = snoise(qw * vec3(4.0, 4.0, 1.0) + vec3(5.2, 1.3, 0.0));
  float liquid = 0.5 + 0.5 * n1;
  // thin bright swirl lines where the liquid folds (strong in the bright cyan glass)
  float swirl = pow(1.0 - abs(n2), 8.0);
  // detail finer than a screen pixel fades out instead of shimmering
  float sharp = 1.0 - smoothstep(1.6, 3.2, fw);
  // the bevel refracts the light away: a dark band inside the double outline
  float mg = snoise(vec3(p * 0.3, uSeed + 5.0));
  vec3 body = core * mix(0.3, 1.0, face) * mix(0.86, 1.14, liquid) * (1.0 + 0.08 * mg * sharp * face);
  float coreLum = dot(core, vec3(0.2126, 0.7152, 0.0722));
  body += mix(glassHi, vec3(1.0), 0.35) * swirl * face * mix(0.03, 0.07, uCyan) * smoothstep(0.01, 0.15, coreLum);

  // ---- reflections: coated glass, strongly reflective across the bevel
  float ringL;
  uRingVar = 0.6 + 0.55 * smoothstep(-0.6, 0.6, snoise(vec3(p * 0.008, uSeed * 3.0 + 1.7)));
  vec3 env = studio(r, glassHi, fwidth(length(r.xy)), ringL);
  float F = mix(0.04, 0.45, bevel) + 0.4 * pow(1.0 - n.z, 3.0);
  vec3 col = body * (1.0 - 0.5 * F) + env * F;
  ringL *= F;

  // ---- specular glints from a top-left key light
  vec3 H = normalize(vec3(-0.35, 0.55, 1.0) + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, H), 0.0), 120.0);
  col += vec3(1.0) * spec * 1.1 * bevel;

  // glitter: tiny metallic flakes suspended in the glass, gathered in drifts (dense in the
  // crimson glass, as in the reference); never thinner than a screen pixel
  float drift = smoothstep(-0.3, 0.7, snoise(vec3(p * 0.005, uSeed * 2.0 + 11.0)));
  float pc = mix(mix(0.03, 0.2, drift), mix(0.006, 0.04, drift), uCyan);
  float sz = max(0.55, 0.42 * fw);
  vec2 g = p / 4.0;
  vec2 base = floor(g) + step(0.5, fract(g)) - 1.0;      // the 2 x 2 cells around this texel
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
  col += mix(vec3(1.0, 0.95, 0.93), glassHi, 0.2) * glit * face * mix(0.6, 1.0, sharp);

  // the crimson glass keeps its saturation under the cold studio light (the
  // reference reds are nearly pure; highlights above ~0.35 stay neutral)
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float satK = (1.0 - uCyan) * 0.45 * (1.0 - smoothstep(0.12, 0.35, lum));
  col = max(mix(vec3(lum), col, 1.0 + satK), 0.0);

  // word dimming while the swarm draws its energy
  col *= uDim;

  // travelling sheen on the finished word: it runs along the rim
  vec3 lineCol = mix(vec3(0.8, 0.92, 1.0), uRimCol, 0.3);
  float sh = exp(-pow((p.x + p.y * 0.42 - uSheen) / 24.0, 2.0)) * uSheenAmt;
  col += mix(lineCol, vec3(0.85, 0.95, 1.0), 0.5) * sh * (1.4 * bevel * F + 2.2 * ringL);

  // impact flash: white-hot rims, then the glass cools
  col += (lineCol * ringL * 2.6 + env * F * 0.6 + core * 0.6 + glassHi * 0.12 * face) * uFlash;

  float body01 = cover * uAlpha;
  vec3 outc = col * body01;

  // pre-stamp glint: a cold reflection running along the far-away letter's edge
  if (uGlint > 0.0) {
    float edge = exp(-pow(d / (1.2 * fw + 0.6), 2.0));
    float fc2 = smoothstep(0.3, 0.9, dot(outN, normalize(vec2(-0.45, 0.9))));
    float run = exp(-pow(((p.x - uBox.x) / (uBox.z - uBox.x) + (p.y - uBox.y) / (uBox.w - uBox.y) * 0.6 - uGlintPos) / 0.05, 2.0));
    outc += mix(lineCol, vec3(1.0), 0.6) * edge * (0.02 + 2.4 * run) * fc2 * uGlint * 1.6;
  }
  gl_FragColor = vec4(outc * uWeight, 0.0);
}
`;

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function createLetters(meta, atlasImage, heightImage, tintImage) {
  const tex = (img) => {
    const t = new THREE.Texture(img);
    t.flipY = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  const atlas = tex(atlasImage);
  const heightTex = tex(heightImage);
  const tintTex = tex(tintImage);

  const group = new THREE.Group();
  const N = TUNING.letterMotionSamples;
  const D = CAMERA.distance;
  const shared = {
    uAtlas: { value: atlas },
    uHeight: { value: heightTex },
    uHMax: { value: meta.atlas.heightMax },
    uTint: { value: tintTex },
    uTexel: { value: new THREE.Vector2(1 / meta.atlas.width, 1 / meta.atlas.height) },
    uSpread: { value: meta.atlas.spread },
    uTime: { value: 0 },
    uDim: { value: 1 },
    uSheen: { value: -1000 },
    uSheenAmt: { value: 0 },
    uBevel: { value: meta.tint ? meta.tint.bevel : TUNING.bevel },
  };

  const letters = meta.letters.map((L, i) => {
    const [bx0, by0, bx1, by1] = L.box;
    const w = (bx1 - bx0) / 1000;
    const h = (by1 - by0) / 1000;
    const [cx, cy] = refToWorld((bx0 + bx1) / 2, (by0 + by1) / 2);
    const geo = new THREE.PlaneGeometry(w, h);
    const side = (L.center[0] - 255) / (2426 - 255);
    const rimCol = new THREE.Vector3(...PALETTE.letterRim[i].map(srgbToLinear));
    const samples = [];
    for (let k = 0; k < N; k++) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uRect: { value: new THREE.Vector4(...L.atlas) },
          uBox: { value: new THREE.Vector4(bx0, by0, bx1, by1) },
          uRimCol: { value: rimCol },
          uSide: { value: side },
          uCyan: { value: i >= 3 ? 1 : 0 },
          uSeed: { value: i * 3.7 + 1.3 },
          uAlpha: { value: 0 },
          uWeight: { value: 0 },
          uGlint: { value: 0 },
          uGlintPos: { value: 0 },
          uFlash: { value: 0 },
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

  function placeSample(mesh, L, ps, weight) {
    // move along the view ray through the final anchor: same on-screen position,
    // perspective scale from depth
    const s = (D - ps.z) / D;
    mesh.position.set(L.cx * s + ps.ox + ps.vx, L.cy * s + ps.oy + ps.vy, ps.z);
    mesh.rotation.set(ps.rx, ps.ry, 0);
    const u = mesh.material.uniforms;
    u.uAlpha.value = ps.alpha;
    u.uFlash.value = ps.flash;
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
      if (!moving) {
        placeSample(L.samples[0], L, pose, 1);
        const u = L.samples[0].material.uniforms;
        u.uGlint.value = glint;
        u.uGlintPos.value = glintPos;
        continue;
      }
      // motion blur: integrate the pose over the shutter interval, with as many samples
      // as the letter's farthest edge needs to move smoothly (about one per 1.5 px)
      letterPose(i, t - shutter, pose1);
      const sNow = D / (D - pose.z);
      const sOpen = D / (D - (pose1.visible ? pose1.z : pose.z));
      const pxPerWorld = (view ? view.height : 1080) / (2 * 0.765);
      const travel = (Math.abs(sNow - sOpen) * L.reach + Math.hypot(pose.ox - pose1.ox + pose.vx - pose1.vx, pose.oy - pose1.oy + pose.vy - pose1.vy)) * pxPerWorld;
      const n = Math.max(1, Math.min(N, Math.ceil(travel / 1.5)));
      // stratified, deterministic jitter: leftover banding becomes grain
      const jit = Math.abs(Math.sin(t * 12.9898 + i * 78.233) * 43758.5453) % 1;
      for (let k = 0; k < n; k++) {
        const tk = t - ((k + jit) / n) * shutter;
        const pk = letterPose(i, tk, poseK);
        placeSample(L.samples[k], L, pk.visible ? pk : pose, 1 / n);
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
    tintTex.dispose();
  }

  return { group, update, dispose, atlas, letters };
}
