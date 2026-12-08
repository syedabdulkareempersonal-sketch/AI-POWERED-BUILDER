#!/usr/bin/env node
/*
 * capture-site.cjs — builds the REAL-SITE ASSET LAYER for the portfolio promo video.
 *
 * Captures pixel-faithful MOBILE screenshots (390x844 css px, dpr 3 => 1170 px wide) of the live site,
 * cut into per-section PNG segments, plus a layout manifest (every rect in css px relative to ITS
 * segment's top-left), the real project logos / screenshots, projects.json and the SK favicon mark.
 *
 * Usage:   node video/tools/capture-site.cjs            (from anywhere; paths are resolved from this file)
 * Options (env):
 *   CAPTURE_CLOCK=live   do NOT pin the page clock (the hero "Hours with AI" stat then shows today's live figure).
 *                        Default: the page clock is pinned to 2026-12-07T12:00Z, when the site's own formula
 *                        (8000 + hours since 2026-11-30 18:00 IST) yields 8,167 = the figure in SPEC.md §0.1.
 *   CAPTURE_SKIP_PROJECTS=1   skip downloading project assets.
 *   CAPTURE_SKIP_SITE=1       skip the screenshots (only assets / json).
 *
 * Writes only inside video/src/assets/ (site/ and projects/). Never edits the live page's text or styles
 * content-wise; the only injected CSS hides fixed overlays and the neighbour-bleed of the Process rope.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'src', 'assets');
const SITE = path.join(ASSETS, 'site');
const PROJ = path.join(ASSETS, 'projects');
const REF = path.join(SITE, 'ref');
const LIVE = 'https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/';
const IMG_BASE = LIVE + 'assets/img/';

const VIEW = { w: 390, h: 844, dpr: 3 };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
// Stack order used by the video engine (NOT the page order: hero, tools, work, services, marketing, reel, process, about, toolkit)
const ORDER = ['hero', 'tools', 'services', 'marketing', 'about', 'work', 'toolkit'];
const PIN_CLOCK = process.env.CAPTURE_CLOCK !== 'live';
const PIN_TIME = Date.UTC(2026, 11, 7, 12, 0, 0); // 8000 + floor((T - 2026-11-30T12:30Z)/1h) = 8167

const log = (...a) => console.log('[capture]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (n) => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ image helpers */
function pngSize(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }
function webpSize(b) {
  const t = b.toString('ascii', 12, 16);
  if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (t === 'VP8L') {
    return { w: 1 + (((b[22] & 0x3f) << 8) | b[21]), h: 1 + (((b[24] & 0xf) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)) };
  }
  if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  throw new Error('unknown webp chunk ' + t);
}
function svgSize(buf) {
  const s = buf.toString('utf8');
  const vb = s.match(/viewBox\s*=\s*["']\s*([\d.\-]+)[\s,]+([\d.\-]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  const w = s.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i);
  const h = s.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i);
  if (w && h) return { w: +w[1], h: +h[1], note: 'svg width/height attrs' };
  if (vb) return { w: +vb[3], h: +vb[4], note: 'svg viewBox (vector)' };
  return { w: null, h: null, note: 'svg, no size' };
}
function imageSize(file) {
  const buf = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') return pngSize(buf);
  if (ext === '.webp') return webpSize(buf);
  if (ext === '.svg') return svgSize(buf);
  throw new Error('unsupported ' + file);
}

/* ------------------------------------------------------------------ browser */
async function launch() {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist',
      '--enable-unsafe-swiftshader', '--force-color-profile=srgb'],
  });
  const context = await browser.newContext({
    viewport: { width: VIEW.w, height: VIEW.h },
    deviceScaleFactor: VIEW.dpr,
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
    reducedMotion: 'no-preference',
    colorScheme: 'dark',
    locale: 'en-US',
  });
  // The About heading typewriter (sleep() = setTimeout with 22/42/55/260/350/1700 ms) loops forever and changes the
  // heading height by ~16 px while a role is being erased, which would shift everything below it. Once the heading is
  // captured in its completed state, __tFreeze drops those timers so the layout below About stays put.
  await context.addInitScript(() => {
    const st = window.setTimeout;
    window.__tFreeze = false;
    window.setTimeout = function (fn, ms, ...rest) {
      if (window.__tFreeze && (ms === 22 || ms === 42 || ms === 55 || ms === 260 || ms === 350 || ms === 1700)) return 0;
      return st.call(window, fn, ms, ...rest);
    };
  });
  // record setInterval ids so the hero word rotator (2600 ms) can be stopped on "Launch." without touching GSAP's timeline
  await context.addInitScript(() => {
    const si = window.setInterval;
    window.__ivals = [];
    window.setInterval = function (fn, ms, ...rest) { const id = si.call(window, fn, ms, ...rest); window.__ivals.push({ id, ms }); return id; };
  });
  if (PIN_CLOCK) {
    // Shift Date only (timers/rAF keep running, so GSAP & Lenis are unaffected). The site computes the
    // "Hours with AI (est.)" stat from Date.now(); pin it to the moment that figure was 8,167.
    const off = Date.now() - PIN_TIME;
    await context.addInitScript((offset) => {
      const RD = Date;
      const FD = function Date(...a) {
        if (!new.target) return RD();
        return a.length ? new RD(...a) : new RD(RD.now() - offset);
      };
      FD.prototype = RD.prototype;
      FD.now = () => RD.now() - offset;
      FD.parse = RD.parse;
      FD.UTC = RD.UTC;
      window.Date = FD;
    }, off);
  }
  return { browser, context };
}

async function openSite(context) {
  const page = await context.newPage();
  page.on('pageerror', (e) => log('pageerror:', String(e.message).slice(0, 160)));
  await page.goto(LIVE, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('loader'), null, { timeout: 40000 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/* ------------------------------------------------------------------ project assets */
async function fetchInPage(page, names) {
  return page.evaluate(async ({ base, names }) => {
    const out = {};
    for (const n of names) {
      try {
        const r = await fetch(base + n, { cache: 'no-store' });
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !/^image\//.test(ct)) { out[n] = { status: r.status, ct, ok: false }; continue; }
        const buf = new Uint8Array(await r.arrayBuffer());
        let s = ''; const CH = 0x8000;
        for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
        out[n] = { status: r.status, ct, ok: true, b64: btoa(s) };
      } catch (e) { out[n] = { status: 0, ct: '', ok: false, err: String(e) }; }
    }
    return out;
  }, { base: IMG_BASE, names });
}

function parseProjects() {
  const src = fs.readFileSync(path.join(REF, 'js', 'v2.js'), 'utf8');
  const m = src.match(/const PROJECTS = (\[[\s\S]*?\n  \]);/);
  if (!m) throw new Error('PROJECTS array not found in ref/js/v2.js');
  return vm.runInNewContext('(' + m[1] + ')');
}

async function buildProjectAssets(page) {
  fs.mkdirSync(PROJ, { recursive: true });
  const PROJECTS = parseProjects();
  const slugOf = (p) => path.basename(p.logo).replace(/-logo\.\w+$/, '');
  const wanted = new Set();
  PROJECTS.forEach((p) => {
    wanted.add(path.basename(p.logo));
    (p.shots || []).forEach((s) => wanted.add(path.basename(s)));
    wanted.add(slugOf(p) + '.webp'); // possible cover (spec: waqtos / hoor-e-ain / cricapex .webp)
  });
  ['tkpl-hero.webp', 'kadapa-shot-1.webp', 'kadapa-shot-2.webp', 'kadapa-shot-3.webp'].forEach((n) => wanted.add(n));
  const got = await fetchInPage(page, [...wanted]);
  const have = new Set();
  const missing = [];
  for (const [n, r] of Object.entries(got)) {
    if (r.ok) { fs.writeFileSync(path.join(PROJ, n), Buffer.from(r.b64, 'base64')); have.add(n); }
    else missing.push(`${n} (HTTP ${r.status}${r.ct ? ', ' + r.ct : ''})`);
  }
  log('project assets downloaded:', [...have].sort().join(', '));
  log('project assets MISSING on live site:', missing.join('; ') || 'none');

  // SK favicon mark: decoded verbatim from <link rel=icon> in the page
  const idx = fs.readFileSync(path.join(REF, 'live-index.html'), 'utf8');
  const ic = idx.match(/<link rel="icon" href="data:image\/svg\+xml,([^"]+)"/);
  if (!ic) throw new Error('favicon link not found');
  fs.writeFileSync(path.join(PROJ, 'sk-logo.svg'), decodeURIComponent(ic[1]) + '\n');

  const sz = (n) => { const s = imageSize(path.join(PROJ, n)); return { w: s.w, h: s.h }; };
  const out = PROJECTS.map((p) => {
    const logoBase = path.basename(p.logo);
    const shots = (p.shots || []).map((s) => path.basename(s)).filter((n) => have.has(n));
    const coverTry = slugOf(p) + '.webp';
    const coverBase = have.has(coverTry) ? coverTry : (shots[0] || null);
    return Object.assign({}, p, {
      logoFile: have.has(logoBase) ? 'projects/' + logoBase : null,
      logoSize: have.has(logoBase) ? sz(logoBase) : null,
      coverFile: coverBase ? 'projects/' + coverBase : null,
      coverSize: coverBase ? sz(coverBase) : null,
      shotFiles: shots.map((n) => 'projects/' + n),
      shotSizes: shots.map((n) => sz(n)),
      coverNote: coverBase ? (coverBase === coverTry ? 'dedicated cover' : 'first gallery screenshot used as cover')
        : `no cover/screen on the live site (${coverTry} is HTTP 404); use logo + brand colours`,
    });
  });
  fs.writeFileSync(path.join(PROJ, 'projects.json'), JSON.stringify(out, null, 2) + '\n');
  const skSize = svgSize(fs.readFileSync(path.join(PROJ, 'sk-logo.svg')));
  return { have: [...have].sort(), missing, projects: out, skSize };
}

/* ------------------------------------------------------------------ page preparation */
const HIDE_CSS = `
  .pn, .wa, .progress, .skip, .loader, .aura, .peek { display: none !important; }
  body::after { display: none !important; }
`;

async function sweep(page) {
  const H = await page.evaluate(() => document.documentElement.scrollHeight);
  log('page height', H, '— sweeping');
  for (let y = 0; y <= H; y += 240) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await sleep(280);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(2500);
  // lazy images: wait, then fall back to eager
  for (let attempt = 0; attempt < 3; attempt++) {
    // images that matter live in <main>/<header>; the two <dialog>s (case study, certificate) are closed and never shown
    const pending = await page.evaluate(() => [...document.images].filter((i) => !i.closest('dialog') && !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute('src')));
    if (!pending.length) break;
    log('images still pending:', pending.join(', '));
    if (attempt === 1) await page.evaluate(() => [...document.images].forEach((i) => { if (!i.closest('dialog')) i.loading = 'eager'; }));
    await sleep(2000);
  }
  await page.evaluate(async () => { await Promise.all([...document.images].filter((i) => !i.closest('dialog')).map((i) => i.decode().catch(() => {}))); });
  // typed headings finished?
  await page.waitForFunction(() => !document.querySelector('.ch:not(.on)') && !document.querySelector('.ch.cur'), null, { timeout: 20000 })
    .catch(() => log('WARN: some typed chars not finished'));
  // already-played reveals: force final state if they did not trigger
  const forced = await page.evaluate(() => {
    let n = 0;
    ['.shead .eyebrow', '.folder', '.svc__row', '.kcard', '.cred', '.kit__chips > div', '.journey li'].forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        if (parseFloat(getComputedStyle(el).opacity) < 0.99) { el.style.opacity = '1'; el.style.transform = 'none'; n++; }
      });
    });
    document.querySelectorAll('.ch:not(.on)').forEach((c) => { c.classList.add('on'); n++; });
    return n;
  });
  log('reveal elements force-completed:', forced);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(900);
}

async function installHelpers(page) {
  await page.evaluate(() => {
    const cap = (window.__cap = { y0: 0 });
    const q = (s, r = document) => r.querySelector(s);
    const qa = (s, r = document) => [...r.querySelectorAll(s)];
    const rd = (n) => Math.round(n * 100) / 100;
    cap.q = q; cap.qa = qa;
    cap.R = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: rd(r.left + scrollX), y: rd(r.top + scrollY - cap.y0), w: rd(r.width), h: rd(r.height) };
    };
    cap.T = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
  });
}

async function sectionBox(page, sel) {
  return page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    const top = r.top + scrollY;
    const y0 = Math.round(top), y1 = Math.round(top + r.height);
    return { y0, y1, cssH: y1 - y0, exactTop: top, exactH: r.height, x: r.left, w: r.width };
  }, sel);
}

async function freezeRotator(page) {
  // hero headline rotates Launch./Website./App./Product./Brand. every 2.6 s — wait for "Launch." fully settled, then stop the interval
  const ok = await page.evaluate(() => new Promise((resolve) => {
    const words = [...document.querySelectorAll('.rot__w')];
    const t0 = performance.now();
    const settled = () => words.every((w, i) => {
      const o = parseFloat(getComputedStyle(w).opacity);
      return i === 0 ? (o > 0.999 && Math.abs(gsap.getProperty(w, 'yPercent')) < 0.01) : o < 0.001;
    });
    const tick = () => {
      if (settled()) { window.__ivals.filter((v) => v.ms === 2600).forEach((v) => clearInterval(v.id)); resolve(window.__ivals.some((v) => v.ms === 2600)); return; }
      if (performance.now() - t0 > 45000) { resolve(false); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }));
  if (!ok) throw new Error('rotator never settled on the first word');
}

/* ------------------------------------------------------------------ per-section measurement */
const MEASURE = {
  hero: () => {
    const { q, qa, R, T } = window.__cap;
    return {
      status: R(q('.hero__status')), copy: R(q('.hero__copy')),
      title: R(q('.hero__title')), titleLine1: R(q('.hero__line')), rot: R(q('#rot')),
      sub: R(q('.hero__sub')), cta: R(q('.hero__cta')),
      ctaPrimary: R(q('.hero__cta .btn--gold')), ctaGhost: R(q('.hero__cta .btn--ghost')),
      robot: R(q('#robotStage')), deck: R(q('#deck')),
      stats: R(q('.stats')),
      statItems: qa('.stats > div').map((d) => ({ label: T(q('dt', d)), value: T(q('dd', d)), ...R(d) })),
      text: { status: T(q('.hero__status')), title: T(q('.hero__title')), sub: T(q('.hero__sub')) },
    };
  },
  tools: () => {
    const { q, qa, R, T } = window.__cap;
    const items = qa('#toolsTrack > li').filter((li) => !li.hasAttribute('aria-hidden'));
    return {
      label: R(q('.tools__label')), rail: R(q('.tools__rail')), track: R(q('#toolsTrack')),
      note: 'the track is a GSAP marquee (xPercent 0 -> -50 over 42 s): item rects are for the captured frame only',
      items: items.map((li) => ({ name: T(li), ...R(li) })).filter((it) => it.x + it.w > 0 && it.x < 390),
      itemsNote: 'only the items overlapping the 0..390 css px frame are listed; the full track (12 items, then a cloned copy) is wider than the screen',
    };
  },
  services: () => {
    const { q, qa, R, T } = window.__cap;
    return {
      head: R(q('#services .shead')), eyebrow: R(q('#services .eyebrow')), h2: R(q('#services .h2')), lead: R(q('#services .shead__p')),
      list: R(q('#svcList')),
      rows: qa('#svcList .svc__row').map((row, i) => ({
        i, n: T(q('.svc__n', row)), title: T(q('h3', row)), sub: T(q('.svc__t p', row)),
        ...R(row), titleRect: R(q('h3', row)), subRect: R(q('.svc__t p', row)), numRect: R(q('.svc__n', row)), goRect: R(q('.svc__go', row)),
      })),
      note: 'on mobile (<=860px) the site hides the long description and tag chips of each row (display:none)',
    };
  },
  marketing: () => {
    const { q, qa, R, T } = window.__cap;
    const tabs = qa('#mktTabs .mtab').map((b) => ({
      id: b.id.replace(/^mt-/, ''), name: T(q('b', b)), tag: T(q('small', b)), icon: T(q('i', b)), active: b.classList.contains('is-on'),
      ...R(b), iconRect: R(q('i', b)),
    }));
    return {
      head: R(q('#marketing .shead')), eyebrow: R(q('#marketing .eyebrow')), h2: R(q('#marketing .h2')), lead: R(q('#marketing .shead__p')),
      funnel: R(q('.funnel')),
      funnelItems: qa('.funnel li').map((li) => ({ n: T(q('b', li)), title: T(q('h3', li)), sub: T(q('p', li)), ...R(li) })),
      tabsWrap: R(q('#mktTabs')), tabs,
      panel: R(q('#mktPanel')),
      panelParts: {
        kicker: R(q('.mkt__k')), title: R(q('#mktPanel h3')), desc: R(q('.mkt__d')), does: R(q('.mkt__does')),
        doesItems: qa('.mkt__does li').map((li) => ({ text: T(li), ...R(li) })),
        tools: R(q('.mkt__tools')), button: R(q('#mktPanel .btn--gold')),
      },
      panelText: { kicker: T(q('.mkt__k')), title: T(q('#mktPanel h3')), button: T(q('#mktPanel .btn--gold')) },
      activeTab: (tabs.find((t) => t.active) || {}).id,
    };
  },
  about: () => {
    const { q, qa, R, T } = window.__cap;
    return {
      lanyard: R(q('#lanyard')), swing: R(q('#swing')), badge: R(q('.badge')), badgeImg: R(q('.badge img')), badgeCaption: R(q('.badge figcaption')),
      copy: R(q('.about__copy')), eyebrow: R(q('.about .eyebrow')),
      hello: R(q('#hello')), helloName: R(q('#helloName')), helloRole: R(q('#helloRole')),
      lead: R(q('.about__lead')), p: R(q('.about__p')),
      journey: R(q('.journey')), journeyItems: qa('.journey li').map((li) => ({ k: T(q('b', li)), text: T(q('span', li)), ...R(li) })),
      cta: R(q('.about .hero__cta')),
      text: { hello: T(q('#hello')), badge: T(q('.badge figcaption')) },
    };
  },
  work: () => {
    const { q, qa, R, T } = window.__cap;
    return {
      head: R(q('#work .shead')), eyebrow: R(q('#work .eyebrow')), h2: R(q('#work .h2')), lead: R(q('#work .shead__p')),
      grid: R(q('#projects')),
      cards: qa('#projects .folder').map((f, i) => ({
        i, name: T(q('.folder__name', f)), kind: T(q('.folder__kind', f)), live: !!q('.folder__live', f),
        ...R(f), front: R(q('.folder__front', f)), sheets: R(q('.folder__sheets', f)),
        nameRect: R(q('.folder__name', f)), kindRect: R(q('.folder__kind', f)), descRect: R(q('.folder__desc', f)), chipsRect: R(q('.folder__chips', f)),
      })),
    };
  },
  toolkit: () => {
    const { q, qa, R, T } = window.__cap;
    return {
      head: R(q('#toolkit .shead')), eyebrow: R(q('#toolkit .eyebrow')), h2: R(q('#toolkit .h2')), lead: R(q('#toolkit .shead__p')),
      grid: R(q('.kit__grid')), cards: qa('.kcard').map((c) => ({ name: T(q('h3', c)), sub: T(q('p', c)), ...R(c) })),
      chips: R(q('.kit__chips')), chipGroups: qa('.kit__chips > div').map((d) => ({ title: T(q('h4', d)), chips: qa('li', d).map((li) => T(li)), ...R(d) })),
      creds: R(q('.creds')), credItems: qa('.creds .cred').map((c) => ({ k: T(q('.cred__k', c)), title: T(q('h3', c)), meta: T(q('.cred__m', c)), ...R(c) })),
    };
  },
};

async function measure(page, id, box) {
  await page.evaluate((y0) => { window.__cap.y0 = y0; }, box.y0);
  return page.evaluate(`(${MEASURE[id].toString()})()`);
}

/* ------------------------------------------------------------------ screenshots */
const segments = {};
const rects = {};

// Shoot one section at a time: every other <main> section (and the footer) is made visibility:hidden (layout unchanged),
// so no neighbour's box-shadow / glow / rope can bleed into the crop. Rects are unaffected.
async function isolate(page, sel) {
  await page.evaluate((s) => {
    const t = s ? document.querySelector(s) : null;
    document.querySelectorAll('main > section, footer').forEach((el) => { el.style.visibility = t && el === t ? '' : (t ? 'hidden' : ''); });
  }, sel);
}

async function shootSegment(page, id, sel, file) {
  const out = path.join(SITE, file);
  let box;
  for (let attempt = 1; ; attempt++) {
    box = await sectionBox(page, sel);
    if (Math.abs(box.w - VIEW.w) > 0.01) throw new Error(`${id}: width ${box.w} != ${VIEW.w}`);
    await isolate(page, sel);
    try {
      await page.screenshot({ path: out, fullPage: true, clip: { x: 0, y: box.y0, width: VIEW.w, height: box.cssH }, animations: 'disabled' });
    } finally { await isolate(page, null); }
    const after = await sectionBox(page, sel);
    if (after.y0 === box.y0 && after.cssH === box.cssH && Math.abs(after.exactTop - box.exactTop) < 0.01) break; // layout stayed put while shooting
    if (attempt >= 5) throw new Error(`${id}: layout kept shifting while capturing`);
    log(`${id}: layout shifted during capture (y ${box.y0} -> ${after.y0}); retrying`);
  }
  const sz = pngSize(fs.readFileSync(out));
  if (sz.w !== VIEW.w * VIEW.dpr || sz.h !== box.cssH * VIEW.dpr) throw new Error(`${id}: png ${sz.w}x${sz.h} != expected ${VIEW.w * VIEW.dpr}x${box.cssH * VIEW.dpr}`);
  segments[id] = { file: 'site/' + file, cssW: VIEW.w, cssH: box.cssH, pxW: sz.w, pxH: sz.h, docY: box.y0 };
  log(`${file.padEnd(24)} ${sz.w}x${sz.h}  (css ${VIEW.w}x${box.cssH}, doc y ${box.y0})`);
  return box;
}

async function gotoSection(page, sel, wait = 700) {
  await page.evaluate((s) => { window.scrollTo(0, Math.max(0, document.querySelector(s).getBoundingClientRect().top + scrollY)); }, sel);
  await sleep(wait);
}

async function waitAboutRest(page) {
  // lanyard badge physics: wait until the swing is exactly at rest (angle 0) for 1 s, and heading fully typed (role 1)
  const t0 = Date.now();
  let stable = 0;
  while (Date.now() - t0 < 60000) {
    const st = await page.evaluate(() => {
      const sw = document.getElementById('swing');
      const rope = document.querySelector('.lanyard__rope');
      return { t: getComputedStyle(sw).transform, h: rope.style.height, top: sw.getBoundingClientRect().top };
    });
    const atRest = st.t === 'none' || st.t === 'matrix(1, 0, 0, 1, 0, 0)';
    stable = atRest ? stable + 1 : 0;
    if (stable >= 4) return true;
    await sleep(250);
  }
  return false;
}

async function shootAbout(page) {
  await gotoSection(page, '#about', 900);
  const rest = await waitAboutRest(page);
  if (!rest) log('WARN: lanyard swing did not come to rest');
  const FULL = 'an AI Product Engineer';
  const state = () => page.evaluate(() => ({ n: document.getElementById('helloName').textContent, r: document.getElementById('helloRole').textContent }));
  for (let attempt = 1; attempt <= 12; attempt++) {
    // wait for the typed role line to be complete (it cycles forever: type, hold 1.7 s, erase, next role)
    const t0 = Date.now();
    let s;
    for (;;) {
      // atomically: heading complete -> freeze the typewriter right here (no more layout changes below About)
      s = await page.evaluate((full) => {
        const n = document.getElementById('helloName').textContent, r = document.getElementById('helloRole').textContent;
        if (n === 'Syed Abdul Kareem' && r === full) window.__tFreeze = true;
        return { n, r };
      }, FULL);
      if (s.n === 'Syed Abdul Kareem' && s.r === FULL) break;
      if (Date.now() - t0 > 60000) throw new Error('about heading never reached the first role');
      await sleep(40);
    }
    await sleep(300);
    const box = await shootSegment(page, 'about', '#about', 'about.png');
    const s2 = await state();
    const restNow = await waitAboutRestQuick(page);
    if (s2.n === s.n && s2.r === FULL && restNow) {
      const m = await measure(page, 'about', box);
      rects.about = m;
      log(`about heading captured with role "${s2.r}" (attempt ${attempt})`);
      return;
    }
    log(`about attempt ${attempt}: heading changed during capture (${s2.r}); retrying`);
    await page.evaluate(() => { window.__tFreeze = false; });
  }
  throw new Error('could not capture about with a completed heading');
}

async function waitAboutRestQuick(page) {
  const t = await page.evaluate(() => getComputedStyle(document.getElementById('swing')).transform);
  return t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)';
}

async function shootMarketingVariant(page, tabId, segId) {
  await page.evaluate((id) => document.getElementById('mt-' + id).click(), tabId);
  // wait for the panel animation (children fade/slide) to finish
  await page.waitForFunction((id) => {
    const p = document.getElementById('mktPanel');
    if (!document.getElementById('mt-' + id).classList.contains('is-on')) return false;
    return [...p.children].every((c) => parseFloat(getComputedStyle(c).opacity) > 0.999);
  }, tabId, { timeout: 8000 });
  await sleep(600);
  // The site's own gsap.from(y:18) can leave the last child (the "Discuss ..." button, which also has a CSS
  // transform transition) parked ~18 px low. Final state of the reveal is y:0, so force that (matches the first-paint layout).
  const forced = await page.evaluate(() => {
    let n = 0;
    [...document.getElementById('mktPanel').children].forEach((c) => {
      const t = getComputedStyle(c).transform;
      if (t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)') { c.style.transition = 'none'; c.style.transform = 'none'; n++; }
    });
    return n;
  });
  if (forced) log(`  ${tabId}: forced ${forced} panel child transform(s) to their final y:0 state`);
  await sleep(200);
  await gotoSection(page, '#marketing', 500);
  const box = await shootSegment(page, segId, '#marketing', segId + '.png');
  rects[segId] = await measure(page, 'marketing', box);
}

async function shootNav(page) {
  // the .pn pill at the top of the page, on its own
  await page.evaluate(() => { window.scrollTo(0, 0); const n = document.getElementById('nav'); n.classList.remove('is-hidden'); });
  await sleep(1200);
  const out = path.join(SITE, 'nav.png');
  const loc = page.locator('#nav');
  await loc.screenshot({ path: out, animations: 'disabled', omitBackground: true });
  const sz = pngSize(fs.readFileSync(out));
  const info = await page.evaluate(() => {
    const n = document.getElementById('nav'); const r = n.getBoundingClientRect();
    const rel = (el) => { const e = el.getBoundingClientRect(); return { x: Math.round((e.left - r.left) * 100) / 100, y: Math.round((e.top - r.top) * 100) / 100, w: Math.round(e.width * 100) / 100, h: Math.round(e.height * 100) / 100 }; };
    return {
      cssW: r.width, cssH: r.height, viewportX: r.left, viewportY: r.top,
      mark: rel(document.querySelector('.pn__mark')), theme: rel(document.querySelector('.pn__theme')),
      cta: rel(document.querySelector('.pn__cta')), burger: rel(document.querySelector('.pn__burger')),
    };
  });
  segments.nav = { file: 'site/nav.png', cssW: info.cssW, cssH: info.cssH, pxW: sz.w, pxH: sz.h };
  rects.nav = { pill: { x: 0, y: 0, w: info.cssW, h: info.cssH }, viewportX: info.viewportX, viewportY: info.viewportY, mark: info.mark, theme: info.theme, cta: info.cta, burger: info.burger,
    note: `nav.png is the ${info.cssW}x${info.cssH} css px pill as rendered at scrollY=0 on a 390 px wide screen (12 px from each side, 14 px from the top); the nav links collapse into the burger menu on mobile` };
  log(`nav.png                  ${sz.w}x${sz.h}  (css ${info.cssW}x${info.cssH})`);
}

/* ------------------------------------------------------------------ stack preview (QA helpers) */
async function buildPreviews(context) {
  const page = await context.browser().newContext({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 1 }).then((c) => c.newPage());
  const htmlPath = path.join(SITE, '_preview.html');
  const segs = ORDER.map((id) => ({ id, ...segments[id] }));
  const total = segs.reduce((a, s) => a + s.cssH, 0);

  // 1) single column, <= 4000 px tall
  const k = Math.min(1, 3990 / total); // px per css px
  const W1 = Math.round(VIEW.w * k);
  let html = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#111216"><div style="width:${W1}px">` +
    segs.map((s) => `<img src="${path.basename(s.file)}" style="display:block;width:${W1}px;height:${Math.round(s.cssH * k)}px">`).join('') + '</div>';
  fs.writeFileSync(htmlPath, html);
  await page.setViewportSize({ width: W1, height: 600 });
  await page.goto('file://' + htmlPath);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: path.join(SITE, '_stack-preview.png'), fullPage: true });

  // 2) readable multi-column version (0.5 px per css px, 4 columns balanced by height)
  const k2 = 0.5, colW = Math.round(VIEW.w * k2), gap = 24;
  const cols = [[], [], [], []];
  const target = total / 4;
  let ci = 0, acc = 0;
  segs.forEach((s) => { if (acc > target * 0.85 && ci < 3) { ci++; acc = 0; } cols[ci].push(s); acc += s.cssH; });
  html = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#2a2d36;padding:${gap}px;display:flex;gap:${gap}px;align-items:flex-start">` +
    cols.map((c) => `<div style="width:${colW}px;background:#111216">` + c.map((s) => `<img src="${path.basename(s.file)}" style="display:block;width:${colW}px;height:${Math.round(s.cssH * k2)}px"><div style="height:1px;background:#e0ba5c"></div>`).join('') + '</div>').join('');
  fs.writeFileSync(htmlPath, html);
  await page.setViewportSize({ width: 4 * colW + 5 * gap, height: 600 });
  await page.goto('file://' + htmlPath);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: path.join(SITE, '_stack-preview-cols.png'), fullPage: true });

  // 3) seam close-ups: +-150 css px around every boundary, true stacked adjacency, at 1 css px = 1 px (x1)
  const seamH = 150;
  const cells = [];
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i], b = segs[i + 1];
    cells.push(`<div style="width:${VIEW.w}px;background:#111216;position:relative">
      <div style="height:${seamH}px;overflow:hidden;position:relative"><img src="${path.basename(a.file)}" style="position:absolute;left:0;top:${-(a.cssH - seamH)}px;width:${VIEW.w}px;height:${a.cssH}px"></div>
      <div style="height:${seamH}px;overflow:hidden;position:relative"><img src="${path.basename(b.file)}" style="position:absolute;left:0;top:0;width:${VIEW.w}px;height:${b.cssH}px"></div>
      <div style="position:absolute;left:0;top:-14px;font:600 11px monospace;color:#e0ba5c">${a.id} / ${b.id}</div>
      <div style="position:absolute;left:0;right:0;top:${seamH}px;height:0;border-top:1px dashed rgba(224,186,92,.35)"></div></div>`);
  }
  html = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#2a2d36;padding:30px 20px 20px;display:grid;grid-template-columns:repeat(3,${VIEW.w}px);gap:34px 20px">${cells.join('')}`;
  fs.writeFileSync(htmlPath, html);
  await page.setViewportSize({ width: 3 * VIEW.w + 100, height: 600 });
  await page.goto('file://' + htmlPath);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: path.join(SITE, '_seams.png'), fullPage: true });
  fs.unlinkSync(htmlPath);
  await page.context().close();
  for (const f of ['_stack-preview.png', '_stack-preview-cols.png', '_seams.png']) {
    const s = pngSize(fs.readFileSync(path.join(SITE, f)));
    log(`${f.padEnd(24)} ${s.w}x${s.h}`);
  }
}

/* ------------------------------------------------------------------ main */
(async () => {
  fs.mkdirSync(SITE, { recursive: true });
  const { browser, context } = await launch();
  try {
    const page = await openSite(context);
    log('site loaded; loader gone; clock', PIN_CLOCK ? 'pinned to 2026-12-07T12:00Z' : 'live');

    if (process.env.CAPTURE_SKIP_PROJECTS !== '1') await buildProjectAssets(page);
    if (process.env.CAPTURE_SKIP_SITE === '1') return;

    const robotMode = await page.waitForFunction(() => document.getElementById('robotStage').classList.contains('is-live'), null, { timeout: 30000 })
      .then(() => 'webgl-live').catch(() => 'poster-fallback');
    log('hero robot:', robotMode);

    await sweep(page);
    await installHelpers(page);

    // ---- scrollY = 0: nav, hero, tools (page order top -> bottom) ----
    await shootNav(page);
    await page.addStyleTag({ content: HIDE_CSS });
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(800);
    await freezeRotator(page);           // hero word = "Launch."
    await sleep(300);
    {
      const box = await shootSegment(page, 'hero', '#top', 'hero.png');
      rects.hero = await measure(page, 'hero', box);
      rects.hero.rotWord = await page.evaluate(() => [...document.querySelectorAll('.rot__w')].find((w) => parseFloat(getComputedStyle(w).opacity) > 0.5).textContent);
      rects.hero.hoursStat = await page.evaluate(() => document.getElementById('hoursStat').textContent + '+');
      rects.hero.robotMode = robotMode;
    }
    {
      const box = await shootSegment(page, 'tools', 'section.tools', 'tools.png');
      rects.tools = await measure(page, 'tools', box);
    }

    // ---- work ----
    await gotoSection(page, '#work');
    { const box = await shootSegment(page, 'work', '#work', 'work.png'); rects.work = await measure(page, 'work', box); }

    // ---- services ----
    await gotoSection(page, '#services');
    { const box = await shootSegment(page, 'services', '#services', 'services.png'); rects.services = await measure(page, 'services', box); }

    // ---- marketing (default tab) ----
    await gotoSection(page, '#marketing');
    { const box = await shootSegment(page, 'marketing', '#marketing', 'marketing.png'); rects.marketing = await measure(page, 'marketing', box); }

    // ---- about ----
    // Site quirk: the hero scroll-scrub tween gsap.to('.hero__sub, .hero__cta', {opacity:0,y:-30}) also matches the About
    // section's "Book a free call / LinkedIn" row, so it is invisible whenever the page is scrolled below the hero.
    // Capture it in its designed (visible) state.
    await page.addStyleTag({ content: '.about .hero__cta { opacity: 1 !important; transform: none !important; }' });
    await shootAbout(page);

    // ---- toolkit ----
    await gotoSection(page, '#toolkit');
    { const box = await shootSegment(page, 'toolkit', '#toolkit', 'toolkit.png'); rects.toolkit = await measure(page, 'toolkit', box); }

    // ---- marketing channel tabs ----
    await shootMarketingVariant(page, 'gads', 'marketing-gads');
    await shootMarketingVariant(page, 'meta', 'marketing-meta');
    await shootMarketingVariant(page, 'content', 'marketing-content');

    // ---- manifest ----
    const manifest = {
      viewport: { w: VIEW.w, h: VIEW.h, dpr: VIEW.dpr },
      order: ORDER,
      segments: {},
      rects: {},
      meta: {
        url: LIVE, userAgent: UA, theme: 'dark', robot: robotMode,
        clock: PIN_CLOCK ? 'pinned 2026-12-07T12:00Z (hours stat = 8,167)' : 'live',
        heroWord: rects.hero.rotWord, hoursStat: rects.hero.hoursStat,
        pageOrderOnSite: ['hero', 'tools', 'work', 'services', 'marketing', 'reel', 'process', 'about', 'toolkit', 'contact'],
        note: 'every rect is in css px relative to ITS segment top-left (x 0..390); multiply by 3 for png px',
      },
    };
    const keys = [...ORDER, 'marketing-gads', 'marketing-meta', 'marketing-content', 'nav'];
    keys.forEach((id) => { manifest.segments[id] = segments[id]; });
    ['hero', 'tools', 'services', 'marketing', 'about', 'work', 'toolkit', 'marketing-gads', 'marketing-meta', 'marketing-content', 'nav'].forEach((id) => { manifest.rects[id] = rects[id]; });
    fs.writeFileSync(path.join(SITE, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    log('manifest.json written');

    await buildPreviews(context);
    log('DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
