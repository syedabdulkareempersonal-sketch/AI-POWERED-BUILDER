#!/usr/bin/env node
/*
 * KAREEM reveal: automated quality checks.
 *
 *   node tools/qa.cjs --tier full [--quick] [--out tools/qa-report] [--checks abcdefghijk]
 *        [--url <page url> | --page <file.html>] [--query "..."] [--qa-size 960x540]
 *        [--final-size 1920x1080] [--reuse-frames] [--gpu] [--play-size 1920x1080] [--cpu-reference]
 *
 * Renders the frames the checks need through the deterministic capture API
 * (capture.cjs / openSession), plays the page in real time for check k, then hands
 * everything to tools/qa_metrics.py.
 * Writes <out>/report.json and <out>/report.md (+ images/, frames/, playback.json).
 * Exit code: 0 = every check passed, 1 = at least one check failed, 2 = the harness could not run.
 *
 * Checks
 *   a  errors       no console errors / page errors / failed requests / __kareem.errors, right tier,
 *                   canvas = requested size, renderAt moves the clock (evaluated here)
 *   b  letter order K A R E E M dark before their glint, lit after their impact, in order
 *   c  placement    word hold (8.2 s) matches letters-mask.png: IoU, per-letter centroid and displacement
 *   d  final frame  29.9 s and 24.0 s at 1920x1080 vs reference.webp: PSNR and SSIM
 *   e  flicker      no black frames, no sudden mean-luma jumps (impact flashes exempt)
 *   f  coverage     at 11.8 s the swarm lights >= 10 of 12 grid cells
 *   g  portrait     19.7 s mosaic correlates with the reference inside the person mask, face at 16.4 s
 *   h  stage order  silhouette < cap < face < beard < hand < suit landing order
 *   i  determinism  re-rendering a time after others gives the same image (pure render(state, t))
 *   j  glass        the letters are the reference's own glass: at the word hold, 8.0 and 8.2 s (PSNR,
 *                   SSIM vs the reference; the glass rebuilt where the figure hides it vs letters-glass)
 *                   and across the restore beat (20.5 s vs 22.6 s, brightness normalised)
 *   k  frame time   real-time playback (no capture API): RAF intervals per phase, missed refreshes,
 *                   freezes; enforced for full / lite on a hardware GPU and for canvas with
 *                   --cpu-reference, informational otherwise; a playback that does not finish fails
 * Every sampling time and threshold of b-k is a named, documented constant at the top of
 * tools/qa_metrics.py.
 *
 * Python: $KAREEM_PY, else the QA venv below, else python3 (needs numpy, scipy, Pillow).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { openSession, loadConfig, parseArgs, pngInfo, withTimeout, fmtSec, ROOT, DEFAULTS, BROWSER_ARGS } = require('./capture.cjs');
const { start: startServer } = require('./serve.cjs');

const DEFAULT_PY = '/tmp/claude-0/s/939854265010/scratchpad/venv/bin/python';
const METRICS = path.join(__dirname, 'qa_metrics.py');
const DEFAULT_OUT = path.join(__dirname, 'qa-report');
const QA_SIZE = [960, 540]; //       most checks: fast on SwiftShader, every metric is resolution independent
const FINAL_SIZE = [1920, 1080]; //  check d compares at delivery resolution
const PLAY_SIZE = [1920, 1080]; //   check k: frame time is not resolution independent, so the delivery size
const MAX_CONSECUTIVE_FAILURES = 3; // stop a session after this many frames in a row could not be rendered
const PLAY_TIMEOUT_SEC = 1200; //    stop a playback that has not finished after this long (SwiftShader 1080p
//                                   full tier: up to ~0.9 s a frame, at most 0.1 s of sequence each: 2.7 min)
const PLAY_STALL_SEC = 120; //       ... or whose sequence clock has not moved for this long (or whose page
//                                   has not answered a poll for this long: a blocked main thread)
const PLAY_EVAL_SEC = 30; //         reading the page state and the recording

// console messages that are expected noise, and the WebGL errors Chrome reports as warnings: the
// classification openSession (capture.cjs) applies to capture sessions, applied to the playback too
const BENIGN_WARNINGS = [/GPU stall due to ReadPixels/i, /loseContext: context lost/i];
const GL_ERROR_RE = /GL_INVALID_|GL_OUT_OF_MEMORY|CONTEXT_LOST_WEBGL|WebGL: INVALID_/;

// --gpu: hardware WebGL on machines that have a GPU (headless Chromium renders WebGL with SwiftShader
// otherwise): ANGLE's native backend for the platform. No --enable-features here: Playwright passes its
// own and a second occurrence would replace it. A later --browser-arg wins over these (the last occurrence
// of a switch counts), e.g. --browser-arg=--use-angle=gl-egl for a Linux driver without Vulkan, and
// --headed uses the desktop's normal GPU path. Check k reads the WebGL renderer string, so a GPU that
// could not be used is reported as such, never measured as one.
const GPU_ARGS = {
  linux: ['--use-angle=vulkan', '--enable-gpu-rasterization'],
  darwin: ['--use-angle=metal', '--enable-gpu-rasterization'],
  win32: ['--use-angle=d3d11', '--enable-gpu-rasterization'],
};

const HELP = `usage: node tools/qa.cjs [options]

  --tier <t>            full | lite | canvas                      (default full)
  --quick               sample the time series every 0.25 s instead of 0.1 s; check k plays
                        only a window of each phase (qa_metrics.py PLAY_QUICK_WINDOWS)
  --out <dir>           report directory                          (default tools/qa-report)
  --checks <letters>    subset of checks a-k to run               (default abcdefghijk)
  --qa-size <WxH>       capture size for checks b c e f g h i j   (default ${QA_SIZE.join('x')})
  --final-size <WxH>    capture size for check d                  (default ${FINAL_SIZE.join('x')})
  --play-size <WxH>     viewport for the real-time playback of k  (default ${PLAY_SIZE.join('x')})
  --play-dpr <n>        device pixel ratio for that playback      (default 1)
  --gpu                 launch Chromium with hardware WebGL flags (machines with a GPU; every session)
  --cpu-reference       enforce check k on the canvas tier: this machine, run quiet, stands for the
                        CPUs the Canvas2D fallback is meant for (otherwise its frame times only report)
  --url <url>           test an already served page
  --page <file.html>    serve this html file under /__page/ next to the project (test pages)
  --query <qs>          extra query string for the page
  --reuse-frames        keep frames rendered by a previous run with the same settings, if no project
                        file (js/ assets/ css/ vendor/ index.html, --page dir) changed since; for
                        re-evaluating thresholds without re-rendering (check k always plays live)
  --python <path>       python with numpy/scipy/Pillow            (default $KAREEM_PY, QA venv, python3)
  --strict-gl           WebGL GL_INVALID_* warnings count as errors
  --frame-timeout <s>   max time for one frame                    (default ${DEFAULTS.frameTimeout})
  --ready-timeout <s>   max time for the page to boot             (default ${DEFAULTS.readyTimeout})
  --browser-arg <a>     extra Chromium flag (repeatable)
  --port <n>            port for the built-in server              (default random)
  --verbose             echo the page console
`;

const SPEC = {
  tier: 'str',
  quick: 'bool',
  out: 'str',
  checks: 'str',
  'qa-size': 'str',
  'final-size': 'str',
  'play-size': 'str',
  'play-dpr': 'num',
  gpu: 'bool',
  'cpu-reference': 'bool',
  url: 'str',
  page: 'str',
  query: 'str',
  'reuse-frames': 'bool',
  python: 'str',
  'strict-gl': 'bool',
  'frame-timeout': 'num',
  'ready-timeout': 'num',
  'browser-arg': 'list',
  port: 'num',
  headed: 'bool',
  verbose: 'bool',
  help: 'bool',
};

const CHECK_NAMES = {
  a: 'Errors (console, page, requests, __kareem.errors, capture contract)',
  b: 'Letter order (K, A, R, E, E, M)',
  c: 'Letter placement at the word hold',
  d: 'Final frame equals the reference',
  e: 'No black frames / flicker',
  f: 'Particle coverage',
  g: 'Portrait reconstruction',
  h: 'Assembly stage order',
  i: 'Deterministic rendering (pure function of t)',
  j: 'Letter appearance: the reference glass',
  k: 'Playback frame time (real time)',
};

const log = (m) => console.log(m);
const frameFile = (t) => `t_${t.toFixed(3).padStart(6, '0')}.png`;

function parseSize(s, def) {
  if (!s) return def;
  const m = /^(\d+)x(\d+)$/i.exec(s);
  if (!m) throw new Error(`bad size "${s}" (expected WxH, e.g. 960x540)`);
  return [Number(m[1]), Number(m[2])];
}

function resolvePython(explicit) {
  const tried = [];
  const test = (py) => {
    const r = spawnSync(py, ['-c', 'import numpy, scipy, PIL; print(numpy.__version__)'], { encoding: 'utf8' });
    if (r.status === 0) return true;
    tried.push(`${py}: ${(r.error && r.error.message) || (r.stderr || '').trim().split('\n').pop()}`);
    return false;
  };
  const forced = explicit || process.env.KAREEM_PY;
  if (forced) {
    if (test(forced)) return forced;
    throw new Error(`python ${forced} (from ${explicit ? '--python' : 'KAREEM_PY'}) cannot import numpy/scipy/Pillow:\n  ${tried.join('\n  ')}`);
  }
  for (const py of [DEFAULT_PY, 'python3']) {
    if (py.includes('/') && !fs.existsSync(py)) {
      tried.push(`${py}: not found`);
      continue;
    }
    if (test(py)) return py;
  }
  throw new Error(`no python with numpy + scipy + Pillow found; set KAREEM_PY. Tried:\n  ${tried.join('\n  ')}`);
}

function runPythonSync(py, args, input) {
  const r = spawnSync(py, [METRICS, ...args], { input, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`qa_metrics.py ${args[0]} failed (${r.status}):\n${r.stderr || r.error}`);
  return r.stdout;
}

function runPython(py, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(py, [METRICS, ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`qa_metrics.py ${args[0]} exited with ${code}`))));
  });
}

function gitInfo() {
  const r = spawnSync('git', ['-C', ROOT, 'log', '-1', '--format=%h %cI'], { encoding: 'utf8' });
  const d = spawnSync('git', ['-C', ROOT, 'status', '--porcelain', '--', '.'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  return { commit: r.stdout.trim(), dirty: d.status === 0 && d.stdout.trim().length > 0 };
}

// Identity of everything that can change a rendered frame: path, size and mtime of the project files
// (tools/, out/ and the report directory excluded) and of the --page directory. --reuse-frames refuses
// frames rendered under another fingerprint.
function fingerprint(roots, exclude) {
  const h = require('crypto').createHash('sha1');
  let files = 0;
  const walk = (base, rel, depth) => {
    let ents;
    try {
      ents = fs.readdirSync(path.join(base, rel), { withFileTypes: true });
    } catch (e) {
      return;
    }
    ents.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__' || /\.(mp4|webm|mov)$/i.test(e.name)) continue;
      const abs = path.join(base, rel, e.name);
      if (exclude.some((x) => abs === x || abs.startsWith(x + path.sep))) continue;
      if (e.isDirectory()) {
        if (depth < 8) walk(base, path.join(rel, e.name), depth + 1);
      } else if (e.isFile()) {
        const st = fs.statSync(abs);
        h.update(`${abs}|${st.size}|${Math.round(st.mtimeMs)}\n`);
        files++;
      }
    }
  };
  for (const r of roots) walk(r, '', 0);
  return { hash: h.digest('hex').slice(0, 16), files };
}

function mergeProblems(into, problems) {
  for (const kind of ['errors', 'warnings', 'gl']) {
    for (const e of (problems && problems[kind]) || []) {
      const hit = into[kind].find((x) => x.message === e.message);
      if (hit) hit.count += e.count;
      else into[kind].push({ ...e });
    }
  }
}

function mdEscape(s) {
  return String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').slice(0, 600);
}

// ---------------------------------------------------------------- check k: real-time playback
// Injected before any page script, so its RAF callback is registered first and runs first in every
// frame: it stores the frame's timestamp and __kareem.time, which is then still the sequence time of the
// frame drawn in the previous callback (the frame the interval since then belongs to). With several
// windows (--quick) it seeks from the end of one to the start of the next, as the arrow keys would.
function playbackRecorder(windows) {
  const rec = { stamps: [], times: [], seeks: [], done: false };
  window.__kareemPlayback = rec;
  let w = 0;
  let started = false;
  const tick = (now) => {
    if (rec.done) return;
    requestAnimationFrame(tick);
    const k = window.__kareem;
    const t = k && typeof k.time === 'number' ? k.time : -1;
    rec.stamps.push(now);
    rec.times.push(t);
    started = started || t > 0;
    if (!started || t < windows[w][1] - 1e-9) return;
    if (++w >= windows.length || typeof k.seek !== 'function') rec.done = true;
    else {
      rec.seeks.push(rec.stamps.length - 1);
      k.seek(windows[w][0]);
    }
  };
  requestAnimationFrame(tick);
}

// Opens the page the way a viewer does (no ?capture: it plays by itself once loaded) and records every
// RAF interval until the last window ends. Returns the recording for qa_metrics.py check_k plus the
// errors and warnings seen meanwhile (they count for check a too).
async function runPlayback({ tier, a, windows, W, H, dpr, browserArgs }) {
  const problems = { errors: [], warnings: [], gl: [] };
  // de-duplicated with a count (one warning per frame), as openSession does; true for a new message
  const add = (kind, message) => {
    const hit = problems[kind].find((e) => e.message === message);
    if (hit) hit.count++;
    else problems[kind].push({ message, count: 1 });
    return !hit;
  };
  const addError = (message) => add('errors', message);
  const data = { ok: false, error: null, stopped: null, info: {}, stamps: [], times: [], seeks: [], done: false, problems };
  let server = null;
  let browser = null;
  const readyMs = (a['ready-timeout'] || DEFAULTS.readyTimeout) * 1000;
  // Every call into the page below has its own time limit. This one covers the rest (launch, context) and
  // a browser that stops answering altogether: closing it rejects whatever call is pending, so a hung page
  // ends in a failed check k instead of a harness that never returns.
  const watchMs = 3 * readyMs + (120 + 2 * PLAY_EVAL_SEC + PLAY_TIMEOUT_SEC + PLAY_STALL_SEC + 60) * 1000;
  let hung = null;
  const watchdog = setTimeout(() => {
    hung = `no result after ${fmtSec(watchMs / 1000)}: the browser stopped responding`;
    if (browser) browser.close().catch(() => {});
  }, watchMs);
  try {
    let base = a.url;
    if (!base) {
      const mounts = {};
      let pagePath = '/index.html';
      if (a.page) {
        const abs = path.resolve(a.page);
        mounts['/__page/'] = path.dirname(abs);
        pagePath = `/__page/${path.basename(abs)}`;
      }
      server = await startServer(a.port || 0, { mounts, quiet: true });
      base = server.url + pagePath;
    }
    const q = [`tier=${encodeURIComponent(tier)}`];
    if (a.query) q.push(String(a.query).replace(/^[?&]+/, ''));
    const url = base + (base.includes('?') ? '&' : '?') + q.join('&');
    const { chromium } = require('playwright');
    browser = await chromium.launch({ headless: !a.headed, args: [...BROWSER_ARGS, ...browserArgs], timeout: 120000 });
    const context = await browser.newContext({
      viewport: { width: W, height: H },
      deviceScaleFactor: dpr,
      reducedMotion: 'no-preference',
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    page.on('console', (m) => {
      const type = m.type();
      const text = m.text();
      if (a.verbose) log(`  [page ${type}] ${text}`);
      if (type === 'error') addError(`[playback console.error] ${text}`);
      else if (type === 'warning') {
        // only playback runs the adaptive quality, DPR cap and resize code: its WebGL errors surface here
        if (BENIGN_WARNINGS.some((re) => re.test(text))) return;
        if (GL_ERROR_RE.test(text)) {
          if (add('gl', `[playback] ${text}`) && a['strict-gl']) addError(`[playback webgl] ${text}`);
        } else add('warnings', `[playback] ${text}`);
      }
    });
    page.on('pageerror', (e) => addError(`[playback pageerror] ${(e && (e.stack || e.message)) || e}`));
    page.on('crash', () => addError('[playback crash] the page crashed'));
    page.on('requestfailed', (req) => {
      const why = (req.failure() && req.failure().errorText) || 'failed';
      if (/ERR_ABORTED/.test(why)) add('warnings', `[playback] request aborted: ${req.url()}`);
      else addError(`[playback request failed] ${req.url()} (${why})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !/\/favicon\.ico$/.test(res.url())) addError(`[playback http ${res.status()}] ${res.url()}`);
    });
    await page.addInitScript(playbackRecorder, windows);
    log(`[qa:play] ${url}  (viewport ${W}x${H}, dpr ${dpr}${a.gpu ? ', --gpu' : ''})`);
    await page.goto(url, { waitUntil: 'load', timeout: readyMs });
    // ready exists as soon as main.js runs; it settles when the boot has finished (or failed)
    await page.waitForFunction(() => !!(window.__kareem && window.__kareem.ready), null, { timeout: readyMs, polling: 100 });
    const rejected = await withTimeout(
      page.evaluate(() => Promise.resolve(window.__kareem.ready).then(() => null, (e) => String((e && (e.stack || e.message)) || e))),
      readyMs,
      'window.__kareem.ready',
    );
    if (rejected) throw new Error(`window.__kareem.ready rejected: ${rejected}`);
    const info = await withTimeout(page.evaluate(() => {
      const k = window.__kareem;
      const c = document.getElementById('scene');
      const caps = k.caps || {};
      return {
        tier: k.tier,
        renderer: caps.renderer || 'unknown',
        software: !!caps.software,
        dpr: window.devicePixelRatio,
        canvas: c ? [c.width, c.height] : null,
        userAgent: navigator.userAgent,
        errors: Array.isArray(k.errors) ? k.errors.map(String) : [],
      };
    }), PLAY_EVAL_SEC * 1000, 'reading the page state');
    data.info = { ...info, url, viewport: `${W}x${H}`, gpu: !!a.gpu, headed: !!a.headed };
    delete data.info.errors;
    for (const e of info.errors) addError(`[playback __kareem.errors] ${e}`);
    if (info.tier !== tier) throw new Error(`requested tier "${tier}" but the page runs "${info.tier}" (a renderer failed and fell back)`);
    log(`[qa:play] playing, renderer ${info.renderer}`);
    const t0 = Date.now();
    let lastT = null;
    let moved = Date.now();
    let logged = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, 250));
      // a page whose main thread is blocked never answers: that is a stall too, and the recording is lost
      const s = await withTimeout(
        page.evaluate(() => ({ t: Number(window.__kareem.time), done: window.__kareemPlayback.done, n: window.__kareemPlayback.stamps.length })),
        PLAY_STALL_SEC * 1000,
        `the page stopped responding at t=${lastT === null ? '?' : lastT.toFixed(2)} s`,
      );
      if (s.done) break;
      if (s.t !== lastT) {
        lastT = s.t;
        moved = Date.now();
      }
      const el = (Date.now() - t0) / 1000;
      if (el - logged >= 15) {
        logged = el;
        log(`[qa:play] t=${s.t.toFixed(2)} s  ${s.n} frames  ${fmtSec(el)}`);
      }
      if (Date.now() - moved > PLAY_STALL_SEC * 1000) {
        data.stopped = `the sequence clock stood still at t=${s.t.toFixed(2)} s for ${PLAY_STALL_SEC} s`;
        break;
      }
      if (el > PLAY_TIMEOUT_SEC) {
        data.stopped = `not finished after ${PLAY_TIMEOUT_SEC} s (t=${s.t.toFixed(2)} s)`;
        break;
      }
    }
    if (data.stopped) addError(`[playback] ${data.stopped}`);
    const rec = await withTimeout(page.evaluate(() => {
      const r = window.__kareemPlayback;
      return { stamps: r.stamps, times: r.times, seeks: r.seeks, done: r.done, errors: (window.__kareem.errors || []).map(String) };
    }), PLAY_EVAL_SEC * 1000, 'reading the recording');
    for (const e of rec.errors.slice(info.errors.length)) addError(`[playback __kareem.errors] ${e}`);
    delete rec.errors;
    Object.assign(data, rec, { ok: true });
    log(`[qa:play] ${rec.stamps.length} frames in ${fmtSec((Date.now() - t0) / 1000)}${data.stopped ? `; ${data.stopped}` : ''}`);
  } catch (e) {
    data.error = hung || String((e && e.message) || e).split('\n')[0];
    addError(`[playback] ${data.error}`);
    log(`[qa:play] failed: ${data.error}`);
  } finally {
    clearTimeout(watchdog);
    if (browser) await withTimeout(browser.close(), PLAY_EVAL_SEC * 1000, 'closing the browser').catch(() => {});
    if (server) await server.close().catch(() => {});
  }
  return data;
}

async function main() {
  let a;
  try {
    a = parseArgs(process.argv.slice(2), SPEC);
  } catch (e) {
    console.error(`qa: ${e.message}\n\n${HELP}`);
    return 2;
  }
  if (a.help) {
    console.log(HELP);
    return 0;
  }
  const tier = a.tier || 'full';
  if (!['full', 'lite', 'canvas'].includes(tier)) {
    console.error(`qa: unknown tier "${tier}"`);
    return 2;
  }
  if (a.url && a.page) {
    console.error('qa: use either --url or --page, not both');
    return 2;
  }
  const checks = [...new Set((a.checks || 'abcdefghijk').toLowerCase().replace(/[^a-k]/g, ''))].sort().join('');
  if (!checks) {
    console.error('qa: --checks must name at least one of a-k');
    return 2;
  }
  const quick = !!a.quick;
  const [qw, qh] = parseSize(a['qa-size'], QA_SIZE);
  const [fw, fh] = parseSize(a['final-size'], FINAL_SIZE);
  const [pw, ph] = parseSize(a['play-size'], PLAY_SIZE);
  const pdpr = a['play-dpr'] !== undefined ? a['play-dpr'] : 1;
  if (!(pdpr > 0)) {
    console.error('qa: --play-dpr must be > 0');
    return 2;
  }
  const gpuArgs = a.gpu ? GPU_ARGS[process.platform] || GPU_ARGS.linux : [];
  const browserArgs = [...gpuArgs, ...(a['browser-arg'] || [])];
  const out = path.resolve(a.out || DEFAULT_OUT);
  const imagesDir = path.join(out, 'images');
  const framesRoot = path.join(out, 'frames');
  const dirs = {
    qa: path.join(framesRoot, `qa_${qw}x${qh}`),
    det: path.join(framesRoot, `det_${qw}x${qh}`),
    final: path.join(framesRoot, `final_${fw}x${fh}`),
  };
  for (const d of [out, imagesDir, ...Object.values(dirs)]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(framesRoot, '.gitignore'), '*\n');

  const started = new Date();
  let py;
  let cfg;
  let plan;
  try {
    py = resolvePython(a.python);
    cfg = await loadConfig();
    plan = JSON.parse(runPythonSync(py, ['plan'], JSON.stringify({ beats: cfg.BEATS, duration: cfg.DURATION, quick, checks })));
  } catch (e) {
    console.error(`qa: ${e.message}`);
    return 2;
  }

  // frames from an earlier run are only reused on request, with identical settings and unchanged project files
  const settings = { tier, page: a.url || (a.page ? path.resolve(a.page) : 'index.html'), query: a.query || '', qaSize: [qw, qh], finalSize: [fw, fh] };
  const fp = fingerprint([ROOT, ...(a.page ? [path.dirname(path.resolve(a.page))] : [])], [path.join(ROOT, 'tools'), path.join(ROOT, 'out'), out]);
  const settingsFile = path.join(framesRoot, 'settings.json');
  const problems = { errors: [], warnings: [], gl: [] };
  let reuse = !!a['reuse-frames'];
  let reusedFrom = null;
  if (reuse) {
    let old = null;
    try {
      old = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    } catch (e) {
      /* none */
    }
    if (!old || JSON.stringify(old.settings) !== JSON.stringify(settings)) {
      log('[qa] --reuse-frames: previous frames were rendered with other settings (or none exist); rendering everything');
      reuse = false;
    } else if (!old.fingerprint || old.fingerprint.hash !== fp.hash) {
      log(`[qa] --reuse-frames: project files changed since the frames were rendered (${old.renderedAt}); rendering everything`);
      reuse = false;
    } else {
      log(`[qa] --reuse-frames: reusing frames rendered ${old.renderedAt} (project files unchanged: ${fp.files} files, ${fp.hash})` +
        (a.url ? '; note: with --url only the local project files are fingerprinted' : ''));
      // errors seen while those frames were rendered still count for check a
      mergeProblems(problems, old.problems);
      reusedFrom = old.renderedAt;
    }
  }
  if (!reuse) {
    for (const d of Object.values(dirs)) for (const f of fs.readdirSync(d)) if (/^t_\d+\.\d+\.png$/.test(f)) fs.unlinkSync(path.join(d, f));
  }

  log(`[qa] tier ${tier}, ${quick ? 'quick' : 'full'} mode, checks ${checks}: ${plan.qa.length} frames at ${qw}x${qh}, ` +
    `${plan.determinism.length} re-renders, ${plan.final.length} at ${fw}x${fh}` +
    (plan.playback ? `, real-time playback at ${pw}x${ph} (${plan.playback.windows.map((w) => `${w[0]}-${w[1]} s`).join(', ')})` : '') +
    (a.gpu ? `; --gpu: ${gpuArgs.join(' ')}` : ''));

  const sessions = [];
  const frames = [];
  const timings = { qa: [], det: [], final: [] };
  let bootFailure = null;

  async function runSession(label, W, H, list) {
    const todo = list.filter((f) => {
      const file = path.join(dirs[f.set], frameFile(f.t));
      const info = reuse && pngInfo(file);
      if (info && info.width === W && info.height === H) {
        frames.push({ t: f.t, set: f.set, path: file, reused: true });
        return false;
      }
      return true;
    });
    if (!todo.length) return;
    let session;
    try {
      session = await openSession({
        tier, width: W, height: H, url: a.url, page: a.page, query: a.query, port: a.port, headed: a.headed,
        verbose: a.verbose, strictGL: a['strict-gl'], browserArgs,
        readyTimeout: a['ready-timeout'] || DEFAULTS.readyTimeout,
        frameTimeout: a['frame-timeout'] || DEFAULTS.frameTimeout,
        log: (m) => log(m.replace(/^\[session\]/, `[qa:${label}]`)),
      });
    } catch (e) {
      bootFailure = bootFailure || e.message;
      mergeProblems(problems, e.problems);
      problems.errors.push({ message: `[boot] ${label} session (${W}x${H}): ${e.message}`, count: 1 });
      log(`[qa:${label}] page did not start: ${e.message}`);
      return;
    }
    sessions.push({ label, width: W, height: H, url: session.url, ...session.info });
    const t0 = Date.now();
    let fails = 0;
    try {
      for (let k = 0; k < todo.length; k++) {
        const f = todo[k];
        const file = path.join(dirs[f.set], frameFile(f.t));
        try {
          const r = await session.renderToFile(f.t, file);
          fails = 0;
          frames.push({ t: f.t, set: f.set, path: file });
          timings[f.set].push({ t: f.t, renderMs: r.renderMs, totalMs: r.totalMs });
          const done = k + 1;
          const eta = ((Date.now() - t0) / done) * (todo.length - done) / 1000;
          if (done === 1 || done % 10 === 0 || done === todo.length || r.totalMs > 5000) {
            log(`[qa:${label}] ${String(done).padStart(4)}/${todo.length} ${f.set.padEnd(5)} t=${f.t.toFixed(3).padStart(6)}  ` +
              `render ${(r.renderMs / 1000).toFixed(2)}s  total ${(r.totalMs / 1000).toFixed(2)}s  | eta ${fmtSec(eta)}`);
          }
        } catch (e) {
          fails++;
          session.addError(`[capture] ${f.set} frame t=${f.t}: ${e.message.split('\n')[0]}`);
          if (session.page.isClosed() || fails >= MAX_CONSECUTIVE_FAILURES) {
            session.addError(`[capture] ${label} session aborted after ${fails} consecutive failure(s); later frames are missing`);
            break;
          }
        }
      }
    } finally {
      mergeProblems(problems, session.problems);
      await session.close();
    }
  }

  const qaList = [...plan.qa.map((t) => ({ t, set: 'qa' })), ...plan.determinism.map((t) => ({ t, set: 'det' }))];
  if (qaList.length) await runSession('qa', qw, qh, qaList);
  if (plan.final.length && !bootFailure) await runSession('final', fw, fh, plan.final.map((t) => ({ t, set: 'final' })));
  const renderedNow = frames.some((f) => !f.reused);
  fs.writeFileSync(settingsFile, JSON.stringify({ settings, fingerprint: fp, renderedAt: renderedNow || !reusedFrom ? new Date().toISOString() : reusedFrom, problems }, null, 1));

  // ---------------------------------------------------------------- real-time playback (check k)
  let playbackFile = null;
  if (plan.playback && !bootFailure) {
    const rec = await runPlayback({ tier, a, windows: plan.playback.windows, W: pw, H: ph, dpr: pdpr, browserArgs });
    // errors while playing count for check a as well
    mergeProblems(problems, rec.problems);
    delete rec.problems;
    playbackFile = path.join(out, 'playback.json');
    fs.writeFileSync(playbackFile, JSON.stringify(rec));
  }

  // ---------------------------------------------------------------- metrics (python)
  let results = { checks: [], contactSheet: null, thresholds: {} };
  const otherChecks = checks.replace('a', '');
  if (otherChecks && !bootFailure) {
    const job = {
      assets: path.join(ROOT, 'assets'),
      beats: cfg.BEATS,
      duration: cfg.DURATION,
      quick,
      checks: otherChecks,
      plan,
      qaSize: [qw, qh],
      finalSize: [fw, fh],
      frames,
      imagesDir,
      playback: playbackFile,
      cpuReference: !!a['cpu-reference'],
    };
    const jobFile = path.join(out, 'job.json');
    const resFile = path.join(out, 'metrics.json');
    fs.writeFileSync(jobFile, JSON.stringify(job, null, 1));
    try {
      if (fs.existsSync(resFile)) fs.unlinkSync(resFile);
      log(`[qa] evaluating with ${py}`);
      await runPython(py, ['evaluate', '--job', jobFile, '--out', resFile]);
      results = JSON.parse(fs.readFileSync(resFile, 'utf8'));
    } catch (e) {
      console.error(`qa: metrics failed: ${e.message}`);
      return 2;
    }
  } else if (otherChecks) {
    results.checks = otherChecks.split('').map((id) => ({
      id, name: CHECK_NAMES[id], pass: false, summary: 'not run: the page did not start', details_md: '', metrics: {}, images: [], warnings: [],
    }));
  }

  // ---------------------------------------------------------------- check a (errors)
  const allChecks = [];
  if (checks.includes('a')) {
    const errs = problems.errors;
    const n = errs.reduce((s, e) => s + e.count, 0);
    const md = [];
    if (errs.length) {
      md.push(`**${n} error(s)** (${errs.length} distinct):`, '', '| count | message |', '|---|---|');
      for (const e of errs.slice(0, 60)) md.push(`| ${e.count} | ${mdEscape(e.message)} |`);
      if (errs.length > 60) md.push(`| ... | ${errs.length - 60} more in report.json |`);
    } else md.push('No console errors, page errors, failed requests or `__kareem.errors` entries; tier, canvas size and clock contract verified.');
    if (problems.gl.length) {
      md.push('', `WebGL warnings (${problems.gl.reduce((s, e) => s + e.count, 0)}, not counted as errors${a['strict-gl'] ? '' : '; use --strict-gl'}):`, '');
      for (const w of problems.gl.slice(0, 15)) md.push(`- (x${w.count}) ${mdEscape(w.message)}`);
    }
    if (problems.warnings.length) {
      md.push('', `Other console warnings (${problems.warnings.length} distinct):`, '');
      for (const w of problems.warnings.slice(0, 15)) md.push(`- (x${w.count}) ${mdEscape(w.message)}`);
    }
    allChecks.push({
      id: 'a',
      name: CHECK_NAMES.a,
      pass: errs.length === 0,
      summary: errs.length ? `${n} error(s), first: ${errs[0].message.split('\n')[0].slice(0, 160)}` : 'no errors',
      details_md: md.join('\n'),
      metrics: { errors: errs, warnings: problems.warnings, gl: problems.gl },
      images: [],
      warnings: [],
    });
  }
  allChecks.push(...results.checks);
  allChecks.sort((x, y) => x.id.localeCompare(y.id));

  // ---------------------------------------------------------------- report
  const failed = allChecks.filter((c) => !c.pass);
  const finished = new Date();
  const stat = (list) => {
    if (!list.length) return null;
    const ms = list.map((x) => x.totalMs);
    const worst = list.reduce((m, x) => (x.totalMs > m.totalMs ? x : m));
    return { frames: list.length, meanSec: +(ms.reduce((s, v) => s + v, 0) / ms.length / 1000).toFixed(3), maxSec: +(worst.totalMs / 1000).toFixed(3), maxAt: worst.t };
  };
  const session0 = sessions[0] || {};
  const report = {
    result: failed.length ? 'FAIL' : 'PASS',
    passed: allChecks.length - failed.length,
    failed: failed.length,
    total: allChecks.length,
    tier,
    quick,
    checks: allChecks,
    page: session0.url || settings.page,
    renderer: session0.caps && session0.caps.renderer,
    userAgent: session0.userAgent,
    git: gitInfo(),
    host: `${os.hostname()} (${os.cpus().length} cpu)`,
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    durationSec: Math.round((finished - started) / 1000),
    qaSize: [qw, qh],
    finalSize: [fw, fh],
    playback: plan.playback ? { size: [pw, ph], dpr: pdpr, gpu: !!a.gpu, cpuReference: !!a['cpu-reference'], browserArgs, windows: plan.playback.windows } : null,
    frames: { qa: frames.filter((f) => f.set === 'qa').length, det: frames.filter((f) => f.set === 'det').length, final: frames.filter((f) => f.set === 'final').length, reused: frames.filter((f) => f.reused).length },
    renderTime: { qa: stat(timings.qa), final: stat(timings.final) },
    bootMs: sessions.map((s) => ({ session: s.label, readyMs: s.readyMs })),
    contactSheet: results.contactSheet,
    thresholds: results.thresholds,
    python: py,
  };
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));

  const md = [];
  md.push(`# KAREEM reveal: QA report`, '');
  md.push(`**${report.result}**: ${report.passed}/${report.total} checks passed.`, '');
  md.push(`- tier **${tier}**, ${quick ? 'quick' : 'full'} sampling (${plan.seriesStep} s), checks \`${checks}\``);
  md.push(`- page \`${report.page}\``);
  if (report.renderer) md.push(`- renderer: ${report.renderer}`);
  if (report.git) md.push(`- git ${report.git.commit}${report.git.dirty ? ' (uncommitted changes in kareem-reveal/)' : ''}`);
  md.push(`- ${report.frames.qa} frames at ${qw}x${qh}, ${report.frames.det} re-renders, ${report.frames.final} at ${fw}x${fh}` +
    `${report.frames.reused ? ` (${report.frames.reused} reused from an earlier run)` : ''}`);
  const rt = report.renderTime;
  if (rt.qa) md.push(`- render time ${qw}x${qh}: mean ${rt.qa.meanSec} s/frame, max ${rt.qa.maxSec} s (t=${rt.qa.maxAt})` +
    (rt.final ? `; ${fw}x${fh}: mean ${rt.final.meanSec} s/frame` : ''));
  md.push(`- run ${started.toISOString()} on ${report.host}, ${fmtSec(report.durationSec)}`, '');
  md.push('| | check | result | summary |', '|---|---|---|---|');
  for (const c of allChecks) md.push(`| ${c.id} | ${mdEscape(c.name)} | ${c.pass ? 'PASS' : '**FAIL**'} | ${mdEscape(c.summary)} |`);
  const warns = allChecks.flatMap((c) => (c.warnings || []).map((w) => `${c.id}: ${w}`));
  if (warns.length) md.push('', '**Warnings**', '', ...warns.map((w) => `- ${w}`));
  if (report.contactSheet) md.push('', `![contact sheet](${report.contactSheet})`);
  for (const c of allChecks) {
    md.push('', `## ${c.id}. ${c.name} - ${c.pass ? 'PASS' : 'FAIL'}`, '', c.details_md || c.summary);
  }
  md.push('', '---', `Thresholds: tools/qa_metrics.py (all values in report.json > thresholds). Frames: ${path.relative(out, framesRoot)}/`);
  fs.writeFileSync(path.join(out, 'report.md'), md.join('\n') + '\n');

  log('');
  log(`[qa] ${report.result}  ${report.passed}/${report.total} checks passed  (${fmtSec(report.durationSec)})`);
  for (const c of allChecks) log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.id}  ${c.name}: ${c.summary}`);
  for (const w of warns) log(`  warn  ${w}`);
  log(`[qa] report: ${path.join(out, 'report.md')}`);
  return failed.length ? 1 : 0;
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code || 0),
    (e) => {
      console.error(e && e.stack ? e.stack : e);
      process.exit(2);
    },
  );
}

module.exports = { main, fingerprint };
