#!/usr/bin/env node
/*
 * KAREEM reveal: deterministic frame capture + MP4 export (Playwright + headless Chromium).
 *
 *   node tools/capture.cjs --out <dir> [--tier full] [--fps 30] [--from 0] [--to 30]
 *        [--width 1920] [--height 1080] [--times 1.5,3,8.2] [--mp4 out.mp4] [--crf 14]
 *        [--resume] [--url <page url> | --page <file.html>] [--query "debug&x=1"]
 *
 * Every frame is rendered on demand through the page's capture API
 * (window.__kareem.renderAt(t), see js/main.js) and the canvas is saved as an
 * exact WIDTH x HEIGHT PNG: frame_00000.png, frame_00001.png, ...
 * Frame k is the timeline time t_k = from + k / fps for every t_k < to
 * (0..30 s at 30 fps = 900 frames = exactly 30 s of video). --times renders an
 * explicit list instead (frame k = k-th listed time).
 *
 * The run fails loudly (exit code 1) on console errors, page errors, failed
 * requests, entries in window.__kareem.errors, a tier fallback, or a canvas that
 * does not match the requested size. Run with --help for every option.
 *
 * Also a library: qa.cjs uses openSession() / loadConfig() from this file.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { start: startServer } = require('./serve.cjs');

const ROOT = path.resolve(__dirname, '..');

// Chromium flags. WebGL works headless with SwiftShader out of the box here;
// these keep it that way on other machines / newer builds and make the
// screenshots colour-exact.
const BROWSER_ARGS = [
  '--ignore-gpu-blocklist', //           never fall back to "WebGL disabled" on blocklisted GPUs
  '--enable-unsafe-swiftshader', //      keep the software WebGL fallback available when there is no GPU
  '--enable-webgl',
  '--force-color-profile=srgb', //       screenshot pixels == canvas pixels (no colour management)
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars',
  '--mute-audio',
];

// console messages that are expected noise, never errors
const BENIGN_WARNINGS = [
  /GPU stall due to ReadPixels/i, //   SwiftShader performance note triggered by screenshots
  /loseContext: context lost/i, //     caps.js deliberately releases its probe context
];
const GL_ERROR_RE = /GL_INVALID_|GL_OUT_OF_MEMORY|CONTEXT_LOST_WEBGL|WebGL: INVALID_/;

const DEFAULTS = {
  tier: 'full',
  fps: 30,
  from: 0,
  width: 1920,
  height: 1080,
  crf: 14,
  preset: 'slow',
  readyTimeout: 180, // s: asset loading + engine boot on SwiftShader
  frameTimeout: 300, // s: a single renderAt() + screenshot (SwiftShader 1080p frames can take seconds)
};

/* ------------------------------------------------------------------ helpers */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(promise, ms, what) {
  if (!ms || ms <= 0) return promise;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${(ms / 1000).toFixed(0)} s: ${what}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function writeAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** {width, height} of a complete PNG file, or null if missing / truncated / not a PNG */
function pngInfo(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    if (size < 57) return null;
    const head = Buffer.alloc(24);
    fs.readSync(fd, head, 0, 24, 0);
    if (head.readUInt32BE(0) !== 0x89504e47 || head.toString('ascii', 12, 16) !== 'IHDR') return null;
    const tail = Buffer.alloc(12);
    fs.readSync(fd, tail, 0, 12, size - 12);
    if (tail.toString('ascii', 4, 8) !== 'IEND') return null;
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
  } catch (e) {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function fmtSec(s) {
  if (!isFinite(s)) return '?';
  if (s < 90) return `${s.toFixed(0)}s`;
  const m = Math.floor(s / 60);
  if (m < 90) return `${m}m${String(Math.round(s - m * 60)).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`;
}

function findBinary(envName, candidates) {
  if (process.env[envName]) return process.env[envName];
  for (const c of candidates) if (c.includes('/') && fs.existsSync(c)) return c;
  return candidates[candidates.length - 1];
}
const FFMPEG = () => findBinary('FFMPEG', ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']);
const FFPROBE = () => findBinary('FFPROBE', ['/usr/bin/ffprobe', '/usr/local/bin/ffprobe', 'ffprobe']);

/**
 * Load js/config.js (an ES module without imports) into Node.
 * @returns {Promise<{BEATS, DURATION, COMPOSITION, CAMERA, TIERS, LETTER_CHARS, STAGE_NAMES}>}
 */
async function loadConfig(root = ROOT) {
  const src = fs.readFileSync(path.join(root, 'js', 'config.js'), 'utf8');
  const mod = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  return mod;
}

/* ------------------------------------------------------------------ browser session */
/**
 * Open the reveal page in capture mode and return a handle for deterministic frames.
 *
 * opts: tier, width, height, url (use an already served page) | page (serve this html file
 *       next to the project under /__page/), query (extra query string), port (0 = random),
 *       headed, browserArgs[], readyTimeout (s), frameTimeout (s), strictGL, log(fn), verbose
 *
 * Returns { page, browser, url, info, problems:{errors[], warnings[], gl[]}, renderAt(t),
 *           screenshot(file?), renderToFile(t, file), close() }
 */
async function openSession(opts) {
  const o = { ...DEFAULTS, port: 0, ...opts };
  const W = Math.round(o.width);
  const H = Math.round(o.height);
  const log = o.log || (() => {});
  const problems = { errors: [], warnings: [], gl: [], console: [] };
  const seen = new Map();
  const add = (list, msg) => {
    // de-duplicate repeated messages (e.g. one warning per frame), keep a count
    const key = `${list}\u0000${msg}`;
    if (seen.has(key)) {
      seen.get(key).count++;
      return false;
    }
    const entry = { message: msg, count: 1 };
    seen.set(key, entry);
    problems[list].push(entry);
    return true;
  };
  const addError = (msg) => {
    if (add('errors', msg)) log(`  ! ERROR ${msg}`);
  };

  let server = null;
  let browser = null;
  const cleanup = async () => {
    if (browser) await browser.close().catch(() => {});
    if (server) await server.close().catch(() => {});
    browser = null;
    server = null;
  };

  try {
    let base;
    if (o.url) {
      base = o.url;
    } else {
      const mounts = {};
      let pagePath = '/index.html';
      if (o.page) {
        const abs = path.resolve(o.page);
        if (!fs.existsSync(abs)) throw new Error(`--page ${abs} does not exist`);
        mounts['/__page/'] = path.dirname(abs);
        pagePath = `/__page/${path.basename(abs)}`;
      }
      server = await startServer(o.port || 0, { mounts, quiet: true });
      base = server.url + pagePath;
    }
    const q = ['capture', `tier=${encodeURIComponent(o.tier)}`, `w=${W}`, `h=${H}`];
    if (o.query) q.push(String(o.query).replace(/^[?&]+/, ''));
    const url = base + (base.includes('?') ? '&' : '?') + q.join('&');

    const { chromium } = require('playwright');
    browser = await chromium.launch({
      headless: !o.headed,
      args: [...BROWSER_ARGS, ...(o.browserArgs || [])],
      timeout: 120000,
      // the capture CLI handles Ctrl+C itself (finish the frame, save the manifest, then close)
      handleSIGINT: o.handleSIGINT !== false,
    });
    const context = await browser.newContext({
      viewport: { width: W, height: H },
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(o.frameTimeout * 1000);
    page.setDefaultNavigationTimeout(o.readyTimeout * 1000);

    page.on('console', (msg) => {
      const type = msg.type();
      const text = msg.text();
      if (o.verbose) log(`  [page ${type}] ${text}`);
      if (type === 'error') {
        addError(`[console.error] ${text}`);
      } else if (type === 'warning') {
        if (BENIGN_WARNINGS.some((re) => re.test(text))) return;
        if (GL_ERROR_RE.test(text)) {
          if (add('gl', text) && o.strictGL) addError(`[webgl] ${text}`);
        } else add('warnings', text);
      }
    });
    page.on('pageerror', (err) => addError(`[pageerror] ${(err && (err.stack || err.message)) || err}`));
    page.on('crash', () => addError('[crash] the page crashed (out of memory or GPU process failure)'));
    page.on('requestfailed', (req) => {
      const why = (req.failure() && req.failure().errorText) || 'failed';
      if (/ERR_ABORTED/.test(why)) add('warnings', `request aborted: ${req.url()}`);
      else addError(`[request failed] ${req.url()} (${why})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !/\/favicon\.ico$/.test(res.url())) addError(`[http ${res.status()}] ${res.url()}`);
    });

    log(`[session] ${url}  (viewport ${W}x${H})`);
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.__kareem && window.__kareem.ready), null, {
      timeout: o.readyTimeout * 1000,
      polling: 100,
    });
    const ready = await withTimeout(
      page.evaluate(() =>
        Promise.resolve(window.__kareem.ready).then(
          () => ({ ok: true }),
          (e) => ({ ok: false, error: String((e && (e.stack || e.message)) || e) }),
        ),
      ),
      o.readyTimeout * 1000,
      'window.__kareem.ready',
    );
    if (!ready.ok) throw new Error(`window.__kareem.ready rejected: ${ready.error}`);

    const info = await page.evaluate(() => {
      const k = window.__kareem;
      const c = document.getElementById('scene');
      const r = c && c.getBoundingClientRect();
      const caps = k.caps || {};
      return {
        tier: k.tier,
        duration: k.duration,
        hasRenderAt: typeof k.renderAt === 'function',
        errors: Array.isArray(k.errors) ? k.errors.map(String) : null,
        caps: { renderer: caps.renderer, webgl2: caps.webgl2, floatRT: caps.floatRT, tier: caps.tier },
        canvas: c ? { width: c.width, height: c.height, x: r.x, y: r.y, w: r.width, h: r.height } : null,
        userAgent: navigator.userAgent,
      };
    });
    info.readyMs = Date.now() - t0;
    info.url = url;
    log(`[session] ready in ${(info.readyMs / 1000).toFixed(1)} s  tier=${info.tier}  renderer=${info.caps.renderer || '?'}`);

    let errorsSeen = 0;
    if (info.errors) {
      for (const e of info.errors) addError(`[__kareem.errors] ${e}`);
      errorsSeen = info.errors.length;
    }
    if (!info.hasRenderAt) throw new Error('window.__kareem.renderAt is not a function');
    if (info.tier !== o.tier) {
      throw new Error(
        `requested tier "${o.tier}" but the page runs "${info.tier}" (a renderer failed and fell back)` +
          (problems.errors.length ? `:\n    ${problems.errors.map((e) => e.message).join('\n    ')}` : ''),
      );
    }
    if (!info.canvas) throw new Error('canvas #scene not found');
    const cv = info.canvas;
    if (cv.width !== W || cv.height !== H) {
      addError(`[contract] canvas backing store is ${cv.width}x${cv.height}, expected ${W}x${H} (engine.resize must use round(css*dpr), dpr=1 in capture mode)`);
    }
    if (Math.abs(cv.x) > 0.5 || Math.abs(cv.y) > 0.5 || Math.abs(cv.w - W) > 0.5 || Math.abs(cv.h - H) > 0.5) {
      addError(`[contract] canvas is laid out at ${cv.x},${cv.y} ${cv.w}x${cv.h}, expected 0,0 ${W}x${H}`);
    }
    // the loader fades out for ~0.9 s after ready; never let UI chrome into a frame
    await page.addStyleTag({ content: '#loader, #replay, #hud { display: none !important; }' });

    const duration = typeof info.duration === 'number' ? info.duration : Infinity;
    let warnedTime = false;

    async function renderAt(t) {
      const res = await withTimeout(
        page.evaluate(
          async ({ tt, seenCount }) => {
            const k = window.__kareem;
            const p0 = performance.now();
            let error = null;
            try {
              await k.renderAt(tt);
            } catch (e) {
              error = String((e && (e.stack || e.message)) || e);
            }
            const p1 = performance.now();
            // let the compositor pick the new frame up before anyone takes a screenshot
            await Promise.race([
              new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
              new Promise((r) => setTimeout(r, 1000)),
            ]);
            const errs = Array.isArray(k.errors) ? k.errors : [];
            return { renderMs: p1 - p0, time: k.time, error, newErrors: errs.slice(seenCount).map(String), errorCount: errs.length };
          },
          { tt: t, seenCount: errorsSeen },
        ),
        o.frameTimeout * 1000,
        `__kareem.renderAt(${t})`,
      );
      errorsSeen = res.errorCount;
      for (const e of res.newErrors) addError(`[__kareem.errors] ${e}`);
      if (res.error) addError(`[renderAt(${t}) threw] ${res.error}`);
      const expect = Math.max(0, Math.min(duration, t));
      if (typeof res.time === 'number') {
        if (Math.abs(res.time - expect) > 1e-6) addError(`[contract] after renderAt(${t}) __kareem.time is ${res.time}, expected ${expect}`);
      } else if (!warnedTime) {
        warnedTime = true;
        add('warnings', '__kareem.time is not a number; cannot verify that renderAt moved the clock');
      }
      return res;
    }

    async function screenshot(file) {
      const buf = await page.screenshot({
        clip: { x: Math.max(0, cv.x), y: Math.max(0, cv.y), width: W, height: H },
        type: 'png',
        scale: 'css',
        caret: 'hide',
        timeout: o.frameTimeout * 1000,
      });
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      if (w !== W || h !== H) addError(`[capture] screenshot is ${w}x${h}, expected ${W}x${H}`);
      if (file) writeAtomic(file, buf);
      return buf;
    }

    async function renderToFile(t, file) {
      const a = Date.now();
      const r = await renderAt(t);
      const b = Date.now();
      await screenshot(file);
      const c = Date.now();
      return { t, renderMs: r.renderMs, evalMs: b - a, shotMs: c - b, totalMs: c - a, time: r.time };
    }

    return {
      page,
      browser,
      url,
      info,
      problems,
      width: W,
      height: H,
      renderAt,
      screenshot,
      renderToFile,
      addError,
      close: cleanup,
    };
  } catch (e) {
    e.problems = problems;
    await cleanup();
    throw e;
  }
}

/* ------------------------------------------------------------------ CLI */
const HELP = `usage: node tools/capture.cjs --out <dir> [options]

  --out <dir>          output directory for frame_00000.png ... (+ capture.json manifest)
  --tier <t>           full | lite | canvas                          (default full)
  --fps <n>            frames per second                             (default 30)
  --from <s> --to <s>  time range; frames t_k = from + k/fps, t_k < to (default 0 .. DURATION)
  --times <list>       explicit comma-separated times instead of a range (e.g. 1.5,3,8.2)
  --width <px> --height <px>                                         (default 1920 x 1080)
  --resume             skip frames whose PNG already exists (same settings required)
  --mp4 <file>         encode the frames with ffmpeg (libx264, yuv420p, BT.709, +faststart)
  --crf <n>            x264 constant rate factor                     (default 14)
  --preset <p>         x264 preset                                   (default slow)
  --url <url>          capture an already served page instead of starting tools/serve.cjs
  --page <file.html>   serve this html file under /__page/ next to the project (test pages)
  --query <qs>         extra query string appended to the page URL (e.g. "debug")
  --port <n>           port for the built-in server                 (default random)
  --keep-going         do not abort on the first page error (still exits 1 at the end)
  --strict-gl          treat WebGL GL_INVALID_* console warnings as errors
  --frame-timeout <s>  max time for one renderAt + screenshot        (default ${DEFAULTS.frameTimeout})
  --ready-timeout <s>  max time for the page to become ready         (default ${DEFAULTS.readyTimeout})
  --browser-arg <a>    extra Chromium flag (repeatable)
  --headed             show the browser window
  --verbose            echo the page console
`;

function parseArgs(argv, spec) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    let val = null;
    const eq = a.indexOf('=');
    if (eq > 0) {
      val = a.slice(eq + 1);
      a = a.slice(0, eq);
    }
    const key = a.slice(2);
    const kind = spec[key];
    if (!kind) throw new Error(`unknown option ${a}`);
    if (kind === 'bool') {
      out[key] = val === null ? true : !/^(0|false|no)$/i.test(val);
      continue;
    }
    if (val === null) {
      if (i + 1 >= argv.length) throw new Error(`option ${a} needs a value`);
      val = argv[++i];
    }
    if (kind === 'num') {
      const n = Number(val);
      if (!isFinite(n)) throw new Error(`option ${a} expects a number, got "${val}"`);
      out[key] = n;
    } else if (kind === 'list') {
      (out[key] = out[key] || []).push(val);
    } else out[key] = val;
  }
  return out;
}

const CLI_SPEC = {
  out: 'str',
  tier: 'str',
  fps: 'num',
  from: 'num',
  to: 'num',
  times: 'str',
  width: 'num',
  height: 'num',
  resume: 'bool',
  mp4: 'str',
  crf: 'num',
  preset: 'str',
  url: 'str',
  page: 'str',
  query: 'str',
  port: 'num',
  'keep-going': 'bool',
  'strict-gl': 'bool',
  'frame-timeout': 'num',
  'ready-timeout': 'num',
  'browser-arg': 'list',
  headed: 'bool',
  verbose: 'bool',
  help: 'bool',
};

function planFrames({ times, from, to, fps }) {
  if (times && times.length) return times.map((t, i) => ({ i, t }));
  const n = Math.max(1, Math.ceil((to - from) * fps - 1e-9));
  const frames = [];
  for (let k = 0; k < n; k++) frames.push({ i: k, t: from + k / fps });
  return frames;
}

const frameName = (i) => `frame_${String(i).padStart(5, '0')}.png`;

function encodeMp4({ dir, count, fps, crf, preset, mp4, width, height }) {
  if (width % 2 || height % 2) throw new Error(`H.264 yuv420p needs even dimensions, got ${width}x${height}`);
  fs.mkdirSync(path.dirname(path.resolve(mp4)), { recursive: true });
  const args = [
    '-hide_banner', '-y', '-loglevel', 'error', '-stats',
    '-framerate', String(fps), '-start_number', '0', '-i', path.join(dir, 'frame_%05d.png'),
    '-frames:v', String(count),
    // RGB -> BT.709 limited-range YUV, tagged so players do not guess (sRGB PNG input)
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart', '-r', String(fps),
    path.resolve(mp4),
  ];
  console.log(`[encode] ${FFMPEG()} ${args.map((a) => (/[\s%]/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG(), args, { stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('error', (e) => reject(new Error(`cannot run ffmpeg (${FFMPEG()}): ${e.message}`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))));
  });
}

function probeMp4(file) {
  const r = spawnSync(FFPROBE(), [
    '-v', 'error', '-select_streams', 'v:0', '-count_frames',
    '-show_entries', 'stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_read_frames,color_space,color_transfer,color_primaries:format=duration,size,bit_rate',
    '-of', 'json', file,
  ], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  try {
    const j = JSON.parse(r.stdout);
    return { ...j.streams[0], ...j.format };
  } catch (e) {
    return null;
  }
}

async function main() {
  let a;
  try {
    a = parseArgs(process.argv.slice(2), CLI_SPEC);
  } catch (e) {
    console.error(`capture: ${e.message}\n\n${HELP}`);
    process.exit(2);
  }
  if (a.help) {
    console.log(HELP);
    return 0;
  }
  if (!a.out) {
    console.error(`capture: --out <dir> is required\n\n${HELP}`);
    return 2;
  }
  if (a.url && a.page) {
    console.error('capture: use either --url or --page, not both');
    return 2;
  }
  const cfg = await loadConfig().catch(() => ({ DURATION: 30 }));
  const tier = a.tier || DEFAULTS.tier;
  if (!['full', 'lite', 'canvas'].includes(tier)) {
    console.error(`capture: unknown tier "${tier}" (full | lite | canvas)`);
    return 2;
  }
  const fps = a.fps || DEFAULTS.fps;
  const from = a.from !== undefined ? a.from : DEFAULTS.from;
  const to = a.to !== undefined ? a.to : cfg.DURATION;
  const width = a.width || DEFAULTS.width;
  const height = a.height || DEFAULTS.height;
  const crf = a.crf !== undefined ? a.crf : DEFAULTS.crf;
  const times = a.times ? a.times.split(',').map((s) => s.trim()).filter(Boolean).map(Number) : null;
  if (times && times.some((t) => !isFinite(t))) {
    console.error(`capture: bad --times list "${a.times}"`);
    return 2;
  }
  if (a.mp4 && times) {
    console.error('capture: --mp4 needs an evenly spaced range (--from/--to/--fps), not --times');
    return 2;
  }
  if (!(fps > 0) || !(to > from || times)) {
    console.error('capture: need fps > 0 and to > from');
    return 2;
  }
  if (a.mp4 && (width % 2 || height % 2)) {
    console.error(`capture: --mp4 needs even dimensions (got ${width}x${height})`);
    return 2;
  }

  const out = path.resolve(a.out);
  fs.mkdirSync(out, { recursive: true });
  const frames = planFrames({ times, from, to, fps });
  const settings = {
    page: a.url || (a.page ? path.resolve(a.page) : 'index.html'),
    tier,
    width,
    height,
    query: a.query || '',
    fps: times ? null : fps,
    from: times ? null : from,
    times: times || null,
  };
  const manifestFile = path.join(out, 'capture.json');
  let old = null;
  if (fs.existsSync(manifestFile)) {
    try {
      old = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    } catch (e) {
      old = null;
    }
  }
  const sameSettings = old && JSON.stringify(old.settings) === JSON.stringify(settings);
  const existing = frames.filter((f) => pngInfo(path.join(out, frameName(f.i))));
  if (a.resume && existing.length && old && !sameSettings) {
    console.error(`capture: ${out} holds frames captured with different settings:\n  old ${JSON.stringify(old.settings)}\n  new ${JSON.stringify(settings)}\nuse a fresh --out directory or drop --resume`);
    return 2;
  }
  if (!a.resume && existing.length) console.log(`[capture] note: overwriting ${existing.length} existing frame(s) in ${out} (use --resume to keep them)`);

  const manifest = {
    tool: 'kareem-reveal tools/capture.cjs',
    settings,
    to,
    count: frames.length,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    session: null,
    frames: [],
    errors: [],
    warnings: [],
  };
  const byIndex = new Map(((sameSettings && old.frames) || []).map((f) => [f.i, f]));
  const saveManifest = () => {
    manifest.frames = frames.filter((f) => byIndex.has(f.i)).map((f) => byIndex.get(f.i));
    writeAtomic(manifestFile, JSON.stringify(manifest, null, 1));
  };

  const todo = frames.filter((f) => {
    if (!a.resume) return true;
    const info = pngInfo(path.join(out, frameName(f.i)));
    return !(info && info.width === width && info.height === height);
  });
  const span = times ? `${times.length} listed times` : `t = ${from.toFixed(3)} .. ${frames[frames.length - 1].t.toFixed(3)} s @ ${fps} fps`;
  console.log(`[capture] ${frames.length} frames (${span}) at ${width}x${height}, tier ${tier} -> ${out}`);
  if (a.resume) console.log(`[capture] resume: ${frames.length - todo.length} frame(s) already on disk, ${todo.length} to render`);
  saveManifest();

  let session = null;
  let bootProblems = null;
  let failed = false;
  let interrupted = false;
  const onSigint = () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.error('\n[capture] interrupted, finishing the current frame (Ctrl+C again to force)');
  };
  process.on('SIGINT', onSigint);

  try {
    if (todo.length) {
      session = await openSession({
        tier,
        width,
        height,
        url: a.url,
        page: a.page,
        query: a.query,
        port: a.port,
        headed: a.headed,
        verbose: a.verbose,
        strictGL: a['strict-gl'],
        browserArgs: a['browser-arg'],
        readyTimeout: a['ready-timeout'] || DEFAULTS.readyTimeout,
        frameTimeout: a['frame-timeout'] || DEFAULTS.frameTimeout,
        handleSIGINT: false,
        log: (m) => console.log(m),
      });
      manifest.session = { url: session.url, ...session.info };
      const t0 = Date.now();
      const recent = [];
      let errCount = session.problems.errors.length;
      if (errCount && !a['keep-going']) throw new Error('errors while booting the page (see above)');
      for (let n = 0; n < todo.length; n++) {
        if (interrupted) break;
        const f = todo[n];
        const file = path.join(out, frameName(f.i));
        const r = await session.renderToFile(f.t, file);
        byIndex.set(f.i, { i: f.i, t: f.t, file: frameName(f.i), renderMs: +r.renderMs.toFixed(1), shotMs: r.shotMs, totalMs: r.totalMs });
        recent.push(r.totalMs);
        if (recent.length > 12) recent.shift();
        const avg = recent.reduce((s, v) => s + v, 0) / recent.length / 1000;
        const left = todo.length - n - 1;
        console.log(
          `[capture] ${String(n + 1).padStart(String(todo.length).length)}/${todo.length}  ${frameName(f.i)}  t=${f.t.toFixed(3)}s  ` +
            `render ${(r.renderMs / 1000).toFixed(2)}s  shot ${(r.shotMs / 1000).toFixed(2)}s  total ${(r.totalMs / 1000).toFixed(2)}s  ` +
            `| elapsed ${fmtSec((Date.now() - t0) / 1000)}  eta ${fmtSec(left * avg)}`,
        );
        if ((n + 1) % 10 === 0) saveManifest();
        if (session.problems.errors.length > errCount) {
          errCount = session.problems.errors.length;
          failed = true;
          if (!a['keep-going']) throw new Error(`page reported errors at t=${f.t.toFixed(3)} (use --keep-going to continue anyway)`);
        }
      }
    }
  } catch (e) {
    failed = true;
    if (!session && e.problems) bootProblems = e.problems;
    console.error(`\n[capture] FAILED: ${e.message}`);
  } finally {
    const problems = (session && session.problems) || bootProblems;
    if (problems) {
      manifest.errors = problems.errors;
      manifest.warnings = [...problems.warnings, ...problems.gl];
    }
    manifest.finishedAt = new Date().toISOString();
    saveManifest();
    if (session) await session.close();
    process.off('SIGINT', onSigint);
  }

  const problems = manifest.errors;
  if (problems.length) {
    failed = true;
    console.error(`\n[capture] ${problems.length} error(s):`);
    for (const e of problems) console.error(`  - ${e.message}${e.count > 1 ? `  (x${e.count})` : ''}`);
  }
  if (manifest.warnings.length) {
    console.log(`[capture] ${manifest.warnings.length} warning(s):`);
    for (const w of manifest.warnings.slice(0, 20)) console.log(`  - ${w.message}${w.count > 1 ? `  (x${w.count})` : ''}`);
  }
  if (interrupted) {
    console.error('[capture] interrupted; run again with --resume to continue');
    return 130;
  }
  const missing = frames.filter((f) => !pngInfo(path.join(out, frameName(f.i))));
  if (missing.length) {
    console.error(`[capture] ${missing.length} frame(s) missing (first: ${frameName(missing[0].i)})`);
    return 1;
  }
  console.log(`[capture] ${frames.length} frames in ${out}`);

  if (a.mp4) {
    if (failed) {
      console.error('[encode] skipped: the capture reported errors');
      return 1;
    }
    try {
      const t0 = Date.now();
      await encodeMp4({ dir: out, count: frames.length, fps, crf, preset: a.preset || DEFAULTS.preset, mp4: a.mp4, width, height });
      const p = probeMp4(path.resolve(a.mp4));
      console.log(`\n[encode] ${path.resolve(a.mp4)} in ${fmtSec((Date.now() - t0) / 1000)}`);
      if (p) {
        console.log(
          `[encode] ${p.codec_name} ${p.width}x${p.height} ${p.pix_fmt} ${p.r_frame_rate} fps, ${p.nb_read_frames} frames, ` +
            `${Number(p.duration).toFixed(3)} s, ${(Number(p.size) / 1e6).toFixed(1)} MB, ${(Number(p.bit_rate) / 1e6).toFixed(1)} Mb/s, ` +
            `colour ${p.color_space}/${p.color_primaries}/${p.color_transfer}`,
        );
        if (Number(p.nb_read_frames) !== frames.length) {
          console.error(`[encode] frame count mismatch: ${p.nb_read_frames} in the file, ${frames.length} captured`);
          return 1;
        }
      }
    } catch (e) {
      console.error(`[encode] FAILED: ${e.message}`);
      return 1;
    }
  }
  return failed ? 1 : 0;
}

module.exports = { openSession, loadConfig, parseArgs, planFrames, pngInfo, writeAtomic, withTimeout, encodeMp4, probeMp4, frameName, fmtSec, BROWSER_ARGS, DEFAULTS, ROOT };

if (require.main === module) {
  main().then(
    (code) => process.exit(code || 0),
    (e) => {
      console.error(e && e.stack ? e.stack : e);
      process.exit(1);
    },
  );
}
