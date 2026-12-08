# Portfolio showcase video — SPEC (single source of truth)

30 s · 1080×1920 (9:16) · 30 fps = 900 frames · H.264 + AAC · no voiceover.
Subject: https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev (shown in its mobile layout inside a phone).

Every adjective below is a number. If you must choose, follow the number.

## 0. Truth rules (non-negotiable)

1. **No invented numbers, no fake testimonials, no fake logos.** The only figures allowed anywhere in the video are in
   the allow-list in §0.1. Anything else must come from the live site text and be added to `src/config.js` with a
   `source:` comment pointing at where it appears on the site.
2. The site has **no ROAS / leads / CPA numbers**. Do not show any. The brief's `[INSERT REAL METRICS]` placeholder was
   never filled in, so Scene 3 uses the real figures in §0.1. `src/config.js → METRICS` is the one place to add real
   ad results later; the scene must render whatever is in that array (1–4 items).
3. The phone always shows the **real site**: screenshots captured from the live URL (`src/assets/site/`). Never edit,
   restyle, or re-word what the site says inside the phone. Our own overlays (captions, callouts, chips, metric cards)
   sit *outside/in front of* the phone and use the video palette.
4. The video's own copy comes from `src/config.js` (the user's brief wording): name, role line, slogan, industries,
   closing words. Do not paraphrase them.

### 0.1 Allowed facts (all verified on the live site)

| Fact | Where on site |
|---|---|
| 6 products shipped (TKPL, Kadapa Cars, CricApex, HOOR-E-AIN, WaqtOS, OCTO-SYNTH MK.IX) | hero stats "Products shipped 6"; work section "Six real products"; About journey |
| 8,167+ hours with AI — **always labelled "(est.)"** | hero stats "Hours with AI (est.)" |
| Using AI daily since 2022 | hero stats; About journey |
| 4 AI platforms daily (Claude Max, ChatGPT Pro, Google Antigravity Pro, open-source models run locally) | hero stats; Toolkit |
| Full Stack Digital Marketing certificate, WsCube Tech, Grade A+ (Nov 2024 – Apr 2025) | Toolkit credentials |
| Kadapa Cars: live self-drive car-rental site, 9-image gallery, book in one tap on WhatsApp, kadapacars.com | PROJECTS |
| OCTO-SYNTH MK.IX: 600-part 3D rig, 7 live operating modes, 6 isolatable subsystems, 3 studio lighting bays | PROJECTS |
| TKPL: player registration + live franchise auction + YouTube live overlay | PROJECTS |
| CricApex: ball-by-ball live scoring, digital scorecards, league & knockout tournaments, Net Run Rate | PROJECTS |
| WaqtOS: Salah-centered personal operating system (worship, time, tasks, schedules) | PROJECTS |
| HOOR-E-AIN: lifetime wellness, family & love companion app with HOOR AI | PROJECTS |
| 5 service lines; 8 marketing channels (SEO, SMO, Google Ads, Meta Ads, Content & Copy, Email & WhatsApp, Analytics & CRO, Brand & Creative) | Services / Marketing |

Industry chips (user's brief wording, not site claims — fine as chips, never as numbers): Startups · E-commerce ·
Clothing · Wellness · Real estate.

## 1. Geometry

- Stage 1080×1920. **Safe zone: every text, UI element and the phone (incl. shadow core) must end at y ≤ 1688**
  (bottom 12% = y ≥ 1689.6 stays empty background only). Side margin ≥ 60 px for text. Top margin ≥ 96 px for text.
- **Minimum font size 48 px (as rendered, after any scale/zoom transform)** for every overlay text: captions,
  callouts, chips, metric numbers/labels, project cards, kinetic words, URL, button. Text that is part of the *phone's
  own screen* (real-site screenshots, status bar, address-bar chrome) is exempt — mark those containers
  `data-ui="phone"`. Overlay copy that restates what the phone shows (e.g. the big URL lens) is how readability is
  satisfied.
- Phone body at scale 1: **640×1330**, corner radius 96, bezel 16 → screen **608×1298** (radius 80). Site viewport is
  390 CSS px wide → site→screen factor = 608/390 = **1.559**. Phone pose = `{x, y, s, rx, ry, rz}` where (x,y) is the
  centre in stage px, `s` uniform scale, rotations in degrees (perspective 2200 px).
- Phone centre at s=1: (540, 1000) → spans y 335–1665.

## 2. Look

- Palette (only these; tints via alpha are fine, **no neon, no pure saturated RGB**):
  `#0F172A` bg · `#334155` slate (borders, secondary panels) · `#0369A1` primary blue · `#FFFFFF` · `#F8FAFC` text ·
  `#10B981` success (growth / "live" / check) · `#D4AF37` gold (highlights, slogan, key numbers).
- Fonts: **Plus Jakarta Sans** (600/700/800) headlines, numbers, captions, buttons. **Inter** (400–600) body/labels.
  Both are bundled in `src/assets/fonts/`, loaded via `@font-face` only.
- Style: premium, minimal, glassy. Glass = `background: rgba(15,23,42,.55–.72)` + 1 px `rgba(248,250,252,.14)` border +
  `backdrop-filter: blur(18–28px)` (use sparingly: ≤ 6 live at once — software rasteriser) + soft shadow
  `0 30px 80px rgba(2,6,23,.55)`. Subtle depth: background orbs/grid move at 0.15–0.4× phone motion (parallax);
  overlay cards sit at translateZ in front of the phone and move 1.1–1.4×.
- Background (shared, always on): `#0F172A` base, two very soft radial glows (#0369A1 @ 18–28 % alpha, gold @ 6–8 %),
  fine dot grid @ 5 % alpha. **No blur filters on big layers** (use radial-gradients) — rendering cost.
- Avoid: clutter, stock-looking lens flares/particles, neon, jitter, fake UI numbers. One idea per beat. Max 2 text
  groups on screen at once besides the caption.

## 3. Motion rules

- **Everything is a pure function of time `t`** (seconds). No `Date.now()`, no `Math.random()` (use the seeded
  `rand(seed)` in core), no CSS animations/transitions, no timers, no GSAP/rAF state. `window.__frame(t)` must be
  idempotent: calling it for any `t` in any order yields the identical image.
- **No linear motion.** Use `ease.inOut`, `ease.out`, `ease.in`, or `spring()` from core. Scroll = segments of
  `ease.inOut` between anchors (never constant velocity). Count-ups use `ease.out`. Typing uses eased progress.
- **Transitions between scenes** are ONLY slides, zooms or crossfades with a duration **≤ 12 frames (0.4 s)**, centred
  on the hit: window = `[T − 0.2, T + 0.2]` for T ∈ {4, 11, 18, 25}. Within a scene, slower motion is fine.
  No hard cut anywhere: at every frame some element of the phone/overlay stack stays continuous.
- **Beat grid: 120 BPM → beat = 0.5 s, eighth = 0.25 s.** Every discrete reveal (a word, chip, callout, number
  start, card swap) is snapped to the eighth grid (multiples of 0.25 s) unless the cue table says otherwise.
  Each hit T gets a visual accent exactly at `t = T`: phone `s` pulse +2.5 % (spring, 10 frames) and a soft
  radial glow flash (≤ 35 % alpha, ≤ 8 frames). No full-screen white flashes.
- Stagger inside a group: 0.083 s (2.5 frames) multiples.
- Spring defaults: `spring(p, {stiffness:170, damping:22})` ≈ critically-damped-ish, tiny overshoot.

## 4. Scene plan

Captions (scene titles, §timing.json) sit top-centre in a glass pill: Plus Jakarta Sans 700, **52 px**, y 96–176, with a
2-digit scene index "01" in gold. Caption crossfades ≤ 12 frames at each boundary; it appears 0.0–0.25 s after the
scene's steady window begins (S1 caption in at t=0.5).

### Scene 1 — Open the site (0–4 s)  *"Say hello"*
| t | event |
|---|---|
| 0.00 | solid #0F172A, background glows fade up 0→1 over 0.4 s. |
| 0.10–0.90 | phone slides up from y+1500 (below frame, hidden) and settles at S1 pose with one tiny spring overshoot. |
| 1.00 | settle thump. Address bar focuses (caret blinks — blink is a function of t, period 0.5 s). |
| 1.00–1.60 | URL typed, 60 chars `syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev`, eased progress. A **URL lens** (glass pill above the phone, 2 lines, 48 px Inter 600, wraps after `portfolio.`) types the same text in sync, connected to the address bar by a thin line. |
| 1.60–2.00 | enter pressed; blue progress line under the address bar fills; the site's own loader (SK ring + name + % — rebuild from `src/assets/site/ref/`) shows then fades. |
| 2.00 | page visible; hero reveals (background slices stagger 0.083 s, translateY 28→0 + fade). URL lens crossfades out (≤ 12 f) as hero text enters. Name **"Syed Abdul Kareem"** in at 2.00. |
| 2.50 | role lines in, three lines stacked, 0.083 s stagger: Performance Marketer / Growth Strategist / AI-Powered Media Buyer (52 px, Jakarta 700, gold bullets). |
| 3.00 | slogan **"Turning strategy into growth."** (56 px, gold, Jakarta 700). |
| 3.00–3.80 | hold. 3.80–4.20 → transition to S2. |

### Scene 2 — What I have worked on (4–11 s)  *"What I've worked on"*
- 4.0 hit. Browser bar collapses 4.4–4.9 (page gets taller). Auto-scroll (eased segments) hero → Services → Marketing
  → About. Three scroll "chapters": Services 4.5–6.5, Marketing 6.5–8.5, About 8.5–10.8.
- Callouts (glass pills with SVG icon, 52 px Jakarta 700, enter on the eighth grid, stay ~1.5 s, leave sliding out,
  alternate left/right overlapping the phone edge at 1.2× parallax): **Google Ads** (5.00), **Meta Ads** (5.75),
  **SEO** (6.50), **Content strategy** (7.25). Each icon animates in (stroke draw 0.4 s). Icons are drawn SVG, not emoji.
- Industries chips (52 px? no — 48 px Inter 600, pill, border slate, a small `#10B981` dot): **Startups · E-commerce ·
  Clothing · Wellness · Real estate**, pop at 8.50, 8.75, 9.00, 9.25, 9.50 (spring scale .85→1) in a tray at
  y 1430–1660 (two rows). Phone pulls back (s≈0.80, centre y≈860) 8.25–9.0 to make room. Stay until 10.8.
- Scene ends with the camera zooming for S3 (see boundary table).

### Scene 3 — What I have delivered (11–18 s)  *"What I've delivered"*
- 11.0 hit. Phone page lands on **Selected work** (the site's folders/cards). Camera zooms *inside the screen*
  (page `zoom` 1→1.6, origin on a card) so cards read large; zooms between cards on the eighth grid.
- Glass **metric cards** (one at a time, big number Jakarta 800 ≥ 160 px gold + label 52 px) count up with `ease.out`
  over 0.75 s, each held ≥ 1.25 s, alternating sides: `6` **products shipped** (mini chart: 6 bars/dots rising in
  order, each tinted #10B981) · `8,167+` **hours with AI (est.)** (mini line 2022→Now: smooth monotonic curve, only the
  endpoint labels "2022" and "Now") · `4` **AI platforms, daily** (mini ring split in 4 equal arcs) ·
  optionally `A+` **Digital Marketing certified** (mini check badge). Start times: 11.75, 13.25, 14.75, 16.25 (the 4th
  is optional if time is tight). Charts draw with eased stroke/scale; they show **no axis numbers other than the
  allowed endpoint labels**.
- Under/behind the metric card, 2–3 real **project result lines** may appear as small chips (48 px): "Kadapa Cars · live",
  "OCTO-SYNTH · 600 parts · 7 modes", "TKPL · live auction". Only facts from §0.1.
- If `config.METRICS` contains extra entries (real ad results added later) they must render with the same card
  component, in order, after the built-ins, without code changes.

### Scene 4 — What I am building (18–25 s)  *"What I'm building"*
- 18.0 hit: phone **tilts** to rx 6°, ry −16°, rz −2° (spring, inside the 12-frame window), then sways ±1.5° slowly
  (sinusoid of t, smooth).
- Phone screen **swaps** (horizontal slide + crossfade ≤ 12 f) between three project screens built from real assets:
  **WaqtOS** 18.5–20.75 · **HOOR-E-AIN** 20.75–23.0 · **CricApex** 23.0–25.0. Each: real logo on its plate colour,
  name, `kind`, and the screen's cover image (real asset) with brand-colour wash.
- In front of the phone, per project, a glass **project card** (parallax, translateZ) with logo (≥ 140 px), name
  (Jakarta 800 72 px) and **one line** (Inter 500, 48–52 px, ≤ 2 lines):
  WaqtOS — "Salah-centered personal operating system" · HOOR-E-AIN — "Wellness, family and love companion with HOOR AI" ·
  CricApex — "Ball-by-ball cricket scoring and tournaments".
- "Building with AI": a typing line `Building with AI` + blinking caret (Inter 600 48 px, gold caret) in a small glass
  pill near the top-right of the phone, plus a soft pulsing blue/gold glow behind the phone
  (radial-gradient, intensity = 0.5+0.5·sin(2πt/2.0)·0.35). Subtle — never neon.

### Scene 5 — What I can build for you (25–30 s)  *"What I can build for you"*
- 25.0 hit: the phone recedes (s→0.55, ry→−28°, opacity→0.22, drifts up-left) as a *depth ghost* behind the type.
- Kinetic words, one per beat, huge (Jakarta 800, 150–190 px, white; the full stop in gold), slam in with
  `spring` + 6 px overshoot, previous word shifts up and dims to 40 %:
  **Websites.** 25.50 · **Apps.** 26.00 · **AI-driven ads.** 26.50 · **Videos.** 27.00. (≥ 12 f in/out each.)
  By 27.5 they settle as a tidy left-aligned stack and slide up (slide ≤ 12 f) making room.
- Final lockup (28.0–30.0, all ≤ y 1688): SK monogram logo (the site's real favicon mark: #111216 rounded square with
  gold "SK") + **Syed Abdul Kareem**, slogan **Turning strategy into growth.** (gold), URL in 2 lines at 48 px,
  and a **"Contact me"** button (blue #0369A1, 56 px Jakarta 700, pill ≥ 560×128). **Tap animation at 28.50**: a finger/
  touch-dot ring appears, button presses (scale .96 over 6 f), a #10B981 ripple expands and a soft glow blooms. The
  label stays "Contact me". Hold the last frame stable 29.2–30.0 (music fades; nothing new moves in the last 0.5 s
  except a very slow glow breathe).

## 5. Boundary state table (contract between scenes — each scene MUST hit these exactly)

Phone pose `{x,y,s,rx,ry,rz}`; page state `{y,zoom}` where `y` = scroll offset in site CSS px from top of the strip
(via `ctx.page.anchor(id)`); `bar` = browser bar expansion 1→0.

| Boundary | Scene ending state (t = T−0.2) | Scene starting state (t = T+0.2) | Transition type |
|---|---|---|---|
| T=4 (S1→S2) | pose {540,1130,0.78,0,0,0}; page y=0; bar=1 | pose {540,1000,1.0,0,0,0}; page y=0; bar=1 | zoom (phone push) + caption crossfade; hero overlay text exits (slide up+fade) |
| T=11 (S2→S3) | pose {540,860,0.80,0,0,0}; page y=anchor('work')−120 | pose {540,1000,1.0,0,0,0}; page y=anchor('work'), zoom 1 | zoom + chips tray slides down & out; metric cards slide in |
| T=18 (S3→S4) | pose {540,1000,1.0,0,0,0}; page showing Work section | pose {540,1000,0.92,6,−16,−2}; screen = project screen WaqtOS | tilt (spring) + screen swap slide |
| T=25 (S4→S5) | pose {540,1000,0.92,6,−16,−2} | pose {470,760,0.55,0,−28,0}, opacity 0.22 | recede + kinetic text slam |

Between boundary windows each scene owns the pose via its `pose(t)`; **inside the window the rig blends** (core does it)
from the previous scene's `pose(T−0.2)` to the next scene's `pose(T+0.2)` with `ease.inOut` (or spring if the scene
flags `springIn`). Overlay DOM is owned by its scene: fade in at `T−0.2…T+0.2` at the earliest, fade out within
`end−0.2…end+0.2` at the latest (crossfade ≤ 12 f).

## 6. Audio

- 120 BPM, 4/4, bar = 2 s. 30 s = 15 bars. Key: C major / A minor family (Cmaj9 – Am9 – Fmaj7 – G6, 1 chord per bar,
  repeating). Soft, warm, premium: pad + sub + gentle pluck arp (eighths) + very light kick/shaker. Intro: pad
  fades in 0–1 s. Outro: ring-out, fade to silence by 30.0.
- **Beat-synced accent on each scene change** at exactly 4.0, 11.0, 18.0, 25.0 s: soft sub impact + bell/chime
  + reversed-noise swell that peaks at T (starts T−0.75).
- Small tuned UI sounds (quiet, −24 dB re: bed, chord-tone pops): typing ticks 1.00–1.60, enter click 1.60,
  settle thump 1.00, tap 28.50; callout/chip/word pops get added later from `sfx.json` (collected from the scenes).
- Master: stereo 48 kHz, integrated loudness ≈ −16 LUFS, true peak ≤ −1.0 dBTP. No clipping. No voiceover.

## 7. QA gates (automated + reviewed)

1. `tools/verify.cjs` — for sampled frames (every 0.1 s): no visible text/element with `bottom > 1688`; every visible
   overlay text ≥ 48 px effective; no visible element outside the stage horizontally by more than its design intent.
2. No `linear` easing, no `Math.random`, no `Date.now`, no CSS transition/animation anywhere in `src/`.
3. All text strings with digits ⊂ allow-list §0.1.
4. Colour audit: every hex in `src/**/*.{css,js}` ⊂ palette (+ site-brand colours inside project plates, which are the
   projects' own real brand colours from the site: #14264f #0f7a5c #d0202a #1f6bff #5b4bff #e45626, white/black plates).
5. Transition audit: frame-diff spikes only inside the four 12-frame windows and never a single-frame jump > 35 % of pixels.
6. Audio: onset at each hit within ±1 frame (33 ms); loudness & peak per §6.
7. Human-style review of contact sheets for composition, hierarchy, readability, polish.

## 8. Files

```
video/
  SPEC.md                this file
  README.md              how to render / change copy
  src/index.html         stage + font-face + layers
  src/core.js            engine (helpers, rig, page strip, caption, bg, __frame)
  src/config.js          ALL copy and data (single place to edit)
  src/timing.json        contract (scenes, hits, fixed cues)
  src/scenes/s1..s5.js   one module per scene
  src/assets/            fonts/, site/ (real captures + manifest.json + ref/), projects/ (real logos/covers)
  tools/                 capture-site.cjs, render.cjs, snap.cjs, sheet.cjs, verify.cjs, music.py, mix.py
  out/                   showcase.mp4 (+ audio/)
```
