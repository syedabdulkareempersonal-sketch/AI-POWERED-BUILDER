/*
 * Signed distance field of the person matte, built once on the CPU (exact
 * Euclidean distance transform, Felzenszwalb & Huttenlocher). The particle
 * simulation reads it to push free particles off the figure while it forms.
 */
import { COMPOSITION, WORLD_PER_PX } from '../config.js';

const INF = 1e20;

function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/** squared distance from every cell to the nearest cell where `seed` is true */
function edt2d(seed, w, h) {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const grid = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) grid[i] = seed[i] ? 0 : INF;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
  return grid;
}

/**
 * @param {HTMLImageElement} img   person matte (white = person)
 * @param {number} range           world units encoded on each side of the boundary
 * @returns {{data: Uint8Array, width: number, height: number, range: number}}
 */
export function buildPersonSDF(img, range = 0.16, width = 340) {
  const height = Math.round((width * COMPOSITION.height) / COMPOSITION.width);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  const inside = new Uint8Array(width * height);
  const outside = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const v = px[i * 4] > 127;
    inside[i] = v ? 1 : 0;
    outside[i] = v ? 0 : 1;
  }
  const dToInside = edt2d(inside, width, height);
  const dToOutside = edt2d(outside, width, height);
  const cellWorld = (COMPOSITION.width / width) * WORLD_PER_PX;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    // negative inside the figure
    const sd = (inside[i] ? -Math.sqrt(dToOutside[i]) + 0.5 : Math.sqrt(dToInside[i]) - 0.5) * cellWorld;
    const v = Math.max(0, Math.min(255, Math.round((0.5 - sd / (2 * range)) * 255)));
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height, range };
}
