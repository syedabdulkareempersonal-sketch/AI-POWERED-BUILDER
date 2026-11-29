// Typography: font loading and cinematic text primitives for Canvas2D (drawn at output resolution).
const FONTS = [
  ['Cinzel', 'cinzel/files/cinzel-latin-400-normal.woff2', '400'],
  ['Cinzel', 'cinzel/files/cinzel-latin-600-normal.woff2', '600'],
  ['Cinzel', 'cinzel/files/cinzel-latin-700-normal.woff2', '700'],
  ['Cinzel', 'cinzel/files/cinzel-latin-900-normal.woff2', '900'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-300-normal.woff2', '300'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2', '400'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2', '500'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2', '600'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-300-italic.woff2', '300', 'italic'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-400-italic.woff2', '400', 'italic'],
  ['Cormorant', 'cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2', '500', 'italic'],
  ['Marcellus', 'marcellus/files/marcellus-latin-400-normal.woff2', '400'],
  ['Amiri', 'amiri/files/amiri-arabic-400-normal.woff2', '400'],
  ['Amiri', 'amiri/files/amiri-arabic-700-normal.woff2', '700'],
  ['Amiri', 'amiri/files/amiri-latin-400-normal.woff2', '400'],
  ['Nastaliq', 'noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-400-normal.woff2', '400'],
  ['Nastaliq', 'noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-600-normal.woff2', '600'],
  ['Nastaliq', 'noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-700-normal.woff2', '700'],
  ['Naskh', 'noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2', '400'],
  ['Naskh', 'noto-naskh-arabic/files/noto-naskh-arabic-arabic-700-normal.woff2', '700'],
  ['ReemKufi', 'reem-kufi/files/reem-kufi-arabic-400-normal.woff2', '400'],
  ['ReemKufi', 'reem-kufi/files/reem-kufi-arabic-700-normal.woff2', '700'],
  ['ReemKufi', 'reem-kufi/files/reem-kufi-latin-400-normal.woff2', '400'],
  ['ElMessiri', 'el-messiri/files/el-messiri-arabic-400-normal.woff2', '400'],
  ['ElMessiri', 'el-messiri/files/el-messiri-arabic-700-normal.woff2', '700'],
  ['ArefRuqaa', 'aref-ruqaa/files/aref-ruqaa-arabic-400-normal.woff2', '400'],
  ['ArefRuqaa', 'aref-ruqaa/files/aref-ruqaa-arabic-700-normal.woff2', '700'],
];

export async function loadFonts() {
  const loaded = await Promise.all(FONTS.map(async ([fam, file, weight, style]) => {
    try {
      const f = new FontFace(fam, `url(/fonts/${file})`, { weight, style: style || 'normal' });
      await f.load(); document.fonts.add(f); return null;
    } catch (e) { return fam + ' ' + file + ': ' + e; }
  }));
  const bad = loaded.filter(Boolean);
  if (bad.length) throw new Error('font load failed: ' + bad.join('; '));
  await document.fonts.ready;
}

export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const expoOut = (x) => { x = clamp01(x); return x === 1 ? 1 : 1 - Math.pow(2, -10 * x); };

// fade envelope: in over a, hold, out over b (in seconds), relative to local time lt and duration d
export function env(lt, d, a = 0.6, b = 0.6) { return Math.min(smooth(lt / a), smooth((d - lt) / b)); }

export const GOLD = ['#fff4d6', '#f2d48f', '#d4a656', '#a87a34', '#f6dc9c'];

export function goldFill(ctx, x0, y0, x1, y1, sheen = -1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0.0, '#fbe7b5'); g.addColorStop(0.35, '#e8c27a'); g.addColorStop(0.55, '#c9974a');
  g.addColorStop(0.75, '#e9c886'); g.addColorStop(1.0, '#a9793a');
  return g;
}

// Cheap gaussian-looking blur: rasterise the glyph small, then upscale with smoothing (no ctx.filter).
const gcan = document.createElement('canvas');
const gctx = gcan.getContext('2d', { willReadFrequently: true });
function blurGlyph(ctx, ch, cx, by, w, o, fill, blur, alpha, sc) {
  const size = o.size || parseFloat(/(\d+(?:\.\d+)?)px/.exec(o.font)[1]);
  const s = Math.max(0.06, Math.min(1, 2.2 / blur));          // downscale factor
  const pad = blur * 1.5 + size * 0.1;
  const bw = w + pad * 2, bh = size * 1.6 + pad * 2;
  const sw = Math.max(2, Math.ceil(bw * s)), sh = Math.max(2, Math.ceil(bh * s));
  if (gcan.width < sw || gcan.height < sh) { gcan.width = Math.max(sw, gcan.width); gcan.height = Math.max(sh, gcan.height); }
  gctx.setTransform(1, 0, 0, 1, 0, 0); gctx.clearRect(0, 0, sw + 2, sh + 2);
  gctx.setTransform(s, 0, 0, s, 0, 0);
  gctx.font = o.font; gctx.textBaseline = o.baseline || 'alphabetic'; gctx.textAlign = 'left';
  gctx.fillStyle = typeof fill === 'string' ? fill : (o.blurColor || '#f3d9a0');
  gctx.fillText(ch, pad, pad + size * 1.15);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.translate(cx, by); ctx.scale(sc, sc);
  ctx.drawImage(gcan, 0, 0, sw, sh, -w / 2 - pad, -(pad + size * 1.15), sw / s, sh / s);
  ctx.restore();
}

// Draw string glyph-by-glyph with staggered reveal (Latin scripts only).
// opts: font, size(px), x, y, align('center'|'left'|'right'), tracking(px), color|fill, stagger(s), dur(s),
//       rise(px), blur(px), glow(px), glowColor, alpha, order('ltr'|'center')
export function charsReveal(ctx, str, lt, o) {
  ctx.font = o.font;
  const track = o.tracking || 0;
  const chars = [...str];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1);
  let x = o.align === 'left' ? o.x : o.align === 'right' ? o.x - total : o.x - total / 2;
  ctx.textBaseline = o.baseline || 'alphabetic';
  ctx.textAlign = 'left';
  const n = chars.length, mid = (n - 1) / 2;
  const fill = o.fill || o.color || '#fff';
  for (let i = 0; i < n; i++) {
    const order = o.order === 'center' ? Math.abs(i - mid) : o.order === 'rtl' ? n - 1 - i : i;
    const k = o.dur ? easeOut((lt - order * (o.stagger || 0.04)) / o.dur) : 1;
    const a = k * (o.alpha ?? 1);
    if (a > 0.003 && chars[i] !== ' ') {
      const blur = (o.blur || 0) * (1 - k);
      const yy = o.y + (o.rise || 0) * (1 - k);
      const sc = o.scaleFrom ? o.scaleFrom + (1 - o.scaleFrom) * k : 1;
      const f = typeof fill === 'function' ? fill(ctx, -widths[i] / 2, 0) : fill;
      if (blur > 1) {
        blurGlyph(ctx, chars[i], x + widths[i] / 2, yy, widths[i], o, f, blur, a, sc);
      } else {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(x + widths[i] / 2, yy);
        ctx.scale(sc, sc);
        if (o.glow) { ctx.shadowColor = o.glowColor || 'rgba(255,210,140,0.8)'; ctx.shadowBlur = o.glow; }
        ctx.fillStyle = f;
        ctx.fillText(chars[i], -widths[i] / 2, 0);
        ctx.restore();
      }
    }
    x += widths[i] + track;
  }
  return total;
}

// Whole-line text with a soft directional wipe reveal (safe for connected scripts such as Urdu/Arabic).
// dir: 'rtl' wipes from right to left, 'ltr' left to right, 'up' from bottom.
const scratch = document.createElement('canvas');
const sctx = scratch.getContext('2d');
export function wipeText(ctx, str, lt, o) {
  ctx.font = o.font;
  ctx.direction = o.rtl ? 'rtl' : 'ltr';
  const ws = `${(o.wordSpacing ?? (o.rtl ? o.size * 0.14 : 0)).toFixed(1)}px`;
  ctx.wordSpacing = ws;
  const m = ctx.measureText(str);
  ctx.wordSpacing = '0px';
  const tw = m.width;
  const asc = m.actualBoundingBoxAscent, desc = m.actualBoundingBoxDescent;
  const pad = Math.ceil(Math.max(o.glow || 0, o.halo ? o.size * 0.35 : 0) * 2 + o.size * 0.4);
  const cw = Math.ceil(tw + pad * 2), ch = Math.ceil(asc + desc + pad * 2);
  if (scratch.width < cw || scratch.height < ch) { scratch.width = Math.max(cw, scratch.width); scratch.height = Math.max(ch, scratch.height); }
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, scratch.width, scratch.height);
  sctx.font = o.font; sctx.direction = o.rtl ? 'rtl' : 'ltr'; sctx.wordSpacing = ws;
  sctx.textBaseline = 'alphabetic'; sctx.textAlign = 'left';
  const bx = pad, by = pad + asc;
  sctx.fillStyle = o.fill ? (typeof o.fill === 'function' ? o.fill(sctx, bx, by - asc, bx + tw, by + desc) : o.fill) : '#fff';
  const put = () => { if (o.rtl) { sctx.textAlign = 'right'; sctx.fillText(str, bx + tw, by); } else { sctx.textAlign = 'left'; sctx.fillText(str, bx, by); } };
  if (o.halo) { sctx.shadowColor = `rgba(0,0,0,${o.halo})`; sctx.shadowBlur = o.size * 0.35; put(); }
  if (o.glow) { sctx.shadowColor = o.glowColor || 'rgba(255,200,120,0.85)'; sctx.shadowBlur = o.glow; }
  put();
  sctx.shadowBlur = 0;
  // reveal mask
  const k = o.dur ? clamp01(lt / o.dur) : 1;
  if (k < 1) {
    sctx.globalCompositeOperation = 'destination-in';
    const soft = cw * (o.soft || 0.25);
    let g;
    if (o.dirWipe === 'up') {
      const yEdge = ch + soft - (ch + 2 * soft) * easeOut(k);
      g = sctx.createLinearGradient(0, yEdge + soft, 0, yEdge - soft);
    } else if (o.rtl || o.dirWipe === 'rtl') {
      const xEdge = cw + soft - (cw + 2 * soft) * easeInOut(k);
      g = sctx.createLinearGradient(xEdge - soft, 0, xEdge + soft, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    } else {
      const xEdge = -soft + (cw + 2 * soft) * easeInOut(k);
      g = sctx.createLinearGradient(xEdge - soft, 0, xEdge + soft, 0);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    }
    if (o.dirWipe === 'up') { g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    sctx.fillStyle = g; sctx.fillRect(0, 0, cw, ch);
    sctx.globalCompositeOperation = 'source-over';
  }
  // place
  let x = o.align === 'left' ? o.x : o.align === 'right' ? o.x - tw : o.x - tw / 2;
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  const sc = o.scale || 1;
  ctx.translate(x + tw / 2, o.y);
  ctx.scale(sc, sc);
  ctx.drawImage(scratch, 0, 0, cw, ch, -tw / 2 - pad, -asc - pad, cw, ch);
  ctx.restore();
  return tw;
}

// Moving specular sheen over already-drawn text region (call right after drawing, inside save/restore).
export function sheen(ctx, x0, y0, w, h, k, strength = 0.6) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const cx = x0 - w * 0.3 + (w * 1.6) * k;
  const g = ctx.createLinearGradient(cx - w * 0.12, y0, cx + w * 0.12, y0 + h);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,250,235,${strength})`); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h);
  ctx.restore();
}

// thin ornamental rule with diamond centre, drawn growing from centre
export function ornamentRule(ctx, cx, cy, halfW, k, color = 'rgba(233,200,130,0.9)', lw = 2) {
  const w = halfW * easeInOut(k);
  if (w < 1) return;
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = lw;
  const g = ctx.createLinearGradient(cx - w, 0, cx + w, 0);
  g.addColorStop(0, 'rgba(233,200,130,0)'); g.addColorStop(0.5, color); g.addColorStop(1, 'rgba(233,200,130,0)');
  ctx.strokeStyle = g;
  ctx.beginPath(); ctx.moveTo(cx - w, cy); ctx.lineTo(cx - lw * 8, cy); ctx.moveTo(cx + lw * 8, cy); ctx.lineTo(cx + w, cy); ctx.stroke();
  const d = lw * 4 * smooth(k * 2);
  ctx.beginPath(); ctx.moveTo(cx, cy - d); ctx.lineTo(cx + d, cy); ctx.lineTo(cx, cy + d); ctx.lineTo(cx - d, cy); ctx.closePath(); ctx.fill();
  ctx.restore();
}

// Render a line of text (any script) into an offscreen canvas and return {can, w, h, ox, oy}:
// (ox, oy) is where the text baseline-start sits inside the canvas.
const rcan = [document.createElement('canvas'), document.createElement('canvas'), document.createElement('canvas')];
export function rasterText(str, o, slot = 0, scale = 1) {
  const c = rcan[slot], x = c.getContext('2d');
  x.font = o.font; x.direction = o.rtl ? 'rtl' : 'ltr';
  x.wordSpacing = `${(o.wordSpacing ?? (o.rtl ? o.size * 0.14 : 0)).toFixed(1)}px`;
  const m = x.measureText(str);
  const pad = Math.ceil(o.size * 0.5 + (o.glow || 0) * 2);
  const w = Math.ceil((m.width + pad * 2) * scale), h = Math.ceil((m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + pad * 2) * scale);
  if (c.width < w || c.height < h) { c.width = Math.max(w, c.width); c.height = Math.max(h, c.height); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
  x.setTransform(scale, 0, 0, scale, 0, 0);
  x.font = o.font; x.direction = o.rtl ? 'rtl' : 'ltr'; x.textBaseline = 'alphabetic';
  x.wordSpacing = `${(o.wordSpacing ?? (o.rtl ? o.size * 0.14 : 0)).toFixed(1)}px`;
  x.fillStyle = typeof o.fill === 'function' ? o.fill(x, pad, pad, pad + m.width, pad + m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) : (o.fill || '#fff');
  if (o.glow) { x.shadowColor = o.glowColor || 'rgba(255,200,120,0.8)'; x.shadowBlur = o.glow; }
  const by = pad + m.actualBoundingBoxAscent;
  if (o.rtl) { x.textAlign = 'right'; x.fillText(str, pad + m.width, by); } else { x.textAlign = 'left'; x.fillText(str, pad, by); }
  x.shadowBlur = 0;
  return { can: c, w, h, tw: m.width, asc: m.actualBoundingBoxAscent, pad, scale };
}

// Soft-focus text (cheap blur by downscale/upscale). blur in px at output res.
export function softText(ctx, str, o, blur) {
  const s = Math.max(0.05, Math.min(1, 2.4 / Math.max(blur, 0.01)));
  const r = rasterText(str, o, 1, s);
  const x = o.align === 'left' ? o.x : o.align === 'right' ? o.x - r.tw : o.x - r.tw / 2;
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const sc = o.scale || 1;
  ctx.translate(x + r.tw / 2, o.y); ctx.scale(sc, sc);
  ctx.drawImage(r.can, 0, 0, r.w, r.h, -r.tw / 2 - r.pad, -r.asc - r.pad, r.w / s, r.h / s);
  ctx.restore();
}

// Distorted / glitched text: horizontal slices displaced by a wave, with red/blue chromatic fringes.
export function glitchText(ctx, str, o, amt, t) {
  const rr = rasterText(str, { ...o, fill: 'rgb(255,70,50)', glow: 0 }, 0, 1);
  const rb = rasterText(str, { ...o, fill: 'rgb(60,150,255)', glow: 0 }, 1, 1);
  const r = rasterText(str, o, 2, 1);
  const x0 = (o.align === 'left' ? o.x : o.align === 'right' ? o.x - r.tw : o.x - r.tw / 2) - r.pad;
  const y0 = o.y - r.asc - r.pad;
  const n = 22, sh = r.h / n;
  const fr = Math.min(1, amt / (o.size * 0.04));
  ctx.save();
  const layers = [[rr, -amt * 0.45, 0.55 * fr, 'lighter'], [rb, amt * 0.45, 0.55 * fr, 'lighter'], [r, 0, 1, 'source-over']];
  for (const [img, dxc, a, op] of layers) {
    if (a <= 0.01) continue;
    ctx.globalCompositeOperation = op; ctx.globalAlpha = (o.alpha ?? 1) * a;
    for (let i = 0; i < n; i++) {
      const jump = Math.sin(i * 12.9898 + Math.floor(t * 10) * 4.1) > 0.6 ? 1.8 : 0.5;
      const dx = Math.sin(i * 0.9 + t * 7.0) * amt * jump;
      ctx.drawImage(img.can, 0, i * sh, img.w, sh, x0 + dx + dxc, y0 + i * sh, img.w, sh);
    }
  }
  ctx.restore();
}

// Small 8-point star ornament (two rotated squares), filled
export function star8(ctx, cx, cy, r, fill, rot = 0) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; const rr = i % 2 ? r * 0.62 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill(); ctx.restore();
}
