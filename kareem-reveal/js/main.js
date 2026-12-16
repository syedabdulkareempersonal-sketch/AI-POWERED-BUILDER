/*
 * KAREEM — cinematic nano-particle reveal
 * Boot sequence, tier selection, playback clock, UI and the deterministic
 * capture API used by the QA harness and the video exporter.
 *
 * URL parameters
 *   ?tier=full|lite|canvas  force a rendering tier
 *   ?t=12.5                 start paused at a time (seconds)
 *   ?capture                deterministic mode: no RAF loop, frames rendered on demand
 *   ?w=1920&h=1080          fixed backing-store size (capture)
 *   ?debug                  HUD with time / phase / fps / tier
 *   ?loop                   restart automatically at the end
 *
 * Capture API (window.__kareem)
 *   ready          Promise<void>  resolves once assets are loaded and frame 0 is drawn
 *   duration       number         sequence length (s)
 *   tier           string         active tier
 *   renderAt(t)    Promise<void>  render the frame at time t (deterministic)
 *   play() / pause() / seek(t)
 *   errors         string[]       runtime errors captured on the page
 */
import { DURATION, TIERS } from './config.js';
import { createTimeline } from './timeline.js';
import { loadAssets } from './assets.js';
import { detectCapabilities } from './caps.js';

const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const DEBUG = params.has('debug');
const LOOP = params.has('loop');
const START_T = params.has('t') ? Math.max(0, Math.min(DURATION, parseFloat(params.get('t')) || 0)) : null;

const errors = [];
const onError = (msg) => {
  errors.push(String(msg));
  if (DEBUG) console.error(msg);
};
window.addEventListener('error', (e) => onError(e.message || e.error));
window.addEventListener('unhandledrejection', (e) => onError((e.reason && e.reason.message) || e.reason));

const $ = (id) => document.getElementById(id);
const stage = $('stage');
let canvas = $('scene');
const loader = $('loader');
const loaderBar = $('loaderBar');
const replayBtn = $('replay');
const hud = $('hud');

let resolveReady;
let rejectReady;
const ready = new Promise((res, rej) => {
  resolveReady = res;
  rejectReady = rej;
});

const api = {
  ready,
  duration: DURATION,
  tier: null,
  errors,
  caps: null,
  renderAt: async () => {},
  play: () => {},
  pause: () => {},
  seek: () => {},
  get time() { return clock.t; },
};
window.__kareem = api;

// dirty: the frame on screen is stale (seek, resize, the end): draw once even when not playing
const clock = { t: 0, playing: false, last: 0, ended: false, dirty: false };

/* ------------------------------------------------------------------ layout */
function layout(engine) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const aspect = 16 / 9;
  let w = vw;
  let h = vw / aspect;
  if (h > vh) {
    h = vh;
    w = vh * aspect;
  }
  if (CAPTURE && params.has('w') && params.has('h')) {
    w = parseInt(params.get('w'), 10);
    h = parseInt(params.get('h'), 10);
  }
  canvas.style.width = `${Math.round(w)}px`;
  canvas.style.height = `${Math.round(h)}px`;
  const tierInfo = TIERS[api.tier] || TIERS.lite;
  const dpr = CAPTURE ? 1 : Math.min(window.devicePixelRatio || 1, tierInfo.maxDpr);
  engine && engine.resize(Math.round(w), Math.round(h), dpr);
}

/* ------------------------------------------------------------------ engines */
// a canvas keeps the first context type it was asked for, so a tier that failed
// after creating a WebGL context would block the next one: swap in a clean element
function freshCanvas() {
  const next = canvas.cloneNode(false);
  canvas.replaceWith(next);
  canvas = next;
}

async function createEngine(tier, assets) {
  if (tier === 'canvas') {
    const { createCanvasEngine } = await import('./canvas/engine2d.js');
    return createCanvasEngine(canvas, assets, { capture: CAPTURE });
  }
  const { createGLEngine } = await import('./gl/engine.js');
  return createGLEngine(canvas, assets, tier, { capture: CAPTURE, debug: DEBUG });
}

function setLoader(f) {
  if (loaderBar) loaderBar.style.transform = `scaleX(${Math.max(0.02, f)})`;
}

function hideLoader() {
  if (!loader) return;
  if (CAPTURE) {
    loader.remove();
    return;
  }
  loader.classList.add('is-done');
  setTimeout(() => loader.remove(), 900);
}

/* ------------------------------------------------------------------ boot */
// one time in each part of the sequence (letters in flight, swarm, assembly, final hold):
// three.js compiles and links each program on its first draw, so a tier only counts as
// started once it has drawn all of them without an error
const PROBE_TIMES = [4, 12, 16, 24];
// a software rasteriser behind a masked renderer string (privacy modes) escapes caps.js, so a
// WebGL tier is only accepted once a warm frame of the assembly at 640x360, read back to be sure
// the GPU has finished it, takes less than slowMs: a hardware GPU needs a few ms, a software one
// 100-500 ms, too slow for either WebGL tier, and the canvas tier takes over. Not with a forced
// tier or in capture mode.
const SPEED_PROBE = { t: 16, width: 640, height: 360, slowMs: 40 };
const FORCED_TIER = ['full', 'lite', 'canvas'].includes(params.get('tier'));

async function boot() {
  const caps = detectCapabilities(params.get('tier'));
  api.caps = caps;
  if (!window.gsap) throw new Error('GSAP failed to load');
  const tl = createTimeline(window.gsap);

  let assets;
  let engine = null;
  const renderFrame = (t, dt) => {
    const state = tl.seek(t);
    engine.render(state, t, dt);
    if (hud) updateHud(state, t);
  };

  // try the preferred tier, then fall back (full -> lite -> canvas)
  const order = caps.tier === 'full' ? ['full', 'lite', 'canvas'] : caps.tier === 'lite' ? ['lite', 'canvas'] : ['canvas'];
  let lastErr;
  let glTooSlow = false; // the speed probe failed: the lite tier would be too slow as well
  for (const candidate of order) {
    if (glTooSlow && candidate !== 'canvas') continue;
    try {
      const ptier = TIERS[candidate].particles;
      if (!assets || assets.particleTier !== ptier) {
        assets = await loadAssets(ptier, setLoader);
        assets.particleTier = ptier;
      }
      api.tier = candidate;
      engine = await createEngine(candidate, assets);
      if (engine.sync && !FORCED_TIER && !CAPTURE) {
        const P = SPEED_PROBE;
        engine.resize(P.width, P.height, 1);
        renderFrame(P.t, 0); // compiles and uploads what the frame needs
        if (engine.errors.length) throw new Error(engine.errors[0]);
        await engine.finish(); // a RAF: the page is visible
        // the first read back also waits for what is left of that frame: keep the faster one
        const frameMs = () => {
          const t0 = performance.now();
          renderFrame(P.t, 0);
          engine.sync();
          return performance.now() - t0;
        };
        const ms = Math.min(frameMs(), frameMs());
        if (ms > P.slowMs) {
          glTooSlow = true;
          throw new Error(`a ${P.width}x${P.height} frame takes ${Math.round(ms)} ms, too slow to play`);
        }
      }
      layout(engine);
      // a frame is a pure function of t, so the probes leave nothing behind (the loader
      // still covers the stage); the first error ends them, so a failed program is not used again
      for (const t of PROBE_TIMES) {
        renderFrame(t, 0);
        if (engine.errors && engine.errors.length) break;
      }
      if (engine.finish) await engine.finish();
      if (engine.errors && engine.errors.length) throw new Error(engine.errors[0]);
      break;
    } catch (e) {
      lastErr = e;
      onError(`tier ${candidate} failed: ${e && e.message}`);
      if (engine) {
        try {
          if (engine.dispose) engine.dispose();
          if (engine.renderer && engine.renderer.forceContextLoss) engine.renderer.forceContextLoss();
        } catch (e2) {
          /* the next tier starts on a fresh canvas anyway */
        }
      }
      engine = null;
      freshCanvas();
    }
  }
  if (!engine) throw lastErr || new Error('no renderer available');
  document.documentElement.dataset.tier = api.tier;

  // resizing clears the canvas: redraw even when paused
  window.addEventListener('resize', () => {
    layout(engine);
    clock.dirty = true;
  });
  // so does a lost context once the browser restores it (a background tab on a phone, a GPU
  // reset): WebGL, or Canvas2D in the canvas tier
  const redraw = () => {
    clock.dirty = true;
  };
  canvas.addEventListener('webglcontextrestored', redraw);
  canvas.addEventListener('contextrestored', redraw);

  /* capture API */
  api.renderAt = async (t) => {
    clock.t = Math.max(0, Math.min(DURATION, t));
    renderFrame(clock.t, 1 / 30);
    if (engine.finish) await engine.finish();
  };
  api.seek = (t) => {
    clock.t = Math.max(0, Math.min(DURATION, t));
    clock.ended = clock.t >= DURATION;
    // the playback loop draws it; capture mode has no loop
    if (CAPTURE) renderFrame(clock.t, 0);
    else clock.dirty = true;
  };
  api.play = () => {
    if (clock.ended) clock.t = 0;
    clock.ended = false;
    clock.playing = true;
    clock.last = performance.now();
    replayBtn && replayBtn.classList.remove('is-visible');
  };
  api.pause = () => {
    clock.playing = false;
  };

  // first frame
  const t0 = START_T != null ? START_T : caps.reducedMotion && !CAPTURE ? DURATION : 0;
  clock.t = t0;
  renderFrame(t0, 0);
  if (engine.finish) await engine.finish();
  hideLoader();
  resolveReady();

  if (CAPTURE) return;

  if (caps.reducedMotion && START_T == null) {
    // respect reduced motion: show the final composition, offer playback
    clock.ended = true;
    replayBtn && replayBtn.classList.add('is-visible');
  } else if (START_T == null) {
    api.play();
  }

  /* playback loop */
  // the frame rate (adapt, HUD) is measured on the real RAF intervals; only the timeline step
  // is clamped, so a stall never jumps the sequence by more than 0.1 s
  let fpsAcc = 0;
  let fpsN = 0;
  let fps = 0;
  let prev = 0; // the previous RAF stamp
  let quiet = 0; // RAFs in a row that drew nothing
  const loop = (now) => {
    requestAnimationFrame(loop);
    let dt = 0;
    if (clock.playing) {
      const raw = (now - clock.last) / 1000;
      dt = Math.min(0.1, Math.max(0, raw));
      clock.last = now;
      clock.t += dt;
      if (clock.t >= DURATION) {
        if (LOOP) clock.t = 0;
        else {
          clock.t = DURATION;
          clock.playing = false;
          clock.ended = true;
          clock.dirty = true; // draw the last frame once
          replayBtn && replayBtn.classList.add('is-visible');
        }
      }
      // the first interval after play() can be <= 0 (RAF stamps the frame start)
      if (raw > 0) {
        if (engine.frameTime) engine.frameTime(raw * 1000, clock.t);
        fpsAcc += raw;
        fpsN++;
        if (fpsAcc > 0.5) {
          fps = fpsN / fpsAcc;
          fpsAcc = 0;
          fpsN = 0;
          if (engine.adapt) engine.adapt(fps);
        }
      }
    } else if (quiet >= 2 && now - prev < 100 && engine.idleTime) {
      // nothing was drawn in this interval or the one before (a frame's cost can spill into the
      // next one), and the tab was not hidden: it is the display's own refresh interval
      engine.idleTime(now - prev);
    }
    prev = now;
    // a paused, finished or reduced-motion frame does not change: draw only what is new
    if (clock.playing || clock.dirty) {
      clock.dirty = false;
      quiet = 0;
      renderFrame(clock.t, dt);
    } else {
      quiet++;
    }
    api.fps = fps;
  };
  requestAnimationFrame(loop);

  /* controls */
  replayBtn && replayBtn.addEventListener('click', () => {
    clock.t = 0;
    clock.ended = false;
    api.play();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (clock.playing) api.pause();
      else api.play();
    } else if (e.key === 'r' || e.key === 'R') {
      clock.t = 0;
      clock.ended = false;
      api.play();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const d = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.1 : 1);
      clock.t = Math.max(0, Math.min(DURATION, clock.t + d));
      clock.ended = clock.t >= DURATION;
      clock.dirty = true;
    } else if (e.key === 'd' || e.key === 'D') {
      hud && hud.classList.toggle('is-visible');
      clock.dirty = true; // refresh the HUD text when paused
    }
  });
  document.addEventListener('visibilitychange', () => {
    clock.last = performance.now();
    // one frame on return, in case the hidden tab's canvas was dropped without a context event
    if (document.visibilityState === 'visible') clock.dirty = true;
  });
}

function updateHud(state, t) {
  if (!hud.classList.contains('is-visible')) return;
  hud.textContent = `${t.toFixed(2)}s  ${state.phase}  tier:${api.tier}  ${api.fps ? api.fps.toFixed(0) + 'fps' : ''}`;
}

if (DEBUG && hud) hud.classList.add('is-visible');

boot().catch((e) => {
  onError(e && e.stack ? e.stack : e);
  rejectReady(e);
  if (loader) {
    loader.classList.add('is-error');
    const msg = loader.querySelector('.loader__label');
    if (msg) msg.textContent = 'This device could not start the sequence.';
  }
});
