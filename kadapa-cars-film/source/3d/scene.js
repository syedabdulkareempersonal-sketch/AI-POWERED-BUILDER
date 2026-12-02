// KADAPA CARS brand film — 3D entry point. Exposes window.__ready and window.seek(t).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js';
import { buildCar } from './car.js';
import { buildWorlds } from './world.js';
import { Shots } from './shots.js';

const q = new URLSearchParams(location.search);
const W = window.innerWidth || 1080, H = window.innerHeight || 1920;
const canvas = document.createElement('canvas'); document.body.appendChild(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
const POST = q.get('post') !== '0';
const MB = q.get('mb') !== '0';

const camera = new THREE.PerspectiveCamera(40, W / H, 0.05, 6000);
const car = buildCar();
const worlds = buildWorlds(renderer);
const shots = new Shots(worlds, car);
const tmp = { v: new THREE.Vector3(), q: new THREE.Quaternion() };

// ---- post ----
const VignetteShader = {
  uniforms: { tDiffuse: { value: null }, strength: { value: 0.35 }, grain: { value: 0.0 }, seed: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float strength, grain, seed; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + seed) * 43758.5453); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; d.x *= 0.5625; float v = 1.0 - strength * smoothstep(0.25, 0.95, length(d) * 1.6); c.rgb *= v; c.rgb += (h(vUv * 1000.0) - 0.5) * grain; gl_FragColor = c; }`,
};
// Two-stage pipeline: (A) scene -> linear HDR target, accumulated over N sub-samples; (B) bokeh -> vignette -> output -> SMAA once.
const rtA = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: true });
const accRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
const accScene = new THREE.Scene(), accCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const accMat = new THREE.MeshBasicMaterial({ map: rtA.texture, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, depthTest: false, depthWrite: false, toneMapped: false, color: 0xffffff });
accScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), accMat));
let composer = null, bokeh, vignette, smaa;
if (POST) {
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 0 }));
  composer.addPass(new TexturePass(accRT.texture));
  bokeh = new BokehPass(worlds.studio.scene, camera, { focus: 8, aperture: 0.0002, maxblur: 0.008 }); composer.addPass(bokeh);
  vignette = new ShaderPass(VignetteShader); composer.addPass(vignette);
  composer.addPass(new OutputPass());
  smaa = new SMAAPass(W, H); composer.addPass(smaa);
}
let currentWorld = null;
function setWorld(name) {
  const w = worlds[name];
  if (currentWorld !== w) {
    if (car.group.parent) car.group.parent.remove(car.group);
    w.scene.add(car.group); car.setEnv(w.env, w.envIntensity);
    if (composer) bokeh.scene = w.scene;
    currentWorld = w;
  }
  return w;
}

function applyState(S, t) {
  const w = setWorld(S.world);
  // camera
  camera.position.copy(S.cam.pos); camera.up.set(0, 1, 0); camera.lookAt(S.cam.look); camera.fov = S.cam.fov; camera.updateProjectionMatrix();
  if (S.cam.roll) camera.rotateZ(S.cam.roll);
  camera.updateMatrixWorld();
  // car
  car.group.visible = S.car.visible;
  car.group.position.copy(S.car.pos); car.group.rotation.set(0, S.car.heading, 0);
  car.setSuspension(S.car.pitch, S.car.roll, S.car.bob); car.setSpin(S.car.spin); car.setSteer(S.car.steer); car.setLights(S.car.lights); car.setWheelBlur(S.car.blur || 0);
  // sky follows camera
  w.scene.traverse(o => { if (o.userData.isSky) { o.position.copy(camera.position); o.material.uniforms.time.value = t; } });
  // per-world light rigs
  if (S.world === 'studio') {
    const st = S.studio;
    w.key.intensity = 70 * st.key; w.rimL.intensity = 90 * st.rim; w.rimR.intensity = 55 * st.rim; w.fill.intensity = st.fill;
    w.key.target.position.set(0, 0.7, 0); w.rimL.target.position.set(0, 0.9, 0); w.rimR.target.position.set(0, 0.9, 0);
    w.bar.intensity = 70 * st.bar.i; w.bar.position.set(st.bar.x, 7.0, 0); w.bar.lookAt(st.bar.x, 0, 0);
    w.barMesh.position.set(st.bar.x, 7.0, 0); w.barMesh.visible = st.bar.i > 0; w.barMesh.material.color.setScalar(st.bar.i * 4);
    if (st.sweep) { w.sweep.intensity = st.sweep.i; w.sweep.position.copy(st.sweep.pos); w.sweep.target.position.copy(st.sweep.target); } else w.sweep.intensity = 0;
    w.floor.material.envMapIntensity = st.floorEnv; w.dust.material.opacity = st.dust; w.dust.visible = st.dust > 0.01;
    car.setEnv(w.env, st.env * 1.5);
  } else if (S.world === 'dawn' || S.world === 'ghat') {
    const sun = w.sun; sun.target.position.copy(S.car.pos); sun.position.copy(S.car.pos).addScaledVector(w.sunDir, 90);
    if (w.flare) { w.flare.position.copy(camera.position).addScaledVector(w.sunDir, 900); w.halo.position.copy(w.flare.position); w.flare.material.opacity = (t >= 27.5 && t < 30) ? 0.95 : 0.4; w.halo.material.opacity = (t >= 27.5 && t < 30) ? 0.09 : 0.03; }
  } else if (S.world === 'view') {
    w.skyL.target.position.copy(S.car.pos); w.skyL.position.copy(S.car.pos).add(new THREE.Vector3(-30, 60, 40));
    const F = (lx, ly, lz) => new THREE.Vector3(S.car.pos.x + lx, S.car.pos.y + ly, S.car.pos.z + lz);
    w.hl[0].position.copy(F(2.2, 0.82, 0.55)); w.hl[0].target.position.copy(F(30, -2, 1.5)); w.hl[1].position.copy(F(2.2, 0.82, -0.55)); w.hl[1].target.position.copy(F(30, -2, -1.5));
    for (const l of w.hl) l.intensity = 70 * S.car.lights.head;
  } else if (w.sun) { w.sun.target.position.copy(S.cam.look); w.sun.position.copy(S.cam.look).addScaledVector(w.sun.position.clone().normalize(), 300); }
  renderer.toneMappingExposure = S.exposure * (w.exposure || 1);
  if (composer) {
    bokeh.uniforms.focus.value = S.focus; bokeh.uniforms.aperture.value = 0.00012 * S.aperture; bokeh.uniforms.maxblur.value = 0.0065;
    vignette.uniforms.strength.value = 0.38; vignette.uniforms.grain.value = 0.012; vignette.uniforms.seed.value = (t * 7.3) % 10;
  }
}

function renderSample(weight, first) {
  renderer.setRenderTarget(rtA); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(currentWorld.scene, camera);
  renderer.setRenderTarget(accRT); if (first) { renderer.setClearColor(0x000000, 0); renderer.clear(); }
  accMat.color.setScalar(weight); renderer.render(accScene, accCam);
  renderer.setRenderTarget(null);
}
function finalPass() {
  if (composer) composer.render();
  else { accMat.color.setScalar(1); const m = accMat.map; accMat.map = accRT.texture; accMat.blending = THREE.NoBlending; renderer.setRenderTarget(null); renderer.render(accScene, accCam); accMat.map = m; accMat.blending = THREE.CustomBlending; }
}
window.seek = async (t) => {
  const S = shots.evaluate(t);
  const n = MB ? S.mb : 1;
  const shutter = 1 / 120;
  for (let k = 0; k < n; k++) {
    const tk = n === 1 ? t : t + shutter * ((k + 0.5) / n - 0.5);
    const Sk = n === 1 ? S : shots.evaluate(tk); applyState(Sk, tk);
    renderSample(1 / n, k === 0);
  }
  applyState(S, t);            // central pose for DOF depth + vignette seed
  finalPass();
  renderer.getContext().finish();
  await new Promise(r => requestAnimationFrame(r));
};
window.__state = (t) => shots.evaluate(t);
window.__dbg = { camera, worlds, car, THREE };
window.__renderOnly = () => { renderSample(1, true); finalPass(); renderer.getContext().finish(); };
window.__ready = true;
