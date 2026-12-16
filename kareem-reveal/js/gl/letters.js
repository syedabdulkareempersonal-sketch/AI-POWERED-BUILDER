/*
 * Typography engine: the six KAREEM letterforms as thick, inflated glass-metal
 * slabs rendered from a signed-distance atlas.
 *
 *  - geometry   one quad per letter covering its reference box; normals come from a
 *               baked inflation height (a Poisson 'pillow': a circular tube across
 *               every stroke, rounded at stroke ends and junctions), with a lip and a
 *               shallow groove along the silhouette from the distance field
 *  - material   studio reflections (crimson key left, cyan key right, white
 *               softbox above), fresnel rim, liquid interior with caustic streaks,
 *               calibrated per letter against the reference colours
 *  - stamping   each letter flies along its own view ray (fixed on-screen anchor,
 *               growing with perspective), so it lands exactly on its final
 *               coordinates; sub-frame samples give true motion blur
 */
import * as THREE from '../../vendor/three.module.min.js';
import { BEATS, CAMERA, COMPOSITION, PALETTE, TUNING, refToWorld } from '../config.js';
import { letterPose } from '../timeline.js';
import { NOISE } from './glsl.js';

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
uniform vec4 uRect;       // atlas uv rect (x0, y0, x1, y1), y down
uniform vec4 uBox;        // reference-pixel box (x0, y0, x1, y1), y down
uniform vec2 uTexel;      // atlas texel size
uniform float uSpread;    // encoded distance range (reference px)
uniform vec3 uBodyTop;    // glass body colour (linear), top / middle / bottom
uniform vec3 uBodyMid;
uniform vec3 uBodyBot;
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
varying vec2 vUv;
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
vec3 studio(vec3 r, vec3 glassHi, out float ringOut) {
  vec3 ice = vec3(0.72, 0.9, 1.0);
  vec3 red = vec3(1.0, 0.08, 0.16);
  vec3 cyan = vec3(0.2, 0.78, 1.0);
  float rr = length(r.xy);
  vec2 dir = r.xy / max(rr, 1e-4);
  float ring = exp(-pow((rr - 0.84) / 0.07, 2.0));
  // ice-cyan, warmed toward pink on the left flanks of the crimson glass, white overhead
  float right = smoothstep(-0.5, 0.5, dir.x);
  vec3 lft = mix(vec3(1.0, 0.5, 0.66), ice, 0.25 + 0.75 * uCyan);
  vec3 rc = mix(lft, mix(ice, glassHi, 0.25 * uCyan), right);
  rc = mix(rc, vec3(0.92, 0.97, 1.0), smoothstep(0.4, 0.95, dir.y));
  float ri = mix(0.75, 1.0, smoothstep(-0.9, 0.1, dir.y));      // a little dimmer underneath
  ringOut = ring * ri;
  vec3 c = rc * ring * ri * 4.2;
  // the overhead softbox: broad white reflections along every letter top
  c += ice * smoothstep(0.5, 0.86, r.y) * 1.9;
  // coloured key lights: crimson from the left, cyan from the right
  c += red * smoothstep(0.3, 0.95, -r.x) * mix(0.3, 0.06, uSide);
  c += cyan * smoothstep(0.3, 0.95, r.x) * mix(0.06, 0.3, uSide);
  // floor bounce
  c += mix(red, cyan, uSide) * smoothstep(0.55, 0.95, -r.y) * 0.12;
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
  float sN = 1.0 - m / sqrt(1.0 + m * m);               // 0 silhouette .. 1 stroke axis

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
  float vy = clamp((uBox.w - 100.0 - p.y) / (uBox.w - uBox.y - 200.0), 0.0, 1.0);   // 0 bottom -> 1 top
  vec3 core = vy < 0.5 ? mix(uBodyBot, uBodyMid, smoothstep(0.0, 0.5, vy)) : mix(uBodyMid, uBodyTop, smoothstep(0.5, 1.0, vy));
  vec3 glassHi = mix(vec3(1.0, 0.1, 0.16), vec3(0.12, 0.78, 1.0), uCyan);
  // marbled liquid suspended in the glass (domain-warped noise)
  vec3 q = vec3(p.x * 0.0042, p.y * 0.003, uSeed + uTime * 0.03);
  float w1 = snoise(q * 1.7 + vec3(0.0, 0.0, 3.1));
  float w2 = snoise(q * 1.7 + vec3(4.3, 1.7, 7.7));
  vec3 qw = q + vec3(w1, w2, 0.0) * 0.5;
  float n1 = snoise(qw);
  float n2 = snoise(qw * vec3(2.3, 2.3, 1.0) + vec3(5.2, 1.3, 0.0));
  float liquid = 0.5 + 0.5 * n1;
  float caustic = pow(1.0 - abs(n2), 9.0);
  // the bevel refracts the light away (a dark band inside the double outline); the
  // stroke axis focuses it like a cylindrical lens (strongly in the cyan glass)
  float axis = smoothstep(0.45, 1.0, sN);
  vec3 body = core * mix(0.4, 1.0, face) * mix(0.62, 1.38, liquid) * mix(0.9 + 0.2 * axis, 0.66 + 0.8 * axis, uCyan);
  body += glassHi * caustic * mix(0.05, 0.16, uCyan) * face;

  // ---- reflections: coated glass, strongly reflective across the bevel
  float ringL;
  vec3 env = studio(r, glassHi, ringL);
  float F = mix(0.04, 0.45, bevel) + 0.4 * pow(1.0 - n.z, 3.0);
  vec3 col = body * (1.0 - 0.5 * F) + env * F;
  ringL *= F;

  // ---- specular glints from a top-left key light
  vec3 H = normalize(vec3(-0.35, 0.55, 1.0) + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, H), 0.0), 120.0);
  col += vec3(1.0) * spec * 1.1 * bevel;

  // sparkling inclusions: tiny metallic flakes suspended in the glass, in drifts
  vec2 cell = floor(p / 6.0);
  vec2 hc = fract(sin(vec2(dot(cell, vec2(12.9898, 78.233)), dot(cell, vec2(39.35, 11.71))) + uSeed) * 43758.5453);
  float drift = smoothstep(-0.2, 0.8, snoise(vec3(p * 0.006, uSeed * 2.0 + 11.0)));
  if (hc.x > mix(0.996, 0.962, drift)) {
    vec2 fc = fract(p / 6.0) - 0.5 - (hc - 0.5) * 0.5;
    float tw = 0.55 + 0.45 * sin(uTime * (2.0 + 5.0 * hc.y) + hc.x * 40.0);
    col += vec3(1.0, 0.97, 0.95) * exp(-dot(fc, fc) * 55.0) * (0.25 + 1.1 * hc.y * hc.y) * tw * face;
  }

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
  col += (lineCol * ringL * 5.0 + env * F * 0.8 + core * 0.25) * uFlash;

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

export function createLetters(meta, atlasImage, heightImage) {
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

  const group = new THREE.Group();
  const N = TUNING.letterMotionSamples;
  const D = CAMERA.distance;
  const shared = {
    uAtlas: { value: atlas },
    uHeight: { value: heightTex },
    uHMax: { value: meta.atlas.heightMax },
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
    const side = (L.center[0] - 255) / (2426 - 255);
    // calibrated interior: reference core colour (linear) lifted for an emissive body
    const lin3 = (c) => new THREE.Vector3(...c.map(srgbToLinear));
    const [bt, bm, bb] = PALETTE.letterBody[i];
    const bodyTop = lin3(bt);
    const bodyMid = lin3(bm);
    const bodyBot = lin3(bb);
    const rimCol = new THREE.Vector3(...PALETTE.letterRim[i].map(srgbToLinear));
    const samples = [];
    for (let k = 0; k < N; k++) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uRect: { value: new THREE.Vector4(...L.atlas) },
          uBox: { value: new THREE.Vector4(bx0, by0, bx1, by1) },
          uBodyTop: { value: bodyTop },
          uBodyMid: { value: bodyMid },
          uBodyBot: { value: bodyBot },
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

  return { group, update, atlas, letters };
}
