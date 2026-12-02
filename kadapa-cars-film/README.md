# KADAPA CARS — The Cinematic Automotive Brand Film

Deliverable: `KadapaCars_BrandFilm_9x16.mp4` — 1080×1920 (9:16), 30 fps, H.264 + AAC, 58 s.
(The MP4 and other media are git-ignored because of GitHub's file-size limit; the source below re-renders them.)

## What is in the film
| Time | Sequence |
|---|---|
| 0–6 s | Opening: near-dark studio, light sweeps across the DRL, chrome grille and alloy. "Your drive. / Your time. / Your freedom." |
| 6–14 s | Vehicle reveal: lights rise, orbit around the white Ertiga. "Maruti Suzuki ERTIGA VXI · 2026 · 7 seats · Petrol · White" |
| 14–24 s | Driving: dawn plateau highway, low tracking, side tracking, drone pull-back. "Pick your road." / "Start in Kadapa" |
| 24–32 s | Ghat road hairpins, front tracking into the low sun, wide valley shot. "Every turn is yours." |
| 32–40 s | Arrival at a blue-hour viewpoint, bags by the rear door. "Seven seats — Room for everyone." |
| 40–46 s | Destination plates: tea terraces and cloud valley. "Drive to Ooty / Munnar / Araku Valley" (places to drive to; no offices implied) |
| 46–52 s | Brand reveal: KADAPA CARS / Your drive. Your time. Your freedom. / Self-Drive Car Rental in Kadapa |
| 52–58 s | CTA held 6 s: Ready for your next journey? · Book your Ertiga on WhatsApp · +91 95156 24770 · kadapacars.com · Vehicle collection in Kadapa, by appointment · Your next road trip starts here. |

All facts come from kadapacars.com. No prices, no instant-confirmation claim, no humans, no voice-over.

## Honest notes
- The car is a **procedural 3D model** built in Three.js (lofted body, PBR pearl paint, clearcoat, chrome, tinted glass, alloys). It is a cinematic stand-in for the Ertiga, not a licensed CAD model or a photo. The site's AI illustrations were not used as photos.
- All environments are procedural 3D (sky shader, PMREM lighting, instanced vegetation). Foliage is stylised at close range.
- The score and all sound design are original and procedural (numpy/scipy): no stock music, no AI voices.

## Source (`source/`)
- `3d/` — `scene.html`, `scene.js` (renderer + post: DOF, grain, ACES, SMAA), `car.js` (the MPV), `world.js` (five sets), `shots.js` (camera/shot list as a function of time), `render3d.js` (headless Chromium frame renderer), `render_base.sh` (segmented parallel render with retries), `qc.py`, `BRIEF.md`, `BUILD_REPORT.md`, `tools/`.
- `audio/score.py` — writes `score.wav` (music), `sfx.wav` (automotive sound design), `mix.wav` (master, −16.8 LUFS, −1.0 dBTP).
- `typography/overlay.html` + `render_overlay.js` — the on-screen typography as a transparent PNG-sequence layer.
- `brand/kadapa-route-mark.svg`, `fonts/` (Inter).

## Rebuild
```bash
cd source/3d && npm install            # three.js
python3 ../audio/score.py              # -> mix.wav
NODE_PATH=$(npm root -g) node ../typography/render_overlay.js video --out overlay.mov
./render_base.sh 145 2                 # -> base.mp4 (1740 frames)
ffmpeg -i base.mp4 -i overlay.mov -i mix.wav -filter_complex "[0:v][1:v]overlay=format=auto,format=yuv420p[v]" \
  -map "[v]" -map 2:a -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 320k -shortest KadapaCars_BrandFilm_9x16.mp4
```
Requires Playwright's Chromium, Mesa llvmpipe, ffmpeg, numpy/scipy/soundfile.

## Second deliverable: `KadapaCars_Spot_9x16.mp4` (25 s, reference-style spot)
Built after the client shared a dark, glow-driven motion-graphics reference. Structure: light trail draws the K mark → wordmark · the real kadapacars.com mobile site inside a 3D-tilted phone (hero, scroll to the fleet card, tap) · real site sections fan out, the fleet card's button is pressed and the site's real pre-filled WhatsApp booking message appears · glowing route map Kadapa → Horsley Hills · the site's Ertiga image isolated and lit with a paint sheen and light swooshes · kinetic typography "Your drive. Your time. / Your freedom." with streak underlines · logo + kadapacars.com + WhatsApp number.
Source in `source/spot/`: `spot.html` (whole film as a function of time: canvas light trails, sparks, map; DOM phone/cards/type), `render.js` (frame renderer), `spot_audio.py` (original 120 BPM score + whooshes/impacts/UI, mastered to −14 LUFS / −1 dBTP), `grab2.js` (captures the live site), `site/` (captures + the cut-out car made with rembg). Final grade/bloom is an ffmpeg chain (planar RGB highlights → gaussian → screen blend).
