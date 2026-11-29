// Typography timeline for DEEN VS DUNIYA.
// Every string here is a word or phrase actually spoken in the voice-over (Urdu shown in Urdu script with
// standard spelling; English words the speaker says shown in Latin; Latin small caps = transliteration).
// Times are FILM seconds (VO time + 4.00).
import { charsReveal, wipeText, smooth, easeOut, easeInOut, clamp01, ornamentRule, softText, glitchText, star8, sheen, rasterText } from './text.js';

export const OFF = 4.0;
const V = (v) => +(v + OFF).toFixed(3);

// ---------- palette
const FILL = {
  gold: (c, x0, y0, x1, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#fff3d6'); g.addColorStop(0.42, '#f0cf8c'); g.addColorStop(0.78, '#cf9f58'); g.addColorStop(1, '#b0823f'); return g; },
  ivory: (c, x0, y0, x1, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#fffaf0'); g.addColorStop(1, '#e9dcc2'); return g; },
  cool: (c, x0, y0, x1, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#f4f8ff'); g.addColorStop(1, '#a9c3e2'); return g; },
  hot: (c, x0, y0, x1, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#ffe6b0'); g.addColorStop(1, '#f0b65e'); return g; },
};
const GLOW = { gold: 'rgba(255,186,96,0.55)', ivory: 'rgba(255,228,180,0.42)', cool: 'rgba(140,185,255,0.50)', hot: 'rgba(255,200,110,0.8)' };
const LATIN_FILL = { gold: '#e9c98b', ivory: '#efe6d4', cool: '#c3d6ee', hot: '#fff0cc' };
const charGold = (ctx) => { const g = ctx.createLinearGradient(0, -ctx.__px * 0.75, 0, ctx.__px * 0.05); g.addColorStop(0, '#fff2d2'); g.addColorStop(0.5, '#ecc77f'); g.addColorStop(1, '#b8873f'); return g; };

// ---------- generic factories
// Urdu / Arabic line, right-to-left light-wipe reveal.
function U(text, tIn, tOut, o = {}) {
  const lead = o.lead ?? 0.12;
  return {
    t0: tIn - lead, t1: tOut, text,
    draw(ctx, lt, d, t, W, H) {
      const size = (o.size ?? 0.062) * H;
      const exitDur = o.exit ?? 0.45;
      let a = smooth((d - lt) / exitDur) * (o.alpha ?? 1);
      if (o.fadeIn) a *= smooth(lt / o.fadeIn);
      if (a <= 0.003) return;
      const life = clamp01(lt / Math.max(d, 0.001));
      let x = o.x ?? 0.5, y = o.y ?? 0.84;
      if (o.path) [x, y] = o.path(t);
      const drift = (o.drift ?? 0.006) * life;
      const scale = (o.scale0 ?? 1) * (1 + (o.push ?? 0.02) * life);
      const color = o.color || 'ivory';
      const font = `${o.weight || 400} ${size}px ${o.font || 'Nastaliq'}`;
      if (o.blur) {
        softText(ctx, text, { font, size, x: x * W, y: (y - drift) * H, rtl: true, fill: FILL[color], glow: size * 0.12, glowColor: GLOW[color], alpha: a, scale }, typeof o.blur === 'function' ? o.blur(t) * H : o.blur * H);
      } else {
        wipeText(ctx, text, lt, { font, size, x: x * W, y: (y - drift) * H, rtl: true, dur: o.dur ?? 0.6, fill: FILL[color], glow: size * (o.glow ?? 0.16),
          glowColor: GLOW[color], alpha: a, scale, soft: 0.28, halo: o.halo ?? 0.42 });
      }
      if (o.sub) {
        const sl = lt - (o.subDelay ?? 0.35);
        if (sl > 0) {
          const ss = (o.subSize ?? 0.021) * H;
          ctx.__px = ss;
          charsReveal(ctx, o.sub, sl, { font: `500 ${ss}px Cinzel`, size: ss, x: x * W, y: (y - drift) * H + size * (o.subGap ?? 0.66), tracking: ss * 0.42,
            fill: LATIN_FILL[color], stagger: 0.03, dur: 0.5, rise: ss * 0.3, alpha: a * 0.9, order: 'center' });
        }
      }
    },
  };
}

// Latin caps line with per-letter reveal.
function L(text, tIn, tOut, o = {}) {
  const lead = o.lead ?? 0.08;
  return {
    t0: tIn - lead, t1: tOut, text,
    draw(ctx, lt, d, t, W, H) {
      const size = (o.size ?? 0.04) * H;
      const a = smooth((d - lt) / (o.exit ?? 0.45)) * (o.alpha ?? 1);
      if (a <= 0.003) return;
      const life = clamp01(lt / Math.max(d, 0.001));
      const color = o.color || 'gold';
      ctx.__px = size;
      const track = size * (o.track ?? 0.32) * (1 + (o.trackGrow ?? 0.06) * life);
      let x = o.x ?? 0.5, y = o.y ?? 0.84;
      if (o.path) [x, y] = o.path(t);
      charsReveal(ctx, text, lt, { font: `${o.weight || 600} ${size}px Cinzel`, size, x: x * W, y: (y - 0.004 * life) * H, tracking: track,
        fill: color === 'gold' ? charGold : LATIN_FILL[color], stagger: o.stagger ?? 0.035, dur: o.dur ?? 0.55, rise: size * 0.25, blur: size * 0.25,
        glow: size * 0.35, glowColor: GLOW[color], alpha: a, order: o.order || 'center', align: o.align });
    },
  };
}

// Verdict "stamp": word lands with a quick scale-down, a flash and a thin frame.
function STAMP(text, tIn, tOut, o = {}) {
  return {
    t0: tIn - 0.04, t1: tOut, text,
    draw(ctx, lt, d, t, W, H) {
      const size = (o.size ?? 0.1) * H;
      const k = easeOut(lt / 0.22);
      const a = Math.min(smooth(lt / 0.08), smooth((d - lt) / 0.35));
      if (a <= 0.003) return;
      const color = o.color || 'gold';
      const x = (o.x ?? 0.5) * W, y = (o.y ?? 0.2) * H;
      const scale = 1.28 - 0.28 * k;
      const flash = Math.max(0, 1 - lt / 0.35);
      wipeText(ctx, text, 99, { font: `700 ${size}px Nastaliq`, size, x, y, rtl: true, fill: FILL[color], glow: size * (0.18 + 0.5 * flash),
        glowColor: GLOW[color], alpha: a, scale, halo: 0.45 });
      if (o.sub) {
        const ss = 0.02 * H; ctx.__px = ss;
        charsReveal(ctx, o.sub, lt - 0.12, { font: `600 ${ss}px Cinzel`, size: ss, x, y: y + size * 0.5, tracking: ss * 0.55, fill: LATIN_FILL[color],
          stagger: 0.02, dur: 0.35, alpha: a * 0.9, order: 'center' });
      }
    },
  };
}

// ---------- special cues
const titleCue = {
  t0: 0.55, t1: 4.65, text: 'DEEN VS DUNIYA',
  draw(ctx, lt, d, t, W, H) {
    const size = 0.07 * H; ctx.__px = size;
    const out = clamp01((t - 3.95) / 0.7);
    const a = 1 - smooth(out);
    if (a <= 0.003) return;
    const y = (0.82 - 0.03 * easeInOut(out)) * H;
    const track = size * (0.42 + 0.25 * easeOut(lt / 3.4) + 0.4 * easeInOut(out));
    const w = charsReveal(ctx, 'DEEN VS DUNIYA', lt, { font: `600 ${size}px Cinzel`, size, x: W / 2, y, tracking: track, fill: charGold,
      stagger: 0.075, dur: 1.0, rise: size * 0.15, blur: size * 0.35, glow: size * 0.45, glowColor: 'rgba(255,186,96,0.5)', alpha: a, order: 'center' });
    ornamentRule(ctx, W / 2, y + size * 0.62, w * 0.55, clamp01((lt - 0.9) / 1.2) * a, `rgba(236,200,130,${0.85 * a})`, Math.max(1, H * 0.0012));
    if (lt > 2.4 && lt < 4.0) { ctx.save(); ctx.globalAlpha = a; sheen(ctx, W / 2 - w / 2, y - size, w, size * 1.3, (lt - 2.4) / 1.4, 0.35); ctx.restore(); }
  },
};

// Medallion halves: words ride with the halves as they separate (7.08 -> 8.6)
function halfPath(side) {
  return (t) => {
    const k = easeInOut((t - 7.08) / 1.52);
    return side > 0 ? [0.585 + 0.2 * k, 0.47] : [0.415 - 0.2 * k, 0.47];
  };
}

// غلط — impact word with shake
const ghalatCue = {
  t0: V(16.12) - 0.03, t1: V(16.12) + 2.0, text: 'غلط ہے',
  draw(ctx, lt, d, t, W, H) {
    const size = 0.15 * H;
    const k = easeOut(lt / 0.16);
    const a = Math.min(smooth(lt / 0.05), smooth((d - lt) / 0.5));
    const shake = Math.max(0, 1 - lt / 0.5);
    const sx = Math.sin(lt * 83) * shake * H * 0.008, sy = Math.cos(lt * 71) * shake * H * 0.006;
    wipeText(ctx, 'غلط ہے', 99, { font: `700 ${size}px Nastaliq`, size, x: W / 2 + sx, y: 0.84 * H + sy, rtl: true, fill: FILL.hot,
      glow: size * (0.2 + 0.6 * shake), glowColor: GLOW.hot, alpha: a, scale: 1.45 - 0.45 * k, halo: 0.6 });
  },
};

// خلا — huge word sinking into the void
const khalaCue = {
  t0: V(26.80) - 0.1, t1: 33.45, text: 'خلا',
  draw(ctx, lt, d, t, W, H) {
    const size = 0.30 * H;
    const life = clamp01(lt / d);
    const a = Math.min(smooth(lt / 0.9), smooth((d - lt) / 1.4)) * 0.92;
    const y = (0.60 + 0.05 * easeInOut(life)) * H;
    const scale = 1.06 - 0.14 * easeInOut(life);
    const blur = 0.002 + 0.012 * smooth((life - 0.45) / 0.55);
    softText(ctx, 'خلا', { font: `700 ${size}px Nastaliq`, size, x: W / 2, y, rtl: true, fill: FILL.ivory, glow: size * 0.08, glowColor: 'rgba(180,200,255,0.35)', alpha: a, scale }, blur * H);
    const ss = 0.022 * H; ctx.__px = ss;
    charsReveal(ctx, 'KHALA', lt - 0.5, { font: `500 ${ss}px Cinzel`, size: ss, x: W / 2, y: y + size * 0.32, tracking: ss * (0.9 + 0.4 * life), fill: '#c9d4e6',
      stagger: 0.05, dur: 0.6, alpha: a * 0.8, order: 'center' });
  },
};

// GAP — measuring line across the chasm
const gapCue = {
  t0: V(37.70), t1: 44.35, text: 'GAP',
  draw(ctx, lt, d, t, W, H) {
    const a = smooth((d - lt) / 0.5);
    const k = easeInOut(lt / 0.75);
    const cy = 0.535 * H, half = 0.14 * W * k, lw = Math.max(1.5, H * 0.0016);
    ctx.save(); ctx.globalAlpha = a * 0.95;
    ctx.strokeStyle = '#f1d9a6'; ctx.lineWidth = lw; ctx.shadowColor = 'rgba(255,190,110,0.8)'; ctx.shadowBlur = H * 0.008;
    ctx.beginPath(); ctx.moveTo(W / 2 - half, cy); ctx.lineTo(W / 2 + half, cy); ctx.stroke();
    const tick = H * 0.018 * smooth((lt - 0.6) / 0.25);
    if (tick > 0) { ctx.beginPath(); ctx.moveTo(W / 2 - half, cy - tick); ctx.lineTo(W / 2 - half, cy + tick); ctx.moveTo(W / 2 + half, cy - tick); ctx.lineTo(W / 2 + half, cy + tick); ctx.stroke(); }
    ctx.restore();
    const size = 0.085 * H; ctx.__px = size;
    charsReveal(ctx, 'GAP', t - V(38.06) + 0.06, { font: `600 ${size}px Cinzel`, size, x: W / 2, y: cy - H * 0.035, tracking: size * (0.6 + 0.25 * clamp01(lt / d)),
      fill: charGold, stagger: 0.07, dur: 0.5, rise: size * 0.2, blur: size * 0.3, glow: size * 0.4, glowColor: GLOW.gold, alpha: a, order: 'center' });
  },
};

// COLLABORATE — the two halves of the word drift apart and never join
const collabCue = {
  t0: V(83.68) - 0.1, t1: 90.05, text: 'COLLABORATE',
  draw(ctx, lt, d, t, W, H) {
    const size = 0.064 * H; ctx.__px = size;
    const a = Math.min(smooth(lt / 0.3), smooth((d - lt) / 0.5));
    const gap = W * (0.006 + 0.05 * easeInOut((lt - 0.45) / 1.6));
    const flick = 0.82 + 0.18 * Math.sin(t * 31) * Math.sin(t * 13.7);
    const o = { font: `600 ${size}px Cinzel`, size, tracking: size * 0.34, stagger: 0.03, dur: 0.45, rise: size * 0.2, blur: size * 0.25, glow: size * 0.35 };
    charsReveal(ctx, 'COLLAB', lt, { ...o, x: W / 2 - gap, y: 0.505 * H, align: 'right', fill: LATIN_FILL.cool, glowColor: GLOW.cool, alpha: a * flick, order: 'ltr' });
    charsReveal(ctx, 'ORATE', lt, { ...o, x: W / 2 + gap, y: 0.505 * H, align: 'left', fill: charGold, glowColor: GLOW.gold, alpha: a * (1.64 - flick), order: 'ltr' });
  },
};

// distorted words seen through the other side's glass
function GLITCH(text, tIn, tOut, o) {
  return {
    t0: tIn - 0.1, t1: tOut, text,
    draw(ctx, lt, d, t, W, H) {
      const size = o.size * H;
      const a = Math.min(smooth(lt / 0.25), smooth((d - lt) / 0.45));
      const amt = H * (0.004 + 0.022 * Math.exp(-lt * 2.2)) * (0.7 + 0.3 * Math.sin(t * 5));
      const font = o.latin ? `600 ${size}px Cinzel` : `700 ${size}px Nastaliq`;
      glitchText(ctx, text, { font, size, x: o.x * W, y: o.y * H, rtl: !o.latin, fill: FILL[o.color], glow: size * 0.12, glowColor: GLOW[o.color], alpha: a }, amt, t);
    },
  };
}

// refrain seal "یہ دین بتاتا ہے" with a small star
function SEAL(text, tIn, tOut) {
  return {
    t0: tIn - 0.1, t1: tOut, text,
    draw(ctx, lt, d, t, W, H) {
      const size = 0.046 * H;
      const a = Math.min(smooth(lt / 0.3), smooth((d - lt) / 0.4));
      const y = 0.915 * H;
      const w = wipeText(ctx, text, lt, { font: `400 ${size}px Nastaliq`, size, x: W / 2, y, rtl: true, dur: 0.5, fill: FILL.gold, glow: size * 0.2, glowColor: GLOW.gold, alpha: a, halo: 0.4 });
      const k = easeOut(lt / 0.5);
      star8(ctx, W / 2 + w / 2 + size * 0.8, y - size * 0.3, size * 0.3 * k, `rgba(240,205,140,${a})`, lt * 0.6);
      star8(ctx, W / 2 - w / 2 - size * 0.8, y - size * 0.3, size * 0.3 * k, `rgba(240,205,140,${a})`, -lt * 0.6);
    },
  };
}

// closing title: DEEN VS DUNIYA -> the VS dissolves, DEEN · DUNIYA come together
const endTitle = {
  t0: 168.3, t1: 172.0, text: 'DEEN VS DUNIYA',
  draw(ctx, lt, d, t, W, H) {
    const size = 0.066 * H; ctx.__px = size;
    const a = smooth(lt / 0.9);
    const y = 0.83 * H;
    const merge = easeInOut((t - 169.7) / 1.4);
    const track = size * 0.42;
    const o = { font: `600 ${size}px Cinzel`, size, tracking: track, fill: charGold, stagger: 0.06, dur: 0.9, rise: size * 0.12, blur: size * 0.3,
      glow: size * 0.45, glowColor: GLOW.gold, order: 'center' };
    ctx.font = o.font;
    const vsW = ctx.measureText('VS').width + track * 3;
    const off = (vsW / 2 + size * 0.5) * (1 - merge) + size * 0.55 * merge;
    charsReveal(ctx, 'DEEN', lt, { ...o, x: W / 2 - off, y, align: 'right', alpha: a });
    charsReveal(ctx, 'DUNIYA', lt, { ...o, x: W / 2 + off, y, align: 'left', alpha: a });
    const vsA = a * (1 - smooth((t - 169.6) / 0.8));
    if (vsA > 0.003) {
      const blur = H * 0.012 * smooth((t - 169.6) / 0.8);
      if (blur > 1) softText(ctx, 'VS', { font: o.font, size, x: W / 2, y: y - size * 0.06 * smooth((t - 169.6) / 0.8) * 8, fill: '#ecc77f', alpha: vsA }, blur);
      else charsReveal(ctx, 'VS', lt, { ...o, x: W / 2, y, alpha: vsA });
    }
    const sk = smooth((t - 170.2) / 0.6);
    if (sk > 0) star8(ctx, W / 2, y - size * 0.34, size * 0.16 * sk, `rgba(240,205,140,${a * sk})`, (t - 170.2) * 0.4);
    ornamentRule(ctx, W / 2, y + size * 0.62, W * 0.16, clamp01((lt - 0.6) / 1.4), `rgba(236,200,130,${0.8 * a})`, Math.max(1, H * 0.0012));
  },
};

// ---------- the timeline
export const CUES = [
  // ACT I — the false divide
  titleCue,
  U('دین', V(1.94), 8.95, { size: 0.12, weight: 700, color: 'gold', path: halfPath(+1), sub: 'DEEN', subGap: 0.6, subSize: 0.024, dur: 0.45, halo: 0.5 }),
  U('دنیا', V(2.42), 8.95, { size: 0.12, weight: 700, color: 'cool', path: halfPath(-1), sub: 'DUNIYA', subGap: 0.6, subSize: 0.024, dur: 0.45, halo: 0.5 }),
  U('دو الگ الگ چیزیں', V(2.82), 8.85, { y: 0.875, size: 0.056 }),

  U('نماز', V(5.40), 10.95, { y: 0.86, size: 0.066 }),
  STAMP('دین', V(6.16), 11.05, { color: 'gold', sub: 'DEEN' }),
  U('بازار میں تجارت', V(7.26), 13.85, { y: 0.86, size: 0.066, dur: 0.95 }),
  STAMP('دنیا', V(8.62), 13.9, { color: 'cool', sub: 'DUNIYA' }),
  U('اسکول اور کالج', V(10.02), 16.35, { y: 0.86, size: 0.066, dur: 0.9 }),
  STAMP('دنیا', V(11.26), 16.4, { color: 'cool', sub: 'DUNIYA' }),
  U('مسجد', V(12.54), 18.75, { y: 0.86, size: 0.066 }),
  STAMP('دین', V(13.68), 18.8, { color: 'gold', sub: 'DEEN' }),

  U('یہ کانسپٹ درحقیقت', V(14.85), 21.4, { y: 0.665, size: 0.052, dur: 1.2 }),
  ghalatCue,
  U('امت کو بہت نقصان', V(18.40), 24.45, { y: 0.85, size: 0.06, dur: 1.0, color: 'ivory' }),
  U('ہمارے درمیان', V(24.85), 30.55, { y: 0.85, size: 0.058, dur: 0.8 }),
  khalaCue,

  // ACT II — two sides of the gap
  L('MODERN EDUCATION', V(29.58), 36.25, { x: 0.3, y: 0.22, size: 0.042, color: 'cool', track: 0.3 }),
  L('YOUNGSTERS', V(32.44), 38.7, { x: 0.5, y: 0.83, size: 0.034, color: 'cool' }),
  L('YOUTH', V(33.10), 38.7, { x: 0.5, y: 0.9, size: 0.034, color: 'cool' }),
  U('علمائے کرام', V(35.96), 41.6, { x: 0.66, y: 0.8, size: 0.075, color: 'gold', sub: 'ULAMA-E-KIRAM' }),
  gapCue,
  U('دین', V(40.98), 50.6, { x: 0.70, y: 0.52, size: 0.16, weight: 700, color: 'gold', glow: 0.25, push: -0.06, sub: 'DEEN', subGap: 0.58, subSize: 0.026 }),
  U('دنیا', V(41.42), 50.6, { x: 0.30, y: 0.52, size: 0.16, weight: 700, color: 'cool', glow: 0.25, push: -0.06, sub: 'DUNIYA', subGap: 0.58, subSize: 0.026 }),
  U('الگ الگ کرنے کا نتیجہ', V(44.90), 51.05, { y: 0.87, size: 0.058, dur: 1.0 }),

  U('زندگی', V(50.44), 55.45, { y: 0.53, size: 0.11, color: 'cool' }),
  L('PRACTICAL CHALLENGES', V(51.56), 57.55, { y: 0.52, size: 0.046, color: 'cool', track: 0.22 }),
  STAMP('الگ', V(52.92), 57.55, { y: 0.69, size: 0.07, color: 'cool' }),
  U('زبان', V(54.58), 59.45, { y: 0.53, size: 0.11, color: 'cool' }),
  STAMP('الگ', V(55.04), 59.45, { y: 0.69, size: 0.07, color: 'cool' }),
  U('اصطلاحات', V(55.54), 60.9, { y: 0.53, size: 0.1, color: 'cool' }),
  STAMP('الگ', V(56.24), 60.9, { y: 0.69, size: 0.07, color: 'cool' }),
  U('طریقۂ کار', V(57.82), 63.1, { y: 0.53, size: 0.1, color: 'cool', dur: 0.75 }),
  STAMP('الگ', V(58.58), 63.1, { y: 0.69, size: 0.07, color: 'cool' }),

  U('علمائے کرام', V(59.92), 65.45, { y: 0.84, size: 0.07, color: 'gold', sub: 'ULAMA-E-KIRAM' }),
  U('دینی علم', V(62.24), 68.3, { y: 0.85, size: 0.07, color: 'gold', dur: 0.8 }),
  U('بڑے بڑے علماء', V(67.84), 73.35, { y: 0.85, size: 0.066, color: 'gold', dur: 0.9 }),
  U('الحمد لله', V(69.74), 75.05, { y: 0.30, size: 0.085, font: 'Amiri', weight: 700, color: 'gold', glow: 0.3, dur: 0.8 }),
  U('امت کی رہنمائی', V(70.98), 76.65, { y: 0.85, size: 0.064, color: 'gold', dur: 0.8 }),
  U('نوجوانوں کے مسائل', V(72.74), 78.6, { y: 0.85, size: 0.064, color: 'ivory', dur: 0.9 }),

  U('ایک بڑا طبقہ', V(75.26), 81.7, { y: 0.85, size: 0.062, dur: 0.8 }),
  U('مدارس', V(78.50), 83.8, { x: 0.68, y: 0.82, size: 0.08, color: 'gold' }),
  U('کالج، یونیورسٹی', V(79.88), 85.75, { x: 0.32, y: 0.82, size: 0.07, color: 'cool', dur: 0.9 }),
  collabCue,
  U('خیر کے کاموں میں', V(84.86), 90.0, { y: 0.86, size: 0.058, dur: 0.7 }),

  GLITCH('بددین', V(88.44), 93.95, { x: 0.32, y: 0.5, size: 0.11, color: 'cool' }),
  GLITCH('BACKWARD', V(90.98), 96.45, { x: 0.68, y: 0.5, size: 0.06, color: 'gold', latin: true }),
  U('چیلنجز', V(93.84), 99.7, { y: 0.5, size: 0.1, color: 'ivory', alpha: 0.75, blur: (t) => 0.004 + 0.012 * smooth((t - 97.9) / 1.6), fadeIn: 0.5 }),
  U('اصطلاحات', V(95.78), 100.8, { x: 0.5, y: 0.5, size: 0.095, color: 'ivory', alpha: 0.7, blur: (t) => 0.006 + 0.012 * smooth((t - 99.8) / 1.0), fadeIn: 0.5 }),
  U('مقام و مرتبہ', V(96.80), 102.6, { y: 0.5, size: 0.095, color: 'ivory', alpha: 0.7, blur: (t) => 0.007 + 0.014 * smooth((t - 100.8) / 1.6), fadeIn: 0.5 }),
  U('نہیں سمجھ پا رہے', V(94.44), 102.65, { y: 0.86, size: 0.058, color: 'ivory', dur: 0.8 }),

  U('خلا', V(100.62), 106.65, { x: 0.42, y: 0.55, size: 0.17, weight: 700, color: 'ivory', glow: 0.12 }),
  L('GAP', V(101.24), 106.65, { x: 0.6, y: 0.5, size: 0.075, color: 'ivory', track: 0.5 }),
  U('دین اور دنیا کو الگ الگ کرنے کا نتیجہ', V(102.34), 109.25, { y: 0.86, size: 0.054, dur: 1.6 }),

  // ACT III — the Dastoor
  U('جبکہ یہ دین آیا تھا', V(105.68), 111.0, { y: 0.86, size: 0.058, dur: 0.9, color: 'gold' }),
  U('اسی دنیا میں نافذ کرنے کے لیے', V(107.16), 113.6, { y: 0.84, size: 0.072, dur: 1.4, color: 'gold', glow: 0.25 }),
  U('چند رسموں کا نام نہیں', V(113.05), 118.95, { y: 0.85, size: 0.062, dur: 1.0 }),

  U('دستورِ حیات', V(116.34), 122.45, { y: 0.56, size: 0.2, weight: 700, color: 'gold', glow: 0.3, dur: 0.9, sub: 'DASTOOR-E-HAYAT', subGap: 0.62, subSize: 0.024 }),
  U('زندگی کا دستور', V(118.53), 124.35, { y: 0.85, size: 0.066, color: 'gold', dur: 0.8 }),
  U('زندگی کا طریقہ', V(120.47), 125.95, { y: 0.85, size: 0.066, color: 'gold', dur: 0.8 }),

  U('علم', V(122.47), 130.95, { y: 0.8, size: 0.095, weight: 700, color: 'gold', dur: 0.4 }),
  SEAL('یہ دین بتاتا ہے', V(123.76), 130.95),
  U('جوانی', V(127.18), 134.3, { y: 0.8, size: 0.095, weight: 700, color: 'gold', dur: 0.5 }),
  SEAL('یہ دین بتاتا ہے', V(128.50), 134.3),
  U('شادی', V(130.50), 136.8, { y: 0.8, size: 0.095, weight: 700, color: 'gold', dur: 0.45 }),
  SEAL('یہ دین بتاتا ہے', V(131.70), 136.8),
  U('شادی کے بعد کی زندگی', V(132.98), 140.4, { y: 0.8, size: 0.085, weight: 700, color: 'gold', dur: 1.1 }),
  SEAL('یہ دین بتاتا ہے', V(135.14), 140.4),
  U('تجارت', V(136.58), 142.95, { y: 0.8, size: 0.095, weight: 700, color: 'gold', dur: 0.5 }),
  SEAL('یہ بھی دین بتاتا ہے', V(137.70), 142.95),
  U('ملازمت', V(139.04), 145.45, { y: 0.8, size: 0.095, weight: 700, color: 'gold', dur: 0.55 }),
  SEAL('یہ بھی دین بتاتا ہے', V(140.26), 145.45),

  U('شریعتِ اسلامیہ', V(141.62), 149.7, { y: 0.735, size: 0.066, color: 'gold', dur: 0.9 }),
  U('زندگی کے ہر شعبے کا احاطہ', V(143.06), 149.75, { y: 0.885, size: 0.058, color: 'ivory', dur: 1.5 }),

  U('چند عبادتوں', V(146.90), 153.95, { y: 0.85, size: 0.064, dur: 0.8 }),
  U('نماز', V(150.48), 158.45, { x: 0.62, y: 0.86, size: 0.068, color: 'gold' }),
  U('روزہ', V(150.80), 158.45, { x: 0.5, y: 0.86, size: 0.068, color: 'gold' }),
  U('مسواک', V(152.42), 158.45, { x: 0.38, y: 0.86, size: 0.068, color: 'gold' }),
  U('یقیناً یہ دین کا حصہ ہے', V(154.63), 161.35, { y: 0.78, size: 0.06, color: 'ivory', dur: 1.0 }),
  U('اور بہت بڑا حصہ ہے', V(155.78), 161.35, { y: 0.89, size: 0.06, color: 'gold', dur: 0.9 }),

  U('کامل اور مکمل دین', V(157.83), 165.25, { y: 0.74, size: 0.12, weight: 700, color: 'gold', glow: 0.3, dur: 1.2, halo: 0.6 }),
  U('کا مطالبہ قرآنِ کریم کرتا ہے', V(159.48), 165.35, { y: 0.9, size: 0.056, color: 'ivory', dur: 1.4, halo: 0.6 }),

  endTitle,
];
