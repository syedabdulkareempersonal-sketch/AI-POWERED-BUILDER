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

// glass fragments a flying letter may shade per frame at full quality (device px): no limit at
// 1080p (the R, the largest quad, peaks at ~12 Mpx with 32 samples), about half the samples at
// 1080p and DPR 2; each adaptive quality step halves it
const LETTER_BUDGET = 24e6;

export async function createGLEngine(canvas, assets, tier, opts = {}) {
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
  try {
    return buildEngine(renderer, canvas, assets, tier, opts);
  } catch (e) {
    // main.js can only release the context of an engine it got back: a tier that fails while
    // it is built must not leave its context alive on the canvas it gives up
    try {
      renderer.dispose();
      renderer.forceContextLoss();
    } catch (e2) {
      /* the context goes with the canvas anyway */
    }
    throw e;
  }
}

function buildEngine(renderer, canvas, assets, tier, opts) {
  const tierInfo = TIERS[tier];
  const caps = renderer.capabilities;
  if (tier === 'full' && !(caps.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float'))) {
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
    // main.js falls back to the next tier on it: the console only hears of it with ?debug
    if (opts.debug) console.error(msg);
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
  const particles = createParticles(renderer, assets, tier, sdf, lettersTex, vertexTextures);
  scene.add(dust.object, letters.group, sparks.object, particles.object);
  // a restored context (three.js rebuilds its state first) has empty particle position targets
  canvas.addEventListener('webglcontextrestored', () => particles.invalidate());

  const post = createPost(renderer, assets, { hdr, bloomLevels: tierInfo.bloomLevels });
  const overlayScene = new THREE.Scene();
  const finalDust = createDust(TUNING.finalDustCount, true, post.personTex);
  overlayScene.add(finalDust.object);

  /* ---------------------------------------------------------- sizing */
  // letterBudget: glass fragments one flying letter may shade per frame (its motion-blur
  // samples x its quad's pixels, see letters.js): unbounded in capture mode, adapt() tightens it
  const view = { width: 1, height: 1, pxScale: 1, cellPx: 2, letterBudget: opts.capture ? Infinity : LETTER_BUDGET };
  let cssW = 1;
  let cssH = 1;
  let askedDpr = 1;
  let dpr = 1;
  let dprCap = Infinity; // lowered by adapt(), so a later window resize cannot undo it
  let quality = 0;

  function resize(w, h, pixelRatio) {
    cssW = w;
    cssH = h;
    askedDpr = pixelRatio;
    dpr = Math.min(pixelRatio, dprCap);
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

  // returns once the GPU has drawn everything submitted so far: a one-pixel read back
  // (gl.finish() returns earlier in Chromium). main.js times its boot speed probe with it
  const syncPx = new Uint8Array(4);
  function sync() {
    const gl = renderer.getContext();
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPx);
  }

  /* ---------------------------------------------------------- adaptive quality */
  // Progressive degradation for slow devices, never in capture mode (a captured frame must not
  // depend on the machine). main.js reports every playback RAF interval (unclamped, ms) to
  // frameTime() and the frame rate of each ~0.5 s window to adapt(). Slow is judged against the
  // display itself: its refresh interval is the median of at least 1 s of RAF intervals that
  // show the display's own rate, never the cost of a heavy frame: idle ones (paused or ended,
  // nothing drawn: main.js reports them to idleTime()) and those of the black intro, which any
  // device draws at its full rate. So a deep link or a seek that starts playback in the middle
  // of the sequence still measures the display, and nothing adapts before it is known. A window
  // is slow only when its mean interval exceeds 1.5x that and 1/42 s. A 30 Hz display with
  // headroom never degrades, nor does a 144 Hz one that runs at 90 fps.
  const intervals = [];
  let measured = 0;
  let refresh = 0;
  let slowReports = 0;
  let slowRun = 0;
  const slowMs = () => Math.max(1.5 * refresh, 1000 / 42);
  const introEnd = BEATS.impacts[0] - BEATS.glintLead; // the first letter's glint
  // a letter draws motion-blur samples (letters.js) from its approach until it has settled
  const flights = BEATS.impacts.map((T) => [T - BEATS.approach - TUNING.letterShutter, T + 0.3]);
  // the largest letter quad at rest, in reference px^2
  const letterArea = Math.max(...assets.meta.letters.map((L) => (L.box[2] - L.box[0]) * (L.box[3] - L.box[1])));

  function baseline(ms) {
    if (opts.capture || refresh || !(ms > 0)) return;
    intervals.push(ms);
    measured += ms;
    if (measured < 1000 || intervals.length < 20) return;
    intervals.sort((a, b) => a - b);
    // no display refreshes slower than 24 Hz: a device too slow even for the intro is
    // judged against that, not against itself
    refresh = Math.min(intervals[intervals.length >> 1], 1000 / 24);
  }

  function frameTime(ms, t) {
    if (opts.capture || !(ms > 0)) return;
    if (!refresh) {
      if (t < introEnd) baseline(ms);
      return;
    }
    // the heavy end of a flight (up to letterMotionSamples glass draws of one letter) lasts
    // ~0.13 s, far less than a report: 3 slow frames in a row halve the letter budget at once,
    // never below two samples of the largest letter
    if (!flights.some(([a, b]) => t > a && t < b)) {
      slowRun = 0;
      return;
    }
    slowRun = ms > slowMs() ? slowRun + 1 : 0;
    if (slowRun < 3) return;
    slowRun = 0;
    const quadPx = letterArea * (view.height / COMPOSITION.height) ** 2;
    const next = Math.min(view.letterBudget, TUNING.letterMotionSamples * quadPx) / 2;
    if (next >= 2 * quadPx) view.letterBudget = next;
  }

  function adapt(fps) {
    if (opts.capture || !refresh || !(fps > 0)) return;
    if (1000 / fps > slowMs()) slowReports++;
    else slowReports = Math.max(0, slowReports - 1);
    if (slowReports < 3 || quality >= 3) return;
    slowReports = 0;
    quality++;
    view.letterBudget = Math.min(view.letterBudget, LETTER_BUDGET / 2 ** quality);
    if (quality === 1) particles.setGlowFraction(0.6);
    if (quality === 2) {
      post.setBloomLevels(post.bloomLevels - 2);
      particles.setGlowFraction(0.4);
    }
    if (quality === 3) {
      dprCap = 1;
      if (dpr > 1) resize(cssW, cssH, askedDpr);
    }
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
    sync,
    frameTime,
    idleTime: baseline,
    adapt,
    dispose,
    errors,
    get quality() {
      return quality;
    },
  };
}
