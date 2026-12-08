REAL-SITE ASSET LAYER  (src/assets/site/ + src/assets/projects/)
=================================================================
Live site : https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/
Generator : video/tools/capture-site.cjs   (node video/tools/capture-site.cjs, ~2 min, needs network + Playwright/Chromium)
Reference : site/ref/ = snapshot of the live index.html, css/v2.css, js/v2.js (PROJECTS and MKT data are parsed from it)

HOW IT WAS CAPTURED
- Playwright Chromium, viewport 390x844 css px, deviceScaleFactor 3 (images are 1170 px wide), isMobile + hasTouch,
  iPhone Safari UA, reducedMotion "no-preference", colorScheme dark (site default dark theme, never switched).
- WebGL enabled through SwiftShader, so the hero robot is the LIVE three.js canvas (class "robot is-live"), not the poster.
- Wait for: site loader removed, document.fonts.ready, all <main> images loaded+decoded, every typed heading/lead finished
  (.ch all ".on", caret gone). Then the whole page is scrolled slowly top->bottom (fires the once-only GSAP reveals,
  typed headings and lazy images) and returned to the top.
- Each segment = one section cropped at integer css px boundaries with page.screenshot({fullPage:true, clip}) at
  animations:"disabled" (infinite CSS loops such as caret blink / dot pulse / text glow are parked at their start state).
- While a segment is shot, every OTHER <main> section and the footer are set visibility:hidden (layout unchanged), so no
  neighbour's shadow, glow or the Process rope can bleed into the crop.  Fixed overlays are hidden by injected CSS:
  .pn nav, .wa WhatsApp button, .progress, .skip, .loader, .aura, .peek and the body::after film grain.
- After each shot the section box is measured again; if the layout moved during the capture it is retaken.
- Manifest rects are measured with getBoundingClientRect() at the same moment, minus the segment origin.

FILES (px)                                  stack order = hero, tools, services, marketing, about, work, toolkit
  hero.png               1170x4863  (css 390x1621)  copy, robot stage, 3D project deck, 4 stat cards
  tools.png              1170x381   (css 390x127)   "Built with" label + marquee rail (one frame)
  services.png           1170x2790  (css 390x930)   heading + 5 rows
  marketing.png          1170x7200  (css 390x2400)  heading, 5 funnel cards, 8 channel tabs, SEO panel (default state)
  marketing-gads.png     1170x6993  (css 390x2331)  same section, "Google Ads" tab selected
  marketing-meta.png     1170x7059  (css 390x2353)  "Meta Ads" tab selected
  marketing-content.png  1170x6993  (css 390x2331)  "Content & Copy" tab selected  (SEO tab is marketing.png)
  about.png              1170x4923  (css 390x1641)  lanyard badge (at rest), typed heading, copy, journey, CTA row
  work.png               1170x8481  (css 390x2827)  "Selected work" heading + 6 folders: TKPL, WaqtOS, HOOR-E-AIN, CricApex, Kadapa Cars, OCTO-SYNTH MK.IX
  toolkit.png            1170x4857  (css 390x1619)  heading, 4 AI platform cards, chip groups, degree + certificate
  nav.png                1098x174   (css 366x58)    the floating pill (SK mark, theme, arrow CTA, burger) on its own
  manifest.json          viewport, order, segments{file,cssW,cssH,pxW,pxH,docY}, rects{...}, meta
  _stack-preview.png     139x3989   all 7 segments stacked (<=4000 px tall, as requested; too small to read, seam check only)
  _stack-preview-cols.png 900x2285  same stack split into 4 readable columns
  _seams.png             1270x684   +-150 css px around each of the 6 stack seams (QA helper)
projects/ : cricapex-logo.webp 794x283, hoor-e-ain-logo.webp 608x425, kadapa-cars-logo.webp 893x463, tkpl-logo.webp 600x489,
  waqtos-logo.webp 616x830, octo-synth-logo.svg (viewBox 256x256), kadapa-shot-1/2/3.webp (597x867, 597x870, 600x867),
  tkpl-hero.webp 1100x619, tkpl-sultans.webp 520x520, tkpl-kingstars.webp 520x520, sk-logo.svg (favicon mark, decoded verbatim),
  projects.json (PROJECTS copied verbatim from ref/js/v2.js + logoFile/logoSize/coverFile/coverSize/shotFiles/shotSizes/coverNote;
  file paths are relative to src/assets/).

MANIFEST RECT CONVENTION
All rects {x,y,w,h} are css px relative to THEIR segment's top-left (x 0..390); multiply by 3 for png px.  Keys:
 rects.hero      status,copy,title,titleLine1,rot,sub,cta,ctaPrimary,ctaGhost,robot,deck,stats,statItems[{label,value,x,y,w,h}],text
 rects.tools     label,rail,track,items[] (only items overlapping the frame)
 rects.services  head,eyebrow,h2,lead,list,rows[{i,n,title,sub,x,y,w,h,titleRect,subRect,numRect,goRect}]
 rects.marketing head,eyebrow,h2,lead,funnel,funnelItems[],tabsWrap,tabs[{id,name,tag,icon,x,y,w,h,iconRect}],panel,panelParts{...},panelText,activeTab
                 tab ids: seo, smo, gads (Google Ads), meta (Meta Ads), content (Content & Copy), wa, an, brand
 rects.marketing-gads / -meta / -content   same keys, measured in that variant (tabs identical, panel + total height differ)
 rects.about     lanyard,swing,badge,badgeImg,badgeCaption,copy,eyebrow,hello,helloName,helloRole,lead,p,journey,journeyItems[],cta
 rects.work      head,eyebrow,h2,lead,grid,cards[{i,name,kind,live,x,y,w,h,front,sheets,nameRect,kindRect,descRect,chipsRect}]
 rects.toolkit   head,eyebrow,h2,lead,grid,cards[],chips,chipGroups[],creds,credItems[]
 rects.nav       pill,mark,theme,cta,burger (relative to the pill)

CAVEATS / THINGS SCENE AUTHORS MUST KNOW
1. Hero text is the SITE's wording, not the brief's: "Open for new projects" / "From Idea to Launch." / "I'm Syed Abdul Kareem, an AI
   Product Engineer. ..." / [Start a project] [View my work].  The rotating headline word is frozen on "Launch.".  There is no
   "Performance Marketer | Growth Strategist ..." line and no "Turning strategy into growth." on the site, so those words must be
   video overlays.  The hero has no case-study section; "Selected work" (work.png) is the closest thing.
2. Hours stat: the site computes "Hours with AI (est.)" live (8000 + hours since 2026-11-30 18:00 IST, so it grows every hour).
   The capture pins the page clock to 2026-12-07T12:00Z so hero.png shows 8,167+ = the SPEC allow-list figure (at capture time the
   live site would have shown 8,188+).  Run with CAPTURE_CLOCK=live to capture the current live number instead.
3. Run-to-run variation (everything else is pixel-identical between runs): hero.png below y~416 css (robot pose, spider-bot, 3D deck
   carousel frame) and tools.png (marquee position).  The segments are single frames; no motion exists inside them.
4. Robot = live WebGL render captured at one instant (SwiftShader).  The poster fallback was NOT needed.  Robot rect: rects.hero.robot.
5. About: typewriter frozen with "Hello, / I'm Syed Abdul Kareem / an AI Product Engineer" complete; the blinking caret is parked
   visible and, in the site's own markup, sits on its own line under the role text.  Badge/lanyard at rest (angle 0, rope starts
   at the very top edge of the segment, so stacking About below another segment looks like the rope hangs from the seam).
   The site hides the About "Book a free call / LinkedIn" row whenever the page is scrolled below the hero (the hero scroll-scrub
   gsap.to('.hero__sub, .hero__cta', {opacity:0}) also matches it).  It is captured in its designed, visible state (CSS opacity:1).
6. Marketing variants: after a tab click the site's own gsap.from(y:18) leaves the "Discuss ..." button ~18 px low (CSS transform
   transition fighting GSAP).  The capture forces that child to its final y:0 so the layout equals the first-paint layout.
   Panel text length changes the section height (2400 / 2331 / 2353 / 2331 css px) - always use the cssH of the variant you place.
7. services.png: on mobile the site hides each row's long description and tag chips, so rows are number + title + subtitle + arrow.
8. Emoji (marketing tab icons, Firebase in the marquee) render with Noto Color Emoji, not Apple's set; fonts inside the shots are
   the site's own (Outfit / JetBrains Mono), not the video's Plus Jakarta Sans / Inter (phone content is exempt from the 48 px rule).
9. Segment bottoms are cut exactly at the section end (no trailing padding), so e.g. the last folder card / panel border touches the
   bottom pixel row; the next segment's own top padding (40-90 css px) provides the gap when stacked.  All backgrounds are the flat
   site colour #111216 (+ hero glow), verified continuous in _seams.png.
10. nav.png is the pill as rendered over the page background (opaque pixels, not an alpha cut-out); its shadow is not included.
11. Not captured: #reel, #process (pinned), #contact, footer, the case-study dialogs and the WhatsApp FAB (hidden overlay).
12. Missing on the live site (HTTP 404, skipped): waqtos.webp, hoor-e-ain.webp, cricapex.webp (no cover/screen exists for WaqtOS,
    HOOR-E-AIN, CricApex: use logo + brand colour plate), plus the probes tkpl.webp, kadapa-cars.webp, octo-synth.webp.
    projects.json: TKPL cover = tkpl-hero.webp, Kadapa Cars cover = kadapa-shot-1.webp, OCTO-SYNTH cover = null (logo is an SVG).
    WaqtOS and HOOR-E-AIN have only "desc" (no "blurb") in the site data; "url" is empty for all but Kadapa Cars and OCTO-SYNTH.
13. sk-logo.svg is the verbatim favicon: text uses font-family 'Arial Black,Arial'.  Arial Black is not installed here (fontconfig
    falls back to Inter), so rasterised output depends on the renderer's fonts - inline it with an explicit font if exact glyphs matter.
14. The site has no ROAS / leads / CPA figures anywhere; nothing in these captures contains one.
