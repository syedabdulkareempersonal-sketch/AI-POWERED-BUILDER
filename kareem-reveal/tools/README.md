# KAREEM reveal: tools

Everything here runs from the `kareem-reveal/` directory. The site itself has no build
step and no runtime dependencies. These tools are only for building assets, serving the site,
capturing frames, exporting video and running the automated checks.

| file | what it does |
|---|---|
| `build_assets.py`, `letterforms.py` | build `assets/` from the reference frame and a person matte |
| `person_alpha.png` | person alpha matte of the reference, 2720x1530, 8-bit. It is the input for `--person`. |
| `serve.cjs` | tiny static server with correct MIME types and no caching |
| `capture.cjs` | deterministic frame capture through `window.__kareem.renderAt(t)` and MP4 export |
| `qa.cjs` + `qa_metrics.py` | automated quality checks a-k, written out as a JSON and Markdown report |

## Requirements

* **Node 18+ with Playwright.** `require('playwright')` must resolve, which needs `NODE_PATH` or a local
  `npm i playwright`, and Chromium must be installed for it. In the project sandbox both are
  pre-installed: do **not** run `playwright install` there. WebGL2 works headless with SwiftShader, which
  is slow but correct.
* **Python 3 with numpy, scipy and Pillow** for the QA metrics (scikit-image is not needed).
  `build_assets.py` also needs `opencv-python-headless`.
* **ffmpeg and ffprobe** for `--mp4`.

## 1. Rebuild the assets

```sh
python3 tools/build_assets.py --reference source/reference-lossless.webp --person tools/person_alpha.png \
        [--out assets] [--debug /tmp/kareem-debug] [--seed 20261215]

# only the letter glass (under a minute): letters-glass.{webp,jpg}, letters-glass-aux.png and the
# glass entry of meta.json
python3 tools/build_assets.py --reference source/reference-lossless.webp --person tools/person_alpha.png \
        --out assets --glass-only
```

* `--reference`: the original reference frame, losslessly stored as `source/reference-lossless.webp`
  (2720 x 1530, pixel-identical to the PNG it came from). A rebuild from it reproduces `assets/` byte for
  byte. The derived `assets/reference.webp` (lossless, the final frame) and `assets/reference.jpg`
  (lossy fallback for browsers without WebP) are not inputs.
* `--person`: the person alpha matte (8-bit, any size, resized to the reference).
* `--out`: the output directory, default `assets/`.
* `--debug`: writes a PNG for every derived map. `--seed` makes particle sampling reproducible.
* Outputs:
  * `reference.webp`, `reference.jpg`
  * `person-mask.png`, `letters-mask.png` (1360x765)
  * `letters-sdf.png` (16-bit distance atlas) and `letters-height.png` (inflation height of the faces)
  * `letters-glass.webp` (2720x1048, sRGB, JPEG fallback `letters-glass.jpg`): the reference's own
    letter glass for the band of the frame the word occupies (from y = 184), specks of the particle
    swirl inpainted. Glass the reference hides is rebuilt from visible glass of the same colour group,
    in three passes: exact-geometry copies found by a coarse-to-fine search over translations, the R's
    bowl mapped from a straight run of K's stem, and a lookup by depth below the outline, outline
    normal and height for what is left.
  * `letters-glass-aux.png` (1360x524): R = how much of the pixel was rebuilt (0 = straight from the
    reference), G = owning letter x 40 (255 = none), so each letter takes only its own glass.
  * `particles-{hi,lo,cv}.bin` (16-byte records; see the docstring of `build_assets.py`)
  * `meta.json`: letter outlines, rims, ink boxes, stages, tiers and calibration.
* After a rebuild, run QA again. `qa.cjs --reuse-frames` notices the changed files and re-renders by itself.

## 2. Serve the site

```sh
node tools/serve.cjs 8123                     # http://127.0.0.1:8123/   (port 0 = random free port)
node tools/serve.cjs 8123 --host 0.0.0.0 --quiet
```

The server sends `no-cache` on every response, so edits to modules or assets show up on reload. It
supports Range requests, blocks path traversal, and answers only GET and HEAD. To use it from code:

```js
const { start } = require('./tools/serve.cjs');
const srv = await start(0, { quiet: true, mounts: { '/__page/': '/some/test/dir' } });
// srv.url, srv.port ... await srv.close();
```

`python3 -m http.server` works too, but it lets the browser cache files.

## 3. Capture frames and export the MP4

```sh
# the whole film at 1080p30 -> 900 PNGs + H.264 MP4
node tools/capture.cjs --tier full --fps 30 --from 0 --to 30 --width 1920 --height 1080 \
     --out out/frames --mp4 out/kareem-reveal.mp4 --crf 14

# a few stills
node tools/capture.cjs --tier canvas --width 960 --height 540 --times 1.5,3,8.2,19.7,29.9 --out /tmp/stills

# continue an interrupted capture (only frames without a valid PNG are rendered)
node tools/capture.cjs ...same options... --resume
```

How a capture works:

* It starts `serve.cjs` on a random port and opens `index.html?capture&tier=<t>&w=<W>&h=<H>` in headless
  Chromium with a W x H viewport.
* It waits for `window.__kareem.ready` and checks that `__kareem.tier` equals `--tier`. A silent fallback,
  for example from WebGL to canvas, is an error.
* For each frame it calls `await __kareem.renderAt(t)`, waits two animation frames, and saves the canvas
  `#scene` as an exact W x H PNG: `frame_00000.png`, `frame_00001.png`, ...
* Frame k is at `t_k = from + k / fps`, for every `t_k < to`. So 0..30 s at 30 fps is 900 frames, exactly
  30.000 s of video. `--times` renders an explicit list instead.
* It checks that `__kareem.time` equals the requested t and that the canvas backing store is W x H.
* Progress and per-frame timings are printed. `capture.json` in `--out` records the settings, the frame
  list and any errors.

Errors make the run fail loudly:

* Console errors, uncaught page errors, failed requests or HTTP errors, entries in `__kareem.errors`, a
  tier mismatch, a wrong canvas size, or a `renderAt` that throws or times out all count as errors.
* The run aborts on the first error and exits 1. `--keep-going` renders the remaining frames but still
  exits 1.
* Exit 2 means bad arguments, or `--resume` with different settings. Exit 130 means Ctrl+C: the current
  frame is finished and the manifest is saved first, so `--resume` continues cleanly.

Options:

| option | effect |
|---|---|
| `--url` | capture an already served page |
| `--page x.html` | serve a test page under `/__page/` next to the project |
| `--query` | extra URL parameters |
| `--port` | port for the built-in server |
| `--frame-timeout` / `--ready-timeout` | seconds; defaults 300 / 180, generous for SwiftShader |
| `--strict-gl` | treat WebGL `GL_INVALID_*` warnings as errors |
| `--browser-arg` | extra Chromium flag (repeatable) |
| `--headed` | show the browser window |
| `--verbose` | echo the page console |

Chromium flags:

* `--ignore-gpu-blocklist` and `--enable-unsafe-swiftshader` keep WebGL available headless.
* `--force-color-profile=srgb` makes screenshot pixels equal canvas pixels. Checked: a clear colour of
  0.2/0.4/0.6 comes back as 51/102/153.

The MP4 encode:

```
ffmpeg -framerate <fps> -i frame_%05d.png -frames:v N -c:v libx264 -preset slow -crf 14
       -vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p
       -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart
```

* RGB to YUV uses the BT.709 matrix, and the file is tagged to match, so players do not shift the colours.
  The default ffmpeg conversion uses BT.601 and leaves the file untagged.
* After encoding, `ffprobe` checks the frame count, size and frame rate.
* At CRF 14 the decoded video is about 40 dB PSNR against the PNGs. A 960x540 test of the whole film was
  43 MB, so expect a 1080p file several times larger. Raise `--crf` (18-20) for a smaller preview.
* The width and height must be even, and `--mp4` needs a range, not `--times`.

Speed in the sandbox: a canvas-tier frame at 960x540 renders in about 10-20 ms, and the screenshot adds
about 50 ms. On SwiftShader, WebGL-tier frames can take seconds, so start long captures in the background
and use `--resume` if they get interrupted.

## 4. Automated QA

```sh
node tools/qa.cjs --tier full                       # full sampling (0.1 s): ~290 frames at 960x540 + 2 at 1080p
node tools/qa.cjs --tier canvas --quick             # 0.25 s sampling: ~130 frames
node tools/qa.cjs --tier lite --checks cd           # only some checks (a-k)
node tools/qa.cjs --tier full --reuse-frames        # re-evaluate the last run's frames (refused if any project file changed)
node tools/qa.cjs --tier full --checks ak --gpu     # real-time playback on a machine with a GPU
node tools/qa.cjs --tier canvas --checks ak --cpu-reference   # enforce the canvas tier's frame times on a reference CPU
KAREEM_PY=/path/to/python node tools/qa.cjs ...     # python with numpy/scipy/Pillow
python3 tools/qa_metrics.py faults --job tools/qa-report/job.json   # check j against injected faults
```

The report goes to `tools/qa-report/` by default (`--out <dir>`). It contains:

* `report.md`: a summary table, warnings, a contact sheet, and details and images for each check.
* `report.json`: machine readable, including every threshold value.
* `playback.json`: every frame interval check k recorded.
* `images/` (among them `j_glass.png` and `k_frame_times.png`), plus `frames/`, which is git-ignored.

Exit codes: **0** means every check passed, **1** means at least one failed, **2** means the harness
could not run. QA frames are 960x540 (`--qa-size`). The final-frame check renders at 1920x1080
(`--final-size`). Check k plays the page in real time at 1920x1080 (`--play-size`, `--play-dpr`); with
`--quick` it plays one window of each phase and jumps between them. It always plays live, even with
`--reuse-frames`. The default is every check, `--checks abcdefghijk`.

Run time on this sandbox's SwiftShader, with `--quick`: canvas about 40 s, lite about 1.5 min, full
about 2.5 min. Check k accounts for 10 s (canvas) to 1 min (full) of that, and 0.5 to 2.7 min when it
plays the whole 30 s.

Python is found in this order: `--python`, `$KAREEM_PY`, the QA venv
`/tmp/claude-0/s/939854265010/scratchpad/venv/bin/python` (sandbox only), then `python3`. The interpreter
must import numpy, scipy and PIL.

| | check | rule (all thresholds are named and explained at the top of `qa_metrics.py`) |
|---|---|---|
| a | errors | No console errors, page errors, failed requests or `__kareem.errors` during the whole run. The tier is the one requested, the canvas is the requested size, and `renderAt` moves the clock. |
| b | letter order | For each letter, the mean luma of its `meta.letters[i].ink` box is < 0.07 just before its glint (`impact - glintLead - 0.05`) and at least 0.05 higher at `impact + 0.3`. First-lit times are strictly increasing K, A, R, E, E, M. |
| c | letter placement (8.2 s) | Lit mask vs `letters-mask.png` inside the letter band: IoU >= 0.85, ignoring a 12 ref-px band around the outline. Each letter's horizontal centroid error is < 1 % of the width. Each letter's displacement, the best-overlap shift against its vector outline, is < 1.5 % of width and height. |
| d | final frame (29.9 s, 24.0 s at 1080p) | Against `reference.webp`: PSNR >= 30 dB (RGB) and SSIM >= 0.95 (luma). |
| e | black frames / flicker (2.5-29.9 s) | Mean luma never falls below 0.004 after 3.0 s. A step between samples is at most 0.03 + 0.10 x dt, except within 0.12 s after an impact. The worst offenders are listed. |
| f | particle coverage (11.8 s) | At least 10 of 12 cells in a 4x3 grid have more than 0.2 % particle-light pixels outside the word. A baseline at 8.2 s, before the swarm, warns if the metric is not discriminative. |
| g | portrait (19.7 s; face at 16.4 s) | Inside `person-mask` (alpha > 0.5), after a 6 ref-px blur: luma Pearson >= 0.85 and mean abs RGB error < 0.09. In the face box at 16.4 s the correlation is >= 0.7. |
| h | stage order | The first time each region correlates > 0.6 with the reference is non-decreasing (0.3 s slack) in the order silhouette, cap, face, beard, hand, suit. The regions are the spec boxes intersected with the person mask; silhouette is a 12 px inner contour band. The silhouette also counts as landed when it shows as a lit outline (frame luma correlates > 0.6 with a ridge on its stage band), because the engines draw it glowing in the rim-light colours until the figure fills in. |
| i | determinism (extra) | 11.8 s, 4.0 s and 16.4 s are rendered again after the whole series and must match the first render (PSNR >= 45 dB). This enforces the engine contract that `render(state, t)` is a pure function of t. |
| j | letter glass (8.0 and 8.2 s; 20.5 vs 22.6 s) | Measured only on glass the reference itself shows: pixels the aux map marks as straight from the reference (R = 0) and owned by the letter, more than 6 ref px inside its outline and 10 ref px clear of the person matte, box-resized to the frame. Glass pixels the asset builder inpainted (more than 24/255 off the reference) are left out, and a letter fails if more than 3 % of its glass is such. (1) The word hold: per letter, RGB PSNR >= 24 dB and luma SSIM >= 0.80 against the resized reference, at 8.0 s and at 8.2 s. (2) The restore beat: per letter, luma SSIM >= 0.75 between the dimmed word (20.5 s) and the restored word (22.6 s) after a per-letter gain fit in linear light, so the letters may change brightness but not design. (3) Rebuilt glass, the glass the figure hides in the reference (aux R >= 128, owned by the letter, no person guard): at both samples, RGB PSNR >= 22 dB and luma SSIM >= 0.70 against the reference with letters-glass pasted wherever a letter owns the pixel. Every letter must pass at both samples; at 8.2 s the pixels within 96 ref px of the travelling word sheen are left out. |
| k | playback frame time (real time) | The page plays with no capture flag, as a viewer sees it. A script installed before the page's own records every `requestAnimationFrame` interval and gives it to the frame drawn before it. Per phase (intro, stamping, swarm, assembly, refine, hold): frames, median, p95, max, refreshes (wall time / the intro's median), dropped frames (an interval over 1.5x the intro's median) and the refreshes they miss (round(interval / intro median) - 1 each). Full and lite with a hardware GPU: a phase fails when it misses more than floor(1 %) of the refreshes it lasts. Canvas with `--cpu-reference`: a phase fails when its median interval is over max(1000 / 28 ms, 1.5x the intro's median), the rate engine2d.js adapts to. Where enforced, any interval over max(4x the intro's median, 100 ms) is a freeze and fails its phase. Otherwise (a software WebGL renderer, the same detection as `js/caps.js`, or canvas without the flag) k only reports, with a warning. A playback that does not finish (a stalled clock, a page that stops answering, a phase without frames) fails on every renderer. Errors, WebGL warnings (errors with `--strict-gl`) and other console warnings during playback also count in check a. |

### Calibration notes and deviations from the first spec

* **c.** A plain luma threshold does not work for the glass letters:
  * Their deep-red bevels have nearly the background's luma, and the cyan glow spreads past the outline.
    The best luma IoU on the canvas engine was 0.77, even though the letters sit exactly on the mask.
  * So "lit" uses the value channel, `max(R,G,B)`, at 25 % between the background and letter medians.
    The IoU ignores pixels within 12 ref px of the expected outline.
  * Raw / tolerant IoU: reference 0.954 / 0.969, canvas engine 0.816 / 0.906, mock 0.98 / 0.99.
  * Faults: moved 1 % right 0.816, 2 % right 0.70, scaled x1.05 0.74.
  * A 2 % vertical drop still scores IoU 0.92, so a per-letter displacement search (FFT overlap with the
    letter's vector outline, +-2.5 %) catches it at 1.5 %. Correct engines measure 0 px.
* **f.** A plain luma threshold counts smooth light such as the letter halo, haze and the intro glow:
  * With it, 10 cells already passed at 8.2 s on the canvas engine, before any particle existed.
  * "Particle light" is therefore luma more than 0.08 above the local background, using a white top-hat
    with 40 ref px spots.
  * Canvas engine: 0 cells at 8.2 s, 12 cells at 11.8 s (each at least 0.75 %).
  * Mock: 5 cells at 8.2 s, 12 cells at 11.8 s.
* **d.** Resampling the reference alone gives 36.7-46 dB and SSIM >= 0.977.
  * The vignette that `timeline.js` still applies in the final hold costs about 1 dB.
  * Film grain at 0.045 gives 28 dB. A gamma or sRGB mix-up gives 18 dB.
* **h.** The silhouette outline lands as dim rim-light glints, kept under the tone curve's shoulder and
  the bloom threshold, so its band correlates with the reference colours by 12.5 s on the full and lite
  tiers and 12.75 s on canvas. An earlier, much brighter outline glow kept the band correlation at
  0.4-0.55 until it faded. The lit-outline criterion (the outline's shape lit) was added for it and stays
  as a fallback, but no tier needs it now. With the stage windows reversed (mock fault) the check still
  fails.
* **i** is an addition to the original spec. It is the only check that catches accumulated simulation
  state.
* **j.** Per-letter values at 960x540:
  * Hold: full and lite 27.8-29.3 dB and SSIM 0.89-0.93; canvas 35.1-36.5 dB and 0.97-0.99. At 8.2 s
    the travelling sheen lies on the K (and the A's top left): with its pixels the K scores about
    18 dB, without them 28.9 dB.
  * Restore beat: SSIM 0.88-0.93 (full, lite) and 0.97-0.99 (canvas), at fitted gains of 1.36-1.49 and
    1.25-1.30.
  * The hold is deliberately not brightness-normalised: the word at x0.8 is borderline (23.4-27.8 dB)
    and at x0.6 it fails. The SSIM structure term alone was rejected for the restore beat: it scores a
    flat replacement 1.00.
  * Hold, rebuilt glass (86 % of the R's interior and 75 % of the first E's, which reference glass alone
    left unmeasured): full and lite 26.7-31.0 dB and SSIM 0.80-0.95, canvas 30.6-37.2 dB and 0.83-0.99
    (the engines add shimmer and glitter to rebuilt glass on purpose). It is compared with
    letters-glass itself, so it checks the engines against the asset; whether the rebuilt asset matches
    the letter's reference glass is for the asset build to check.
  * `python3 tools/qa_metrics.py faults --job <out>/job.json [--out rows.json]` replays j on a finished
    run's frames with faults injected into the letter regions, prints a table and exits 0 when every
    outcome is the expected one. The dimmed word at x0.6 or x1.6 passes unchanged, as it should. These
    fail: at the hold, the word at x0.6 (18.6-22.1 dB), a flat colour (11-13 dB) and a copy shifted by
    1 % of the width (11-15 dB); a flat colour at 8.0 s only or at 8.2 s only, and the word +70/255 at
    8.2 s only (11 dB: a sheen or compositing fault); on the rebuilt glass alone, an R/B swap
    (8.6-14 dB, which check c does not see) and flat grey (9.2-12.3 dB); on the dimmed word, a flat colour (SSIM 0.17-0.32), the 1 % shift
    (0.15-0.46), mirrored glass (0.09-0.28) and a 2 px blur (0.56-0.66).
* **k.** SwiftShader frame times say nothing about real GPUs: in this sandbox the WebGL tiers drop frames
  at 1080p, so k only reports for them here. On a machine with a GPU use `--gpu` (ANGLE on Vulkan, Metal
  or D3D11, per platform) or `--headed`. If Chromium still ends up on a software renderer, k warns and
  does not fail. The canvas tier draws with Canvas2D on the CPU, so the WebGL renderer says nothing
  about its frame times either: it is judged against its own target (engine2d.js adapts to 28 fps) and
  enforced only with `--cpu-reference`, on a quiet machine that stands for the devices the fallback
  serves. In this shared sandbox, canvas `--quick` plays stamping, swarm and assembly at a 33.3 ms
  median and refine/restore at 33-50 ms. Missed refreshes are counted one by one, so a 1 s freeze at
  60 Hz costs 59, not one dropped frame. With `--quick`, phase windows shorter than 100 refreshes allow
  no missed refresh at all: one hitch fails them, on purpose.

Every rule was also shown to fail on purpose. Each fault was injected into a throwaway mock page through
its `?bug=` switch, and only the targeted check failed, apart from legitimate knock-on effects:

| fault | failing checks |
|---|---|
| wrong letter order | b |
| letters moved 2 % right | c |
| letters dropped 2 % | c |
| gamma error in the final frame | d |
| black frames | e |
| swarm kept in the middle | f, g, h |
| blurred portrait | g |
| reversed stages | h |
| hidden per-call state | i, g |
| console error or throw | a |
| tier fallback | every check |

### Testing a page other than `index.html`

`--page some/test.html` (both `qa.cjs` and `capture.cjs`) serves that file's directory under `/__page/`
next to the project, so the page can import `/js/config.js`, `/js/timeline.js` and `/assets/...`.
`--url` points at any running server. The page must provide this capture API (see `js/main.js`):

* `window.__kareem = { ready, tier, duration, time, errors[], renderAt(t) -> Promise }`
* a `#scene` canvas sized to `?w` x `?h`

Frames for `--reuse-frames` are fingerprinted by path, size and mtime of every project file (except
`tools/`, `out/`, the report directory and video files) and of the `--page` directory.
