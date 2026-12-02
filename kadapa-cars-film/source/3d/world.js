// Environments: sky + PMREM, terrain, roads, scatter, and the five sets (E1..E5).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { clamp, lerp, smoothstep } from './car.js';

// ---------------- deterministic noise ----------------
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
export function fbm(x, y, oct = 5, lac = 2.0, gain = 0.5) { let a = 0.5, f = 1, s = 0, n = 0; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + i * 17.1, y * f - i * 9.7); n += a; a *= gain; f *= lac; } return s / n; }

// ---------------- sky ----------------
const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position,1.0)).xyz - cameraPosition); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FS = `
precision highp float; varying vec3 vDir;
uniform vec3 zenith, horizon, ground, sunColor, sunDir, cloudColor; uniform float sunSize, sunGlow, cloudAmount, cloudHeight, haze, exposure, time;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s += a*noise(p); p = p*2.03 + vec2(1.7,9.2); a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float y = d.y;
  float t = pow(clamp(y, 0.0, 1.0), 0.45);
  vec3 col = mix(horizon, zenith, t);
  if (y < 0.0) col = mix(horizon, ground, pow(clamp(-y*3.0, 0.0, 1.0), 0.5));
  float cosA = dot(d, sunDir);
  float glow = pow(max(cosA, 0.0), 4.0) * sunGlow * 0.35 + pow(max(cosA, 0.0), 64.0) * sunGlow;
  col += sunColor * glow;
  float disc = smoothstep(cos(sunSize*1.6), cos(sunSize), cosA);
  col += sunColor * disc * 6.0;
  // horizon haze band
  col = mix(col, horizon, haze * exp(-abs(y) * 6.0) * 0.6);
  // clouds on a plane at cloudHeight
  if (y > 0.01 && cloudAmount > 0.0) {
    vec2 uv = d.xz / (y + 0.08) * cloudHeight;
    float n = fbm(uv * 0.35 + vec2(time*0.01, 0.0));
    float cov = smoothstep(0.55 - cloudAmount*0.25, 0.75, n);
    float fade = smoothstep(0.0, 0.25, y);
    vec3 cc = cloudColor * (0.75 + 0.25 * fbm(uv*0.9)) + sunColor * pow(max(cosA,0.0), 8.0) * 0.6;
    col = mix(col, cc, cov * fade * 0.85);
  }
  gl_FragColor = vec4(col * exposure, 1.0);
}`;
export function makeSky(params) {
  const u = {
    zenith: { value: new THREE.Color(params.zenith) }, horizon: { value: new THREE.Color(params.horizon) }, ground: { value: new THREE.Color(params.ground) },
    sunColor: { value: new THREE.Color(params.sunColor) }, sunDir: { value: params.sunDir.clone().normalize() }, cloudColor: { value: new THREE.Color(params.cloudColor || 0xffffff) },
    sunSize: { value: params.sunSize ?? 0.02 }, sunGlow: { value: params.sunGlow ?? 1.0 }, cloudAmount: { value: params.cloudAmount ?? 0.0 }, cloudHeight: { value: params.cloudHeight ?? 1.0 },
    haze: { value: params.haze ?? 0.5 }, exposure: { value: params.exposure ?? 1.0 }, time: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.userData.isSky = true;
  return mesh;
}
export function makeEnvFromSky(renderer, skyParams, groundColor) {
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  const sky = makeSky({ ...skyParams }); sc.add(sky);
  const gnd = new THREE.Mesh(new THREE.CircleGeometry(3000, 32), new THREE.MeshBasicMaterial({ color: groundColor })); gnd.rotation.x = -Math.PI / 2; gnd.position.y = -3; sc.add(gnd);
  const t = pm.fromScene(sc, 0.02, 0.1, 10000).texture; pm.dispose(); return t;
}
export function makeStudioEnv(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  const wallGeo = new THREE.BoxGeometry(30, 10, 30, 1, 10, 1); { const p = wallGeo.attributes.position, col = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 4; const k = y < 1.6 ? 0.025 : (y < 2.6 ? 0.025 + 0.42 * (y - 1.6) : 0.45 - 0.12 * Math.min(1, (y - 2.6) / 5)); col[i * 3] = k * 0.96; col[i * 3 + 1] = k; col[i * 3 + 2] = k * 1.06; } wallGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const box = new THREE.Mesh(wallGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })); box.position.y = 4; sc.add(box);
  const bar = (w, h, col, i, pos, rot) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(i), side: THREE.DoubleSide })); m.position.copy(pos); m.rotation.set(rot[0], rot[1], rot[2]); sc.add(m); };
  bar(14, 0.9, 0xffffff, 24, new THREE.Vector3(0, 7.5, 0), [Math.PI / 2, 0, 0]);            // long overhead strip (the light bar)
  bar(12, 3.2, 0xdfe6ff, 7.0, new THREE.Vector3(0, 3.6, -9), [0, 0, 0]);                        // soft side panels
  bar(12, 3.2, 0xffe9d6, 6.0, new THREE.Vector3(0, 3.6, 9), [0, Math.PI, 0]);
  bar(4, 2.5, 0xffffff, 5, new THREE.Vector3(-11, 3, 0), [0, Math.PI / 2, 0]);
  bar(4, 2.5, 0xffffff, 2, new THREE.Vector3(11, 3, 0), [0, -Math.PI / 2, 0]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: 0x18191c })); floor.rotation.x = -Math.PI / 2; floor.position.y = -1; sc.add(floor);
  const t = pm.fromScene(sc, 0.02, 0.1, 100).texture; pm.dispose(); return t;
}

// ---------------- terrain / roads / scatter ----------------
export function detailTexture(seed, base, variance, size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size; const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size); const d = img.data; const b = new THREE.Color(base);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = fbm(x / size * 8 + seed, y / size * 8 + seed * 3, 5), m = vnoise(x / size * 40 + seed, y / size * 40);
    const k = 1 + variance * (n - 0.5) * 2 + variance * 0.4 * (m - 0.5); const o = (y * size + x) * 4;
    d[o] = clamp(b.r * 255 * k, 0, 255); d[o + 1] = clamp(b.g * 255 * k, 0, 255); d[o + 2] = clamp(b.b * 255 * k, 0, 255); d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
export function terrainMesh({ size, segs, height, colorFn, material, cx = 0, cz = 0 }) {
  const g = new THREE.PlaneGeometry(size, size, segs, segs); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + cx, z = p.getZ(i) + cz; const y = height(x, z); p.setXYZ(i, x, y, z); }
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { colorFn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i), c); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; return m;
}
export function asphaltTexture(dashed = true) {
  const w = 512, h = 2048; const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h); const d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const n = vnoise(x * 0.5, y * 0.5) * 0.5 + fbm(x / 64, y / 64, 3) * 0.5; const v = 46 + n * 26; const o = (y * w + x) * 4; d[o] = v; d[o + 1] = v + 1; d[o + 2] = v + 3; d[o + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = 'rgba(235,232,220,0.9)';
  ctx.fillRect(w * 0.045, 0, 8, h); ctx.fillRect(w * 0.955 - 8, 0, 8, h);                      // edge lines
  if (dashed) for (let y = 0; y < h; y += 256) ctx.fillRect(w / 2 - 6, y, 12, 110); else ctx.fillRect(w / 2 - 6, 0, 12, h);
  // tyre polish darkening
  const grad = ctx.createLinearGradient(0, 0, w, 0); for (const [s, a] of [[0, 0], [0.2, 0.12], [0.28, 0.0], [0.4, 0.1], [0.5, 0], [0.6, 0.1], [0.72, 0], [0.8, 0.12], [1, 0]]) grad.addColorStop(s, `rgba(0,0,0,${a})`);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}
// road ribbon along a curve: returns { mesh, curve, length, frames }
export function roadRibbon(curve, width, tex, segments = 400, lift = 0.03, heightFn = null) {
  const pts = curve.getSpacedPoints(segments); const pos = [], uv = [], idx = [], nor = [];
  let len = 0; const lens = [0]; for (let i = 1; i <= segments; i++) { len += pts[i].distanceTo(pts[i - 1]); lens.push(len); }
  for (let i = 0; i <= segments; i++) {
    const p = pts[i]; const t0 = pts[Math.max(0, i - 1)], t1 = pts[Math.min(segments, i + 1)]; const tan = new THREE.Vector3().subVectors(t1, t0).normalize();
    const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    for (const s of [-1, 1]) { const q = p.clone().addScaledVector(side, s * width / 2); if (heightFn) q.y = heightFn(q.x, q.z); q.y += lift; pos.push(q.x, q.y, q.z); nor.push(0, 1, 0); uv.push(s < 0 ? 0 : 1, lens[i] / 6); }
    if (i < segments) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.0 })); mesh.receiveShadow = true;
  return { mesh, curve, length: len, points: pts, lens };
}
// nearest-distance helper for a polyline (used to flatten terrain near roads)
export function polylineDistance(points) {
  const cell = 12, grid = new Map(); const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  points.forEach((p, i) => { const k = key(p.x, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  return (x, z) => {
    let best = 1e9, bi = -1; const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const arr = grid.get(`${gx + dx},${gz + dz}`); if (!arr) continue; for (const i of arr) { const p = points[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bi = i; } } }
    if (bi < 0) { for (let i = 0; i < points.length; i += 4) { const p = points[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bi = i; } } }
    return { d: Math.sqrt(best), y: points[bi].y, i: bi };
  };
}
export function scatter(geo, mat, count, place, castShadow = false) {
  const im = new THREE.InstancedMesh(geo, mat, count); const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count * 4 && n < count; i++) { const r = place(i); if (!r) continue; p.set(r.x, r.y, r.z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.rot || 0); if (r.tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), r.tilt)); s.set(r.sx || r.s, r.sy || r.s, r.sz || r.s); m.compose(p, q, s); im.setMatrixAt(n, m); if (r.color) { c.set(r.color); im.setColorAt(n, c); } n++; }
  im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.castShadow = castShadow; im.receiveShadow = true; return im;
}
export function treeGeometry() {
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 1.6, 7); trunk.translate(0, 0.8, 0);
  const c1 = new THREE.ConeGeometry(1.6, 3.2, 14); c1.translate(0, 2.9, 0);
  const c2 = new THREE.ConeGeometry(1.25, 2.8, 14); c2.translate(0, 4.4, 0);
  const c3 = new THREE.ConeGeometry(0.85, 2.3, 14); c3.translate(0, 5.7, 0);
  const paint = (g, col) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); const c = new THREE.Color(col); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  return mergeGeometries([paint(trunk, 0x3b2a1a), paint(c1, 0x2f5a25), paint(c2, 0x36672a), paint(c3, 0x3f7430)]);
}
export function broadTreeGeometry() {
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 2.2, 7); trunk.translate(0, 1.1, 0);
  const s1 = new THREE.SphereGeometry(1.9, 16, 12); s1.scale(1, 0.75, 1); s1.translate(0, 3.2, 0);
  const s2 = new THREE.SphereGeometry(1.3, 14, 10); s2.translate(0.9, 3.9, 0.4);
  const s3 = new THREE.SphereGeometry(1.1, 14, 10); s3.translate(-0.9, 3.7, -0.5);
  const paint = (g, col) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); const c = new THREE.Color(col); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  return mergeGeometries([paint(trunk, 0x3a2a1c), paint(s1, 0x3d6b2c), paint(s2, 0x467a33), paint(s3, 0x35602a)]);
}
export function hillRing(radius, baseY, amp, seed, segments = 256, color = 0x4a4038) {
  const pos = [], idx = [];
  for (let i = 0; i <= segments; i++) {
    const a = i / segments * Math.PI * 2; const h = amp * (0.35 + 0.65 * fbm(Math.cos(a) * 3 + seed, Math.sin(a) * 3 + seed, 4)) * (0.6 + 0.4 * vnoise(i * 0.4 + seed, seed));
    pos.push(Math.cos(a) * radius, baseY - 40, Math.sin(a) * radius, Math.cos(a) * radius, baseY + h, Math.sin(a) * radius);
    if (i < segments) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide })); return m;
}
export function softSpriteTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); return t;
}
export function cloudLayer(count, area, y, seed, tex, scale = 60, opacity = 0.35, color = 0xffffff) {
  const R = rng(seed); const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, color, fog: true, side: THREE.DoubleSide });
  const im = new THREE.InstancedMesh(geo, mat, count); const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) { const x = (R() - 0.5) * area, z = (R() - 0.5) * area, s = scale * (0.5 + R()); m.compose(new THREE.Vector3(x, y + (R() - 0.5) * 8, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, R() * 6.28)), new THREE.Vector3(s, s * (0.5 + 0.5 * R()), 1)); im.setMatrixAt(i, m); }
  im.renderOrder = 5; return im;
}

// ---------------- the five sets ----------------
export function buildWorlds(renderer) {
  RectAreaLightUniformsLib.init();
  const W = {};
  const spriteTex = softSpriteTexture();

  // ===== E1 studio =====
  {
    const sc = new THREE.Scene(); sc.background = new THREE.Color(0x000000);
    sc.fog = new THREE.FogExp2(0x000000, 0.045);
    const env = makeStudioEnv(renderer); sc.environment = env;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 96), new THREE.MeshLambertMaterial({ color: 0x17181c }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
    const key = new THREE.SpotLight(0xffffff, 0, 60, 0.42, 0.7, 1.2); key.position.set(4, 8.5, 6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.03; key.shadow.camera.near = 1; key.shadow.camera.far = 40; sc.add(key); sc.add(key.target);
    const rimL = new THREE.SpotLight(0xdfe8ff, 0, 60, 0.6, 0.7, 1.2); rimL.position.set(-7, 5, -5); sc.add(rimL); sc.add(rimL.target);
    const rimR = new THREE.SpotLight(0xfff0dc, 0, 60, 0.6, 0.7, 1.2); rimR.position.set(-6, 4, 7); sc.add(rimR); sc.add(rimR.target);
    const fill = new THREE.HemisphereLight(0x3a4050, 0x050505, 0); sc.add(fill);
    const bar = new THREE.RectAreaLight(0xffffff, 0, 7, 0.6); bar.position.set(0, 5.4, 0); bar.lookAt(0, 0, 0); sc.add(bar);
    const barMesh = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false })); barMesh.rotation.x = Math.PI / 2; sc.add(barMesh);
    const sweep = new THREE.SpotLight(0xffffff, 0, 30, 0.22, 0.85, 2.0); sweep.position.set(3, 4, 3); sc.add(sweep); sc.add(sweep.target);
    // dust motes
    const R = rng(11); const n = 600, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = (R() - 0.5) * 14; p[i * 3 + 1] = R() * 4; p[i * 3 + 2] = (R() - 0.5) * 14; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const dust = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.02, map: spriteTex, transparent: true, opacity: 0.35, depthWrite: false, sizeAttenuation: true })); sc.add(dust);
    W.studio = { scene: sc, env, envIntensity: 1.0, key, rimL, rimR, fill, bar, barMesh, sweep, dust, floor, exposure: 1.0 };
  }

  // ===== E2 dawn highway (car drives along +x; road at z = 0) =====
  {
    const sc = new THREE.Scene();
    const sunDir = new THREE.Vector3(-0.55, 0.14, 0.82).normalize();
    const skyP = { zenith: 0x3a5c9c, horizon: 0xf4d8bc, ground: 0x8a7a66, sunColor: 0xffc08a, sunDir, sunSize: 0.022, sunGlow: 0.9, cloudAmount: 0.55, cloudHeight: 0.9, cloudColor: 0xfff0e2, haze: 0.7, exposure: 1.0 };
    const sky = makeSky(skyP); sc.add(sky);
    const env = makeEnvFromSky(renderer, skyP, 0x66625c); sc.environment = env;
    sc.fog = new THREE.FogExp2(0xecd2ba, 0.0024);
    const ground = detailTexture(3, 0xd4ae78, 0.38); ground.repeat.set(60, 60);
    const tH = (x, z) => { const d = Math.abs(z); const corr = smoothstep(7, 40, d); const n = fbm(x * 0.012 + 3, z * 0.012, 5) - 0.5; const n2 = fbm(x * 0.05, z * 0.05 + 9, 3) - 0.5; return corr * (n * 14 + n2 * 2.2) + (1 - corr) * (-0.1 * smoothstep(0, 7, d)) - 0.2 * smoothstep(4.5, 7, d); };
    const terr = terrainMesh({ size: 1400, segs: 260, height: tH, material: new THREE.MeshStandardMaterial({ map: ground, roughness: 0.95, vertexColors: true }), colorFn: (x, y, z, ny, c) => { const k = 0.75 + 0.35 * fbm(x * 0.03, z * 0.03, 3); c.setRGB(1.0 * k, 0.92 * k, 0.80 * k); if (ny < 0.93) c.multiplyScalar(0.85); } });
    sc.add(terr);
    const roadCurve = new THREE.LineCurve3(new THREE.Vector3(-700, 0, 0), new THREE.Vector3(700, 0, 0));
    const road = roadRibbon(roadCurve, 7.2, asphaltTexture(true), 140, 0.04); sc.add(road.mesh);
    // shoulders (gravel strips)
    const sh = roadRibbon(roadCurve, 9.4, detailTexture(5, 0x8f7a5a, 0.3), 60, 0.02); sh.mesh.material.map.repeat.set(1, 40); sh.mesh.material.map.wrapS = THREE.RepeatWrapping; sc.add(sh.mesh);
    const R = rng(7);
    const bush = new THREE.SphereGeometry(1, 9, 6); bush.scale(1, 0.55, 1);
    sc.add(scatter(bush, new THREE.MeshStandardMaterial({ color: 0x5c6a3a, roughness: 1 }), 1800, () => { const x = (R() - 0.5) * 1100, z = (R() - 0.5) * 700; if (Math.abs(z) < 7) return null; return { x, y: tH(x, z) + 0.05, z, s: 0.35 + R() * 0.9, rot: R() * 6, color: new THREE.Color().setHSL(0.17 + R() * 0.07, 0.25 + R() * 0.2, 0.26 + R() * 0.14) }; }));
    const rock = new THREE.IcosahedronGeometry(1, 1);
    sc.add(scatter(rock, new THREE.MeshStandardMaterial({ color: 0x8a7865, roughness: 0.95, flatShading: false }), 500, () => { const x = (R() - 0.5) * 1100, z = (R() - 0.5) * 700; if (Math.abs(z) < 9) return null; const s = 0.6 + R() * R() * 5; return { x, y: tH(x, z) + s * 0.2, z, sx: s, sy: s * (0.5 + R() * 0.5), sz: s * (0.7 + R() * 0.6), rot: R() * 6, tilt: (R() - 0.5) * 0.5, color: new THREE.Color().setHSL(0.07, 0.15 + R() * 0.15, 0.35 + R() * 0.2) }; }, true));
    const tree = broadTreeGeometry();
    sc.add(scatter(tree, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 120, () => { const x = (R() - 0.5) * 1100, z = (R() - 0.5) * 700; if (Math.abs(z) < 16) return null; return { x, y: tH(x, z), z, s: 0.8 + R() * 1.4, rot: R() * 6 }; }, true));
    // power poles along the road (distant Indian highway cue)
    const pole = new THREE.CylinderGeometry(0.1, 0.14, 9, 6); pole.translate(0, 4.5, 0);
    sc.add(scatter(pole, new THREE.MeshStandardMaterial({ color: 0x5a5a5a, roughness: 0.9 }), 40, i => { const x = -600 + i * 32; return { x, y: tH(x, 14), z: 14, s: 1, rot: 0 }; }));
    sc.add(hillRing(650, -12, 140, 2, 256, 0x6b5a4a)); sc.add(hillRing(900, -20, 220, 9, 256, 0x7a6858));
    const sun = new THREE.DirectionalLight(0xffd0a4, 4.2); sun.position.copy(sunDir).multiplyScalar(80); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 10, far: 200 }); sc.add(sun); sc.add(sun.target);
    const hemi = new THREE.HemisphereLight(0x8aa2d2, 0x6c665e, 1.1); sc.add(hemi);
    W.dawn = { scene: sc, env, envIntensity: 1.0, sky, sun, sunDir, hemi, heightAt: tH, road, exposure: 1.0 };
  }

  // ===== E3 ghat road (hairpins up a green hillside) =====
  {
    const sc = new THREE.Scene();
    // road path: climbs along +z with hairpins; base slope rises toward -x (hill on the -x side, valley on +x)
    const ctrl = [[-40, 0, -120], [-30, 4, -70], [-20, 9, -30], [0, 16, 10], [30, 24, 40], [50, 29, 70], [40, 35, 100], [10, 41, 112], [-20, 46, 108], [-40, 52, 95], [-45, 58, 70], [-30, 64, 50], [0, 70, 55], [30, 77, 80], [45, 85, 120], [40, 94, 170], [20, 104, 220]];
    const curve = new THREE.CatmullRomCurve3(ctrl.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal', 0.5);
    const samples = curve.getSpacedPoints(900);
    // sun sits low behind the car as seen from the front-tracking camera (car heading at the apex + 27 m)
    const cLen = curve.getLength(); let bu = 0, bd = 1e9; for (let i = 0; i <= 400; i++) { const p = curve.getPointAt(i / 400); const d = p.distanceTo(new THREE.Vector3(10, 41, 112)); if (d < bd) { bd = d; bu = i / 400; } }
    const pCar = curve.getPointAt(clamp(bu + 29 / cLen, 0, 1)), pCam = curve.getPointAt(clamp(bu + 37 / cLen, 0, 1));
    const sunDir = new THREE.Vector3(pCar.x - pCam.x, 0, pCar.z - pCam.z).normalize().multiplyScalar(Math.cos(0.11)); sunDir.y = Math.sin(0.11);
    const skyP = { zenith: 0x3f6aa8, horizon: 0xf6c38a, ground: 0x5a6a4a, sunColor: 0xffc27a, sunDir, sunSize: 0.024, sunGlow: 1.8, cloudAmount: 0.35, cloudHeight: 1.1, cloudColor: 0xffe2c8, haze: 0.9, exposure: 1.0 };
    const sky = makeSky(skyP); sc.add(sky);
    const env = makeEnvFromSky(renderer, skyP, 0x4a5a3a); sc.environment = env;
    sc.fog = new THREE.FogExp2(0xe9c8a8, 0.0052);
    const nearRoad = polylineDistance(samples);
    const baseH = (x, z) => { const slope = -x * 0.55 + 0.0 * z; const n = (fbm(x * 0.012 + 5, z * 0.012 - 2, 5) - 0.5) * 70 + (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 6; return 30 + slope + n; };
    const tH = (x, z) => { const r = nearRoad(x, z); const b = baseH(x, z); const w = smoothstep(4.2, 26, r.d); const cut = r.y + (b > r.y ? 0 : 0) ; const tgt = r.y - 0.25 + (b - r.y) * 0.0; return lerp(tgt, b, w) - 0.15 * smoothstep(3.0, 4.2, r.d) * (1 - w); };
    const grass = detailTexture(8, 0x6f8c3c, 0.4); grass.repeat.set(80, 80);
    const terr = terrainMesh({ size: 900, segs: 300, height: tH, cx: 0, cz: 60, material: new THREE.MeshStandardMaterial({ map: grass, roughness: 1, vertexColors: true }), colorFn: (x, y, z, ny, c) => { const k = 0.7 + 0.5 * fbm(x * 0.02, z * 0.02, 3); c.setRGB(0.70 * k, 0.78 * k, 0.5 * k); if (ny < 0.8) c.setRGB(0.55, 0.5, 0.42); } });
    sc.add(terr);
    const road = roadRibbon(curve, 6.4, asphaltTexture(false), 900, 0.05); sc.add(road.mesh);
    const edge = roadRibbon(curve, 8.2, detailTexture(6, 0x7d6f58, 0.3), 450, 0.02); edge.mesh.material.map.repeat.set(1, 80); sc.add(edge.mesh);
    const R = rng(21);
    const tree = treeGeometry(); const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    sc.add(scatter(tree, treeMat, 2600, () => { const x = (R() - 0.5) * 800, z = (R() - 0.5) * 800 + 60; const r = nearRoad(x, z); if (r.d < 7) return null; if (x > 60 && R() < 0.7) return null; return { x, y: tH(x, z) - 0.2, z, s: 0.7 + R() * 1.1, rot: R() * 6 }; }, true));
    const broad = broadTreeGeometry();
    sc.add(scatter(broad, treeMat, 500, () => { const x = (R() - 0.5) * 800, z = (R() - 0.5) * 800 + 60; const r = nearRoad(x, z); if (r.d < 8) return null; return { x, y: tH(x, z) - 0.2, z, s: 0.8 + R() * 1.2, rot: R() * 6 }; }, true));
    const bush = new THREE.SphereGeometry(1, 8, 6); bush.scale(1, 0.6, 1);
    sc.add(scatter(bush, new THREE.MeshStandardMaterial({ color: 0x4f7a32, roughness: 1 }), 1500, () => { const x = (R() - 0.5) * 500, z = (R() - 0.5) * 500 + 60; const r = nearRoad(x, z); if (r.d < 4.4) return null; return { x, y: tH(x, z) + 0.1, z, s: 0.4 + R() * 1.0, rot: R() * 6, color: new THREE.Color().setHSL(0.26 + R() * 0.06, 0.35, 0.22 + R() * 0.12) }; }));
    // guard stones on the outer (valley) edge
    const gs = new RoundedBoxGeometry(0.28, 0.6, 0.28, 2, 0.05); gs.translate(0, 0.25, 0);
    const gsMat = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.8 });
    const gsPlace = []; for (let i = 0; i < samples.length; i += 9) { const p = samples[i], q = samples[Math.min(samples.length - 1, i + 1)]; const tan = new THREE.Vector3().subVectors(q, p).normalize(); const side = new THREE.Vector3(-tan.z, 0, tan.x); const out = side.x > 0 ? 1 : -1; const gx = p.x + side.x * out * 3.9, gz = p.z + side.z * out * 3.9; gsPlace.push({ x: gx, y: Math.min(p.y, tH(gx, gz)) - 0.05, z: gz, s: 1, rot: Math.atan2(tan.x, tan.z) }); }
    sc.add(scatter(gs, gsMat, gsPlace.length, i => gsPlace[i], true));
    const rock = new THREE.IcosahedronGeometry(1, 1);
    sc.add(scatter(rock, new THREE.MeshStandardMaterial({ color: 0x7a7468, roughness: 0.95 }), 250, () => { const x = (R() - 0.5) * 600, z = (R() - 0.5) * 600 + 60; const r = nearRoad(x, z); if (r.d < 5) return null; const s = 0.5 + R() * R() * 3; return { x, y: tH(x, z) + s * 0.15, z, sx: s, sy: s * 0.7, sz: s, rot: R() * 6 }; }, true));
    sc.add(hillRing(520, 20, 170, 4, 256, 0x55624a)); sc.add(hillRing(800, 10, 260, 12, 256, 0x6a7560));
    sc.add(cloudLayer(90, 1200, -10, 31, spriteTex, 140, 0.28, 0xfff1e4));
    const sun = new THREE.DirectionalLight(0xffc98a, 5.5); sun.position.copy(sunDir).multiplyScalar(120); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 10, far: 300 }); sc.add(sun); sc.add(sun.target);
    const hemi = new THREE.HemisphereLight(0x9ab0d8, 0x7a8a50, 1.6); sc.add(hemi);
    // sun flare sprite
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex, color: 0xfff4e0, transparent: true, opacity: 0.0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false })); flare.scale.set(34, 34, 1); sc.add(flare);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex, color: 0xffc890, transparent: true, opacity: 0.07, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false })); halo.scale.set(380, 380, 1); sc.add(halo);
    W.ghat = { scene: sc, env, envIntensity: 1.1, sky, sun, sunDir, hemi, heightAt: tH, road, curve, samples, flare, halo, exposure: 1.0 };
  }

  // ===== E4 viewpoint at blue hour (car parks at origin facing +x toward the valley) =====
  {
    const sc = new THREE.Scene();
    const sunDir = new THREE.Vector3(0.85, -0.06, 0.52).normalize();
    const skyP = { zenith: 0x0b1733, horizon: 0xe08a62, ground: 0x1a1c28, sunColor: 0xff9a60, sunDir, sunSize: 0.0, sunGlow: 1.2, cloudAmount: 0.45, cloudHeight: 1.0, cloudColor: 0x6a5a78, haze: 0.9, exposure: 1.0 };
    const sky = makeSky(skyP); sc.add(sky);
    const env = makeEnvFromSky(renderer, skyP, 0x141622); sc.environment = env;
    sc.fog = new THREE.FogExp2(0x4a4d6a, 0.0062);
    const gravel = detailTexture(12, 0x6e665c, 0.35); gravel.repeat.set(30, 30);
    const tH = (x, z) => { const r = Math.hypot(x, z); const plat = smoothstep(16, 34, r); const n = (fbm(x * 0.01 + 7, z * 0.01, 5) - 0.5) * 60; const drop = -smoothstep(16, 120, Math.max(0, x)) * 90 - smoothstep(30, 200, Math.hypot(x * 0.4, z)) * 40; return plat * (n + drop - 2) + (1 - plat) * 0.0; };
    const terr = terrainMesh({ size: 1000, segs: 260, height: tH, material: new THREE.MeshStandardMaterial({ map: gravel, roughness: 1, vertexColors: true }), colorFn: (x, y, z, ny, c) => { const r = Math.hypot(x, z); const k = 0.8 + 0.4 * fbm(x * 0.03, z * 0.03, 3); if (r < 22) c.setRGB(0.62 * k, 0.60 * k, 0.56 * k); else c.setRGB(0.36 * k, 0.44 * k, 0.3 * k); } });
    sc.add(terr);
    const R = rng(41);
    // low stone wall along the valley edge (arc at r = 13 facing +x)
    const stone = new RoundedBoxGeometry(0.7, 0.45, 0.45, 2, 0.06); const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8c877c, roughness: 0.9 });
    sc.add(scatter(stone, stoneMat, 90, i => { const a = -0.9 + (i % 30) / 29 * 1.8; const row = Math.floor(i / 30); const r = 13.5; return { x: Math.cos(a) * r, y: 0.22 + row * 0.44, z: Math.sin(a) * r, s: 1, sx: 1 + R() * 0.15, rot: -a + (R() - 0.5) * 0.1, color: new THREE.Color().setHSL(0.09, 0.08, 0.30 + R() * 0.12) }; }, true));
    // lamp posts (warm) a bit behind the car
    const post = new THREE.CylinderGeometry(0.05, 0.07, 4, 8); post.translate(0, 2, 0);
    sc.add(scatter(post, new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.7, metalness: 0.4 }), 2, i => ({ x: -9, y: 0, z: i ? 8 : -8, s: 1, rot: 0 })));
    const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffd9a0 }); for (const z of [8, -8]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), lampGlow); b.position.set(-9, 4.05, z); sc.add(b); const pl = new THREE.PointLight(0xffc98a, 25, 30, 1.6); pl.position.set(-9, 4.0, z); sc.add(pl); }
    // trees around the back
    const tree = treeGeometry(); const broad = broadTreeGeometry(); const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    sc.add(scatter(broad, treeMat, 160, () => { const x = -20 - R() * 120, z = (R() - 0.5) * 260; return { x, y: tH(x, z) - 0.3, z, s: 0.9 + R() * 1.4, rot: R() * 6 }; }, true));
    sc.add(scatter(tree, treeMat, 400, () => { const x = (R() - 0.5) * 600, z = (R() - 0.5) * 600; if (Math.hypot(x, z) < 24 || (x > 10 && Math.abs(z) < 120)) return null; return { x, y: tH(x, z) - 0.3, z, s: 0.8 + R() * 1.3, rot: R() * 6 }; }, false));
    // valley village lights
    const ln = 220, lp = new Float32Array(ln * 3); for (let i = 0; i < ln; i++) { const x = 120 + R() * 500, z = (R() - 0.5) * 500; lp[i * 3] = x; lp[i * 3 + 1] = tH(x, z) + 1.5; lp[i * 3 + 2] = z; }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    sc.add(new THREE.Points(lg, new THREE.PointsMaterial({ color: 0xffc070, size: 2.2, map: spriteTex, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));
    sc.add(hillRing(560, -60, 160, 6, 256, 0x1f2438)); sc.add(hillRing(850, -40, 230, 14, 256, 0x2a3048));
    sc.add(cloudLayer(140, 900, -30, 51, spriteTex, 120, 0.35, 0x9aa0c0));
    // bags beside the car (on the right side, near the rear door)
    const bags = new THREE.Group();
    const suit = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.72, 0.26, 3, 0.05), new THREE.MeshStandardMaterial({ color: 0x24344e, roughness: 0.55, metalness: 0.1 })); suit.position.set(-1.4, 0.36, 1.45); suit.rotation.y = 0.35; suit.castShadow = true; bags.add(suit);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.03), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 })); handle.position.set(-1.4, 0.74, 1.45); handle.rotation.y = 0.35; bags.add(handle);
    const duffel = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 6, 14), new THREE.MeshStandardMaterial({ color: 0x8a5a2a, roughness: 0.85 })); duffel.rotation.z = Math.PI / 2; duffel.rotation.y = -0.5; duffel.position.set(-0.75, 0.2, 1.55); duffel.castShadow = true; bags.add(duffel);
    const box = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.3, 0.32, 2, 0.02), new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.9 })); box.position.set(-2.0, 0.15, 1.2); box.rotation.y = -0.2; box.castShadow = true; bags.add(box);
    sc.add(bags);
    const skyL = new THREE.DirectionalLight(0x6a7cc0, 1.4); skyL.position.set(-30, 60, 40); skyL.castShadow = true; skyL.shadow.mapSize.set(2048, 2048); skyL.shadow.bias = -0.0004; skyL.shadow.normalBias = 0.05; Object.assign(skyL.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 10, far: 200 }); sc.add(skyL); sc.add(skyL.target);
    const warm = new THREE.DirectionalLight(0xff9a60, 0.8); warm.position.set(90, 6, 50); sc.add(warm); sc.add(warm.target);
    const hemi = new THREE.HemisphereLight(0x2c3c70, 0x1a1814, 1.1); sc.add(hemi);
    // car headlamp spots
    const hl = [new THREE.SpotLight(0xfff0d8, 60, 40, 0.42, 0.5, 1.4), new THREE.SpotLight(0xfff0d8, 60, 40, 0.42, 0.5, 1.4)]; for (const l of hl) { sc.add(l); sc.add(l.target); }
    W.view = { scene: sc, env, envIntensity: 0.9, sky, heightAt: tH, bags, skyL, hemi, hl, exposure: 1.0 };
  }

  // ===== E5a tea terraces =====
  {
    const sc = new THREE.Scene();
    const sunDir = new THREE.Vector3(0.6, 0.22, -0.77).normalize();
    const skyP = { zenith: 0x7f9cc4, horizon: 0xe6e9ea, ground: 0x7d8f6c, sunColor: 0xfff0dc, sunDir, sunSize: 0.0, sunGlow: 0.5, cloudAmount: 0.8, cloudHeight: 0.8, cloudColor: 0xf2f4f5, haze: 1.0, exposure: 1.0 };
    const sky = makeSky(skyP); sc.add(sky);
    const env = makeEnvFromSky(renderer, skyP, 0x5a7a4a); sc.environment = env;
    sc.fog = new THREE.FogExp2(0xdfe4e3, 0.0030);
    const base = (x, z) => 20 + (fbm(x * 0.008 + 1, z * 0.008 + 4, 4) - 0.5) * 90 + (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 8 - x * 0.12;
    const step = 2.2;
    const tH = (x, z) => { const b = base(x, z); const q = Math.floor(b / step) * step; const f = (b - q) / step; return q + step * Math.pow(f, 10) * 0.95; };
    const tea = detailTexture(17, 0x5f8a34, 0.35); tea.repeat.set(70, 70);
    const terr = terrainMesh({ size: 700, segs: 300, height: tH, material: new THREE.MeshStandardMaterial({ map: tea, roughness: 1, vertexColors: true }), colorFn: (x, y, z, ny, c) => { const b = base(x, z); const f = (b - Math.floor(b / step) * step) / step; const k = 0.8 + 0.4 * fbm(x * 0.05, z * 0.05, 2); if (ny < 0.7) c.setRGB(0.45 * k, 0.4 * k, 0.3 * k); else c.setRGB(0.42 * k, 0.62 * k, 0.28 * k).lerp(new THREE.Color(0.55, 0.72, 0.35), smoothstep(0.1, 0.9, f) * 0.35); } });
    sc.add(terr);
    const R = rng(61);
    const bush = new THREE.SphereGeometry(1, 8, 6); bush.scale(1, 0.5, 1);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x4e8a2c, roughness: 1 });
    sc.add(scatter(bush, bushMat, 26000, () => { const x = (R() - 0.5) * 320, z = (R() - 0.5) * 320; const b = base(x, z); const f = (b - Math.floor(b / step) * step) / step; if (f > 0.82) return null; const row = (f % 0.16) / 0.16; if (row > 0.5) return null; return { x, y: tH(x, z) + 0.08, z, s: 0.5 + R() * 0.3, sy: 0.4 + R() * 0.15, rot: R() * 6, color: new THREE.Color().setHSL(0.25 + R() * 0.05, 0.5, 0.3 + R() * 0.1) }; }));
    const tree = broadTreeGeometry(); const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    sc.add(scatter(tree, treeMat, 40, () => { const x = (R() - 0.5) * 500, z = (R() - 0.5) * 500; return { x, y: tH(x, z) - 0.2, z, s: 0.7 + R() * 0.8, rot: R() * 6 }; }, true));
    const pine = treeGeometry(); sc.add(scatter(pine, treeMat, 300, () => { const x = (R() - 0.5) * 600, z = (R() - 0.5) * 600; if (Math.hypot(x, z) < 90) return null; return { x, y: tH(x, z) - 0.2, z, s: 1.0 + R() * 1.6, rot: R() * 6 }; }, false));
    sc.add(hillRing(420, 30, 150, 8, 256, 0x6f8468)); sc.add(hillRing(700, 20, 240, 16, 256, 0x8a9a8c));
    sc.add(cloudLayer(160, 800, 28, 71, spriteTex, 90, 0.4, 0xffffff));
    const sun = new THREE.DirectionalLight(0xfff2e0, 3.0); sun.position.copy(sunDir).multiplyScalar(100); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 300 }); sc.add(sun); sc.add(sun.target);
    const hemi = new THREE.HemisphereLight(0xc9d6e2, 0x4a6a3a, 1.2); sc.add(hemi);
    W.tea = { scene: sc, env, envIntensity: 1.0, sky, sun, heightAt: tH, exposure: 1.0 };
  }

  // ===== E5b sweeping valley with clouds =====
  {
    const sc = new THREE.Scene();
    const sunDir = new THREE.Vector3(-0.5, 0.28, -0.82).normalize();
    const skyP = { zenith: 0x4a7cc0, horizon: 0xf4d9bd, ground: 0x4a5a44, sunColor: 0xffe0b0, sunDir, sunSize: 0.02, sunGlow: 1.2, cloudAmount: 0.6, cloudHeight: 1.2, cloudColor: 0xfff4e8, haze: 0.9, exposure: 1.0 };
    const sky = makeSky(skyP); sc.add(sky);
    const env = makeEnvFromSky(renderer, skyP, 0x4a5a44); sc.environment = env;
    sc.fog = new THREE.FogExp2(0xdcd2c4, 0.0006);
    const tH = (x, z) => { const v = Math.abs(z) / 260; const valley = -120 * (1 - Math.min(1, v * v)) ; const n = (fbm(x * 0.006 + 2, z * 0.006 + 8, 5) - 0.5) * 160 + (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 10; return 60 + valley + n * (0.5 + 0.5 * Math.min(1, v)); };
    const grass = detailTexture(23, 0x5f7a3a, 0.4); grass.repeat.set(100, 100);
    const terr = terrainMesh({ size: 1800, segs: 320, height: tH, material: new THREE.MeshStandardMaterial({ map: grass, roughness: 1, vertexColors: true }), colorFn: (x, y, z, ny, c) => { const k = 0.75 + 0.5 * fbm(x * 0.01, z * 0.01, 3); c.setRGB(0.40 * k, 0.55 * k, 0.30 * k); if (ny < 0.75) c.setRGB(0.5 * k, 0.46 * k, 0.4 * k); if (y > 150) c.lerp(new THREE.Color(0.6, 0.58, 0.55), 0.5); } });
    sc.add(terr);
    const R = rng(81);
    const tree = treeGeometry(); const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    sc.add(scatter(tree, treeMat, 4000, () => { const x = (R() - 0.5) * 1400, z = (R() - 0.5) * 1400; const y = tH(x, z); if (y < -30) return null; return { x, y: y - 0.3, z, s: 1.2 + R() * 2.2, rot: R() * 6 }; }, false));
    sc.add(hillRing(950, 0, 320, 10, 256, 0x6b7f8a)); sc.add(hillRing(700, -10, 220, 19, 256, 0x55705a));
    sc.add(cloudLayer(260, 1500, -20, 91, spriteTex, 150, 0.5, 0xffffff));
    sc.add(cloudLayer(120, 1500, 10, 92, spriteTex, 110, 0.35, 0xfff6ee));
    const sun = new THREE.DirectionalLight(0xffe2b8, 4.0); sun.position.copy(sunDir).multiplyScalar(300); sc.add(sun); sc.add(sun.target);
    const hemi = new THREE.HemisphereLight(0xa9c4e6, 0x3a4a30, 1.2); sc.add(hemi);
    W.valley = { scene: sc, env, envIntensity: 1.0, sky, sun, heightAt: tH, exposure: 1.0 };
  }
  return W;
}
