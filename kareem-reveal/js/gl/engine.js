/*
 * WebGL engine (full + lite tiers): owns the renderer, camera and render passes.
 *
 *   per frame:  particle position pass (full tier)
 *               scene (HDR):  background light -> dust -> glass letters -> sparks
 *                             -> landed particle cells -> airborne particle glow
 *               post:         bloom -> composite (+ reference resolve) -> final dust
 *
 * Every pass is a pure function of the timeline state at time t, so frames can be
 * rendered in any order (seeking, deterministic capture).
 */
import * as THREE from '../../vendor/three.module.min.js';
import { BEATS, CAMERA, COMPOSITION, TIERS, TUNING } from '../config.js';
import { createLetters } from './letters.js';
import { createParticles } from './particles.js';
import { createBackground, createDust, createSparks } from './fx.js';
import { createPost } from './post.js';
import { buildPersonSDF } from './sdf.js';

export async function createGLEngine(canvas, assets, tier, opts = {}) {
  const tierInfo = TIERS[tier];
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: !!opts.capture,
    powerPreference: 'high-performance',
  });
  const caps = renderer.capabilities;
  if (tier === 'full' && !(caps.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float'))) {
    renderer.dispose();
    throw new Error('full tier needs WebGL2 with float render targets');
  }
  const hdr = tier === 'full' || (caps.isWebGL2 && renderer.extensions.has('EXT_color_buffer_half_float')) ||
    (caps.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float'));
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // shaders write display values themselves
  renderer.toneMapping = THREE.NoToneMapping;

  const errors = [];
  // surface shader compile/link failures as real errors (QA fails on them)
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    const log = (sh) => (gl.getShaderInfoLog(sh) || '').trim();
    const msg = `shader error: ${log(vs)} ${log(fs)} ${gl.getProgramInfoLog(program) || ''}`.slice(0, 2000);
    errors.push(msg);
    console.error(msg);
    if (window.__kareem && window.__kareem.errors) window.__kareem.errors.push(msg);
  };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    errors.push('webgl context lost');
  });

  /* ---------------------------------------------------------- modules */
  const sdfRaw = buildPersonSDF(assets.personMask);
  const sdfTex = new THREE.DataTexture(sdfRaw.data, sdfRaw.width, sdfRaw.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  sdfTex.minFilter = THREE.LinearFilter;
  sdfTex.magFilter = THREE.LinearFilter;
  sdfTex.generateMipmaps = false;
  sdfTex.needsUpdate = true;
  const vertexTextures = caps.maxVertexTextures > 0;
  const sdf = tier === 'full' || vertexTextures ? { texture: sdfTex, range: sdfRaw.range } : null;

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, COMPOSITION.aspect, CAMERA.near, CAMERA.far);
  camera.position.set(0, 0, CAMERA.distance);

  // the letters mask: particles pass behind the glass, ring light stays out of it
  const lettersTex = new THREE.Texture(assets.lettersMask);
  lettersTex.flipY = false;
  lettersTex.minFilter = THREE.LinearFilter;
  lettersTex.magFilter = THREE.LinearFilter;
  lettersTex.generateMipmaps = false;
  lettersTex.needsUpdate = true;
  const background = createBackground(assets.meta, lettersTex);
  const bgScene = new THREE.Scene();
  bgScene.add(background.mesh);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const scene = new THREE.Scene();
  const dust = createDust(TUNING.dustCount, false, null);
  const letters = createLetters(assets.meta, assets.atlas, assets.heightAtlas, assets.glass, assets.glassAux, {
    mipmaps: renderer.capabilities.isWebGL2,
    anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()),
  });
  const sparks = createSparks(assets.meta);
  const particles = createParticles(renderer, assets, tier, sdf, lettersTex);
  scene.add(dust.object, letters.group, sparks.object, particles.object);

  const post = createPost(renderer, assets, { hdr, bloomLevels: tierInfo.bloomLevels });
  const overlayScene = new THREE.Scene();
  const finalDust = createDust(TUNING.finalDustCount, true, post.personTex);
  overlayScene.add(finalDust.object);

  /* ---------------------------------------------------------- sizing */
  const view = { width: 1, height: 1, pxScale: 1, cellPx: 2 };
  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  let quality = 0;

  function resize(w, h, pixelRatio) {
    cssW = w;
    cssH = h;
    dpr = pixelRatio;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    view.width = bw;
    view.height = bh;
    view.pxScale = bh / 1080;
    // one sampling cell of the reference, slightly enlarged so neighbours always meet
    view.cellPx = (assets.particles.step * bw) / COMPOSITION.width * 1.12 + 0.35;
    post.resize(bw, bh);
  }

  /* ---------------------------------------------------------- frame */
  const sceneOffAfter = BEATS.restoreSweep[1] + 0.05;

  function render(state, t) {
    camera.position.set(state.shake.x, state.shake.y, CAMERA.distance + state.camPush);
    camera.rotation.set(0, 0, state.shake.roll);
    camera.updateMatrixWorld();

    background.update(state, t);
    dust.update(state, t, view);
    letters.update(state, t, view);
    sparks.update(state, t, view);
    particles.update(state, t, view);
    finalDust.update(state, t, view);

    // once the reference is fully resolved the scene no longer contributes
    const sceneOn = t < sceneOffAfter;
    if (sceneOn) {
      particles.simulate(t);
      renderer.setRenderTarget(post.sceneRT);
      renderer.clear(true, false, false);
      renderer.render(bgScene, orthoCam);
      renderer.render(scene, camera);
    }
    post.render(state, t, background.ringCenters, sceneOn);
    if (finalDust.object.visible) {
      renderer.setRenderTarget(null);
      renderer.render(overlayScene, camera);
    }
  }

  function finish() {
    const gl = renderer.getContext();
    gl.finish();
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  // progressive degradation for slow devices (never in capture mode)
  let slow = 0;
  function adapt(fps) {
    if (opts.capture) return;
    if (fps < 42) slow++;
    else slow = Math.max(0, slow - 1);
    if (slow < 3 || quality >= 3) return;
    slow = 0;
    quality++;
    if (quality === 1) particles.setGlowFraction(0.6);
    if (quality === 2) {
      post.setBloomLevels(post.bloomLevels - 2);
      particles.setGlowFraction(0.4);
    }
    if (quality === 3 && dpr > 1) resize(cssW, cssH, 1);
  }

  function dispose() {
    particles.dispose();
    letters.dispose();
    post.dispose();
    sdfTex.dispose();
    lettersTex.dispose();
    renderer.dispose();
  }

  return {
    tier,
    renderer,
    resize,
    render,
    finish,
    adapt,
    dispose,
    errors,
    get quality() {
      return quality;
    },
  };
}
