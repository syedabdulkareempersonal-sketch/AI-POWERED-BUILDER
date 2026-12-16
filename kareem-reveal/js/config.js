/*
 * KAREEM — cinematic nano-particle reveal
 * Global configuration: composition, camera, timeline beats, palette and tunables.
 *
 * Every renderer (WebGL full / lite, Canvas2D fallback) reads the same values,
 * so the sequence keeps identical timing on every tier.
 */

/* ------------------------------------------------------------------ composition */
// The reference frame is the blueprint: every position is authored in its pixels.
export const COMPOSITION = Object.freeze({ width: 2720, height: 1530, aspect: 2720 / 1530 });

// 1 world unit = 1000 reference pixels. The z = 0 plane is the picture plane.
export const WORLD_PER_PX = 1 / 1000;
export const HALF_W = (COMPOSITION.width / 2) * WORLD_PER_PX; // 1.36
export const HALF_H = (COMPOSITION.height / 2) * WORLD_PER_PX; // 0.765

// Perspective camera framing the picture plane exactly (vertical fov).
export const CAMERA = Object.freeze({
  fov: 28,
  get distance() { return HALF_H / Math.tan((this.fov * Math.PI) / 360); }, // ~3.068
  near: 0.05,
  far: 60,
});

/** reference pixel -> world (picture plane) */
export function refToWorld(x, y) {
  return [(x - COMPOSITION.width / 2) * WORLD_PER_PX, (COMPOSITION.height / 2 - y) * WORLD_PER_PX];
}

/* ------------------------------------------------------------------ timeline */
export const DURATION = 30.0;

export const BEATS = Object.freeze({
  // Phase 01 — cinematic introduction
  dustIn: [0.25, 2.2],          // faint floating particles appear
  sweep: [0.95, 2.55],          // horizontal light sweep crosses the frame

  // Phase 02 — letter stamping: impact time of K, A, R, E, E, M
  impacts: [2.95, 3.8, 4.62, 5.42, 6.18, 7.04],
  glintLead: 0.62,              // a metallic glint appears this long before impact
  approach: 0.44,               // flight time from depth to the picture plane
  approachDepth: 6.5,           // start depth behind the plane (world units)
  settle: 0.6,                  // overshoot + vibration settle time after impact

  // Hold the completed word
  wordSheen: [7.75, 8.75],      // a reflection travels across the finished word
  hold: [7.6, 8.7],

  // Phase 03 — nano-particle expansion
  emerge: [8.55, 10.5],         // particles lift off the typography (staggered)
  expand: [9.0, 12.2],          // they travel across the entire composition
  letterDim: [8.9, 10.8],       // the word gives its energy to the swarm (dims)
  vortex: [10.2, 19.4],         // coordinated swirl around the figure

  // Phase 04 — portrait assembly (landing windows per stage)
  stages: [
    [12.35, 14.05],   // 0 silhouette — outline of the character
    [13.25, 15.0],    // 1 white prayer cap
    [14.05, 16.05],   // 2 face and sunglasses
    [14.85, 16.65],   // 3 beard and facial details
    [15.45, 17.35],   // 4 raised hand and fingers
    [16.05, 18.85],   // 5 suit and shirt
    [17.45, 19.55],   // 6 surrounding particle atmosphere
  ],
  flight: [1.45, 2.25],         // flight time (min..max) from the swirl to the target

  // Final frame
  stabilize: [19.55, 20.15],
  refinePortrait: [19.9, 21.35],  // particle mosaic resolves into the full-detail portrait
  restoreSweep: [20.55, 22.55],   // light sweep restores the metallic reflections of KAREEM
  finalHold: [22.55, DURATION],
});

export const STAGE_NAMES = ['silhouette', 'cap', 'face', 'beard', 'hand', 'suit', 'atmosphere'];
export const LETTER_CHARS = ['K', 'A', 'R', 'E', 'E', 'M'];

/* ------------------------------------------------------------------ palette */
export const PALETTE = Object.freeze({
  crimson: [0.92, 0.05, 0.1],
  crimsonDeep: [0.42, 0.0, 0.04],
  magenta: [0.78, 0.12, 0.42],
  cyan: [0.18, 0.78, 1.0],
  ice: [0.62, 0.9, 1.0],
  silver: [0.82, 0.86, 0.92],
  white: [1.0, 1.0, 1.0],
  // interior tint of each letter, sampled from the reference glass (core averages, boosted)
  letterCore: [
    [0.86, 0.04, 0.12],  // K
    [0.8, 0.05, 0.16],   // A
    [0.8, 0.07, 0.2],    // R
    [0.22, 0.6, 0.86],   // E
    [0.12, 0.66, 0.86],  // E
    [0.1, 0.7, 0.9],     // M
  ],
  // glass body of each letter, sRGB [top, middle, bottom] — measured medians of the
  // reference glass (thirds of the cap height, highlights excluded)
  letterBody: [
    [[0.37, 0.04, 0.16], [0.45, 0.006, 0.05], [0.65, 0.006, 0.05]],   // K
    [[0.27, 0.04, 0.17], [0.46, 0.006, 0.06], [0.66, 0.015, 0.09]],   // A
    [[0.3, 0.05, 0.18], [0.58, 0.008, 0.08], [0.68, 0.012, 0.075]],   // R
    [[0.07, 0.5, 0.68], [0.14, 0.17, 0.27], [0.13, 0.19, 0.27]],      // E
    [[0.03, 0.72, 0.835], [0.07, 0.17, 0.25], [0.12, 0.2, 0.27]],     // E
    [[0.04, 0.72, 0.835], [0.055, 0.29, 0.42], [0.11, 0.18, 0.24]],   // M
  ],
  // rim / reflection tint of each letter
  letterRim: [
    [0.62, 0.78, 1.0],
    [0.62, 0.82, 1.0],
    [0.7, 0.82, 1.0],
    [0.7, 0.9, 1.0],
    [0.72, 0.94, 1.0],
    [0.72, 0.94, 1.0],
  ],
});

/* ------------------------------------------------------------------ tunables */
export const TUNING = Object.freeze({
  // particles
  particleTierStep: { hi: 3, lo: 5, cv: 8 },    // reference-pixel sampling step per tier
  flightGlow: 1.35,          // brightness boost while airborne
  trailShutter: 1.0 / 100,   // motion-blur shutter for particle streaks (s)
  dofStrength: 7.0,          // circle of confusion per world unit of depth
  maxBokehPx: 26,
  // letters
  bevel: 30,                 // bevel width in reference px
  letterMotionSamples: 32,   // most sub-frame samples while a letter is in flight (adaptive)
  letterShutter: 1.0 / 42,
  // impacts
  // the camera stays locked: a stamped letter must remain perfectly still, so the impact
  // vibration lives on the letter being stamped (letterPose), never on the frame
  shakeAmp: 0,
  ripples: true,
  sparksPerImpact: 420,
  // dust
  dustCount: 1200,
  finalDustCount: 900,
});

/** Feature tiers. Decided once at boot (see caps.js). */
export const TIERS = Object.freeze({
  full: { label: 'full', particles: 'hi', gpgpu: true, hdr: true, bloomLevels: 6, maxDpr: 2 },
  lite: { label: 'lite', particles: 'lo', gpgpu: false, hdr: false, bloomLevels: 4, maxDpr: 1.5 },
  canvas: { label: 'canvas', particles: 'cv', gpgpu: false, hdr: false, bloomLevels: 0, maxDpr: 1 },
});
