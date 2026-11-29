# DEEN VS DUNIYA — Scene Build Guide (for environment builders)

Root: `DVD=/tmp/claude-0/-home-user-AI-POWERED-BUILDER/5b352af6-47e5-513a-8f64-6aa1ae6856ae/scratchpad/dvd`
Read `$DVD/STORYBOARD.md` first (the film plan) and `$DVD/engine/lib.glsl` (shared GLSL you get for free).

## 1. How the engine works
- Headless Chromium + WebGL2 on Mesa llvmpipe (CPU). Every frame is a pure function of time — **deterministic**: no `Math.random()`, no `Date`, no state carried between frames.
- Each scene renders ONE full-screen fragment shader into an RGBA16F **linear HDR** buffer. The engine then composites typography, runs bloom (threshold ≈1.0), ACES tonemap, split-tone grade, vignette, grain, and packs to video.
- **Typography is NOT your job.** Never draw letters/words in the shader. Leave the text zones named in your brief calm and readable (darker/less busy), that's all.

## 2. Module format — `$DVD/engine/scenes/<env>.js`
```js
// ES module. Export SCENES: an array of scene objects.
const FRAG = `
// your GLSL (lib.glsl is auto-prepended; do NOT add #version or precision lines)
float map(vec3 p) { ... }
void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);   // uses uCamPos/uCamTgt/uCamRoll/uFov
  ...
  fragColor = vec4(colLinearHDR, 1.);
}`;
export const SCENES = [{
  id: 'e3_cliffs_dusk',          // unique
  start: 33.20, end: 51.30,      // FILM seconds (exact values from your brief)
  rs: 0.75,                      // render scale used at 4K (scene buffer = 3840*rs x 2160*rs, bicubic-upscaled); 1.0 if cheap
  frag: FRAG,                    // scenes may share one FRAG string (compiled once)
  update(t, lt, p) {             // t = film time, lt = t - start, p = lt/(end-start)
    return {
      cam: { pos: [x,y,z], tgt: [x,y,z], fov: 40 /*vertical deg*/, roll: 0 },
      k: [ [a,b,c,d], ... ],     // up to 16 vec4 → uniform vec4 uK[16] in the shader
      grade: { exposure: 1.0, bloom: 0.6, ... },   // optional, see §5
    };
  },
}];
```
- Uniforms always available: `uRes, uTime (film t), uT (local t), uP (0..1), uCamPos, uCamTgt, uCamRoll, uFov, uK[16]`. Output `fragColor`.
- Do all animation timing in JS `update()` (easing, keyframes) and pass values via `uK`, OR compute from `uTime` in GLSL — either is fine, but **key every visual event to the exact film times in your brief.**
- Write your own small JS helpers inside the module (lerp, smoothstep, keyframe interpolation, catmull-rom camera paths). No imports except optional `../text.js` easing helpers.
- GLSL ES 3.00 rules: loops need constant bounds (use `for (int i=0;i<N;i++){ if(...) break; }`); no recursion; `int` and `float` don't auto-convert; arrays need constant indices in loops or are fine with ints in ES3.

## 3. Look bible
- **Overall:** premium, restrained, cinematic. Think high-end title sequence — volumetric light, depth haze, carved geometry, dust motes, slow deliberate camera. NOT cartoonish, NOT neon-cyberpunk, NOT noisy.
- **Palette (linear HDR values):**
  - Night/void base: `vec3(0.006, 0.009, 0.016)` → deep midnight blue-black. Never pure black skies; never crushed.
  - Deen gold light: `vec3(1.0, 0.72, 0.38)` (emissive up to 4–12 for bloom cores).
  - Ivory stone: `vec3(0.62, 0.55, 0.45)` albedo.
  - Duniya steel/cool: `vec3(0.45, 0.62, 0.85)` light; glass tint `vec3(0.55, 0.75, 0.95)`.
  - Dusk sky: horizon `vec3(0.9, 0.45, 0.22)*0.8` → zenith `vec3(0.03, 0.05, 0.12)`.
- **Light:** one strong key (sun/moon/beam) + soft sky fill + emissive practicals (lamps, windows). Use soft shadows and AO (5-tap) where cheap. Atmospheric fog/haze with height falloff; **volumetric shafts** can be faked analytically (integrate a beam-cone density along the ray) or with a short 12–24 step march with jitter.
- **Bloom-friendly:** emissive cores > 1.0 so bloom does the glow. Keep large areas below ~0.8 so the grade doesn't wash out.
- **Islamic geometry:** 8-fold stars/rosettes, pointed arches, muqarnas suggestion, girih lines — crisp but anti-aliased (use `fwidth`-free analytic smoothing: smoothstep over ~1.5 pixels using distance / (uRes.y) scale).
- **Respect:** no humans, faces, animals or silhouettes of people; no writing; no religious text in geometry.

## 4. Quality rules (these are checked)
1. **Temporal stability at 4K:** no shimmering/aliasing, no flicker, no noise that crawls. Hash-jitter must be stable (seed by pixel only, or by pixel + frame with a smooth result). Prefer smooth noise. Thin lines need analytic AA.
2. **No artifacts:** no raymarch banding/holes, no NaNs (guard normalize/sqrt/pow), no hard clipping at far plane (fade into fog), no seams where repeated domains meet.
3. **Composition:** respect the text zones in your brief. Strong silhouette and depth layering (fg/mg/bg). Camera moves are eased (no linear starts/stops), slow, with subtle organic drift (smooth noise ≤ 0.3°).
4. **Continuity:** your scene must hold up at EVERY frame of its range (start to end), including the first/last 0.5 s (transitions overlap your edges — keep something meaningful on screen there).
5. **Performance budget:** run the bench (below). Target **≤ 350 ms per frame at 1920×1080** for your heaviest frame (that number includes ~110 ms of engine overhead). If heavier, lower step counts, use bounding volumes, or set `rs` lower (0.6–0.75). Never above 600 ms.

## 5. `grade` keys (optional per scene; all blend across transitions)
`exposure` (1), `bloom` (0.6), `threshold` (1.0), `sat` (1), `contrast` (1.04), `lift` [0,0,0], `gain` [1,1,1], `vignette` (0.55), `grain` (0.02), `fade` (1 = no fade; 0 = black), `shadowTint` [.92,.97,1.08], `highTint` [1.06,1,.9], `flash` (0; adds warm white), `ca` (0.012 chromatic aberration), `bloomRadius` (1).

## 6. Test harness — make your own `$DVD/engine/film_<env>.js`
```js
import { SCENES } from './scenes/<env>.js';
export const FILM = { scenes: SCENES, cues: [] };
```
Commands (run from `$DVD`; `NODE_PATH=$(npm root -g)` is required):
```bash
cd $DVD
# stills (PNG) at chosen frames (frame = round(t*30))
NODE_PATH=$(npm root -g) node engine/render.js stills --film ./film_<env>.js --frames 1000,1050 --w 960 --h 540 --outdir previews/<env>
# benchmark true frame cost (do this at 1920x1080 on your heaviest frames)
NODE_PATH=$(npm root -g) node engine/render.js bench --film ./film_<env>.js --frames 1000,1200 --w 1920 --h 1080
# short low-res motion check (optional): mp4 of a frame range
NODE_PATH=$(npm root -g) node engine/render.js video --film ./film_<env>.js --from 1000 --to 1090 --w 640 --h 360 --crf 23 --preset veryfast --out previews/<env>/motion.mp4
```
- `--film` path is relative to `engine/` (so `./film_<env>.js`). Shader compile errors print with line numbers; page errors print as `[pageerror]`.
- Look at your stills with the Read tool and critique them honestly against the brief, then iterate. Several iterations are expected.
- The machine has only 4 cores shared with other builders: keep stills at 960×540 for iteration, use 1920×1080 only for final checks and the bench. Don't render long videos.
- Do NOT edit shared files (`main.js`, `post.js`, `text.js`, `lib.glsl`, `render.js`, `film.js`). Copy any lib helper you want to change into your own FRAG under a new name.
