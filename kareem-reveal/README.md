# KAREEM — cinematic nano-particle reveal

A 30-second, fully code-driven title sequence that runs in the browser. Glass-and-metal letters
stamp **K → A → R → E → E → M** onto a black frame one at a time. The word then gives its energy
to a swarm of nano-particles that sweeps across the whole frame and physically flies in to
assemble the portrait from the reference image. Every frame is rendered live. Once the particles
have landed and built the portrait, a short refine pass sharpens it to the reference pixels and a
sweep restores the word's reflections, so the held final frame matches the reference composition.

```
BLACK SCREEN → LETTER-BY-LETTER METALLIC STAMPING → COMPLETE KAREEM TYPOGRAPHY
→ NANO-PARTICLE EXPANSION → PARTICLE-BASED PORTRAIT RECONSTRUCTION → EXACT FINAL REFERENCE IMAGE
```

## Run it

No build step and no runtime dependencies (three.js r160 and GSAP 3 are vendored).

```sh
cd kareem-reveal
node tools/serve.cjs 8123          # or: python3 -m http.server 8123
# open http://127.0.0.1:8123/
```

ES modules need an HTTP origin, so opening `index.html` from disk does not work.

| key | action |
|---|---|
| Space | play / pause |
| R | replay from the start |
| ← / → | step 1 s (Shift: 0.1 s) |
| D | timing HUD |

| URL parameter | effect |
|---|---|
| `?tier=full\|lite\|canvas` | force a rendering tier |
| `?t=12.5` | start paused at a time |
| `?debug` | HUD with time, phase, tier and fps |
| `?loop` | loop the sequence |
| `?capture&w=1920&h=1080` | deterministic mode for frame capture: no clock, frames rendered on demand through `window.__kareem.renderAt(t)` |

With `prefers-reduced-motion`, the page opens on the final composition and offers a replay button.

## Sequence

| time (s) | phase | what happens |
|---|---|---|
| 0 – 2.6 | 01 intro | black frame, faint dust, a controlled horizontal light sweep (crimson → cyan) |
| 2.3 – 7.6 | 02 stamping | each letter glints in the dark, flies in from depth along its own view ray, stamps at its exact final position (flash, short vibration of the letter, radial ripple, metal sparks falling from its rim) and then stays perfectly still. The camera is locked. Impacts: K 2.95, A 3.80, R 4.62, E 5.42, E 6.18, M 7.04 |
| 7.6 – 8.7 | hold | the complete word holds while a reflection travels across it |
| 8.55 – 12.4 | 03 expansion | particles lift off the letter rims, crimson from K‑A‑R and cyan from E‑E‑M, and spread across the whole frame on two trailing spiral arms. Curl-noise flow, depth parallax, depth of field and glowing motion trails |
| 10.2 – 19.4 | vortex | a coordinated swirl around the figure; free particles are pushed off the forming silhouette |
| 12.35 – 19.55 | 04 assembly | particles fly in and land on their exact targets in this order: silhouette, cap, face and sunglasses, beard and facial detail, raised hand and fingers, suit and shirt, surrounding particle atmosphere |
| 19.55 – 22.55 | final | stabilise; every landed cell resolves into the reference detail (refine); a soft light sweep restores the metallic reflections of the word; excess motion is removed |
| 22.55 – 30 | hold | the final frame (the reference composition) with a few floating particles |

All beats are in `js/config.js` (`BEATS`). Timing is identical on every tier.

## Architecture

```
index.html, css/reveal.css   stage, loader, replay button
js/main.js                   boot, tier fallback (full → lite → canvas), clock, capture API
js/caps.js                   capability detection → tier
js/config.js                 composition, camera, beats, palette, tunables, tiers
js/timeline.js               global timeline controller: GSAP timeline + pure per-letter pose,
                             camera shake and impact pulses (seekable to any time)
js/assets.js                 loads the reference, mattes, letter atlas and particle records
js/gl/engine.js              WebGL renderer: scenes, render order, adaptive quality
js/gl/letters.js             typography engine: each letter's body is the reference's own glass
                             (letters-glass), clipped to its outline from the SDF atlas; studio
                             reflections while it flies, impact flash, sheen, stamping along
                             the view ray, motion blur
js/gl/particles.js           GPU particle simulation (position passes into float targets,
                             instanced streak quads) and the lite vertex-evaluated variant
js/gl/glsl.js                shared GLSL: noise, curl flow, closed-form particle motion
                             (emergence, expansion, vortex, repulsion, flight, landing)
js/gl/fx.js                  background sweep and haze, dust, impact rings, sparks
js/gl/post.js                HDR bloom chain, ripple distortion, chromatic aberration pulse,
                             tone curve, grain; the final refine and restore sweep
js/gl/sdf.js                 person distance field (exact EDT) for repulsion
js/canvas/engine2d.js        Canvas2D fallback renderer (same timeline and letter glass,
                             23k particles)
tools/                       asset builder, static server, frame capture / MP4 export, QA
source/                      the reference frame, stored losslessly (input of the asset builder)
```

### Image sampling and target mapping

`tools/build_assets.py` turns the reference into the runtime assets:

* the six letterforms are traced as polygons (`tools/letterforms.py`) on the reference's exact
  glyph positions, and stored as a 16-bit signed-distance atlas (`letters-sdf.png`, high byte
  in R, low byte in G) with an inflation height map (`letters-height.png`) for the domed faces;
* the letters are made of the reference's own glass (`letters-glass.webp`): the band of the frame
  the word occupies, with the specks of the particle swirl lying over the glass inpainted. Glass the
  reference hides (behind the person, under the dense swirl) is rebuilt from visible glass of the
  same colour group: exact-geometry copies (same depth below the outline, same outward normal)
  found by a search over translations, the R's bowl as a straight run of K's stem bent around the
  counter, and a depth/normal/height lookup for the rest. `letters-glass-aux.png` records which
  letter owns each pixel and how much of it was rebuilt. Known limit: under the dense swirl outside
  the person (mostly the lower half of the second E) the rebuilt glass is brighter than the
  reference, so it darkens when the final frame takes over;
* the person matte is split into the seven assembly stages (silhouette band, cap, face and
  glasses, beard and facial detail, hand, suit and shirt, surrounding particles);
* every stage is sampled into particle targets (position, colour from the reference, rank within
  the stage, and the letter rim point the particle is born from). There are three density tiers:
  160,812 / 58,359 / 22,952 particles.

At runtime each particle's motion is a closed-form function of time, so the sequence is fully
seekable and deterministic: a frame at `t` is the same whether it is played, scrubbed or captured.

### Rendering tiers

| tier | needs | particles | technique |
|---|---|---|---|
| full | WebGL2 + float render targets | 160,812 | GPU position passes (current + previous frame) into float targets, instanced velocity streaks, HDR bloom |
| lite | WebGL1 or WebGL2 | 58,359 | the same motion evaluated per vertex, point sprites, LDR |
| canvas | Canvas2D (no WebGL, or WebGL on a software rasteriser) | 22,952 | CPU renderer with the same timeline, the same letter glass and the same assembly order |

The engine starts at the best tier the device supports. Phones default to the lite tier, and WebGL
that runs on a software rasteriser (SwiftShader, llvmpipe, Microsoft Basic Render Driver and the
like) gets the canvas tier; `?tier=` overrides both. Without `?tier=`, a WebGL tier is only accepted
once a warm 640x360 frame of the assembly (read back, so the GPU has finished it) takes less than
40 ms; otherwise the canvas tier takes over. This catches software rasterisers behind a masked
renderer string (privacy modes). Before the loader lifts, the chosen tier draws
one probe frame in each part of the sequence (letters in flight, swarm, assembly, final hold), so
every shader program is compiled and linked up front. A tier that fails to start or to draw a
probe hands over to the next one (full → lite → canvas). A WebGL context that the browser drops
and restores (a background tab on a phone, a GPU reset) is redrawn at once, also when paused or
ended. Shader errors that the fallback recovers from reach the console only with `?debug`; they
are always in `window.__kareem.errors`.

During playback each tier lowers its own cost when frames are slow. On the WebGL tiers "slow" is
measured against the display itself: its refresh interval is the median of at least 1 s of frame
intervals that show the display's own rate, idle ones (paused or ended, nothing drawn) or the black
intro's, so a `?t=` deep link or a seek that starts playback mid-sequence still measures the
display (nothing adapts until it is known). Only frames well over it count, so a 30 Hz display
with headroom never degrades. The steps are glow particles, bloom levels, then a pixel ratio of 1 that stays in
force across window resizes. Each step also halves how much glass a flying letter may shade per
frame (its motion-blur samples), and three slow frames in a row during a letter's flight halve
that budget at once. A moving letter keeps at least two motion-blur samples whatever the budget.
The canvas tier lowers its internal resolution instead (there a window is slow under 28 fps, or
over 1.5 refresh intervals on a display slower than about 42 Hz), and draws the final hold at full
resolution again. Capture mode never adapts: a captured frame does not depend on the machine.

## Capture, video and QA

See [`tools/README.md`](tools/README.md). In short:

```sh
node tools/capture.cjs --tier full --fps 30 --from 0 --to 30 --width 1920 --height 1080 \
     --out out/frames --mp4 out/kareem-reveal.mp4
node tools/qa.cjs --tier full
```

To rebuild the assets from the lossless reference (the result is byte-identical to `assets/`;
`assets/reference.webp`, the final frame, is itself lossless):

```sh
python3 tools/build_assets.py --reference source/reference-lossless.webp --person tools/person_alpha.png
```
