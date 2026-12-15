/*
 * Typography engine: the six KAREEM letterforms as thick, inflated glass-metal
 * slabs rendered from a signed-distance atlas.
 *
 *  - geometry   one quad per letter covering its reference box; the shader turns
 *               the distance field into a rounded bevel, an inner ridge line and a
 *               gently domed face (analytic normals)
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
uniform vec4 uRect;       // atlas uv rect (x0, y0, x1, y1), y down
uniform vec4 uBox;        // reference-pixel box (x0, y0, x1, y1), y down
uniform vec2 uTexel;      // atlas texel size
uniform float uSpread;    // encoded distance range (reference px)
uniform vec3 uBodyTop;    // glass body colour (linear), top / middle / bottom
uniform vec3 uBodyMid;
uniform vec3 uBodyBot;
uniform vec3 uRimCol;
uniform float uSide;      // 0 = left (crimson) ... 1 = right (cyan)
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
uniform float uBevel;
varying vec2 vUv;
${NOISE}

// 16-bit distance in two channels (R high byte, G low byte), exact under bilinear filtering
float sdAt(vec2 uv) {
  vec2 t = texture2D(uAtlas, uv).rg;
  return ((t.x * 65280.0 + t.y * 255.0) / 65535.0 - 0.5) * 2.0 * uSpread;
}

// studio environment seen along a reflected direction r (x right, y up, z to the viewer)
vec3 studio(vec3 r, vec3 tint) {
  vec3 red = vec3(1.0, 0.03, 0.06);
  vec3 cyan = vec3(0.04, 0.6, 1.0);
  vec3 ice = vec3(0.8, 0.92, 1.0);
  vec3 c = vec3(0.0);
  // large softbox overhead: the bright band along the top of horizontal strokes
  c += ice * smoothstep(0.88, 0.97, r.y) * 1.4;
  // tall strip lights either side: the highlight lines running along every stroke
  float v = smoothstep(-0.95, -0.35, r.y) * (1.0 - smoothstep(0.55, 0.8, r.y));
  float sl = exp(-pow((r.x + 0.84) / 0.05, 2.0)) * v;
  float sr = exp(-pow((r.x - 0.84) / 0.05, 2.0)) * v;
  c += mix(mix(vec3(1.0, 0.22, 0.32), tint, 0.6), ice, uSide) * sl * 16.0;
  c += mix(ice, mix(vec3(0.55, 0.95, 1.0), tint, 0.45), uSide) * sr * 16.0;
  // coloured key lights: crimson from the left, cyan from the right
  c += red * smoothstep(0.25, 0.95, -r.x) * mix(1.5, 0.25, uSide);
  c += cyan * smoothstep(0.25, 0.95, r.x) * mix(0.25, 1.5, uSide);
  // floor bounce
  c += mix(red, cyan, uSide) * smoothstep(0.45, 0.95, -r.y) * 0.5;
  return c;
}

void main() {
  vec2 L = vec2(vUv.x, 1.0 - vUv.y);
  vec2 uv = mix(uRect.xy, uRect.zw, L);
  vec2 p = mix(uBox.xy, uBox.zw, L);
  float d = sdAt(uv);                                   // + inside, reference px
  float fw = max(fwidth(d), 0.3);
  float cover = clamp(d / fw + 0.5, 0.0, 1.0);

  // distance-field gradient -> inward direction (atlas uv, and y up for shading)
  vec2 ex = vec2(uTexel.x * 1.5, 0.0);
  vec2 ey = vec2(0.0, uTexel.y * 1.5);
  vec2 gu = vec2(sdAt(uv + ex) - sdAt(uv - ex), sdAt(uv + ey) - sdAt(uv - ey));
  // plus a wide, diagonal pair: rounds the mitre creases of the traced corners
  vec2 e2 = uTexel * 5.0;
  vec2 e3 = vec2(e2.x, -e2.y);
  float da1 = sdAt(uv + e2) - sdAt(uv - e2);
  float da2 = sdAt(uv + e3) - sdAt(uv - e3);
  gu += 0.3 * 0.7071 * vec2(da1 + da2, da1 - da2) * (1.5 / 5.0);
  float glen = length(gu);
  gu = glen > 1e-4 ? gu / glen : vec2(0.0, 1.0);
  vec2 g = vec2(gu.x, -gu.y);
  vec2 outN = -g;                                       // outward direction

  // ---- local stroke half-width: march inward to the medial axis; the distance
  // field is a tent across a stroke, so the two highest samples give its peak
  const float STEP = 11.0;                              // reference px
  vec2 stepUV = gu * STEP * 0.5 * uTexel;               // atlas: 0.5 texels per px
  float best = d, before = -1e3, after = -1e3, last = d;
  bool fresh = false;
  for (int k = 1; k <= 9; k++) {
    float cur = sdAt(uv + stepUV * float(k));
    if (cur > best) { before = last; best = cur; fresh = true; after = -1e3; }
    else if (fresh) { after = cur; fresh = false; }
    last = cur;
  }
  float nb = max(before, after);
  float wHalf = nb > -1e2 ? clamp(0.5 * (best + nb + STEP), best, best + 0.5 * STEP) : best;
  wHalf = max(wHalf, 14.0);

  // ---- profile: a rounded glass tube across the whole stroke, with a lip and a
  // shallow groove just inside the silhouette
  float sN = clamp(d / wHalf, 0.0, 1.0);                // 0 silhouette .. 1 medial axis
  float x = 1.0 - sN;
  float slope = 0.9 * x / sqrt(max(1.0 - x * x, 0.03));
  // (thin features widen with the screen-space footprint so they never alias)
  float lz = (d - 9.0) / (2.6 + 1.2 * fw);
  slope += -1.2 * lz * exp(-lz * lz);
  slope = clamp(slope, -5.0, 5.0);
  vec3 n = normalize(vec3(-g * slope, 1.0));
  vec3 r = vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0);   // reflect(-view, n)
  float fres = 0.05 + 0.95 * pow(1.0 - n.z, 3.0);

  // ---- body: tinted glass seen through the tube (vertical gradient of the reference)
  float vy = clamp((uBox.w - 100.0 - p.y) / (uBox.w - uBox.y - 200.0), 0.0, 1.0);   // 0 bottom -> 1 top
  vec3 core = vy < 0.5 ? mix(uBodyBot, uBodyMid, smoothstep(0.0, 0.5, vy)) : mix(uBodyMid, uBodyTop, smoothstep(0.5, 1.0, vy));
  vec3 q = vec3(p.x * 0.0068, p.y * 0.0015, uSeed + uTime * 0.04);
  float w1 = snoise(q * 1.5 + vec3(0.0, 0.0, 3.1));
  float n1 = snoise(q + vec3(w1 * 0.5, w1 * 0.2, 0.0));
  float n2 = snoise(q * vec3(1.6, 1.1, 1.0) + vec3(5.2, 1.3, 0.0) + n1 * 0.35);
  float liquid = 0.5 + 0.5 * n1;
  float caustic = pow(1.0 - abs(n2), 8.0);
  // refraction through the tube: light gathers towards the axis, the flanks run dark,
  // and the liquid bends the bands
  float band = 0.5 + 0.5 * cos(6.2831853 * (sN * 0.9 + 0.22 * n1));
  float thick = smoothstep(0.0, 0.85, sN);
  vec3 body = core * (0.3 + 0.85 * thick) * mix(0.72, 1.32, liquid) * mix(0.75, 1.18, band);
  body += mix(core * 2.0, vec3(0.5, 0.1, 0.2) * (1.0 - uSide) + vec3(0.25, 0.75, 0.85) * uSide, 0.5) * caustic * 0.3 * thick;

  // ---- reflections of the studio
  vec3 tint = core * 2.2 + 0.1;
  vec3 env = studio(r, tint);
  vec3 col = body * 0.95 * (1.0 - 0.6 * fres) + env * fres;
  // light from the strips scattered inside the glass: vivid bands of the glass
  // colour flanking every highlight streak
  float vwin = smoothstep(-0.95, -0.35, r.y) * (1.0 - smoothstep(0.55, 0.8, r.y));
  float scatter = exp(-pow((r.x + 0.84) / 0.24, 2.0)) + exp(-pow((r.x - 0.84) / 0.24, 2.0));
  col += core * scatter * vwin * mix(0.85, 1.25, uSide);

  // ---- rim: a crisp cool line on the silhouette and a second one on the lip crest
  float rimLine = exp(-max(d, 0.0) / (1.0 + 0.7 * fw));
  float lipW = 1.8 + 1.4 * fw;
  float lipLine = exp(-pow((d - 6.0) / lipW, 2.0)) * (1.8 / lipW);
  vec3 lineCol = mix(vec3(0.78, 0.88, 1.0), uRimCol, 0.3);
  float facing = 0.35 + 0.65 * smoothstep(-0.6, 0.9, outN.y + 0.35 * abs(outN.x));
  col += lineCol * (rimLine * 0.5 + lipLine * 0.32) * facing;

  // ---- specular glints from a top-left key light
  vec3 H = normalize(vec3(-0.3, 0.6, 1.0) + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, H), 0.0), 600.0);
  col += vec3(1.0) * spec * 0.5;

  // sparkling inclusions (tiny metallic flakes suspended in the glass)
  vec2 cell = floor(p / 7.0);
  float fl = fract(sin(dot(cell, vec2(12.9898, 78.233)) + uSeed) * 43758.5453);
  if (fl > 0.994) {
    vec2 fc = fract(p / 7.0) - 0.5;
    col += vec3(1.0) * exp(-dot(fc, fc) * 40.0) * 0.8 * thick;
  }

  // the crimson glass keeps its saturation under the cold studio light (the
  // reference reds are nearly pure; highlights above ~0.35 stay neutral)
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float satK = (1.0 - uSide) * 0.45 * (1.0 - smoothstep(0.12, 0.35, lum));
  col = max(mix(vec3(lum), col, 1.0 + satK), 0.0);

  // word dimming while the swarm draws its energy
  col *= uDim;

  // travelling sheen on the finished word
  float sh = exp(-pow((p.x + p.y * 0.42 - uSheen) / 55.0, 2.0)) * uSheenAmt;
  col += (lineCol * 0.7 + core * 0.6) * sh * (0.08 + 1.3 * fres + 0.5 * caustic + 0.5 * rimLine);

  // impact flash: white-hot edges, then the glass cools
  col += (lineCol * (rimLine * 2.4 + lipLine * 1.2) + env * fres * 0.8 + core * 0.2) * uFlash;

  float body01 = cover * uAlpha;
  vec3 outc = col * body01;

  // pre-stamp glint: a cold reflection running along the far-away letter's edge
  if (uGlint > 0.0) {
    float edge = exp(-pow(d / (1.2 * fw + 0.6), 2.0));
    float run = exp(-pow(((p.x - uBox.x) / (uBox.z - uBox.x) + (p.y - uBox.y) / (uBox.w - uBox.y) * 0.6 - uGlintPos) / 0.12, 2.0));
    outc += mix(lineCol, vec3(1.0), 0.6) * edge * (0.25 + 1.6 * run) * uGlint * 1.6;
  }
  gl_FragColor = vec4(outc * uWeight, 0.0);
}
`;

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function createLetters(meta, atlasImage) {
  const atlas = new THREE.Texture(atlasImage);
  atlas.flipY = false;
  atlas.minFilter = THREE.LinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = false;
  atlas.needsUpdate = true;

  const group = new THREE.Group();
  const N = TUNING.letterMotionSamples;
  const D = CAMERA.distance;
  const shared = {
    uAtlas: { value: atlas },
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
    return { index: i, cx, cy, samples };
  });

  const pose = {};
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

  function update(state, t) {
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
      // motion blur: integrate the pose over the shutter interval
      for (let k = 0; k < N; k++) {
        const tk = t - ((k + 0.5) / N) * shutter;
        const pk = letterPose(i, tk, {});
        placeSample(L.samples[k], L, pk.visible ? pk : pose, 1 / N);
        const u = L.samples[k].material.uniforms;
        u.uGlint.value = k === 0 ? glint : 0;
        u.uGlintPos.value = glintPos;
      }
    }
  }

  return { group, update, atlas, letters };
}
