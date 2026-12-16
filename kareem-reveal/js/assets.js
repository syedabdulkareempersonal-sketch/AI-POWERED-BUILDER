/*
 * Asset loading: geometry/calibration metadata, the reference frame, the letter
 * signed-distance and height atlases, the letters' glass (the reference's own, hidden
 * parts rebuilt) with its ownership map, mattes and the particle target records.
 */
import { refToWorld } from './config.js';

const BASE = new URL('../assets/', import.meta.url);

function url(file) {
  return new URL(file, BASE).href;
}

function loadImage(file, onProgress) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      onProgress && onProgress();
      resolve(img);
    };
    img.onerror = () => reject(new Error('failed to load ' + file));
    img.src = url(file);
  });
}

async function fetchBuffer(file, onBytes) {
  const res = await fetch(url(file));
  if (!res.ok) throw new Error(`failed to load ${file}: ${res.status}`);
  if (!res.body || !onBytes) return res.arrayBuffer();
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got, total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out.buffer;
}

async function webpSupported() {
  if (typeof document === 'undefined') return false;
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.toDataURL('image/webp').startsWith('data:image/webp');
}

/**
 * Decode particle records into flat typed arrays (world units).
 *  target  Float32Array(n*2)   picture-plane target
 *  spawn   Float32Array(n*2)   emergence point on the typography
 *  color   Uint8Array(n*4)     sRGB colour + luminance
 *  info    Float32Array(n*4)   stage, rank (0..1), letter index, spawn normal angle (rad)
 */
export function decodeParticles(buffer, scale = 8, limit = Infinity) {
  const stride = 16;
  const total = Math.floor(buffer.byteLength / stride);
  const n = Math.min(total, limit);
  const dv = new DataView(buffer);
  const target = new Float32Array(n * 2);
  const spawn = new Float32Array(n * 2);
  const color = new Uint8Array(n * 4);
  const info = new Float32Array(n * 4);
  const stageCounts = new Array(7).fill(0);
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    const [tx, ty] = refToWorld(dv.getUint16(o, true) / scale, dv.getUint16(o + 2, true) / scale);
    const [sx, sy] = refToWorld(dv.getUint16(o + 4, true) / scale, dv.getUint16(o + 6, true) / scale);
    target[i * 2] = tx;
    target[i * 2 + 1] = ty;
    spawn[i * 2] = sx;
    spawn[i * 2 + 1] = sy;
    color[i * 4] = dv.getUint8(o + 8);
    color[i * 4 + 1] = dv.getUint8(o + 9);
    color[i * 4 + 2] = dv.getUint8(o + 10);
    color[i * 4 + 3] = dv.getUint8(o + 15);
    const stage = dv.getUint8(o + 11);
    info[i * 4] = stage;
    info[i * 4 + 1] = dv.getUint8(o + 12) / 255;
    info[i * 4 + 2] = dv.getUint8(o + 13);
    info[i * 4 + 3] = (dv.getUint8(o + 14) / 255) * Math.PI * 2;
    stageCounts[stage]++;
  }
  return { count: n, target, spawn, color, info, stageCounts };
}

/**
 * Load everything a tier needs.
 * @param {'hi'|'lo'|'cv'} particleTier
 * @param {(fraction:number)=>void} onProgress
 */
export async function loadAssets(particleTier, onProgress = () => {}) {
  const metaRes = await fetch(url('meta.json'));
  if (!metaRes.ok) throw new Error('failed to load meta.json');
  const meta = await metaRes.json();
  const pinfo = meta.particles[particleTier];
  const useWebp = await webpSupported();

  // progress: images count as fixed weights, the particle file by bytes
  const weights = { images: 0.45, particles: 0.55 };
  let imagesDone = 0;
  const imageCount = 7;
  let particleFrac = 0;
  const report = () => onProgress(Math.min(1, (imagesDone / imageCount) * weights.images + particleFrac * weights.particles));
  const imgDone = () => {
    imagesDone++;
    report();
  };

  const [reference, atlas, heightAtlas, glass, glassAux, personMask, lettersMask, pbuf] = await Promise.all([
    loadImage(useWebp ? meta.reference.file : meta.reference.fallback, imgDone),
    loadImage(meta.atlas.file, imgDone),
    loadImage(meta.atlas.heightFile, imgDone),
    loadImage(useWebp ? meta.glass.file : meta.glass.fallback, imgDone),
    loadImage(meta.glass.aux, imgDone),
    loadImage(meta.personMask.file, imgDone),
    loadImage(meta.lettersMask.file, imgDone),
    fetchBuffer(pinfo.file, (got, total) => {
      particleFrac = total ? got / total : Math.min(0.95, got / (pinfo.count * pinfo.stride));
      report();
    }),
  ]);
  particleFrac = 1;
  report();
  const particles = decodeParticles(pbuf, meta.positionScale || 8);
  particles.step = pinfo.step;
  return { meta, reference, atlas, heightAtlas, glass, glassAux, personMask, lettersMask, particles };
}
