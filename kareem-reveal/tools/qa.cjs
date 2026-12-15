#!/usr/bin/env node
/*
 * KAREEM reveal: automated quality checks.
 *
 *   node tools/qa.cjs --tier full [--quick] [--out tools/qa-report] [--checks abcdefghi]
 *        [--url <page url> | --page <file.html>] [--query "..."] [--qa-size 960x540]
 *        [--final-size 1920x1080] [--reuse-frames]
 *
 * Renders the frames the checks need through the deterministic capture API
 * (capture.cjs / openSession), then hands them to tools/qa_metrics.py.
 * Writes <out>/report.json and <out>/report.md (+ images/, frames/).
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
 * Every sampling time and threshold of b-i is a named, documented constant at the top of
 * tools/qa_metrics.py.
 *
 * Python: $KAREEM_PY, else the QA venv below, else python3 (needs numpy, scipy, Pillow).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { openSession, loadConfig, parseArgs, pngInfo, fmtSec, ROOT, DEFAULTS } = require('./capture.cjs');

const DEFAULT_PY = '/tmp/claude-0/s/939854265010/scratchpad/venv/bin/python';
const METRICS = path.join(__dirname, 'qa_metrics.py');
const DEFAULT_OUT = path.join(__dirname, 'qa-report');
const QA_SIZE = [960, 540]; //       most checks: fast on SwiftShader, every metric is resolution independent
const FINAL_SIZE = [1920, 1080]; //  check d compares at delivery resolution
const MAX_CONSECUTIVE_FAILURES = 3; // stop a session after this many frames in a row could not be rendered

const HELP = `usage: node tools/qa.cjs [options]

  --tier <t>            full | lite | canvas                      (default full)
  --quick               sample the time series every 0.25 s instead of 0.1 s
  --out <dir>           report directory                          (default tools/qa-report)
  --checks <letters>    subset of checks a-i to run               (default abcdefghi)
  --qa-size <WxH>       capture size for checks b c e f g h i     (default ${QA_SIZE.join('x')})
  --final-size <WxH>    capture size for check d                  (default ${FINAL_SIZE.join('x')})
  --url <url>           test an already served page
  --page <file.html>    serve this html file under /__page/ next to the project (test pages)
  --query <qs>          extra query string for the page
  --reuse-frames        keep frames rendered by a previous run with the same settings, if no project
                        file (js/ assets/ css/ vendor/ index.html, --page dir) changed since; for
                        re-evaluating thresholds without re-rendering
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
  const checks = [...new Set((a.checks || 'abcdefghi').toLowerCase().replace(/[^a-i]/g, ''))].sort().join('');
  if (!checks) {
    console.error('qa: --checks must name at least one of a-i');
    return 2;
  }
  const quick = !!a.quick;
  const [qw, qh] = parseSize(a['qa-size'], QA_SIZE);
  const [fw, fh] = parseSize(a['final-size'], FINAL_SIZE);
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
    `${plan.determinism.length} re-renders, ${plan.final.length} at ${fw}x${fh}`);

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
        verbose: a.verbose, strictGL: a['strict-gl'], browserArgs: a['browser-arg'],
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
