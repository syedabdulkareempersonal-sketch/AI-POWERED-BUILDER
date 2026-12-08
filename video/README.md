# Portfolio promo video — 30 s, 1080×1920 (9:16), 30 fps

A motion-graphics promo for the portfolio site, shown in its real mobile layout inside a phone frame.
Story: **Say hello → What I've worked on → What I've delivered → What I'm building → What I can build for you.**

Everything is HTML/JS. Every frame is a **pure function of time** (`window.__frame(t)`): no timers, no
`Math.random`, no `Date`, no CSS animation/transition. Chromium renders it frame by frame, ffmpeg encodes it.
`SPEC.md` is the single source of truth (geometry, timing, motion rules, truth rules, QA gates).

## Render

Requirements: Node 20+, Playwright with Chromium, ffmpeg, Python 3 with numpy (audio only).

```bash
cd video
node tools/lint.cjs                                   # code rules (no random/timers/linear easing, palette)
node tools/verify.cjs --step 0.1                      # layout audit: safe zone, min font size, margins, numbers
node tools/collect-sfx.cjs                            # scenes' sound cues -> out/sfx.json
python3 -I tools/music.py                             # synthesized music bed -> out/audio/music.wav
python3 -I tools/mix_sfx.py --sfx out/sfx.json --music out/audio/music.wav --out out/audio/mix.wav
node tools/render.cjs --workers 4 --audio out/audio/mix.wav   # 900 PNG frames -> out/showcase.mp4
node tools/framediff.cjs                              # hard-cut detector over out/frames (--frames DIR)
```

Handy while editing:

```bash
node tools/snap.cjs --t 12.5 --out /tmp/snap          # one frame as PNG (starts its own static server)
node tools/snap.cjs --range 10.8,11.2,0.0333 --sheet 4 --label --out /tmp/sheet   # labelled contact sheet
node tools/determinism.cjs                            # renders forward vs reverse; PASS if PSNR >= 45 dB
```

## Change the words or add real results

All copy lives in **`src/config.js`**. Edit it and re-render.

* `METRICS` drives Scene 3. The built-ins are the only real figures on the live site (6 products,
  8,167+ hours with AI (est.), 4 AI platforms, A+ certificate). **To add your real ad results**
  (ROAS, leads, CPA drop …) append items like
  `{ id:'roas', value:4.2, decimals:1, suffix:'x', label:'ROAS', chart:'bars', source:'client report Q3' }`;
  they render with the same card and count-up. Up to 4–6 cards work; the cadence compresses automatically.
* `callouts`, `industries` (Scene 2), `buildingProjects` (Scene 4), `kinetic`, `cta` (Scene 5), `name`, `roles`, `slogan`.
* **No invented numbers:** the video never shows a figure that is not in `config.js` with a `source`.

## Layout

```
SPEC.md                 spec, timing table, QA gates
src/index.html          1080x1920 stage + phone rig
src/core.js             engine: easing, phone/page rig, transitions, captions, glow, coordinate helpers
src/config.js           all copy + metrics
src/timing.json         scene windows, beat hits (4/11/18/25 s), fixed sound cues
src/scenes/s1..s5.js    one module per scene
src/assets/site/        Playwright captures of the real site (390x844 @3x) + manifest.json of element rects
src/assets/projects/    real logos / screenshots of the featured projects
src/assets/fonts/       Plus Jakarta Sans + Inter (OFL)
tools/                  render, snap, verify, lint, determinism, framediff, capture-site, audio
out/                    showcase.mp4 + audio (frames are git-ignored)
```

Re-capture the site (e.g. after the live site changes): `node tools/capture-site.cjs`
(`CAPTURE_CLOCK=live` to show today's live hours counter instead of the pinned 8,167+).

## Design rules baked in

* Palette `#0F172A #334155 #0369A1 #FFFFFF #F8FAFC` + accents `#10B981` (success) and `#D4AF37` (highlights).
* Plus Jakarta Sans headlines, Inter body. Overlay text ≥ 48 px. Nothing in the bottom 12 % (y > 1688).
* One continuous camera: transitions are 12-frame slides/zooms/crossfades, spring or ease-in-out, never linear, no hard cuts.
* 120 BPM music; beat-synced accent on each scene change (4, 11, 18, 25 s). No voice-over.
