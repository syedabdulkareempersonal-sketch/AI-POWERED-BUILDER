#!/usr/bin/env python3
"""
KAREEM reveal: image metrics and pass/fail rules for tools/qa.cjs.

    python tools/qa_metrics.py plan < request.json          # which frames to render (JSON on stdout)
    python tools/qa_metrics.py evaluate --job job.json --out results.json
    python tools/qa_metrics.py faults --job job.json        # check j against injected faults (proof it fails)

qa.cjs is only the orchestrator (browser, capture, playback recording, error
collection, report). Every sampling time and every threshold of checks b-k lives
at the top of this file, with the reason for its value. Most were calibrated on
assets/reference.webp itself (numbers quoted below), so that a correct engine
passes with margin while the typical failure modes do not.

Conventions
  * frames are sRGB PNGs; values are used as 0..1 floats without linearisation
  * "luma" = Rec.709 weights on the sRGB values: 0.2126 R + 0.7152 G + 0.0722 B
  * boxes / distances are given in reference pixels (2720 x 1530) and scaled to
    the frame size, so every check works at any capture resolution
  * particle mosaics are compared after a Gaussian blur of SMOOTH_SIGMA_PX, i.e.
    at the scale of the particle spacing, so gaps between particles do not count
    as errors
  * two deliberate refinements of the original spec, both calibrated below:
    check c scores "lit" on max(R, G, B) and ignores a thin band around the
    letter outlines (glass letters + glow), and adds a per-letter displacement
    test; check f counts particle light above the local background (white
    top-hat), so smooth glow and haze are not mistaken for a spread swarm

Dependencies: numpy, scipy, Pillow (scikit-image is not required).
"""
import argparse
import json
import math
import os
import sys
import time

# =====================================================================================
# sampling plan (seconds on the master timeline)
# =====================================================================================
SERIES_STEP = 0.10          # spacing of the time series used by checks b, e and h ...
SERIES_STEP_QUICK = 0.25    # ... and with --quick (impacts are >= 0.76 s apart, stages ~0.6-0.9 s,
                            #     so 0.25 s still resolves every ordering question)
SERIES_FROM = 2.0           # series start: before the first glint (K glints at 2.95 - 0.62 = 2.33 s)
SERIES_TO = 29.9            # series end (last video frame of a 30 fps capture is 29.967 s)
FLICKER_FROM = 2.5          # check e starts here (spec); 2.0-2.5 only feeds the letter series
WORD_HOLD_T = 8.2           # check c: complete word, before the particles emerge (8.55 s)
COVERAGE_T = 11.8           # check f: swarm fully spread (expand ends 12.2 s), assembly starts 12.35 s
COVERAGE_BASELINE_T = 8.2   # check f diagnostic: the same metric before any swarm particle exists
FACE_T = 16.4               # check g: the face stage window closes at 16.05 s
PORTRAIT_T = 19.7           # check g/h: every stage landed (atmosphere ends 19.55 s), refinement starts 19.9 s
STAGE_SERIES_LEAD = 1.0     # check h series starts this long before the silhouette window (12.35 s)
FINAL_TS = (29.9, 24.0)     # check d: inside the final hold (from 22.55 s); rendered at the final size
DETERMINISM_TS = (11.8, 4.0, 16.4)  # check i: re-rendered after the main pass, out of order

# =====================================================================================
# b. letter order
# =====================================================================================
LETTER_BEFORE_MARGIN = 0.05  # the "before" sample is taken this long before the letter's glint starts
LETTER_AFTER_DELAY = 0.30    # the "after" sample: impact + 0.3 s (spec)
LETTER_DARK_MAX = 0.07       # mean luma of the ink box before the letter exists must stay below this.
                             #   reference: empty background median 0.007; a lit box averages 0.17 (K)
                             #   to 0.32 (M). 0.07 tolerates dust, haze and the flash of the neighbour
                             #   that landed 0.2 s earlier, but not a visible letter.
LETTER_LIT_DELTA = 0.05      # "clearly higher": after - before >= 0.05 (a lit K box is ~0.17 vs ~0.01)
LETTER_LIT_LEVEL = 0.5       # first-lit time = first sample from the "before" sample on whose box luma
                             #   crosses before + 0.5 * (after - before), and stays there one more sample.
                             #   Letters must light up strictly in the order K, A, R, E, E, M.

# =====================================================================================
# c. letter placement at the word hold
# =====================================================================================
WORD_IOU_MIN = 0.85          # IoU(lit mask, letters-mask.png) inside the letter band (spec)
WORD_BAND_MARGIN_PX = 80     # band = cap top .. baseline (meta.capHeight) +- 80 ref px
WORD_LIT_LEVEL = 0.25        # a pixel is "lit" when its value max(R, G, B) exceeds bg + 0.25 * (fg - bg);
                             #   bg / fg = median value outside / inside the expected letters. Value, not
                             #   luma: the glass letters mix cyan rims with deep red bevels whose luma is
                             #   barely above the background (best luma IoU on the canvas engine: 0.77).
                             #   On the reference a 0.25 level gives IoU 0.95, a 0.5 midpoint 0.82 and
                             #   Otsu 0.33 (it splits off the specular rims), so neither is usable.
WORD_LIT_CLAMP = (0.03, 0.30)  # ... clamped to a sane absolute range (reference 0.10, canvas engine 0.11)
WORD_GUARD_PX = 24           # background statistics ignore this ring (ref px) around the letters (bloom)
WORD_EDGE_TOL_PX = 12        # "don't care" band: pixels closer than 12 ref px to the expected outline are
                             #   left out of the IoU, so a glow halo or a soft / bevelled edge is not
                             #   scored as misplacement (the raw IoU is reported too). Calibration at
                             #   960x540, raw / tolerant IoU: reference 0.954 / 0.969, canvas engine
                             #   0.816 / 0.906. The same engine frame moved right by 1 % of the width:
                             #   0.816, by 2 %: 0.703, scaled x1.05: 0.744, moved down 2 %: 0.853 (which is
                             #   why the vertical displacement is checked separately, below).
WORD_CENTROID_MAX = 0.01     # per-letter horizontal centroid error, fraction of the frame width (spec).
                             #   Centroid of the lit pixels inside the letter's ink box vs. the centroid of
                             #   letters-mask in the same box (canvas engine: <= 0.62 %; moved 2 %: 1.7 %).
WORD_SHIFT_MAX = 0.015       # per-letter displacement (shift that maximises the overlap of the lit mask
                             #   with the letter's vector outline, searched over +-WORD_SEARCH) must stay
                             #   below 1.5 % of the frame width / height. Catches a vertical misplacement
                             #   that the band IoU and the horizontal centroid barely see (canvas engine
                             #   |dx|, |dy| <= 0.6 %; moved down 2 %: dy 1.5 - 2.2 %).
WORD_SEARCH = 0.025          # displacement search range, fraction of the frame width / height

# =====================================================================================
# d. final frame == reference
# =====================================================================================
FINAL_PSNR_MIN = 30.0        # dB, RGB. Resampling the reference alone gives 36.7 (box) .. 46 dB
                             #   (bicubic), 900 faint dust specks ~32.6 dB. Failures: a 0.32 vignette
                             #   31 dB (+ dust -> fail), film grain 0.045 28 dB, sRGB/linear mixup 18 dB.
FINAL_SSIM_MIN = 0.95        # SSIM on luma (Gaussian window sigma 1.5, Wang et al. 2004). Resampling
                             #   0.977-0.999, dust 0.976, grain 0.61, gamma error 0.57.

# =====================================================================================
# e. black frames / flicker
# =====================================================================================
LUMA_FLOOR_AFTER = 3.0       # the floor applies once the first letter (K, 2.95 s) has landed
LUMA_FLOOR = 0.004           # mean frame luma (~1/255). K alone on black already averages ~0.01, the
                             #   finished word ~0.07 and the final frame 0.168: only a dropped / black
                             #   frame gets below 0.004.
STEP_BASE = 0.03             # max |mean luma change| between consecutive samples = BASE + RATE * dt:
STEP_RATE = 0.10             #   0.040 at 0.1 s, 0.055 at 0.25 s. The fastest legitimate fade (refinement,
                             #   ~0.06 over 1.45 s) stays far below; a pop or black frame (~0.07+) does not.
IMPACT_GRACE = 0.12          # steps that touch [impact, impact + 0.12 s] are exempt (impact flashes)
WORST_N = 5                  # worst offenders listed in the report

# =====================================================================================
# f. particle coverage
# =====================================================================================
COVERAGE_GRID = (4, 3)       # columns x rows over the whole frame (spec)
COVERAGE_MIN_CELLS = 10      # cells that must show particle light (spec)
PARTICLE_LUMA_MIN = 0.08     # "visible particle light": luma above the LOCAL background by more than this
                             #   (white top-hat: luma minus its grey opening with a PARTICLE_SPOT_PX square).
                             #   A plain luma threshold also counts smooth light (letter halo, haze, the
                             #   intro glow): on the canvas engine 10 cells already passed at the word hold,
                             #   before any swarm particle exists. With the top-hat, at 960x540: canvas
                             #   engine word hold <= 0.03 % of a cell (0 cells), swarm >= 0.75 % (12 cells);
                             #   the scratch mock's bright dust: <= 0.36 % (5 cells) vs. >= 12 % (12 cells).
PARTICLE_SPOT_PX = 40        # largest particle / sprite size counted as a spot, ref px (14 px at 960x540).
                             #   Soft sprites (Gaussian sigma ~3 px at 960x540) still register at >= 0.4 %.
PARTICLE_MIN_FRAC = 0.002    # ... on more than 0.2 % of the cell's pixels (spec)
LETTER_GUARD_PX = 24         # the (dimmed) word and its rims are excluded: letters-mask dilated by
                             #   24 ref px. The middle row keeps 12-29 % of every cell.

# =====================================================================================
# g. portrait reconstruction
# =====================================================================================
SMOOTH_SIGMA_PX = 6.0        # comparison blur, ref px. The coarsest tier samples every 8 ref px, so a
                             #   mosaic is compared at the scale of its particle spacing.
PORTRAIT_CORR_MIN = 0.85     # Pearson correlation of luma inside person-mask (alpha > 0.5) at 19.7 s
PORTRAIT_MAE_MAX = 0.09      # mean |rgb error| (0..1) inside the mask. Mean reference value there is
                             #   0.24, so a mosaic may be ~35 % too dark / bright before it fails.
FACE_BOX = (1180, 430, 1600, 760)   # ref px x0, y0, x1, y1 (intersected with the person mask)
FACE_CORR_MIN = 0.70         # the face must already be recognisable at 16.4 s

# =====================================================================================
# h. stage order
# =====================================================================================
STAGE_ORDER = ('silhouette', 'cap', 'face', 'beard', 'hand', 'suit')
STAGE_BOXES = {              # ref px boxes (spec), each intersected with the person mask
    'cap': [(1150, 170, 1560, 440)],
    'face': [(1200, 480, 1580, 760)],
    'beard': [(1220, 800, 1560, 1040)],
    'hand': [(720, 500, 1080, 900)],
    'suit': [(500, 1150, 1100, 1500), (1650, 1150, 2150, 1500)],
}
SILHOUETTE_BAND_PX = 12      # silhouette region = inner contour band of the person mask, 12 ref px wide
                             #   (build_assets.py puts the silhouette stage on a 9 px band)
STAGE_CORR = 0.60            # a region has "landed" when its correlation with the reference exceeds 0.6
STAGE_TOL = 0.30             # landing times must be non-decreasing in STAGE_ORDER, with 0.3 s slack
OUTLINE_CORR = 0.60          # the silhouette may instead land as a lit outline: the engines draw it glowing in
                             #   the rim-light colours until the figure has filled in, which no colour
                             #   comparison of its band can see. "Lit outline" = the blurred frame luma
                             #   correlates > 0.6 with a ridge on the 9 px stage band (centre 4.5 ref px inside
                             #   the contour), over a ring of OUTLINE_RING_PX on both sides of it. Letters,
                             #   swarm, or a figure filling in from the inside (a step, not a ridge) stay below.
OUTLINE_RING_PX = 40         # ref px each side of the ridge centre

# =====================================================================================
# i. determinism (engine contract: render(state, t) is a pure function of t)
# =====================================================================================
DETERMINISM_PSNR_MIN = 45.0  # dB between the first render of t and a re-render after other times.
                             #   Identical output is "inf"; 45 dB still allows +-1 LSB GPU noise, while
                             #   any accumulated simulation state moves particles and drops far below.

# =====================================================================================
# j. letter appearance: the letters' bodies are the reference's own glass
# =====================================================================================
# Measured per letter, inside its outline, on two kinds of pixels (assets/letters-glass-aux.png, G ==
# letter * 40: its own glass): reference glass, R == 0 (straight from the reference), away from the
# figure, against the reference (1, 2); and rebuilt glass, the glass the figure hides in the reference,
# against the asset itself (3). Calibration below: 960x540, the three tiers (Dec 16).
GLASS_HOLD_TS = (WORD_HOLD_T, 8.0)  # (1) the word hold. Every letter must pass at both samples (a fault can
                             #   show at one time only). The travelling word sheen (7.75-8.75 s) has not
                             #   reached the word at 8.0 s and lies across the K (and the A's top left) at
                             #   8.2 s: the full tier's K scores 18.2 dB there, 28.9 dB without the pixels the
                             #   sheen lights, 29.3 dB at 8.0 s. So at 8.2 s those pixels are left out
                             #   (GLASS_SHEEN_*); a sample with less than GLASS_MIN_AREA left is not scored
GLASS_SHEEN_TWEEN = (-0.3, 1.3)    # the sheen as timeline.js and letters.js / engine2d.js draw it: wordSheen
GLASS_SHEEN_RANGE = (-300, 3020)   #   runs -0.3 -> 1.3 over BEATS.wordSheen (gsap power2.inOut: a cubic); its
GLASS_SHEEN_SLOPE = 0.42           #   centre line is x + 0.42 y = -300 + wordSheen * (2720 + 600) ref px
GLASS_SHEEN_GUARD_PX = 96    # pixels within 96 ref px of that line are not scored: the light reaches 2.6 x 24
                             #   = 62 ref px (engine2d.js cuts it there), the WebGL tiers' bloom further (8.2 s
                             #   vs 8.0 s, full tier: mean |diff| 5.6-7.7/255 at 62-72 ref px, 4.5-6.0 at
                             #   84-96, grain alone 3.5-3.8; lite 4.3-6.0, 3.6-4.4; canvas 0.1 beyond 62)
GLASS_DIM_T = 20.5           # (2) the word dimmed for the particle phase (wordDim ~0.74, the restore sweep
GLASS_RESTORED_T = 22.6      #   starts at 20.55 s) against the restored word (the sweep has resolved the
                             #   reference by 22.55 s)
GLASS_EDGE_PX = 6            # measured pixels lie more than 6 ref px (2 px at 960x540) inside the letter's
                             #   outline: edge resampling and the glow are not scored ...
GLASS_PERSON_ALPHA = 0.02    # ... and more than GLASS_PERSON_GUARD_PX outside the person matte (alpha above
GLASS_PERSON_GUARD_PX = 10   #   0.02): the figure's particle cells overhang the matte at 20.5 s
GLASS_SPECK_DIFF = 24        # reference-glass pixels where letters-glass differs from the reference by more
                             #   than 24/255 in a channel are the swirl specks build_assets.py inpainted
                             #   (0.05-1.3 % of a letter; WebP noise stays below 11 on 99 %): left out, +2 ref px
GLASS_SPECK_MAX = 0.03       # ... but when more than 3 % of a letter's reference glass differs, the asset is
                             #   not the reference's glass and the check fails
GLASS_MIN_AREA = 2000        # ref px^2 of measurable glass a letter needs. Smallest now: R 5.4k px at 960x540
                             #   (~44k ref px^2): the figure hides most of it
GLASS_HOLD_PSNR_MIN = 24.0   # dB (RGB) per letter and sample. full 27.76-29.27, lite 27.76-29.28, canvas
                             #   35.07-36.47 (WebGL: trilinear glass + grain + bloom; the error is high-frequency,
                             #   bias < 1.5/255). Faults (`faults`, all tiers): flat colour 11.2-13.3, copy
                             #   shifted 1 % W 11.4-14.8, word x0.6 18.6-22.1; by hand: shifted 0.5 % W 13-16,
                             #   blurred 2 px 18-20, x0.8 23.4-27.8. The hold is deliberately not brightness
                             #   normalised: the word must look like the reference there
GLASS_HOLD_SSIM_MIN = 0.80   # luma SSIM per letter and sample. full / lite 0.893-0.927, canvas 0.971-0.989.
                             #   Faults: flat 0.18-0.36, shifted 1 % W 0.14-0.45 (0.5 % W 0.20-0.57), blurred
                             #   0.53-0.64
GLASS_RESTORE_SSIM_MIN = 0.75  # (2) luma SSIM of 20.5 s against 22.6 s after a per-letter gain fit in linear
                             #   light, so the dimming itself is not scored. full 0.875-0.932, lite 0.885-0.932,
                             #   canvas 0.966-0.986; the dimmed word x0.6 or x1.6 scores the same. A different
                             #   glass: flat 0.17-0.32, shifted 1 % W 0.15-0.46 (0.5 % W 0.21-0.58), mirrored
                             #   0.09-0.28, blurred 2 px 0.56-0.66, the neighbour's glass (E <- E) 0.56-0.57,
                             #   the earlier palette-gradient design 0.23-0.41. Not the SSIM structure term
                             #   alone: it is blind to a flat replacement (1.00) and passes the gradient design
                             #   on K A R (0.92-0.94)
GLASS_REBUILT_MIN = 128      # (3) rebuilt glass at the hold samples: aux R >= 128 (mostly rebuilt: blends are in
                             #   neither term), owned by the letter, GLASS_EDGE_PX inside its outline, every
                             #   reference pixel under the frame pixel such. No person guard: the figure is not
                             #   on screen at the hold, and it would empty the selection (E1 16.7k px -> 45).
                             #   Without this term most of the R (86 %) and E1 (75 %) went unmeasured. Compared
                             #   with the reference that has letters-glass pasted wherever a letter owns the
                             #   pixel (resized like the reference), so it checks the engines against the asset;
                             #   the asset's own rebuild is build_assets.py's to check
GLASS_REBUILT_PSNR_MIN = 22.0  # dB (RGB) per letter and sample. The engines add a slow shimmer and glitter to
                             #   rebuilt glass on purpose: full / lite 26.7-31.0, canvas 30.6-37.2. Faults on the
                             #   rebuilt pixels only: R/B swapped 8.6-14.1 (c still passes: it scores max(R,G,B)),
                             #   channels rotated 8.1-15.2, flat grey 9.2-12.3, shifted 1 % W 9.9-12.9, blurred
                             #   2 px 18.3-21.3, x0.6 in linear light 19.3-21.4 (x1.4 passes: 22.0-23.5)
GLASS_REBUILT_SSIM_MIN = 0.70  # luma SSIM, same pixels: full / lite 0.803-0.946, canvas 0.833-0.991. Faults:
                             #   flat grey 0.13-0.23, shifted 1 % W 0.15-0.27, blurred 2 px 0.54-0.69 (an R/B
                             #   swap keeps 0.71-0.98: the PSNR catches that)

# =====================================================================================
# k. playback frame time (real-time playback, not the capture API)
# =====================================================================================
# qa.cjs opens index.html?tier=<t> without ?capture; the page starts playing by itself once loaded, as
# for a viewer. Every requestAnimationFrame interval is attributed to the sequence time of the frame
# drawn at its start. Phases: intro 0 - PLAY_INTRO_END, stamping - BEATS.emerge[0] (swarm) -
# BEATS.stages[0][0] (assembly) - BEATS.stabilize[0] (refine / restore) - BEATS.finalHold[0] (hold) - end.
PLAY_INTRO_END = 2.05        # the black intro, just before the K glints (2.33 s). Its median interval is the
                             #   display's frame interval (main.js / engine.js measure the refresh the same way)
PLAY_QUICK_WINDOWS = ((0.0, 5.0), (10.4, 11.9), (15.0, 16.5), (20.6, 22.1), (23.0, 24.5))
                             #   --quick plays only these (sequence s), seeking from one to the next: the whole
                             #   intro, the K A R stamps (the R is the largest letter in flight), the spread
                             #   swarm (slowest capture frames at 11.5 s), mid assembly, the restore sweep and
                             #   the hold. The interval at a seek and the one after it are not scored
PLAY_DROP_FACTOR = 1.5       # a dropped frame = an interval longer than 1.5x the intro's median (spec). It costs
                             #   the viewer round(interval / median) - 1 refreshes: a 1 s freeze at 60 Hz is 59
                             #   missed refreshes, not one dropped frame
PLAY_DROP_BUDGET = 0.01      # full / lite on a hardware GPU: at most floor(1 %) of the refreshes a phase lasts
                             #   (its wall time / the intro median, not its frame count, which a freeze shrinks)
                             #   may be missed: 0 below 100 refreshes (1.7 s at 60 Hz), 4 in the 7.2 s assembly
PLAY_FREEZE_FACTOR = 4.0     # ... and on every tier no single interval may be longer than max(4x the intro's
PLAY_FREEZE_MS = 100.0       #   median, 100 ms), whatever the budget
PLAY_CANVAS_FPS = 28         # the canvas tier draws with Canvas2D on the CPU and aims lower: engine2d.js adapt()
                             #   lowers its resolution while playback stays below 28 fps (on a display slower
                             #   than ~42 Hz: 1.5 refreshes). A canvas phase passes when its median interval is
                             #   at most max(1000 / 28 ms, 1.5x the intro's median) and nothing freezes (above)
PLAY_INTRO_MIN = 8           # intervals the intro needs for a usable median
PLAY_SOFTWARE_RE = r'SwiftShader|llvmpipe|lavapipe|softpipe|Software|Basic Render|WARP'
# Enforced: full / lite when the WebGL renderer is a GPU (not PLAY_SOFTWARE_RE, the detection of caps.js); canvas
# with qa.cjs --cpu-reference, i.e. on a quiet machine that stands for the devices it serves (its frame times
# depend on the CPU and its load, not on the WebGL renderer, so the software-renderer caveat says nothing about
# it). Otherwise k only reports. An incomplete recording (a stalled clock, a phase without frames) always fails.
# For scale only, SwiftShader without a GPU at 1920x1080, whole 30 s (Dec 16): canvas 30 s wall, intro 16.7 ms,
# 404 / 1321 intervals over 25 ms; lite 118 s, intro 300 ms, particle phases 450-633 ms median; full 162 s,
# intro 300 ms, particle phases 633-833 ms median. Every WebGL tier drops frames there; only a GPU run can pass.
# Canvas in this shared 4-core sandbox, --quick (three runs): stamping, swarm and assembly 33.3 ms median (on
# target), refine / restore 33-50 ms (its 1.5 s window leaves adapt() little time), worst interval 50-83 ms.

LUMA_W = (0.2126, 0.7152, 0.0722)
REF_W, REF_H = 2720, 1530


# =====================================================================================
# plan
# =====================================================================================
def _grid(a, b, step):
    n = int(math.floor((b - a) / step + 1e-6))
    ts = [round(a + k * step, 3) for k in range(n + 1)]
    if ts[-1] < b - 1e-6:
        ts.append(round(b, 3))
    return ts


def make_plan(req):
    beats = req['beats']
    quick = bool(req.get('quick'))
    checks = set(req.get('checks') or 'abcdefghijk')
    step = SERIES_STEP_QUICK if quick else SERIES_STEP
    qa = set()
    final = set()
    det = []
    grid = _grid(SERIES_FROM, SERIES_TO, step)
    if 'e' in checks:
        qa.update(t for t in grid if t >= FLICKER_FROM - 1e-6)
    if 'b' in checks:
        last = beats['impacts'][-1] + LETTER_AFTER_DELAY + 0.3
        qa.update(t for t in grid if t <= last + 1e-6)
        for T in beats['impacts']:
            qa.add(round(T - beats['glintLead'] - LETTER_BEFORE_MARGIN, 3))
            qa.add(round(T + LETTER_AFTER_DELAY, 3))
    if 'c' in checks:
        qa.add(WORD_HOLD_T)
    if 'f' in checks:
        qa.update((COVERAGE_T, COVERAGE_BASELINE_T))
    if 'g' in checks:
        qa.update((FACE_T, PORTRAIT_T))
    if 'h' in checks:
        a = beats['stages'][0][0] - STAGE_SERIES_LEAD
        qa.update(t for t in grid if a - 1e-6 <= t <= PORTRAIT_T + 1e-6)
        qa.add(PORTRAIT_T)
    if 'd' in checks:
        final.update(FINAL_TS)
    if 'i' in checks:
        det = list(DETERMINISM_TS)
        qa.update(det)
    if 'j' in checks:
        qa.update(GLASS_HOLD_TS + (GLASS_DIM_T, GLASS_RESTORED_T))
    playback = None
    if 'k' in checks:
        dur = float(req.get('duration') or 30.0)
        starts = [('intro', 0.0), ('stamping', PLAY_INTRO_END), ('swarm', beats['emerge'][0]),
                  ('assembly', beats['stages'][0][0]), ('refine/restore', beats['stabilize'][0]),
                  ('hold', beats['finalHold'][0])]
        phases = [[n, s, starts[k + 1][1] if k + 1 < len(starts) else dur] for k, (n, s) in enumerate(starts)]
        windows = [list(w) for w in PLAY_QUICK_WINDOWS] if quick else [[0.0, dur]]
        playback = {'phases': phases, 'windows': windows, 'duration': dur}
    return {'qa': sorted(qa), 'final': sorted(final), 'determinism': det, 'seriesStep': step, 'quick': quick,
            'playback': playback}


# =====================================================================================
# image helpers
# =====================================================================================
def _np():
    import numpy as np
    return np


def load_rgb(path):
    np = _np()
    from PIL import Image
    with Image.open(path) as im:
        a = np.asarray(im.convert('RGB'), dtype=np.float32)
    return a / 255.0


def luma(rgb):
    return rgb[..., 0] * LUMA_W[0] + rgb[..., 1] * LUMA_W[1] + rgb[..., 2] * LUMA_W[2]


def blur(img, sigma):
    from scipy import ndimage
    if sigma <= 0:
        return img
    if img.ndim == 3:
        return ndimage.gaussian_filter(img, (sigma, sigma, 0), mode='nearest')
    return ndimage.gaussian_filter(img, sigma, mode='nearest')


def pearson(a, b):
    np = _np()
    a = a.astype(np.float64).ravel()
    b = b.astype(np.float64).ravel()
    if a.size < 3:
        return 0.0
    a = a - a.mean()
    b = b - b.mean()
    d = math.sqrt(float((a * a).sum()) * float((b * b).sum()))
    if d < 1e-12:
        return 0.0
    return float((a * b).sum() / d)


def psnr(a8, b8):
    np = _np()
    mse = float(((a8.astype(np.float64) - b8.astype(np.float64)) ** 2).mean())
    return float('inf') if mse == 0 else 10.0 * math.log10(255.0 ** 2 / mse)


def ssim_map(x, y, data_range=255.0):
    """per-pixel SSIM, Gaussian window sigma 1.5 (truncate 3.5), K1 0.01, K2 0.03"""
    np = _np()
    from scipy import ndimage
    x = x.astype(np.float64)
    y = y.astype(np.float64)
    f = lambda z: ndimage.gaussian_filter(z, 1.5, truncate=3.5)
    mx, my = f(x), f(y)
    sxx = f(x * x) - mx * mx
    syy = f(y * y) - my * my
    sxy = f(x * y) - mx * my
    c1 = (0.01 * data_range) ** 2
    c2 = (0.03 * data_range) ** 2
    return ((2 * mx * my + c1) * (2 * sxy + c2)) / ((mx * mx + my * my + c1) * (sxx + syy + c2))


def ssim(x, y, data_range=255.0):
    """mean SSIM of ssim_map, border cropped (same definition as
    skimage.metrics.structural_similarity(gaussian_weights=True, use_sample_covariance=False))"""
    p = 5
    return float(ssim_map(x, y, data_range)[p:-p, p:-p].mean())


def load8(path):
    np = _np()
    from PIL import Image
    with Image.open(path) as im:
        return np.asarray(im.convert('RGB'), dtype=np.uint8)


def srgb_to_linear(c):
    np = _np()
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0.04045) + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    np = _np()
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 0.0031308) ** (1 / 2.4) - 0.055)


def disk_dilate(mask, r):
    from scipy import ndimage
    if r <= 0:
        return mask.copy()
    return ndimage.distance_transform_edt(~mask) <= r


def disk_erode(mask, r):
    from scipy import ndimage
    if r <= 0:
        return mask.copy()
    return ndimage.distance_transform_edt(mask) > r


class Geometry:
    """reference-derived masks and boxes at one frame size (cached per size)"""

    def __init__(self, assets_dir, meta, size):
        np = _np()
        from PIL import Image
        self.W, self.H = size
        self.sx = self.W / REF_W
        self.sy = self.H / REF_H
        self.meta = meta
        with Image.open(os.path.join(assets_dir, meta['reference']['file'])) as im:
            ref = im.convert('RGB').resize((self.W, self.H), Image.LANCZOS)
            self.ref8 = np.asarray(ref, dtype=np.uint8)
        self.ref = self.ref8.astype(np.float32) / 255.0
        self.ref_y = luma(self.ref)

        def mask(name):
            with Image.open(os.path.join(assets_dir, meta[name]['file'])) as im:
                m = im.convert('L').resize((self.W, self.H), Image.BILINEAR)
                return np.asarray(m, dtype=np.float32) / 255.0 > 0.5

        self.person = mask('personMask')
        self.letters = mask('lettersMask')
        self.sigma = SMOOTH_SIGMA_PX * self.sx
        self.ref_y_s = blur(self.ref_y, self.sigma)
        self.ref_s = blur(self.ref, self.sigma)

    def px(self, v):
        return v * self.sx

    def box(self, b):
        x0, y0, x1, y1 = b
        return (max(0, int(math.floor(x0 * self.sx))), max(0, int(math.floor(y0 * self.sy))),
                min(self.W, int(math.ceil(x1 * self.sx))), min(self.H, int(math.ceil(y1 * self.sy))))

    def box_mask(self, boxes):
        np = _np()
        m = np.zeros((self.H, self.W), bool)
        for b in boxes:
            x0, y0, x1, y1 = self.box(b)
            m[y0:y1, x0:x1] = True
        return m

    def letter_masks(self):
        """one mask per letter, rasterised from meta.letters[i].paths (2x supersampled)"""
        if getattr(self, '_letter_masks', None) is None:
            np = _np()
            from PIL import Image, ImageDraw
            ss = 2
            out = []
            for L in self.meta['letters']:
                im = Image.new('L', (self.W * ss, self.H * ss), 0)
                d = ImageDraw.Draw(im)
                for hole in (False, True):          # all outlines first, then cut the holes
                    for p in L['paths']:
                        if bool(p.get('hole')) == hole and len(p['pts']) >= 3:
                            d.polygon([(x * self.sx * ss, y * self.sy * ss) for x, y in p['pts']],
                                      fill=0 if hole else 255)
                out.append(np.asarray(im.resize((self.W, self.H), Image.BILINEAR), dtype=np.uint8) > 127)
            self._letter_masks = out
        return self._letter_masks

    def glass_maps(self, assets_dir):
        """the glass assets at reference size: (band slices, rebuilt weight, owner, glass, reference), uint8.
        meta.glass: glass pixel (x, y) = reference pixel (x0 + x, y0 + y); the aux map is auxScale x smaller
        (R = rebuilt weight, 0 = reference; G = owning letter * 40, 255 = none)"""
        if getattr(self, '_glass_maps', None) is None:
            np = _np()
            from PIL import Image
            g = self.meta['glass']
            s = int(g.get('auxScale', 1))
            gx0, gy0, gw, gh = int(g['x0']), int(g['y0']), int(g['width']), int(g['height'])
            with Image.open(os.path.join(assets_dir, g['aux'])) as im:
                aux = np.asarray(im.convert('RGB'))
            with Image.open(os.path.join(assets_dir, g['file'])) as im:
                glass = np.asarray(im.convert('RGB'))
            with Image.open(os.path.join(assets_dir, self.meta['reference']['file'])) as im:
                ref = np.asarray(im.convert('RGB'))
            band = (slice(gy0, gy0 + gh), slice(gx0, gx0 + gw))
            up = lambda c: np.repeat(np.repeat(aux[..., c], s, 0), s, 1)[:gh, :gw]
            self._glass_maps = (band, up(0), up(1), glass, ref)
        return self._glass_maps

    def glass_selection(self, assets_dir):
        """check j (1, 2): per letter, the frame pixels that show the reference's own glass (see GLASS_*), and
        per-letter stats"""
        if getattr(self, '_glass_sel', None) is None:
            np = _np()
            from PIL import Image
            from scipy import ndimage
            band, rebuilt, owner, glass, ref = self.glass_maps(assets_dir)
            rh, rw = ref.shape[:2]
            # the swirl specks the builder inpainted: the asset is not the reference there
            diff = np.abs(glass.astype(np.int16) - ref[band].astype(np.int16)).max(-1)
            speck = ndimage.binary_dilation(diff > GLASS_SPECK_DIFF, iterations=2)
            with Image.open(os.path.join(assets_dir, self.meta['personMask']['file'])) as im:
                alpha = np.asarray(im.convert('L').resize((self.W, self.H), Image.BILINEAR), dtype=np.float32) / 255.0
            guard = disk_dilate(alpha > GLASS_PERSON_ALPHA, GLASS_PERSON_GUARD_PX * self.sx)
            sels, stats = [], []
            for i, (L, lm) in enumerate(zip(self.meta['letters'], self.letter_masks())):
                own = (rebuilt == 0) & (owner == i * 40)
                keep = np.zeros((rh, rw), np.float32)
                keep[band] = own & ~speck
                # a frame pixel counts only when every reference pixel under it is reference glass
                frac = np.asarray(Image.fromarray(keep).resize((self.W, self.H), Image.BOX), dtype=np.float32)
                m = (frac >= 0.999) & ~guard & disk_erode(lm, GLASS_EDGE_PX * self.sx)
                n = int(own.sum())
                sels.append(m)
                stats.append({'letter': f'{i}:{L["char"]}', 'refPx': n, 'speck': float((own & speck).sum()) / max(1, n),
                              'px': int(m.sum()), 'area': float(m.sum()) / (self.sx * self.sy)})
            self._glass_sel = (sels, stats)
        return self._glass_sel

    def rebuilt_selection(self, assets_dir):
        """check j (3): per letter, the frame pixels that show glass the reference hides (GLASS_REBUILT_MIN), and
        what they must show: the reference with letters-glass pasted wherever a letter owns the pixel, resized
        like ref8 (uint8)"""
        if getattr(self, '_rebuilt_sel', None) is None:
            np = _np()
            from PIL import Image
            band, rebuilt, owner, glass, ref = self.glass_maps(assets_dir)
            want = ref.copy()
            mine = owner != 255
            want[band][mine] = glass[mine]
            with Image.fromarray(want) as im:
                exp8 = np.asarray(im.resize((self.W, self.H), Image.LANCZOS), dtype=np.uint8)
            sels = []
            for i, lm in enumerate(self.letter_masks()):
                keep = np.zeros(ref.shape[:2], np.float32)
                keep[band] = (rebuilt >= GLASS_REBUILT_MIN) & (owner == i * 40)
                # a frame pixel counts only when every reference pixel under it is rebuilt glass
                frac = np.asarray(Image.fromarray(keep).resize((self.W, self.H), Image.BOX), dtype=np.float32)
                sels.append((frac >= 0.999) & disk_erode(lm, GLASS_EDGE_PX * self.sx))
            self._rebuilt_sel = (sels, exp8)
        return self._rebuilt_sel


# =====================================================================================
# evaluation
# =====================================================================================
class Frames:
    def __init__(self, frames):
        self.by_set = {}
        for f in frames:
            self.by_set.setdefault(f['set'], {})[int(round(f['t'] * 1000))] = f['path']

    def path(self, s, t):
        p = self.by_set.get(s, {}).get(int(round(t * 1000)))
        return p if p and os.path.exists(p) else None

    def times(self, s):
        return sorted(k / 1000.0 for k, p in self.by_set.get(s, {}).items() if p and os.path.exists(p))


def fmt(v, d=3):
    if v is None:
        return 'n/a'
    if isinstance(v, float) and math.isinf(v):
        return 'inf'
    return f'{v:.{d}f}'


def result(cid, name, passed, summary, md='', metrics=None, images=None, warnings=None):
    return {'id': cid, 'name': name, 'pass': passed, 'summary': summary, 'details_md': md,
            'metrics': metrics or {}, 'images': images or [], 'warnings': warnings or []}


def missing(cid, name, what):
    return result(cid, name, False, f'missing frame(s): {what}', f'Missing frame(s): {what}. Was the capture aborted?')


class Evaluator:
    def __init__(self, job):
        np = _np()
        self.np = np
        self.job = job
        self.assets = job['assets']
        with open(os.path.join(self.assets, 'meta.json')) as f:
            self.meta = json.load(f)
        self.beats = job['beats']
        self.frames = Frames(job['frames'])
        self.images_dir = job['imagesDir']
        os.makedirs(self.images_dir, exist_ok=True)
        self._geo = {}
        self.series = {}     # t -> per-frame summary (qa set)
        self.qa_size = tuple(job['qaSize'])
        self.final_size = tuple(job.get('finalSize') or job['qaSize'])

    def geo(self, size):
        size = tuple(size)
        if size not in self._geo:
            self._geo[size] = Geometry(self.assets, self.meta, size)
        return self._geo[size]

    def img_rel(self, name):
        return os.path.join(os.path.basename(self.images_dir.rstrip('/')), name)

    # ------------------------------------------------------------- one pass over the series
    def summarize_series(self, need_regions_from):
        np = self.np
        G = self.geo(self.qa_size)
        letter_boxes = [G.box(L['ink']) for L in self.meta['letters']]
        regions = self.stage_regions(G)
        outline = self.outline_ridge(G)
        t0 = time.time()
        times = self.frames.times('qa')
        for k, t in enumerate(times):
            rgb = load_rgb(self.frames.path('qa', t))
            if rgb.shape[:2] != (G.H, G.W):
                raise SystemExit(f'frame at t={t} is {rgb.shape[1]}x{rgb.shape[0]}, expected {G.W}x{G.H}')
            y = luma(rgb)
            s = {'mean': float(y.mean()),
                 'letters': [float(y[b[1]:b[3], b[0]:b[2]].mean()) for b in letter_boxes]}
            if t >= need_regions_from - 1e-6 and t <= PORTRAIT_T + 1e-6:
                ys = blur(y, G.sigma)
                s['regions'] = {name: pearson(ys[m], G.ref_y_s[m]) for name, m in regions.items()}
                s['outline'] = pearson(ys[outline[0]], outline[1])
            self.series[t] = s
            if (k + 1) % 50 == 0:
                log(f'  summarized {k + 1}/{len(times)} frames ({time.time() - t0:.1f}s)')
        log(f'  summarized {len(times)} frames in {time.time() - t0:.1f}s')

    def stage_regions(self, G):
        from scipy import ndimage
        regions = {}
        dist = ndimage.distance_transform_edt(G.person)
        regions['silhouette'] = G.person & (dist <= max(1.0, SILHOUETTE_BAND_PX * G.sx))
        for name, boxes in STAGE_BOXES.items():
            regions[name] = G.box_mask(boxes) & G.person
        return regions

    def outline_ridge(self, G):
        """(ring mask, ridge values on it) for the lit-outline form of the silhouette (see OUTLINE_CORR)"""
        np = self.np
        from scipy import ndimage
        d = ndimage.distance_transform_edt(~G.person) - ndimage.distance_transform_edt(G.person)
        c = -4.5 * G.sx
        w = float(np.hypot(G.sigma, 4.5 * G.sx))
        ring = np.abs(d - c) <= OUTLINE_RING_PX * G.sx
        return ring, np.exp(-((d[ring] - c) / w) ** 2)

    # ------------------------------------------------------------- b. letter order
    def check_b(self):
        name = 'Letter order (K, A, R, E, E, M)'
        B = self.beats
        letters = self.meta['letters']
        times = sorted(self.series)
        rows = []
        ok = True
        firsts = []
        for i, L in enumerate(letters):
            T = B['impacts'][i]
            tb = round(T - B['glintLead'] - LETTER_BEFORE_MARGIN, 3)
            ta = round(T + LETTER_AFTER_DELAY, 3)
            if tb not in self.series or ta not in self.series:
                return missing('b', name, f'letter {L["char"]} t={tb} / t={ta}')
            before = self.series[tb]['letters'][i]
            after = self.series[ta]['letters'][i]
            thr = before + LETTER_LIT_LEVEL * (after - before)
            seq = [t for t in times if t >= tb - 1e-9]
            first = None
            for k, t in enumerate(seq):
                v = self.series[t]['letters'][i]
                nxt = self.series[seq[k + 1]]['letters'][i] if k + 1 < len(seq) else v
                if v >= thr and nxt >= thr and after - before > 0:
                    first = t
                    break
            dark_ok = before < LETTER_DARK_MAX
            lit_ok = (after - before) >= LETTER_LIT_DELTA
            firsts.append(first)
            row_ok = dark_ok and lit_ok and first is not None
            ok &= row_ok
            rows.append(dict(letter=f'{i}:{L["char"]}', impact=T, t_before=tb, before=before, t_after=ta, after=after,
                             first_lit=first, dark_ok=dark_ok, lit_ok=lit_ok))
        order_ok = all(f is not None for f in firsts) and all(firsts[k] < firsts[k + 1] for k in range(len(firsts) - 1))
        ok &= order_ok
        md = ['| letter | impact | before (t / luma) | after (t / luma) | first lit | lit - impact | |',
              '|---|---|---|---|---|---|---|']
        for r in rows:
            flags = []
            if not r['dark_ok']:
                flags.append(f'not dark before (>= {LETTER_DARK_MAX})')
            if not r['lit_ok']:
                flags.append(f'not clearly lit after (delta < {LETTER_LIT_DELTA})')
            if r['first_lit'] is None:
                flags.append('never lit')
            dl = None if r['first_lit'] is None else r['first_lit'] - r['impact']
            md.append(f"| {r['letter']} | {r['impact']:.2f} | {r['t_before']:.2f} / {fmt(r['before'])} | "
                      f"{r['t_after']:.2f} / {fmt(r['after'])} | {fmt(r['first_lit'], 2)} | {fmt(dl, 2)} | "
                      f"{'ok' if not flags else '**' + '; '.join(flags) + '**'} |")
        md.append('')
        md.append(f"Order of first-lit times: {', '.join(fmt(f, 2) for f in firsts)} -> "
                  f"{'strictly increasing' if order_ok else '**NOT strictly increasing**'}.")
        md.append(f'Box = meta.letters[i].ink; dark if mean luma < {LETTER_DARK_MAX}; lit = crosses '
                  f'before + {LETTER_LIT_LEVEL} x (after - before).')
        bad = [r['letter'] for r in rows if not (r['dark_ok'] and r['lit_ok'] and r['first_lit'] is not None)]
        summary = ('letters light up in order K A R E E M' if ok else
                   ('order wrong: ' if not order_ok else '') + (f"problem letters: {', '.join(bad)}" if bad else ''))
        return result('b', name, ok, summary.strip(), '\n'.join(md), {'letters': rows, 'firstLit': firsts, 'orderOk': order_ok})

    # ------------------------------------------------------------- c. word placement
    def lit_word_mask(self, rgb, G, band):
        """value-channel lit mask of the word (see WORD_LIT_LEVEL) -> (lit, thr, bg, fg)"""
        np = self.np
        v = rgb.max(-1)
        exp = G.letters
        bgm = band & ~disk_dilate(exp, WORD_GUARD_PX * G.sx)
        fgm = band & disk_erode(exp, max(1.0, 6 * G.sx))       # letter interior, 6 ref px from the edge
        bg = float(np.median(v[bgm])) if bgm.any() else 0.0
        fg = float(np.median(v[fgm])) if fgm.any() else 0.0
        thr = min(max(bg + WORD_LIT_LEVEL * (fg - bg), WORD_LIT_CLAMP[0]), WORD_LIT_CLAMP[1])
        return (v > thr) & band, thr, bg, fg

    def displacement(self, lit, mask, box, G):
        """shift (dx, dy) in frame px that maximises overlap(lit shifted back, letter mask); None if no light"""
        np = self.np
        from scipy.signal import fftconvolve
        mx = max(1, int(round(WORD_SEARCH * G.W)))
        my = max(1, int(round(WORD_SEARCH * G.H)))
        bx0, by0, bx1, by1 = box
        x0, x1 = max(0, bx0 - mx), min(G.W, bx1 + mx)
        y0, y1 = max(0, by0 - my), min(G.H, by1 + my)
        L = lit[y0:y1, x0:x1].astype(np.float64)
        E = mask[y0:y1, x0:x1].astype(np.float64)
        if L.sum() < 1 or E.sum() < 1:
            return None
        C = fftconvolve(L, E[::-1, ::-1], mode='same')       # C[c + d] = sum_p L(p + d) E(p)
        cy, cx = L.shape[0] // 2, L.shape[1] // 2
        win = C[max(0, cy - my):cy + my + 1, max(0, cx - mx):cx + mx + 1]
        oy, ox = cy - max(0, cy - my), cx - max(0, cx - mx)
        best = float(win.max())
        if best <= 0.5:
            return None
        cand = np.argwhere(win >= best - 1e-4 * best)         # ties: smallest shift
        dy, dx = min(((int(a) - oy, int(b) - ox) for a, b in cand), key=lambda d: d[0] * d[0] + d[1] * d[1])
        return dx, dy

    def check_c(self):
        np = self.np
        from scipy import ndimage
        name = f'Letter placement at the word hold (t={WORD_HOLD_T})'
        p = self.frames.path('qa', WORD_HOLD_T)
        if not p:
            return missing('c', name, f't={WORD_HOLD_T}')
        G = self.geo(self.qa_size)
        rgb = load_rgb(p)
        cap0, cap1 = self.meta.get('capHeight', [286, 1122])
        y0 = max(0, int(math.floor((cap0 - WORD_BAND_MARGIN_PX) * G.sy)))
        y1 = min(G.H, int(math.ceil((cap1 + WORD_BAND_MARGIN_PX) * G.sy)))
        band = np.zeros((G.H, G.W), bool)
        band[y0:y1] = True
        lit, thr, bg, fg = self.lit_word_mask(rgb, G, band)
        e = G.letters & band
        # distance of every pixel to the expected outline (inside or outside)
        dist = np.where(G.letters, ndimage.distance_transform_edt(G.letters), ndimage.distance_transform_edt(~G.letters))
        care = band & (dist > WORD_EDGE_TOL_PX * G.sx)
        iou_raw = float((lit & e).sum()) / max(1.0, float((lit | e).sum()))
        iou = float((lit & e & care).sum()) / max(1.0, float(((lit | e) & care).sum()))
        rows = []
        ok_l = True
        masks = G.letter_masks()
        for i, L in enumerate(self.meta['letters']):
            box = G.box(L['ink'])
            bx0, by0, bx1, by1 = box
            xs = np.arange(bx0, bx1, dtype=np.float64) + 0.5
            le = e[by0:by1, bx0:bx1]
            ll = lit[by0:by1, bx0:bx1]
            ce = float((le.sum(0) * xs).sum() / max(1, le.sum()))
            n_lit = int(ll.sum())
            cl = float((ll.sum(0) * xs).sum() / n_lit) if n_lit else None
            err = abs(cl - ce) / G.W if n_lit else float('inf')
            lc = care[by0:by1, bx0:bx1]
            liou = float((le & ll & lc).sum()) / max(1.0, float(((le | ll) & lc).sum()))
            d = self.displacement(lit, masks[i], box, G)
            dxf = None if d is None else d[0] / G.W
            dyf = None if d is None else d[1] / G.H
            shift_ok = d is not None and abs(dxf) < WORD_SHIFT_MAX and abs(dyf) < WORD_SHIFT_MAX
            good = err < WORD_CENTROID_MAX and shift_ok
            ok_l &= good
            flags = []
            if err >= WORD_CENTROID_MAX:
                flags.append('centroid' if n_lit else 'no light in the box')
            if d is None:
                flags.append('no overlap found')
            elif not shift_ok:
                flags.append('displaced')
            rows.append(dict(letter=f'{i}:{L["char"]}', centroid_expected=ce, centroid_frame=cl, error=err, iou=liou,
                             dx_px=None if d is None else d[0], dy_px=None if d is None else d[1], dx=dxf, dy=dyf,
                             ok=good, flags=flags))
        ok = iou >= WORD_IOU_MIN and ok_l
        # overlay: green = both, red = lit only, blue = expected only, grey = tolerance band
        vis = (rgb * 0.35 * 255).astype(np.uint8)
        tol = band & ~care
        vis[tol] = (vis[tol] * 0.5 + 45).astype(np.uint8)
        vis[lit & e & care] = (40, 220, 90)
        vis[lit & ~e & care] = (240, 60, 50)
        vis[~lit & e & care] = (60, 120, 255)
        vis[y0, :] = (255, 255, 0)
        vis[min(G.H - 1, y1), :] = (255, 255, 0)
        from PIL import Image, ImageDraw
        im = Image.fromarray(vis)
        dr = ImageDraw.Draw(im)
        for r, L in zip(rows, self.meta['letters']):
            bx0, by0, bx1, by1 = G.box(L['ink'])
            txt = 'n/a' if r['dx_px'] is None else f"{r['dx_px']:+d},{r['dy_px']:+d}px"
            dr.text((bx0 + 2, min(G.H - 12, by1 + 3)), txt, fill=(255, 255, 255) if r['ok'] else (255, 80, 80))
        img = 'c_word_overlay.png'
        im.save(os.path.join(self.images_dir, img))
        tol_txt = f'{WORD_EDGE_TOL_PX} ref px'
        md = [f'IoU(lit, letters-mask) inside the band y={y0}..{y1}px, ignoring a {tol_txt} band around the outline: '
              f'**{iou:.3f}** (min {WORD_IOU_MIN}; raw IoU without tolerance {iou_raw:.3f}). '
              f'Lit = max(R,G,B) > {thr:.3f} (bg median {bg:.3f}, letter median {fg:.3f}).', '',
              '| letter | centroid x expected | centroid x frame | centroid error (% W) | dx (% W) | dy (% H) | box IoU | |',
              '|---|---|---|---|---|---|---|---|']
        for r in rows:
            md.append(f"| {r['letter']} | {r['centroid_expected']:.1f} | {fmt(r['centroid_frame'], 1)} | "
                      f"{fmt(r['error'] * 100, 2)} | {fmt(None if r['dx'] is None else r['dx'] * 100, 2)} | "
                      f"{fmt(None if r['dy'] is None else r['dy'] * 100, 2)} | {r['iou']:.3f} | "
                      f"{'ok' if r['ok'] else '**' + ', '.join(r['flags']) + '**'} |")
        md += ['', f'Limits: centroid error < {WORD_CENTROID_MAX * 100:.1f} % of the width (spec); displacement |dx|, |dy| '
                   f'< {WORD_SHIFT_MAX * 100:.1f} % (best overlap with the letter outline, searched +-{WORD_SEARCH * 100:.1f} %).',
               '', f'![word overlay]({self.img_rel(img)}) green = lit and expected, red = lit outside the letters, '
                   'blue = expected but dark, grey = tolerance band (not scored), yellow = band; labels = displacement.']
        worst_shift = max((max(abs(r['dx']), abs(r['dy'])) for r in rows if r['dx'] is not None), default=None)
        summary = (f'IoU {iou:.3f} (raw {iou_raw:.3f}), max centroid error {max(r["error"] for r in rows) * 100:.2f} % of width, '
                   f'max displacement {fmt(None if worst_shift is None else worst_shift * 100, 2)} %')
        bad = [r['letter'] for r in rows if not r['ok']]
        if bad:
            summary += f"; problem letters: {', '.join(bad)}"
        return result('c', name, ok, summary, '\n'.join(md),
                      {'iou': iou, 'iouRaw': iou_raw, 'threshold': thr, 'bg': bg, 'fg': fg, 'letters': rows},
                      [self.img_rel(img)])

    # ------------------------------------------------------------- d. final frame
    def check_d(self):
        np = self.np
        name = 'Final frame equals the reference'
        G = self.geo(self.final_size)
        rows = []
        ok = True
        imgs = []
        for t in FINAL_TS:
            p = self.frames.path('final', t)
            if not p:
                return missing('d', name, f't={t} at {self.final_size[0]}x{self.final_size[1]}')
            rgb = load_rgb(p)
            if rgb.shape[:2] != (G.H, G.W):
                return result('d', name, False, f'frame size {rgb.shape[1]}x{rgb.shape[0]} != {G.W}x{G.H}')
            f8 = np.round(rgb * 255).astype(np.uint8)
            ps = psnr(f8, G.ref8)
            sy_ = ssim(luma(f8.astype(np.float64)), luma(G.ref8.astype(np.float64)))
            mad = float(np.abs(f8.astype(np.int16) - G.ref8.astype(np.int16)).mean())
            good = ps >= FINAL_PSNR_MIN and sy_ >= FINAL_SSIM_MIN
            ok &= good
            diff = np.abs(f8.astype(np.int16) - G.ref8.astype(np.int16)).max(-1).astype(np.float32)
            heat = np.clip(diff * 4, 0, 255).astype(np.uint8)
            vis = np.stack([heat, (heat * 0.6).astype(np.uint8), (255 - heat) // 6], -1)
            img = f'd_final_diff_{t:.1f}.png'
            save_png(vis, os.path.join(self.images_dir, img), max_w=960)
            imgs.append(self.img_rel(img))
            rows.append(dict(t=t, psnr=ps, ssim_y=sy_, mean_abs_err_8bit=mad, ok=good))
        md = ['| t | PSNR (dB) | SSIM (luma) | mean abs err (0-255) | |', '|---|---|---|---|---|']
        for r in rows:
            md.append(f"| {r['t']} | {fmt(r['psnr'], 2)} | {r['ssim_y']:.4f} | {r['mean_abs_err_8bit']:.2f} | "
                      f"{'ok' if r['ok'] else '**fail**'} |")
        md += ['', f'Compared at {G.W}x{G.H} with assets/{self.meta["reference"]["file"]} (Lanczos-resized). '
                   f'Minimum PSNR {FINAL_PSNR_MIN} dB, SSIM {FINAL_SSIM_MIN}.', '']
        md += [f'![diff {r["t"]}]({im}) |error| x4 at t={r["t"]}' for r, im in zip(rows, imgs)]
        worst = min(rows, key=lambda r: r['psnr'])
        summary = f'PSNR {fmt(worst["psnr"], 2)} dB, SSIM {worst["ssim_y"]:.4f} (worst of t={", ".join(str(t) for t in FINAL_TS)})'
        return result('d', name, ok, summary, '\n'.join(md), {'frames': rows}, imgs)

    # ------------------------------------------------------------- e. black frames / flicker
    def check_e(self):
        np = self.np
        name = 'No black frames / flicker'
        step = self.job['plan']['seriesStep']
        grid = set(_grid(SERIES_FROM, SERIES_TO, step))
        ts = [t for t in sorted(self.series) if t >= FLICKER_FROM - 1e-6 and t in grid]
        expected = [t for t in sorted(grid) if t >= FLICKER_FROM - 1e-6]
        miss = [t for t in expected if t not in self.series]
        if miss:
            return missing('e', name, f'{len(miss)} series frame(s), first t={miss[0]}')
        m = [self.series[t]['mean'] for t in ts]
        impacts = self.beats['impacts']
        lows = [(t, v) for t, v in zip(ts, m) if t > LUMA_FLOOR_AFTER and v < LUMA_FLOOR]
        steps = []
        for k in range(1, len(ts)):
            t0, t1 = ts[k - 1], ts[k]
            d = abs(m[k] - m[k - 1])
            allowed = STEP_BASE + STEP_RATE * (t1 - t0)
            exempt = any(t1 >= T - 1e-9 and t0 <= T + IMPACT_GRACE + 1e-9 for T in impacts)
            steps.append(dict(t0=t0, t1=t1, delta=d, allowed=allowed, exempt=exempt, ratio=d / allowed))
        bad_steps = [s for s in steps if not s['exempt'] and s['delta'] > s['allowed']]
        ok = not lows and not bad_steps
        darkest = sorted(((t, v) for t, v in zip(ts, m) if t > LUMA_FLOOR_AFTER), key=lambda x: x[1])[:WORST_N]
        jumpiest = sorted((s for s in steps if not s['exempt']), key=lambda s: -s['ratio'])[:WORST_N]
        img = 'e_mean_luma.png'
        plot_series(os.path.join(self.images_dir, img), ts, {'mean luma': m}, impacts=impacts,
                    hlines=[(LUMA_FLOOR, 'floor')], marks=[(s['t1'], 'bad') for s in bad_steps] + [(t, 'bad') for t, _ in lows],
                    title='e. mean frame luma')
        md = [f'{len(ts)} frames from {ts[0]} to {ts[-1]} s (every {step} s). Floor {LUMA_FLOOR} after {LUMA_FLOOR_AFTER} s; '
              f'max step {STEP_BASE} + {STEP_RATE} x dt (exempt within {IMPACT_GRACE} s after an impact).', '',
              f'Frames below the floor: {len(lows)}. Steps over the limit: {len(bad_steps)}.', '',
              '**Darkest frames** (t > %.1f s):' % LUMA_FLOOR_AFTER, '', '| t | mean luma |', '|---|---|']
        md += [f'| {t:.2f} | {v:.4f}{" **below floor**" if v < LUMA_FLOOR else ""} |' for t, v in darkest]
        md += ['', '**Largest non-exempt steps:**', '', '| from | to | delta | allowed | |', '|---|---|---|---|---|']
        md += [f"| {s['t0']:.2f} | {s['t1']:.2f} | {s['delta']:.4f} | {s['allowed']:.3f} | "
               f"{'**over**' if s['delta'] > s['allowed'] else 'ok'} |" for s in jumpiest]
        md += ['', f'![mean luma]({self.img_rel(img)})']
        summary = ('no black frames, no flicker' if ok else
                   f'{len(lows)} frame(s) below floor, {len(bad_steps)} flicker step(s)') + \
                  f'; darkest {darkest[0][1]:.4f} at {darkest[0][0]:.2f}s, worst step ratio {jumpiest[0]["ratio"]:.2f}'
        return result('e', name, ok, summary, '\n'.join(md),
                      {'times': ts, 'mean': m, 'below': lows, 'badSteps': bad_steps, 'darkest': darkest, 'worstSteps': jumpiest},
                      [self.img_rel(img)])

    # ------------------------------------------------------------- f. coverage
    def coverage(self, y, G):
        np = self.np
        from scipy import ndimage
        guard = disk_dilate(G.letters, LETTER_GUARD_PX * G.sx)
        k = max(3, int(round(PARTICLE_SPOT_PX * G.sx)) | 1)
        spots = (y - ndimage.grey_opening(y, size=(k, k), mode='nearest')) > PARTICLE_LUMA_MIN   # white top-hat
        cols, rows = COVERAGE_GRID
        cells = []
        for r in range(rows):
            for c in range(cols):
                x0, x1 = c * G.W // cols, (c + 1) * G.W // cols
                y0, y1 = r * G.H // rows, (r + 1) * G.H // rows
                valid = ~guard[y0:y1, x0:x1]
                n = int(valid.sum())
                hit = int((spots[y0:y1, x0:x1] & valid).sum())
                frac = hit / n if n else 0.0
                cells.append(dict(row=r, col=c, box=(x0, y0, x1, y1), pixels=n, frac=frac, ok=frac > PARTICLE_MIN_FRAC))
        return cells, guard

    def check_f(self):
        np = self.np
        name = f'Particle coverage (t={COVERAGE_T})'
        p = self.frames.path('qa', COVERAGE_T)
        if not p:
            return missing('f', name, f't={COVERAGE_T}')
        G = self.geo(self.qa_size)
        rgb = load_rgb(p)
        y = luma(rgb)
        cells, guard = self.coverage(y, G)
        n_ok = sum(c['ok'] for c in cells)
        ok = n_ok >= COVERAGE_MIN_CELLS
        warnings = []
        base = None
        bp = self.frames.path('qa', COVERAGE_BASELINE_T)
        if bp:
            bcells, _ = self.coverage(luma(load_rgb(bp)), G)
            base = sum(c['ok'] for c in bcells)
            if base >= COVERAGE_MIN_CELLS:
                warnings.append(f'already {base} cells pass at t={COVERAGE_BASELINE_T}, before any swarm particle exists: '
                                'something else (dust, haze, letter edges outside the letters-mask) satisfies the '
                                'coverage rule, so a pass of check f is not conclusive for this engine')
        vis = (rgb * 255).astype(np.uint8)
        vis[guard] = (vis[guard] * 0.3).astype(np.uint8)
        from PIL import Image, ImageDraw
        im = Image.fromarray(vis)
        d = ImageDraw.Draw(im)
        for c in cells:
            x0, y0, x1, y1 = c['box']
            col = (60, 230, 90) if c['ok'] else (255, 60, 60)
            d.rectangle([x0, y0, x1 - 1, y1 - 1], outline=col, width=2)
            d.text((x0 + 6, y0 + 5), f"{c['frac'] * 100:.2f}%", fill=col)
        img = 'f_coverage.png'
        im.save(os.path.join(self.images_dir, img))
        md = [f'{n_ok} of {len(cells)} cells show particle light (min {COVERAGE_MIN_CELLS}). A cell counts when more than '
              f'{PARTICLE_MIN_FRAC * 100:.1f} % of its pixels outside the (dimmed) word are particle light: luma more than '
              f'{PARTICLE_LUMA_MIN} above the local background (white top-hat, {PARTICLE_SPOT_PX} ref px spots).', '']
        cols, rows = COVERAGE_GRID
        md.append('| row \\ col | ' + ' | '.join(str(c) for c in range(cols)) + ' |')
        md.append('|---' * (cols + 1) + '|')
        for r in range(rows):
            md.append(f'| {r} | ' + ' | '.join(
                f"{c['frac'] * 100:.2f}%{'' if c['ok'] else ' **x**'}" for c in cells if c['row'] == r) + ' |')
        if base is not None:
            md += ['', f'Baseline at t={COVERAGE_BASELINE_T} (no swarm yet): {base} cells pass.']
        md += ['', f'![coverage]({self.img_rel(img)}) letters + guard ring darkened.']
        return result('f', name, ok, f'{n_ok}/{len(cells)} cells with particle light', '\n'.join(md),
                      {'cells': cells, 'cellsOk': n_ok, 'baselineCellsOk': base}, [self.img_rel(img)], warnings)

    # ------------------------------------------------------------- g. portrait
    def check_g(self):
        np = self.np
        name = f'Portrait reconstruction (t={PORTRAIT_T}, face at t={FACE_T})'
        G = self.geo(self.qa_size)
        p = self.frames.path('qa', PORTRAIT_T)
        pf = self.frames.path('qa', FACE_T)
        if not p or not pf:
            return missing('g', name, f't={PORTRAIT_T} / t={FACE_T}')
        rgb = load_rgb(p)
        rs = blur(rgb, G.sigma)
        m = G.person
        corr = pearson(luma(rs)[m], G.ref_y_s[m])
        mae = float(np.abs(rs[m] - G.ref_s[m]).mean())
        face = G.box_mask([FACE_BOX]) & G.person
        frgb = load_rgb(pf)
        fcorr = pearson(luma(blur(frgb, G.sigma))[face], G.ref_y_s[face])
        ok = corr >= PORTRAIT_CORR_MIN and mae < PORTRAIT_MAE_MAX and fcorr >= FACE_CORR_MIN
        # side by side: frame | reference, person bbox
        ys, xs = np.nonzero(m)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        side = np.concatenate([rgb[y0:y1, x0:x1], G.ref[y0:y1, x0:x1], frgb[y0:y1, x0:x1]], 1)
        img = 'g_portrait.png'
        save_png((side * 255).astype(np.uint8), os.path.join(self.images_dir, img), max_w=1440)
        md = ['| metric | value | limit | |', '|---|---|---|---|',
              f"| luma correlation in person mask @ {PORTRAIT_T}s | {corr:.3f} | >= {PORTRAIT_CORR_MIN} | {'ok' if corr >= PORTRAIT_CORR_MIN else '**fail**'} |",
              f"| mean abs colour error in person mask @ {PORTRAIT_T}s | {mae:.3f} | < {PORTRAIT_MAE_MAX} | {'ok' if mae < PORTRAIT_MAE_MAX else '**fail**'} |",
              f"| face box correlation @ {FACE_T}s | {fcorr:.3f} | >= {FACE_CORR_MIN} | {'ok' if fcorr >= FACE_CORR_MIN else '**fail**'} |",
              '', f'Both images blurred with sigma {SMOOTH_SIGMA_PX} ref px ({G.sigma:.2f} px) before comparing (particle spacing scale).',
              '', f'![portrait]({self.img_rel(img)}) left: t={PORTRAIT_T}, middle: reference, right: t={FACE_T}']
        return result('g', name, ok, f'corr {corr:.3f}, colour MAE {mae:.3f}, face corr {fcorr:.3f} @ {FACE_T}s', '\n'.join(md),
                      {'corr': corr, 'mae': mae, 'faceCorr': fcorr}, [self.img_rel(img)])

    # ------------------------------------------------------------- h. stage order
    def check_h(self):
        name = 'Assembly stage order'
        a = self.beats['stages'][0][0] - STAGE_SERIES_LEAD
        ts = [t for t in sorted(self.series) if a - 1e-6 <= t <= PORTRAIT_T + 1e-6 and 'regions' in self.series[t]]
        if len(ts) < 5:
            return missing('h', name, f'series between {a:.2f} and {PORTRAIT_T} s')
        curves = {r: [self.series[t]['regions'][r] for t in ts] for r in STAGE_ORDER}
        outline = [self.series[t].get('outline', float('nan')) for t in ts]
        first = {}
        how = {}
        for r in STAGE_ORDER:
            c = curves[r]
            first[r] = None
            for k, v in enumerate(c):
                nxt = c[k + 1] if k + 1 < len(c) else v
                band = v > STAGE_CORR and nxt > STAGE_CORR
                lit = False
                if r == 'silhouette':
                    o, on = outline[k], outline[k + 1] if k + 1 < len(outline) else outline[k]
                    lit = o > OUTLINE_CORR and on > OUTLINE_CORR
                if band or lit:
                    first[r] = ts[k]
                    how[r] = 'band colours' if band else 'lit outline'
                    break
        problems = []
        for r in STAGE_ORDER:
            if first[r] is None:
                problems.append(f'{r} never reaches correlation {STAGE_CORR} by {PORTRAIT_T}s')
        for x, y in zip(STAGE_ORDER, STAGE_ORDER[1:]):
            if first[x] is not None and first[y] is not None and first[y] < first[x] - STAGE_TOL - 1e-9:
                problems.append(f'{y} lands at {first[y]:.2f}s, more than {STAGE_TOL}s before {x} ({first[x]:.2f}s)')
        ok = not problems
        windows = dict(zip(['silhouette', 'cap', 'face', 'beard', 'hand', 'suit'], self.beats['stages']))
        img = 'h_stage_curves.png'
        plot_series(os.path.join(self.images_dir, img), ts, dict(curves, **{'silhouette outline': outline}),
                    hlines=[(STAGE_CORR, 'landed')],
                    marks=[(first[r], r) for r in STAGE_ORDER if first[r] is not None], ylim=(-0.2, 1.0),
                    title='h. correlation with the reference per region')
        md = ['| stage | landing window | first t with corr > %.1f | corr @ %.1fs |' % (STAGE_CORR, PORTRAIT_T), '|---|---|---|---|']
        for r in STAGE_ORDER:
            w = windows[r]
            md.append(f'| {r} | {w[0]:.2f} - {w[1]:.2f} | {fmt(first[r], 2)}'
                      f'{" (" + how[r] + ")" if r in how and r == "silhouette" else ""} | {curves[r][-1]:.3f} |')
        md += [''] + ([f'**{p}**' for p in problems] or [f'Landing order respects {" < ".join(STAGE_ORDER)} (tolerance {STAGE_TOL} s).'])
        md += ['', f'Regions: spec boxes intersected with the person mask; silhouette = {SILHOUETTE_BAND_PX} ref px inner '
                   f'contour band. {len(ts)} frames from {ts[0]} to {ts[-1]} s.', '', f'![stages]({self.img_rel(img)})']
        summary = ('landing order ' + ' < '.join(f'{r} {fmt(first[r], 2)}' for r in STAGE_ORDER)) if ok else '; '.join(problems)
        return result('h', name, ok, summary, '\n'.join(md),
                      {'times': ts, 'curves': curves, 'outline': outline, 'first': first, 'how': how}, [self.img_rel(img)])

    # ------------------------------------------------------------- i. determinism
    def check_i(self):
        np = self.np
        name = 'Deterministic rendering (pure function of t)'
        rows = []
        ok = True
        for t in DETERMINISM_TS:
            a = self.frames.path('qa', t)
            b = self.frames.path('det', t)
            if not a or not b:
                return missing('i', name, f't={t}')
            fa = np.round(load_rgb(a) * 255).astype(np.uint8)
            fb = np.round(load_rgb(b) * 255).astype(np.uint8)
            ps = psnr(fa, fb)
            mx = int(np.abs(fa.astype(np.int16) - fb.astype(np.int16)).max())
            good = ps >= DETERMINISM_PSNR_MIN
            ok &= good
            rows.append(dict(t=t, psnr=ps, max_abs_diff=mx, ok=good))
        md = ['| t | PSNR first vs re-render (dB) | max abs diff | |', '|---|---|---|---|']
        md += [f"| {r['t']} | {fmt(r['psnr'], 2)} | {r['max_abs_diff']} | {'identical' if r['max_abs_diff'] == 0 else ('ok' if r['ok'] else '**differs**')} |"
               for r in rows]
        md += ['', f'Each time was rendered in the main (ascending) pass and again afterwards in the order '
                   f'{", ".join(str(t) for t in DETERMINISM_TS)}. Minimum {DETERMINISM_PSNR_MIN} dB.']
        worst = min(rows, key=lambda r: r['psnr'])
        summary = 'identical re-renders' if all(r['max_abs_diff'] == 0 for r in rows) else \
            f'worst re-render PSNR {fmt(worst["psnr"], 2)} dB at t={worst["t"]}'
        return result('i', name, ok, summary, '\n'.join(md), {'frames': rows})

    # ------------------------------------------------------------- j. letter appearance
    def sheen_band(self, G, t):
        """frame pixels within GLASS_SHEEN_GUARD_PX of the travelling word sheen at t, None while it is not running"""
        np = self.np
        t0, t1 = self.beats['wordSheen']
        if not t0 <= t <= t1:
            return None
        p = (t - t0) / (t1 - t0)
        e = 4 * p ** 3 if p < 0.5 else 1 - (2 - 2 * p) ** 3 / 2          # gsap power2.inOut
        a, b = GLASS_SHEEN_TWEEN
        x0, x1 = GLASS_SHEEN_RANGE
        s = x0 + (x1 - x0) * (a + (b - a) * e)
        y, x = np.mgrid[0:G.H, 0:G.W]
        return np.abs((x + 0.5) / G.sx + GLASS_SHEEN_SLOPE * (y + 0.5) / G.sy - s) < GLASS_SHEEN_GUARD_PX

    def glass_eval(self, G, frames):
        """check j on {t: uint8 RGB frame} -> (pass, per-letter rows). Also used by the faults command."""
        np = self.np
        sels, stats = G.glass_selection(self.assets)
        rsels, exp8 = G.rebuilt_selection(self.assets)
        ref_y, exp_y = luma(G.ref8.astype(np.float64)), luma(exp8.astype(np.float64))
        hold = {}
        for t in GLASS_HOLD_TS:
            fy = luma(frames[t].astype(np.float64))
            band = self.sheen_band(G, t)
            hold[t] = (ssim_map(fy, ref_y), ssim_map(fy, exp_y), np.ones((G.H, G.W), bool) if band is None else ~band)
        dim = srgb_to_linear(frames[GLASS_DIM_T].astype(np.float64) / 255.0)
        res8 = frames[GLASS_RESTORED_T]
        dim_l, res_l = luma(dim), luma(srgb_to_linear(res8.astype(np.float64) / 255.0))
        res_y = luma(res8.astype(np.float64))
        area = lambda mm: float(mm.sum()) / (G.sx * G.sy)
        rows = []
        for m, rm, st in zip(sels, rsels, stats):
            r = dict(st, hold=[], rebuilt=[], rebuiltPx=int(rm.sum()), gain=None, restore=None, flags=[], ok=False)
            if st['speck'] > GLASS_SPECK_MAX:
                r['flags'].append(f"letters-glass differs from the reference on {st['speck'] * 100:.1f} % of its reference glass")
            if st['area'] < GLASS_MIN_AREA:
                r['flags'].append(f"only {st['px']} px of reference glass to measure")
            if r['flags']:
                rows.append(r)
                continue
            # (1) and (3) at every hold sample, the sheen's pixels left out; a sample with too little glass
            # left is not scored, but one must be (8.0 s: the sheen has not reached the word)
            for t in GLASS_HOLD_TS:
                smap, emap, keep = hold[t]
                mm = m & keep
                if area(mm) >= GLASS_MIN_AREA:
                    p, s = psnr(frames[t][mm], G.ref8[mm]), float(smap[mm].mean())
                    r['hold'].append({'t': t, 'px': int(mm.sum()), 'psnr': p, 'ssim': s,
                                      'ok': p >= GLASS_HOLD_PSNR_MIN and s >= GLASS_HOLD_SSIM_MIN})
                mm = rm & keep
                if area(mm) >= GLASS_MIN_AREA:
                    p, s = psnr(frames[t][mm], exp8[mm]), float(emap[mm].mean())
                    r['rebuilt'].append({'t': t, 'px': int(mm.sum()), 'psnr': p, 'ssim': s,
                                         'ok': p >= GLASS_REBUILT_PSNR_MIN and s >= GLASS_REBUILT_SSIM_MIN})
            # (2) brightness normalised: the gain that best maps the dimmed glass onto the restored one, in
            # linear light (the engines dim the glass by a factor there), then SSIM on luma
            k = float((dim_l[m] * res_l[m]).sum() / max(float((dim_l[m] ** 2).sum()), 1e-12))
            r['gain'] = k
            r['restore'] = float(ssim_map(luma(linear_to_srgb(dim * k) * 255.0), res_y)[m].mean())
            if not r['hold'] or (area(rm) >= GLASS_MIN_AREA and not r['rebuilt']):
                r['flags'].append('no hold sample clear of the sheen')
            r['flags'] += [f"hold {h['t']} s" for h in r['hold'] if not h['ok']]
            r['flags'] += [f"rebuilt glass {h['t']} s" for h in r['rebuilt'] if not h['ok']]
            if r['restore'] < GLASS_RESTORE_SSIM_MIN:
                r['flags'].append('restore')
            r['ok'] = not r['flags']
            rows.append(r)
        return all(r['ok'] for r in rows), rows

    def check_j(self):
        np = self.np
        from PIL import Image, ImageDraw
        name = 'Letter appearance: the reference glass'
        ts = tuple(GLASS_HOLD_TS) + (GLASS_DIM_T, GLASS_RESTORED_T)
        miss = [t for t in ts if not self.frames.path('qa', t)]
        if miss:
            return missing('j', name, ', '.join(f't={t}' for t in miss))
        G = self.geo(self.qa_size)
        frames = {t: load8(self.frames.path('qa', t)) for t in ts}
        for t, f in frames.items():
            if f.shape[:2] != (G.H, G.W):
                return result('j', name, False, f'frame at t={t} is {f.shape[1]}x{f.shape[0]}, expected {G.W}x{G.H}')
        ok, rows = self.glass_eval(G, frames)
        # strips of the word band: what each row is measured on at full strength, the rest dimmed
        sels, _ = G.glass_selection(self.assets)
        rsels, exp8 = G.rebuilt_selection(self.assets)
        ref_glass = np.any(sels, axis=0)
        glass = ref_glass | np.any(rsels, axis=0)
        cap0, cap1 = self.meta.get('capHeight', [286, 1122])
        y0, y1 = max(0, int((cap0 - 40) * G.sy)), min(G.H, int(math.ceil((cap1 + 40) * G.sy)))
        gains = [r['gain'] for r in rows if r['gain']]
        kk = np.full((G.H, G.W), float(np.median(gains)) if gains else 1.0)
        for r, lm in zip(rows, G.letter_masks()):
            if r['gain']:
                kk[disk_dilate(lm, 6 * G.sx)] = r['gain']
        dim = srgb_to_linear(frames[GLASS_DIM_T].astype(np.float64) / 255.0)
        fit8 = (linear_to_srgb(dim * kk[..., None]) * 255.0 + 0.5).astype(np.uint8)
        strips = []
        hold_strips = []
        for t in sorted(GLASS_HOLD_TS):
            band = self.sheen_band(G, t)
            hold_strips.append((f't={t}' + ('' if band is None or not band.any() else ' (sheen band not scored)'),
                                frames[t], glass if band is None else glass & ~band))
        for label, f, measured in hold_strips + [
                ('expected: the reference, hidden glass from letters-glass', exp8, glass),
                (f't={GLASS_DIM_T} x per-letter gain', fit8, ref_glass), (f't={GLASS_RESTORED_T}', frames[GLASS_RESTORED_T], ref_glass)]:
            v = f.astype(np.float32)
            v[~measured] *= 0.35
            im = Image.fromarray(v[y0:y1].astype(np.uint8))
            ImageDraw.Draw(im).text((6, 4), label, fill=(255, 230, 0))
            strips.append(np.asarray(im))
        img = 'j_glass.png'
        save_png(np.concatenate(strips, 0), os.path.join(self.images_dir, img), max_w=960)
        hold_txt = ' and '.join(f'{t} s' for t in sorted(GLASS_HOLD_TS))
        md = [f'Per letter, more than {GLASS_EDGE_PX} ref px inside its outline. (1) Reference glass (letters-glass-aux '
              f'R == 0 and owned by the letter, {GLASS_PERSON_GUARD_PX} ref px clear of the person matte, inpainted specks '
              f'left out) at the word hold against the reference: PSNR >= {GLASS_HOLD_PSNR_MIN} dB and luma SSIM >= '
              f'{GLASS_HOLD_SSIM_MIN}. (3) Rebuilt glass (aux R >= {GLASS_REBUILT_MIN}, owned by the letter: what the figure '
              f'hides in the reference) at the word hold against letters-glass pasted into the reference: PSNR >= '
              f'{GLASS_REBUILT_PSNR_MIN} dB and luma SSIM >= {GLASS_REBUILT_SSIM_MIN}. Both at every hold sample '
              f'({hold_txt}); pixels within {GLASS_SHEEN_GUARD_PX} ref px of the travelling sheen are left out. (2) The '
              f'dimmed word at {GLASS_DIM_T} s against the restored word at {GLASS_RESTORED_T} s after a per-letter gain '
              f'fit in linear light, on reference glass: luma SSIM >= {GLASS_RESTORE_SSIM_MIN} (a brightness change '
              'passes, a different glass does not).', '',
              '| letter | px reference / rebuilt | specks | hold, reference glass (t: PSNR dB / SSIM) | '
              'hold, rebuilt glass (t: PSNR dB / SSIM) | restore gain | restore SSIM | |',
              '|---|---|---|---|---|---|---|---|']
        samples = lambda hs: '; '.join(f"{h['t']}: {fmt(h['psnr'], 2)} / {h['ssim']:.3f}" for h in hs) or 'n/a'
        for r in rows:
            md.append(f"| {r['letter']} | {r['px']} / {r['rebuiltPx']} | {r['speck'] * 100:.2f} % | {samples(r['hold'])} | "
                      f"{samples(r['rebuilt'])} | {fmt(r['gain'], 2)} | {fmt(r['restore'])} | "
                      f"{'ok' if r['ok'] else '**' + '; '.join(r['flags']) + '**'} |")
        md += ['', f'![glass]({self.img_rel(img)}) rows: the word hold samples, what they must show, the dimmed word '
                   f'brought to the restored brightness (per-letter gain), the restored word; unmeasured pixels darkened.']

        def worst(key, field):
            return min(((h[field], r['letter'], h['t']) for r in rows for h in r[key]), default=None)

        scored = [r for r in rows if r['hold']]
        if scored:
            hp, hs, rp, rs = worst('hold', 'psnr'), worst('hold', 'ssim'), worst('rebuilt', 'psnr'), worst('rebuilt', 'ssim')
            br = min(scored, key=lambda r: r['restore'])
            summary = (f"hold PSNR >= {fmt(hp[0], 2)} dB ({hp[1]} {hp[2]} s), SSIM >= {hs[0]:.3f} ({hs[1]} {hs[2]} s); "
                       + (f"rebuilt glass PSNR >= {fmt(rp[0], 2)} dB ({rp[1]} {rp[2]} s), SSIM >= {rs[0]:.3f} ({rs[1]} {rs[2]} s); "
                          if rp else 'no rebuilt glass to measure; ')
                       + f"restore SSIM >= {br['restore']:.3f} ({br['letter']}) at gains "
                       f"{min(r['gain'] for r in scored):.2f}-{max(r['gain'] for r in scored):.2f}")
        else:
            summary = 'no letter could be measured'
        bad = [r['letter'] for r in rows if not r['ok']]
        if bad:
            summary += f"; problem letters: {', '.join(bad)}"
        return result('j', name, ok, summary, '\n'.join(md), {'letters': rows}, [self.img_rel(img)])

    # ------------------------------------------------------------- k. playback frame time
    def check_k(self):
        import re
        np = self.np
        name = 'Playback frame time (real time)'
        cfg = (self.job.get('plan') or {}).get('playback') or {}
        pb = self.job.get('playback')
        if not pb or not os.path.exists(pb):
            return result('k', name, False, 'not run: no playback recording')
        with open(pb) as f:
            data = json.load(f)
        info = data.get('info') or {}
        if not data.get('ok'):
            return result('k', name, False, f"playback failed: {data.get('error')}", f"Playback failed: {data.get('error')}",
                          {'info': info})
        phases = cfg.get('phases') or data.get('phases')
        windows = cfg.get('windows') or data.get('windows')
        stamps, times = data['stamps'], data['times']
        done = bool(data.get('done'))
        stopped = data.get('stopped')
        if not done:
            # a recording that ended early ends in frames whose clock stood still: they are not playback
            last = max((j for j in range(1, len(times)) if times[j] != times[j - 1]), default=0)
            stamps, times = stamps[:last + 1], times[:last + 1]
        # the interval ending at stamp j follows the frame drawn at stamp j - 1, whose sequence time the
        # recorder reads at stamp j (it runs before the page's own RAF callback)
        seeks = set(data.get('seeks') or [])
        skip = seeks | {j + 1 for j in seeks}
        iv = [(times[j], stamps[j] - stamps[j - 1]) for j in range(1, len(stamps))
              if j not in skip and times[j] > 0 and any(a - 1e-9 <= times[j] < b for a, b in windows)]
        first = next((j for j, t in enumerate(times) if t > 0), None)
        info['wallSec'] = (stamps[-1] - stamps[first]) / 1000.0 if first is not None else None
        info['sequenceSec'] = sum(max(0.0, min(b, max([t for t in times if a <= t] or [a])) - a) for a, b in windows)
        intro = [d for t, d in iv if phases[0][1] <= t < phases[0][2]]
        renderer = info.get('renderer') or 'unknown'
        software = bool(info.get('software')) or bool(re.search(PLAY_SOFTWARE_RE, renderer, re.I))
        hardware = not software and renderer != 'unknown'
        # the canvas tier's cost is Canvas2D on the CPU: judged on its own target, enforced on request
        canvas = info.get('tier') == 'canvas'
        enforced = bool(self.job.get('cpuReference')) if canvas else hardware
        if len(intro) < PLAY_INTRO_MIN:
            return result('k', name, False, f'only {len(intro)} intro intervals recorded (need {PLAY_INTRO_MIN})'
                          + (f'; {stopped}' if stopped else ''), '', {'info': info, 'intervals': len(iv)})
        ref = float(np.median(intro))
        thr = PLAY_DROP_FACTOR * ref
        cap = max(PLAY_FREEZE_FACTOR * ref, PLAY_FREEZE_MS)
        slow = max(1000.0 / PLAY_CANVAS_FPS, PLAY_DROP_FACTOR * ref)
        rows = []
        for n, a, b in phases:
            d = np.array([x for t, x in iv if a <= t < b], dtype=np.float64)
            if not d.size:
                rows.append(dict(phase=n, start=a, end=b, frames=0, refreshes=0, median=None, p95=None, max=None,
                                 dropped=0, missed=0, budget=0, ok=False))
                continue
            drop = d[d > thr]
            missed = int((np.floor(drop / ref + 0.5) - 1).sum())   # refreshes the viewer saw no new frame on
            refreshes = float(d.sum()) / ref
            budget = int(math.floor(PLAY_DROP_BUDGET * refreshes))
            med, mx = float(np.median(d)), float(d.max())
            rows.append(dict(phase=n, start=a, end=b, frames=int(d.size), refreshes=int(round(refreshes)), median=med,
                             p95=float(np.percentile(d, 95)), max=mx, dropped=int(drop.size), missed=missed, budget=budget,
                             ok=mx <= cap and (med <= slow if canvas else missed <= budget)))
        complete = done and all(r['frames'] for r in rows)
        warnings = []
        if not complete:
            ok = False
            warnings.append(f"the recording is incomplete: {stopped or 'a phase has no frames'}")
        elif enforced:
            ok = all(r['ok'] for r in rows)
        else:
            ok = True
        over = [r['phase'] for r in rows if r['frames'] and not r['ok']]
        if not enforced and canvas:
            warnings.append('informational only: the canvas tier draws with Canvas2D on the CPU, so these frame times '
                            "measure this machine's CPU and its load" + (f" ({', '.join(over)} over the tier's target)" if over else '')
                            + '; run with --cpu-reference on a quiet machine that stands for the devices it serves to enforce them')
        elif not enforced:
            warnings.append(f'informational only: WebGL renderer "{renderer}" is a software rasteriser (or none), so these '
                            'frame times say nothing about a real GPU; run with --gpu on a machine with a GPU')
            if info.get('gpu'):
                warnings.append('--gpu was given but Chromium still renders on a software rasteriser: check the GPU '
                                'flags (--browser-arg, e.g. --use-angle=gl-egl) or use --headed')
        img = 'k_frame_times.png'
        if iv:
            top = max(max(d for _, d in iv), thr) * 1.15
            win = [next((k for k, (a, b) in enumerate(windows) if a - 1e-9 <= t < b), -1) for t, _ in iv]
            plot_series(os.path.join(self.images_dir, img), [t for t, _ in iv], {'RAF interval (ms)': [d for _, d in iv]},
                        impacts=[p[1] for p in phases[1:]], hlines=[(thr, 'drop'), (cap, 'freeze')] + ([(slow, 'canvas')] if canvas else []),
                        ylim=(0.0, top), title=f'k. frame intervals by sequence time ({info.get("tier")}, {renderer[:60]})',
                        breaks=[k for k in range(1, len(win)) if win[k] != win[k - 1]])
        mode = 'all 30 s' if len(windows) == 1 else 'windows ' + ', '.join(f'{a}-{b} s' for a, b in windows)
        how = ('canvas tier: Canvas2D on the CPU, ' + ('enforced (--cpu-reference)' if enforced else 'informational')) if canvas \
            else ('hardware: budget enforced' if hardware else 'software: informational')
        rule = (f"a canvas phase passes when its median interval is <= {slow:.1f} ms (max(1000 / {PLAY_CANVAS_FPS}, "
                f"{PLAY_DROP_FACTOR} x the intro): the frame rate engine2d.js adapts its resolution to)" if canvas else
                f"a phase may miss {PLAY_DROP_BUDGET * 100:.0f} % of the refreshes it lasts (rounded down)")
        md = [f"Real-time playback of `{info.get('url', 'index.html')}` (no capture API) at "
              f"{info.get('viewport', '?')} css px, DPR {info.get('dpr', '?')}, played {mode}. Renderer: {renderer} "
              f"({how}). Wall time {fmt(info.get('wallSec'), 1)} s for {fmt(info.get('sequenceSec'), 2)} s of sequence "
              '(main.js advances at most 0.1 s per frame, so slow frames play in slow motion).'
              + ('' if complete else f" **Incomplete: {stopped or 'a phase has no frames'}.**"), '',
              f'Intro median interval {ref:.2f} ms ({1000 / ref:.1f} fps); a dropped frame is an interval > '
              f'{PLAY_DROP_FACTOR} x that = {thr:.2f} ms, and it misses round(interval / {ref:.2f}) - 1 refreshes. Rule: '
              f'{rule}, and no interval may exceed {cap:.0f} ms (a freeze).', '',
              '| phase | sequence s | frames | refreshes | median ms | p95 ms | max ms | dropped | missed | budget | |',
              '|---|---|---|---|---|---|---|---|---|---|---|']
        for r in rows:
            if not r['frames']:
                st = '**no frames**'
            elif r['ok']:
                st = 'ok' if enforced else 'info'
            else:
                why = 'freeze' if r['max'] > cap else 'slow' if canvas else 'over budget'
                st = f'**{why}**' if enforced else f'info ({why})'
            md.append(f"| {r['phase']} | {r['start']:.2f}-{r['end']:.2f} | {r['frames']} | {r['refreshes']} | {fmt(r['median'], 1)} | "
                      f"{fmt(r['p95'], 1)} | {fmt(r['max'], 1)} | {r['dropped']} | {r['missed']} | "
                      f"{'-' if canvas else r['budget']} | {st} |")
        if iv:
            md += ['', f'![frame times]({self.img_rel(img)}) red verticals: phase boundaries, yellow: drop / freeze'
                       f"{' / canvas target' if canvas else ''} thresholds."]
        worst = max((r for r in rows if r['frames']), key=lambda r: r['median'])
        longest = max((r for r in rows if r['frames']), key=lambda r: r['max'])
        summary = (f"{sum(r['missed'] for r in rows)} missed refreshes in {sum(r['dropped'] for r in rows)} dropped frames "
                   f"(> {thr:.1f} ms) over {sum(r['refreshes'] for r in rows)} refreshes; worst interval {longest['max']:.1f} ms "
                   f"({longest['phase']}); intro {ref:.1f} ms, slowest phase {worst['phase']} median {worst['median']:.1f} ms"
                   + (f' (canvas target <= {slow:.1f} ms)' if canvas else f", p95 {worst['p95']:.1f} ms"))
        if enforced and over:
            summary += f"; {'too slow or frozen' if canvas else 'over budget'}: {', '.join(over)}"
        if not enforced:
            summary = f"informational ({'CPU Canvas2D on this machine' if canvas else 'software renderer'}): {summary}"
        if not complete:
            summary = f"incomplete: {stopped or 'a phase has no frames'}; {summary}"
        return result('k', name, ok, summary, '\n'.join(md),
                      {'info': info, 'hardware': hardware, 'enforced': enforced, 'intro_ms': ref, 'drop_ms': thr,
                       'freeze_ms': cap, 'canvas_target_ms': slow if canvas else None, 'phases': rows,
                       'complete': complete, 'intervals': [[t, d] for t, d in iv]},
                      [self.img_rel(img)] if iv else [], warnings)

    # ------------------------------------------------------------- contact sheet
    def contact_sheet(self):
        np = self.np
        from PIL import Image, ImageDraw
        want = [2.3, 2.8, 3.3, 4.1, 4.9, 5.7, 6.5, 7.4, 8.2, 9.3, 10.5, 11.8, 12.8, 13.8, 14.8, 15.8, 16.4, 17.4,
                18.4, 19.7, 20.6, 21.5, 24.0, 29.9]
        have = self.frames.times('qa')
        if not have:
            return None
        picks = []
        for w in want:
            t = min(have, key=lambda x: abs(x - w))
            if abs(t - w) < 0.3 and t not in picks:
                picks.append(t)
        tw, th = 320, 180
        cols = 6
        rows = (len(picks) + cols - 1) // cols
        sheet = Image.new('RGB', (cols * tw, rows * th), (24, 24, 24))
        d = ImageDraw.Draw(sheet)
        for k, t in enumerate(picks):
            with Image.open(self.frames.path('qa', t)) as im:
                sheet.paste(im.convert('RGB').resize((tw, th), Image.BILINEAR), ((k % cols) * tw, (k // cols) * th))
            d.text(((k % cols) * tw + 6, (k // cols) * th + 4), f't={t:.2f}', fill=(255, 230, 0))
        name = 'contact_sheet.png'
        sheet.save(os.path.join(self.images_dir, name))
        return self.img_rel(name)

    def run(self):
        checks = self.job.get('checks') or 'abcdefghijk'
        out = []
        t0 = time.time()
        need_series = any(c in checks for c in 'beh')
        if need_series:
            a = self.beats['stages'][0][0] - STAGE_SERIES_LEAD if 'h' in checks else 1e9
            self.summarize_series(a)
        for cid in 'bcdefghijk':
            if cid not in checks:
                continue
            t = time.time()
            try:
                r = getattr(self, f'check_{cid}')()
            except SystemExit:
                raise
            except Exception as e:  # a broken metric must not hide the others
                import traceback
                r = result(cid, f'check {cid}', False, f'metric crashed: {e}', '```\n' + traceback.format_exc() + '\n```')
            r['seconds'] = round(time.time() - t, 2)
            log(f"  {cid}: {'PASS' if r['pass'] else 'FAIL'}  {r['summary']}")
            out.append(r)
        sheet = None
        try:
            sheet = self.contact_sheet()
        except Exception as e:
            log(f'  contact sheet failed: {e}')
        return {'checks': out, 'contactSheet': sheet, 'seconds': round(time.time() - t0, 1),
                'thresholds': thresholds()}


# =====================================================================================
# small drawing helpers (no matplotlib needed)
# =====================================================================================
def save_png(arr, path, max_w=None):
    from PIL import Image
    im = Image.fromarray(arr)
    if max_w and im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.BILINEAR)
    im.save(path)


PALETTE = [(255, 200, 60), (255, 255, 255), (255, 140, 70), (170, 110, 255), (90, 230, 120), (80, 160, 255),
           (255, 90, 200), (200, 200, 200)]


def plot_series(path, ts, curves, impacts=(), hlines=(), marks=(), ylim=None, title='', breaks=()):
    """breaks: indices where a curve restarts (no line from point i - 1 to i), e.g. across unplayed spans"""
    from PIL import Image, ImageDraw
    W, H = 1200, 440
    L, R, T, B = 60, 20, 50, 40
    im = Image.new('RGB', (W, H), (14, 16, 20))
    d = ImageDraw.Draw(im)
    allv = [v for c in curves.values() for v in c]
    lo, hi = ylim if ylim else (0.0, max(0.05, max(allv) * 1.1 if allv else 1.0))
    t0, t1 = ts[0], ts[-1] if ts[-1] > ts[0] else ts[0] + 1
    X = lambda t: L + (t - t0) / (t1 - t0) * (W - L - R)
    Y = lambda v: T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
    d.rectangle([L, T, W - R, H - B], outline=(70, 70, 80))
    for k in range(int(math.ceil(t0)), int(math.floor(t1)) + 1):
        d.line([X(k), H - B, X(k), H - B + 4], fill=(120, 120, 130))
        if (k - int(math.ceil(t0))) % max(1, int((t1 - t0) // 15) or 1) == 0:
            d.text((X(k) - 6, H - B + 8), str(k), fill=(160, 160, 170))
    for k in range(5):
        v = lo + (hi - lo) * k / 4
        d.line([L - 4, Y(v), L, Y(v)], fill=(120, 120, 130))
        d.text((6, Y(v) - 6), f'{v:.3f}', fill=(160, 160, 170))
    for T_ in impacts:
        if t0 <= T_ <= t1:
            d.line([X(T_), T, X(T_), H - B], fill=(90, 50, 50))
    for v, label in hlines:
        if lo <= v <= hi:
            d.line([L, Y(v), W - R, Y(v)], fill=(200, 160, 60))
            d.text((W - R - 60, Y(v) - 14), label, fill=(200, 160, 60))
    lx = L
    for k, (name, c) in enumerate(curves.items()):
        col = PALETTE[k % len(PALETTE)]
        pts = [(X(t), Y(min(hi, max(lo, v)))) for t, v in zip(ts, c)]
        cuts = [0] + sorted(b for b in set(breaks) if 0 < b < len(pts)) + [len(pts)]
        for a, b in zip(cuts, cuts[1:]):
            if b - a > 1:
                d.line(pts[a:b], fill=col, width=2)
        d.line([lx, T - 13, lx + 14, T - 13], fill=col, width=3)
        d.text((lx + 18, T - 19), name, fill=col)
        lx += 18 + 7 * len(name) + 24
    for t, label in marks:
        if t is None:
            continue
        col = (255, 60, 60) if label == 'bad' else (230, 230, 230)
        d.line([X(t), T, X(t), H - B], fill=col)
        if label != 'bad':
            d.text((X(t) + 2, H - B - 14), label[:4], fill=col)
    d.text((L, 8), title, fill=(220, 220, 230))
    im.save(path)


def thresholds():
    g = globals()
    return {k: g[k] for k in sorted(g) if k.isupper() and k not in ('LUMA_W', 'PALETTE', 'REF_W', 'REF_H')
            and isinstance(g[k], (int, float, tuple, dict, str))}


def clean(o):
    """strict JSON: numpy scalars -> python, inf / nan -> strings (JSON.parse rejects Infinity)"""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if hasattr(o, 'item') and not isinstance(o, (str, bytes)):
        try:
            o = o.item()
        except (TypeError, ValueError):
            return str(o)
    if isinstance(o, float) and not math.isfinite(o):
        return 'inf' if o > 0 else '-inf' if o < 0 else 'nan'
    return o


def log(*a):
    print('[qa_metrics]', *a, file=sys.stderr, flush=True)


def run_faults(job):
    """Check j against the job's own frames with the letters (their outline + glow), or only their rebuilt
    glass, replaced: proof that it fails on a wrong glass, also at one hold sample only, and that a pure
    brightness change of the dimmed word still passes."""
    np = _np()
    from PIL import Image
    from scipy import ndimage
    ev = Evaluator(job)
    G = ev.geo(ev.qa_size)
    base = {}
    for t in tuple(GLASS_HOLD_TS) + (GLASS_DIM_T, GLASS_RESTORED_T):
        p = ev.frames.path('qa', t)
        if not p:
            raise SystemExit(f'faults: the job has no frame at t={t} (run qa.cjs with check j first)')
        base[t] = load8(p)
    sels, _ = G.glass_selection(ev.assets)
    region = [disk_dilate(lm, 4 * G.sx) for lm in G.letter_masks()]
    # each letter's rebuilt glass (aux R > 0, its own, most of the frame pixel) inside that region
    band, rebuilt, owner, _, ref = G.glass_maps(ev.assets)
    rebuilt_region = []
    for i, reg in enumerate(region):
        keep = np.zeros(ref.shape[:2], np.float32)
        keep[band] = (rebuilt > 0) & (owner == i * 40)
        rebuilt_region.append(reg & (np.asarray(Image.fromarray(keep).resize((G.W, G.H), Image.BOX)) > 0.5))
    shift = max(1, int(round(0.01 * G.W)))

    def gain(k):
        return lambda i, f: (linear_to_srgb(srgb_to_linear(f / 255.0) * k) * 255.0 + 0.5).astype(np.uint8)

    def flat(i, f):
        o = np.empty_like(f)
        o[:] = np.round(f[sels[i]].mean(0)).astype(np.uint8)
        return o

    def mirrored(i, f):
        x0, _, x1, _ = G.box(ev.meta['letters'][i]['box'])
        o = f.copy()
        o[:, x0:x1] = f[:, x0:x1][:, ::-1]
        return o

    hold, dim = tuple(GLASS_HOLD_TS), (GLASS_DIM_T,)
    early, late = sorted(GLASS_HOLD_TS)
    faults = [
        ('none', (), None, True),
        ('dimmed word x0.6 (brightness only)', dim, gain(0.6), True),
        ('dimmed word x1.6 (brightness only)', dim, gain(1.6), True),
        ('word x0.6 at the hold', hold, gain(0.6), False),
        ('flat colour at the hold', hold, flat, False),
        (f'copy shifted {shift} px (1 % W) at the hold', hold, lambda i, f: np.roll(f, shift, axis=1), False),
        (f'flat colour at {early} s only', (early,), flat, False),
        (f'flat colour at {late} s only (the sheen on the K)', (late,), flat, False),
        (f'word +70/255 at {late} s only (a sheen or compositing fault)', (late,),
         lambda i, f: np.clip(f.astype(np.int16) + 70, 0, 255).astype(np.uint8), False),
        ('rebuilt glass only, R/B swapped, at the hold', hold, lambda i, f: f[..., ::-1], False, rebuilt_region),
        ('rebuilt glass only, flat grey, at the hold', hold, lambda i, f: np.full_like(f, 128), False, rebuilt_region),
        ('flat colour on the dimmed word', dim, flat, False),
        (f'copy shifted {shift} px (1 % W) on the dimmed word', dim, lambda i, f: np.roll(f, shift, axis=1), False),
        ('mirrored glass on the dimmed word', dim, mirrored, False),
        ('glass blurred 2 px on the dimmed word', dim,
         lambda i, f: np.clip(ndimage.gaussian_filter(f.astype(np.float32), (2, 2, 0)) + 0.5, 0, 255).astype(np.uint8), False),
    ]
    rng = lambda v, d: f'{min(v):.{d}f}-{max(v):.{d}f}' if v else 'n/a'
    worst = lambda hs, k: min(h[k] for h in hs)              # a letter's worst sample
    rows = []
    print('| fault | hold PSNR dB | hold SSIM | rebuilt PSNR dB | rebuilt SSIM | restore SSIM | failing letters | j | expected |')
    print('|---|---|---|---|---|---|---|---|---|')
    for label, where, fn, expect, *regions in faults:
        regions = regions[0] if regions else region
        fr = dict(base)
        for t in where:
            o = base[t].copy()
            for i, reg in enumerate(regions):
                o[reg] = fn(i, base[t])[reg]
            fr[t] = o
        ok, letters = ev.glass_eval(G, fr)
        sc = [r for r in letters if r['hold']]
        rb = [r for r in letters if r['rebuilt']]
        row = {'fault': label, 'frames': list(where), 'pass': ok, 'expected': expect,
               'holdPsnr': [worst(r['hold'], 'psnr') for r in sc], 'holdSsim': [worst(r['hold'], 'ssim') for r in sc],
               'rebuiltPsnr': [worst(r['rebuilt'], 'psnr') for r in rb], 'rebuiltSsim': [worst(r['rebuilt'], 'ssim') for r in rb],
               'restoreSsim': [r['restore'] for r in sc], 'failing': [r['letter'] for r in letters if not r['ok']]}
        rows.append(row)
        print(f"| {label} | {rng(row['holdPsnr'], 2)} | {rng(row['holdSsim'], 3)} | {rng(row['rebuiltPsnr'], 2)} | "
              f"{rng(row['rebuiltSsim'], 3)} | {rng(row['restoreSsim'], 3)} | {', '.join(row['failing']) or '-'} | "
              f"{'PASS' if ok else 'FAIL'} | {'PASS' if expect else 'FAIL'}{'' if ok == expect else ' **unexpected**'} |", flush=True)
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('plan', help='read {"beats", "quick", "checks"} JSON on stdin, print the frame plan')
    ev = sub.add_parser('evaluate', help='compute every metric for a captured job')
    ev.add_argument('--job', required=True)
    ev.add_argument('--out', required=True)
    fa = sub.add_parser('faults', help='evaluate check j on the job\'s frames with injected faults (markdown table)')
    fa.add_argument('--job', required=True)
    fa.add_argument('--out', help='also write the rows as JSON')
    sub.add_parser('thresholds', help='print every constant as JSON')
    a = ap.parse_args()
    if a.cmd == 'plan':
        print(json.dumps(make_plan(json.load(sys.stdin))))
    elif a.cmd == 'thresholds':
        print(json.dumps(thresholds(), indent=1))
    elif a.cmd == 'faults':
        with open(a.job) as f:
            rows = run_faults(json.load(f))
        if a.out:
            with open(a.out, 'w') as f:
                json.dump(clean(rows), f, indent=1, allow_nan=False)
        sys.exit(0 if all(r['pass'] == r['expected'] for r in rows) else 1)
    else:
        with open(a.job) as f:
            job = json.load(f)
        res = clean(Evaluator(job).run())
        tmp = a.out + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(res, f, indent=1, allow_nan=False)
        os.replace(tmp, a.out)


if __name__ == '__main__':
    main()
