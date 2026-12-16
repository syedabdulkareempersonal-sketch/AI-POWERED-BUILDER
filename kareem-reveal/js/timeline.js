/*
 * Global cinematic timeline controller.
 *
 * A paused GSAP master timeline owns every macro envelope (dust, light sweep,
 * ambient haze, word dimming, refinement, restore sweep ...). Each envelope is a
 * single keyframed tween spanning the whole sequence, so seeking to any time —
 * forwards or backwards — always yields the same values (no tween ordering
 * ambiguity). Physical motion that must be evaluated at arbitrary sub-frame
 * times (letter flight, impact vibration, camera shake) is closed-form and
 * exposed as pure functions.
 */
import { BEATS, CAMERA, DURATION, TUNING } from './config.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(v, 0, 1);
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// deterministic smooth 1-D noise (value noise with quintic fade), range ~[-1, 1]
function hash1(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function noise1(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return (hash1(i) * (1 - u) + hash1(i + 1) * u) * 2 - 1;
}

export const PHASES = [
  ['intro', 0],
  ['stamping', BEATS.impacts[0] - BEATS.glintLead],
  ['word', BEATS.impacts[5] + 0.25],
  ['expansion', BEATS.emerge[0]],
  ['assembly', BEATS.stages[0][0] - 1.6],
  ['final', BEATS.stabilize[0]],
  ['hold', BEATS.finalHold[0]],
];

export function phaseAt(t) {
  let name = PHASES[0][0];
  for (const [n, start] of PHASES) if (t >= start) name = n;
  return name;
}

/**
 * Pose of letter i at time t (pure function).
 *  z      depth offset from the picture plane (negative = farther away)
 *  alpha  body opacity
 *  glint  pre-stamp metallic reflection (0..1)
 *  flash  impact flash (0..1)
 *  rx/ry  small alignment rotation while in flight (radians)
 *  ox/oy  lateral arc offset (world units, applied on the picture plane)
 *  vx/vy  impact vibration offset (world units)
 *  landed whether the letter has reached the plane
 */
export function letterPose(i, t, out = {}) {
  const T = BEATS.impacts[i];
  const a = t - T;
  const ap = BEATS.approach;
  const depth = BEATS.approachDepth;
  const side = i < 3 ? -1 : 1;
  const lift = i % 2 === 0 ? 1 : -1;
  out.glint = 0;
  out.flash = 0;
  out.vx = 0;
  out.vy = 0;
  out.rx = 0;
  out.ry = 0;
  out.ox = 0;
  out.oy = 0;
  if (a < -BEATS.glintLead) {
    out.z = -depth;
    out.alpha = 0;
    out.landed = false;
    out.visible = false;
    return out;
  }
  out.visible = true;
  // glint: a cold reflection catching the letter's edge far away in the dark
  const g0 = -BEATS.glintLead;
  out.glint = a < ap * -1 + 0.08 ? Math.sin(Math.PI * clamp01((a - g0) / (BEATS.glintLead - ap + 0.08))) : 0;
  if (a < 0) {
    const u = clamp01((a + ap) / ap);           // 0 -> 1 across the flight
    // accelerating approach: the screen scale grows at a steadily rising logarithmic
    // rate, so the letter is seen travelling in rather than popping to size at the end
    const D = CAMERA.distance;
    const s = Math.pow(D / (D + depth), 1 - Math.pow(u, 1.4));
    out.z = D * (1 - 1 / s);
    out.alpha = Math.max(smooth(0.0, 0.5, u) * 0.92 + 0.08 * smooth(0.6, 1.0, u), 0.07 * out.glint);
    const r = 1 - (1 - (1 - u) * (1 - u));       // ease-out alignment of the rotation
    const rr = (1 - u) * (1 - u) * (0.6 + 0.4 * (1 - u));
    out.ry = side * 0.32 * rr;
    out.rx = -lift * 0.14 * rr;
    out.ox = side * 0.05 * r * (1 - u);
    out.oy = lift * 0.035 * r * (1 - u);
    out.landed = false;
    // during the glint (before the flight starts) only a ghost of the dark body shows,
    // so the reflection belongs to an object far away in the dark
    if (a < -ap) out.alpha = 0.07 * out.glint;
    return out;
  }
  // after impact: overshoot toward the camera, spring back, settle
  const k = i === 5 ? 1.25 : 1.0;
  out.z = 0.05 * k * Math.exp(-a / 0.075) * Math.sin((a * 2 * Math.PI) / 0.21);
  out.alpha = 1;
  out.flash = Math.exp(-a / 0.16);
  const vib = 0.005 * k * Math.exp(-a / 0.055);
  out.vx = vib * noise1(a * 110 + i * 17.3);
  out.vy = vib * noise1(a * 104 + i * 9.1 + 40);
  out.landed = true;
  return out;
}

/** camera shake offset at time t (world units / radians), pure */
export function cameraShake(t, out = {}) {
  let x = 0;
  let y = 0;
  let roll = 0;
  for (let i = 0; i < BEATS.impacts.length; i++) {
    const a = t - BEATS.impacts[i];
    if (a < 0 || a > 0.9) continue;
    const amp = TUNING.shakeAmp * (i === 5 ? 1.5 : 1) * Math.exp(-a / 0.11);
    x += amp * noise1(t * 36 + i * 11.7);
    y += amp * noise1(t * 33 + i * 5.3 + 70);
    roll += amp * 0.9 * noise1(t * 29 + i * 3.1 + 140);
  }
  out.x = x;
  out.y = y;
  out.roll = roll;
  return out;
}

/**
 * How far the vignette spares letter i at time t (0..1). The sparing mask is the letters'
 * landed footprint, so a letter in flight is darkened like the space it crosses (no fixed
 * stencil of its landing shape on the moving glass); once stamped it is spared, eased in over
 * the impact flash and the overshoot.
 */
export function vignetteSpare(i, t) {
  return smooth(0, 0.3, t - BEATS.impacts[i]);
}

/** the x (reference px) between neighbouring letters' ink: the six letters own separate columns */
export function letterColumns(letters) {
  return letters.slice(1).map((L, i) => 0.5 * (letters[i].ink[2] + L.ink[0]));
}

// glints on the landed silhouette outline: full while the outline is the only part of the
// figure that has formed (its landing window, stage 0), gone by the time the face has
// landed (end of stage 2), so it never reads as a lasting stroke
export function silhouetteGlow(t) {
  const a = BEATS.stages[0][1];
  const b = BEATS.stages[2][1];
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return 1 - x * x * (3 - 2 * x);
}

/**
 * sum of impact pulses (used for the frame-wide bloom / chromatic aberration boosts).
 * The letter's own flash is instantaneous; the frame-wide boost rises over ~2 frames
 * so a stamp never reads as a global flicker.
 */
export function impactPulse(t, tau = 0.18) {
  let p = 0;
  for (let i = 0; i < BEATS.impacts.length; i++) {
    const a = t - BEATS.impacts[i];
    if (a >= 0 && a < 2) p += (1 - Math.exp(-a / 0.022)) * Math.exp(-a / tau) * (i === 5 ? 1.2 : 1) * 1.25;
  }
  return p;
}

/**
 * Build the master timeline.
 * @param {object} gsap  the GSAP instance
 */
export function createTimeline(gsap) {
  const state = {
    t: 0,
    phase: 'intro',
    camPush: 0.35,          // dolly offset (world units toward -z), 0 = canonical framing
    dust: 0,                // ambient dust opacity
    sweep: -0.2,            // intro light sweep position (0..1 across the frame)
    sweepAmt: 0,            // intro light sweep intensity
    haze: 0,                // environment light spilled by the glass letters
    wordDim: 1,             // brightness of the typography (dims while the swarm forms)
    wordSheen: -0.3,        // reflection band travelling across the finished word (0..1)
    wordSheenAmt: 0,
    vortex: 0,              // coordinated swirl strength
    repel: 0,               // free particles are pushed out of the forming figure
    swarm: 0,               // airborne swarm visibility
    refine: 0,              // portrait refinement (particle mosaic -> full detail)
    restore: -0.1,          // restore sweep front (0..1 across the frame)
    restoreAmt: 0,
    finalDust: 0,           // subtle floating particles in the final hold
    bloom: 1,
    grain: 0.045,
    vignette: 0.32,
    letters: Array.from({ length: 6 }, () => ({})),
    shake: { x: 0, y: 0, roll: 0 },
    pulse: 0,
  };

  const tl = gsap.timeline({ paused: true });

  /**
   * One tween per property, spanning [0, DURATION], keyed by absolute times.
   * points: [[time, value, ease?], ...] (ease applies to the segment ending at that point)
   */
  function track(prop, points) {
    const pts = points.slice().sort((p, q) => p[0] - q[0]);
    if (pts[0][0] > 0) pts.unshift([0, pts[0][1]]);
    if (pts[pts.length - 1][0] < DURATION) pts.push([DURATION, pts[pts.length - 1][1]]);
    const keyframes = {};
    for (const [time, value, ease] of pts) {
      const pct = ((time / DURATION) * 100).toFixed(4) + '%';
      keyframes[pct] = ease ? { [prop]: value, ease } : { [prop]: value };
    }
    state[prop] = pts[0][1];
    tl.to(state, { keyframes, duration: DURATION, ease: 'none' }, 0);
  }

  const I = BEATS.impacts;
  track('camPush', [[0, 0.35], [2.75, 0, 'power2.inOut']]);
  track('dust', [[BEATS.dustIn[0], 0], [BEATS.dustIn[1], 0.4, 'power2.inOut'], [7.6, 0.36, 'sine.inOut'],
    [10.5, 0.3, 'power1.inOut'], [19.4, 0.24], [21.0, 0.0, 'power1.inOut']]);
  track('sweep', [[BEATS.sweep[0], -0.18], [BEATS.sweep[1], 1.18, 'power1.inOut']]);
  track('sweepAmt', [[BEATS.sweep[0], 0], [BEATS.sweep[0] + 0.35, 1, 'power2.out'],
    [BEATS.sweep[1] - 0.35, 1], [BEATS.sweep[1], 0, 'power2.in']]);
  const hazePts = [[0, 0], [2.0, 0.035, 'sine.inOut']];
  I.forEach((ti, i) => {
    hazePts.push([ti, 0.035 + 0.055 * i]);
    hazePts.push([ti + 0.45, 0.035 + 0.055 * (i + 1), 'power2.out']);
  });
  hazePts.push([BEATS.letterDim[0], 0.365], [BEATS.letterDim[1], 0.22, 'power2.inOut']);
  track('haze', hazePts);
  // the word lifts a little as the portrait settles; the restore sweep then brings it back
  // to its full reflections (ahead of the light the glass stays slightly subdued)
  track('wordDim', [[BEATS.letterDim[0], 1], [BEATS.letterDim[1], 0.52, 'power2.inOut'],
    [BEATS.stabilize[0] - 0.1, 0.52], [BEATS.restoreSweep[0] + 0.2, 0.76, 'power2.inOut'],
    [BEATS.restoreSweep[1], 0.86, 'sine.inOut']]);
  track('wordSheen', [[BEATS.wordSheen[0], -0.3], [BEATS.wordSheen[1], 1.3, 'power2.inOut']]);
  track('wordSheenAmt', [[BEATS.wordSheen[0], 0], [BEATS.wordSheen[0] + 0.2, 1], [BEATS.wordSheen[1] - 0.2, 1],
    [BEATS.wordSheen[1], 0]]);
  track('vortex', [[BEATS.vortex[0], 0], [BEATS.vortex[0] + 2.2, 1, 'power2.inOut'], [BEATS.vortex[1] - 1.2, 1],
    [BEATS.vortex[1], 0, 'power2.inOut']]);
  track('repel', [[BEATS.stages[0][0] - 0.4, 0], [BEATS.stages[0][1], 1, 'power2.inOut'],
    [BEATS.stages[6][1] - 0.4, 1], [BEATS.stages[6][1] + 0.2, 0, 'power1.in']]);
  track('swarm', [[BEATS.emerge[0], 0], [BEATS.emerge[0] + 0.6, 1, 'power2.out']]);
  track('refine', [[BEATS.refinePortrait[0], 0], [BEATS.refinePortrait[1], 1, 'power2.inOut']]);
  // front of the restore sweep (the composite completes the reference 0.22 behind it; the
  // front is slanted by +-0.06, so it must reach 1.06 + 0.22 for the whole frame)
  track('restore', [[BEATS.restoreSweep[0], -0.1], [BEATS.restoreSweep[1], 1.32, 'sine.inOut']]);
  track('restoreAmt', [[BEATS.restoreSweep[0], 0], [BEATS.restoreSweep[0] + 0.25, 1, 'power2.out'],
    [BEATS.restoreSweep[1] - 0.3, 1], [BEATS.restoreSweep[1], 0, 'power2.in']]);
  track('finalDust', [[BEATS.finalHold[0] - 0.9, 0], [BEATS.finalHold[0] + 1.2, 1, 'power2.inOut']]);
  track('grain', [[0, 0.045], [BEATS.restoreSweep[1], 0.045], [BEATS.finalHold[0] + 0.6, 0.0, 'power1.inOut']]);
  // the final frame is the reference itself: no vignette over it
  track('vignette', [[0, 0.32], [BEATS.restoreSweep[0], 0.32], [BEATS.finalHold[0], 0.0, 'power1.inOut']]);

  function seek(t) {
    const tt = clamp(t, 0, DURATION);
    tl.time(tt, true);
    state.t = tt;
    state.phase = phaseAt(tt);
    for (let i = 0; i < 6; i++) letterPose(i, tt, state.letters[i]);
    cameraShake(tt, state.shake);
    state.pulse = impactPulse(tt);
    return state;
  }

  seek(0);
  return { state, seek, duration: DURATION, timeline: tl };
}
