import { VS, FS_COMPOSITE, FS_DOWN, FS_UP, FS_COPY, FS_TRANS, FS_FINAL, FS_PACK } from './post.js';
import { loadFonts } from './text.js';

const P = new URLSearchParams(location.search);
const W = +P.get('w') || 1920, H = +P.get('h') || 1080;
const RS_OVERRIDE = P.get('rs') ? +P.get('rs') : 0; // force scene render scale (0 = per-scene)
const OUT = P.get('out') || 'yuv'; // 'yuv' (video) | 'rgba' (stills)
const FPS = 30;

const canvas = document.createElement('canvas');
canvas.width = 16; canvas.height = 16; // we never present; everything renders to FBOs
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false,
  premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float FBO');
gl.getExtension('OES_texture_float_linear');

const textCanvas = document.createElement('canvas');
textCanvas.width = W; textCanvas.height = H;
const tctx = textCanvas.getContext('2d', { alpha: true, willReadFrequently: true });

let LIB = '';
let FILM = null;

function compile(type, src, name) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    const lines = src.split('\n');
    const m = /0:(\d+)/.exec(log); const ln = m ? +m[1] : 0;
    throw new Error(`shader ${name}: ${log}\n` + lines.slice(Math.max(0, ln - 4), ln + 2).map((l, i) => (Math.max(0, ln - 4) + i + 1) + ': ' + l).join('\n'));
  }
  return s;
}
let VSO = null;
function program(fs, name) {
  const p = gl.createProgram();
  VSO = VSO || compile(gl.VERTEX_SHADER, VS, 'vs');
  gl.attachShader(p, VSO); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs, name));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link ' + name + ': ' + gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const nm = info.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, info.name); }
  return { p, u, name };
}

const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

function makeTarget(w, h, fmt = 'f16') {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (fmt === 'f16') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const filt = fmt === 'u8nearest' ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo incomplete ' + st);
  return { tex, fb, w, h };
}

const progs = {}, T = {}, bloomLv = [];
let textTex;
const sceneProgs = new Map();
const sceneTargets = new Map(); // keyed by "w x h"

function bind(target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.viewport(0, 0, target.w, target.h); }
function tex(unit, t, loc) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); }
const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);

function getSceneProg(scene) {
  if (!sceneProgs.has(scene.frag)) sceneProgs.set(scene.frag, program('#version 300 es\n' + LIB + '\n' + scene.frag, 'scene ' + scene.id));
  return sceneProgs.get(scene.frag);
}
function sceneScale(scene) { return RS_OVERRIDE || scene.rs || 1; }
function targetsFor(scale) {
  const w = Math.round(W * scale), h = Math.round(H * scale), key = w + 'x' + h;
  if (!sceneTargets.has(key)) sceneTargets.set(key, { A: makeTarget(w, h), B: makeTarget(w, h), M: makeTarget(w, h) });
  return sceneTargets.get(key);
}

export const DEFAULT_GRADE = { exposure: 1, bloom: 0.6, threshold: 1.0, sat: 1, contrast: 1.04, lift: [0.0, 0.0, 0.0], gain: [1, 1, 1],
  vignette: 0.55, grain: 0.02, fade: 1, shadowTint: [0.92, 0.97, 1.08], highTint: [1.06, 1.0, 0.9], flash: 0, letterbox: 0,
  ca: 0.012, textGain: 1, textTint: [1, 1, 1, 0], bloomRadius: 1 };

function renderScene(scene, t, target) {
  const lt = t - scene.start, dur = scene.end - scene.start;
  const st = (scene.update ? scene.update(t, lt, lt / dur) : null) || {};
  const pr = getSceneProg(scene);
  bind(target);
  gl.useProgram(pr.p);
  const u = pr.u;
  gl.uniform2f(u.uRes, target.w, target.h);
  gl.uniform1f(u.uTime, t); gl.uniform1f(u.uT, lt); gl.uniform1f(u.uP, lt / dur);
  const cam = st.cam || {};
  gl.uniform3fv(u.uCamPos, cam.pos || [0, 1, -5]); gl.uniform3fv(u.uCamTgt, cam.tgt || [0, 1, 0]);
  gl.uniform1f(u.uCamRoll, cam.roll || 0); gl.uniform1f(u.uFov, cam.fov || 45);
  if (u.uK) {
    const k = new Float32Array(64);
    (st.k || []).forEach((v, i) => { if (v) k.set(Array.isArray(v) ? [...v, 0, 0, 0, 0].slice(0, 4) : [v, 0, 0, 0], i * 4); });
    gl.uniform4fv(u.uK, k);
  }
  draw();
  return st.grade || {};
}

function blendGrade(ga, gb, e) {
  const out = {};
  for (const key of Object.keys(DEFAULT_GRADE)) {
    const va = ga[key] ?? DEFAULT_GRADE[key], vb = gb[key] ?? DEFAULT_GRADE[key];
    out[key] = Array.isArray(va) ? va.map((x, i) => x + (vb[i] - x) * e) : va + (vb - va) * e;
  }
  return out;
}

export function renderFrame(t, frame) {
  // ---- typography layer (drawn + uploaded first)
  tctx.setTransform(1, 0, 0, 1, 0, 0);
  tctx.clearRect(0, 0, W, H);
  let anyText = false;
  for (const cue of FILM.cues) {
    if (t >= cue.t0 && t < cue.t1) { tctx.save(); cue.draw(tctx, t - cue.t0, cue.t1 - cue.t0, t, W, H); tctx.restore(); anyText = true; }
  }
  gl.bindTexture(gl.TEXTURE_2D, textTex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  if (anyText) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, textCanvas);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  // ---- scene(s)
  const active = FILM.scenes.filter((s) => t >= s.start && t < s.end);
  if (active.length === 0) active.push(FILM.scenes[t < FILM.scenes[0].start ? 0 : FILM.scenes.length - 1]);
  let grade, src;
  if (active.length === 1) {
    const tg = targetsFor(sceneScale(active[0]));
    grade = blendGrade(renderScene(active[0], t, tg.A), {}, 0);
    src = tg.A;
  } else {
    const [a, b] = active;
    const sc = Math.max(sceneScale(a), sceneScale(b));
    const tg = targetsFor(sc);
    const ga = renderScene(a, t, tg.A), gb = renderScene(b, t, tg.B);
    const p = Math.min(1, Math.max(0, (t - b.start) / (a.end - b.start)));
    const tr = b.transIn || { type: 0 };
    grade = blendGrade(ga, gb, p * p * (3 - 2 * p));
    bind(tg.M); gl.useProgram(progs.trans.p);
    tex(0, tg.A.tex, progs.trans.u.uA); tex(1, tg.B.tex, progs.trans.u.uB);
    gl.uniform1f(progs.trans.u.uP, p); gl.uniform1i(progs.trans.u.uType, tr.type);
    gl.uniform2f(progs.trans.u.uRes, tg.M.w, tg.M.h); gl.uniform1f(progs.trans.u.uTime, t);
    draw(); src = tg.M;
  }
  if (FILM.globalGrade) Object.assign(grade, FILM.globalGrade(t, grade) || {});

  // ---- composite (upscale scene if needed, lay typography in)
  bind(T.comp); const C = progs.comp; gl.useProgram(C.p);
  tex(0, src.tex, C.u.uScene); tex(1, textTex, C.u.uText);
  gl.uniform2f(C.u.uRes, W, H); gl.uniform2f(C.u.uSceneRes, src.w, src.h);
  gl.uniform1i(C.u.uBicubic, src.w < W ? 1 : 0);
  gl.uniform1f(C.u.uTextGain, grade.textGain);
  gl.uniform1f(C.u.uCA, grade.ca); gl.uniform1f(C.u.uTime, t);
  gl.uniform4fv(C.u.uTextTint, grade.textTint);
  draw();

  // ---- bloom pyramid
  let prev = T.comp;
  gl.useProgram(progs.down.p);
  for (let i = 0; i < bloomLv.length; i++) {
    bind(bloomLv[i]);
    tex(0, prev.tex, progs.down.u.uSrc);
    gl.uniform2f(progs.down.u.uSrcTexel, 1 / prev.w, 1 / prev.h);
    gl.uniform1f(progs.down.u.uThreshold, grade.threshold);
    gl.uniform1i(progs.down.u.uFirst, i === 0 ? 1 : 0);
    draw(); prev = bloomLv[i];
  }
  gl.useProgram(progs.up.p);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  for (let i = bloomLv.length - 1; i > 0; i--) {
    bind(bloomLv[i - 1]);
    tex(0, bloomLv[i].tex, progs.up.u.uSrc);
    gl.uniform2f(progs.up.u.uSrcTexel, 1 / bloomLv[i].w, 1 / bloomLv[i].h);
    gl.uniform1f(progs.up.u.uRadius, grade.bloomRadius);
    draw();
  }
  gl.disable(gl.BLEND);

  // ---- final grade -> display-referred float
  bind(T.graded); const F = progs.final; gl.useProgram(F.p);
  tex(0, T.comp.tex, F.u.uComp); tex(1, bloomLv[0].tex, F.u.uBloom);
  gl.uniform2f(F.u.uRes, W, H); gl.uniform1f(F.u.uTime, t); gl.uniform1f(F.u.uFrame, frame);
  gl.uniform1f(F.u.uExposure, grade.exposure); gl.uniform1f(F.u.uBloomAmt, grade.bloom / bloomLv.length);
  gl.uniform1f(F.u.uSat, grade.sat); gl.uniform1f(F.u.uContrast, grade.contrast);
  gl.uniform3fv(F.u.uLift, grade.lift); gl.uniform3fv(F.u.uGain, grade.gain);
  gl.uniform1f(F.u.uVignette, grade.vignette); gl.uniform1f(F.u.uGrain, grade.grain);
  gl.uniform1f(F.u.uFade, grade.fade); gl.uniform3fv(F.u.uShadowTint, grade.shadowTint);
  gl.uniform3fv(F.u.uHighTint, grade.highTint); gl.uniform1f(F.u.uFlash, grade.flash);
  gl.uniform1f(F.u.uLetterbox, grade.letterbox);
  draw();
}

function readOut(frame, buf) {
  if (OUT === 'yuv') {
    bind(T.packed); const K = progs.pack; gl.useProgram(K.p);
    tex(0, T.graded.tex, K.u.uSrc); gl.uniform2i(K.u.uSize, W, H); gl.uniform1f(K.u.uFrame, frame);
    draw();
    gl.readPixels(0, 0, T.packed.w, T.packed.h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  } else {
    bind(T.rgba8); gl.useProgram(progs.copy.p); tex(0, T.graded.tex, progs.copy.u.uSrc); draw();
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  }
}

async function init() {
  FILM = (await import(P.get('film') || './film.js')).FILM;
  window.__film = FILM;
  if (OUT === 'yuv' && (W % 8 || H % 4)) throw new Error('yuv packing needs W%8==0 and H%4==0');
  LIB = await (await fetch('lib.glsl')).text();
  await loadFonts();
  progs.comp = program(FS_COMPOSITE, 'comp'); progs.down = program(FS_DOWN, 'down'); progs.up = program(FS_UP, 'up');
  progs.copy = program(FS_COPY, 'copy'); progs.trans = program(FS_TRANS, 'trans'); progs.final = program(FS_FINAL, 'final');
  progs.pack = program(FS_PACK, 'pack');
  T.comp = makeTarget(W, H);
  T.graded = makeTarget(W, H);
  if (OUT === 'yuv') T.packed = makeTarget(W / 4, H * 3 / 2, 'u8nearest'); else T.rgba8 = makeTarget(W, H, 'u8');
  let bw = W >> 1, bh = H >> 1;
  for (let i = 0; i < 6; i++) { bloomLv.push(makeTarget(Math.max(bw, 2), Math.max(bh, 2))); bw >>= 1; bh >>= 1; }
  textTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, textTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (FILM.init) await FILM.init({ W, H });
  for (const s of FILM.scenes) { getSceneProg(s); targetsFor(sceneScale(s)); }
}

// double-buffered readback so frame N uploads while frame N+1 renders
const BYTES = OUT === 'yuv' ? W * H * 3 / 2 : W * H * 4;
const bufs = [new Uint8Array(BYTES), new Uint8Array(BYTES)];
let inflight = [Promise.resolve(), Promise.resolve()];
let slot = 0;
window.renderAndSend = async (f) => {
  try {
    await inflight[slot]; // the buffer we are about to overwrite must have finished uploading
    renderFrame(f / FPS, f);
    readOut(f, bufs[slot]);
    const s = slot;
    inflight[s] = fetch('/frame?f=' + f, { method: 'POST', body: bufs[s] }).then((r) => { if (!r.ok) throw new Error('post ' + r.status); });
    slot ^= 1;
    return 'ok';
  } catch (e) { return 'ERR ' + (e.stack || e); }
};
window.flushSends = async () => { try { await Promise.all(inflight); return 'ok'; } catch (e) { return 'ERR ' + e; } };
window.__info = () => ({ W, H, scenes: FILM.scenes.map((s) => [s.id, s.start, s.end, sceneScale(s)]), cues: FILM.cues.length });
init().then(() => { window.__ready = true; }).catch((e) => { window.__error = String(e.stack || e); });

// ---- benchmark: true-synchronous full frame (render + pack + full readback), returns ms
window.__benchFrame = (f) => { const b = new Uint8Array(BYTES); const t = performance.now(); renderFrame(f / FPS, f); readOut(f, b); return performance.now() - t; };
