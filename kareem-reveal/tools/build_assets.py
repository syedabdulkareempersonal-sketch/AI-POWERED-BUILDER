#!/usr/bin/env python3
"""
Asset builder for the KAREEM reveal.

Inputs
  --reference   the reference frame (2720 x 1530 PNG)
  --person      person alpha matte (same size, 8-bit), e.g. BiRefNet output

Outputs (written to --out, default ../assets)
  reference.webp      final frame, shown exactly at the end of the sequence
  person-mask.png     downsampled person matte used by the final refinement pass
  letters-sdf.png     signed-distance atlas of the six traced letterforms (16-bit: R high, G low)
  letters-height.png  inflation height of the same letterforms, same layout (16-bit: R high, G low)
  letters-tint.png    low-pass colour of the reference glass faces (half resolution, sRGB),
                      filled behind the figure from each letter's visible rows
  particles-hi.bin    particle targets, sampling step 3 px   (GPU tiers)
  particles-lo.bin    particle targets, sampling step 5 px   (lite tier)
  particles-cv.bin    particle targets, sampling step 8 px   (canvas tier)
  meta.json           geometry + calibration consumed by the runtime
  debug/*.png         visual checks of every derived map

Particle record (16 bytes, little endian)
  u16 tx, u16 ty      target position, reference pixels * 8   (sub-pixel)
  u16 sx, u16 sy      spawn position near the typography, reference px * 8
  u8  r, g, b         target colour (sRGB)
  u8  stage           assembly stage 0..6 (see STAGES)
  u8  rank            order inside the stage, 0..255
  u8  letter          index of the letter the particle emerges from (0..5)
  u8  normal          outward normal of the typography at the spawn point,
                      angle / (2 pi) * 255, world y up
  u8  lum             target luminance 0..255 (used for glow weighting)
"""
import argparse
import json
import math
import os
import struct
import sys

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from letterforms import LETTERS, ROUND_CONCAVE, ROUND_CONVEX  # noqa: E402

STAGES = ['silhouette', 'cap', 'face', 'beard', 'hand', 'suit', 'atmosphere']
SDF_SPREAD = 96.0      # reference px encoded either side of the edge
SDF_SCALE = 0.5        # atlas texels per reference px
SS = 2                 # supersampling used when rasterising the letterforms


def log(*a):
    print('[assets]', *a, flush=True)


# --------------------------------------------------------------------------- letters
def rasterise_letter(fn, W, H, scale):
    outers, holes = fn()
    m = np.zeros((int(H * scale), int(W * scale)), np.uint8)
    for poly in outers:
        cv2.fillPoly(m, [np.round(np.array(poly) * scale).astype(np.int32)], 255)
    for poly in holes:
        cv2.fillPoly(m, [np.round(np.array(poly) * scale).astype(np.int32)], 0)
    rc = max(1, int(round(ROUND_CONVEX * scale)))
    rr = max(1, int(round(ROUND_CONCAVE * scale)))
    k1 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rc + 1, 2 * rc + 1))
    k2 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rr + 1, 2 * rr + 1))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, k1)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k2)
    return m > 127


def signed_distance(mask_ss, ss):
    """signed distance in reference px (negative inside) from a supersampled mask"""
    inside = ndimage.distance_transform_edt(mask_ss)
    outside = ndimage.distance_transform_edt(~mask_ss)
    d = (outside - inside) / ss
    # half-texel correction so the zero crossing sits on the boundary
    d = np.where(mask_ss, d + 0.5 / ss, d - 0.5 / ss)
    return d


def inflation_height(mask):
    """height of the glass 'pillow' over a glyph mask (reference px).

    Solves the Poisson problem  laplacian(h) = -1 inside, h = 0 on the outline, and returns
    H = sqrt(2 h). Across a long stroke of width w, h = x (w - x) / 2, so H is exactly a
    circular tube of radius w / 2; unlike the distance field it stays smooth through
    corners, stroke ends and junctions (no mitred creases along the medial axis).
    """
    import scipy.sparse as sp
    import scipy.sparse.linalg as spla
    m = mask.copy()
    m[0, :] = m[-1, :] = False
    m[:, 0] = m[:, -1] = False
    n = int(m.sum())
    idx = -np.ones(m.shape, np.int64)
    idx[m] = np.arange(n)
    ys, xs = np.nonzero(m)
    rows, cols, vals = [np.arange(n)], [np.arange(n)], [np.full(n, 4.0)]
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        yy, xx = ys + dy, xs + dx
        ok = m[yy, xx]
        rows.append(np.arange(n)[ok])
        cols.append(idx[yy[ok], xx[ok]])
        vals.append(np.full(int(ok.sum()), -1.0))
    A = sp.csc_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n))
    h = np.zeros(m.shape, np.float64)
    h[m] = spla.spsolve(A, np.ones(n))
    return np.sqrt(2.0 * np.maximum(h, 0.0))


def build_letters(W, H, out_dir, dbg):
    letters = []
    full_mask = np.zeros((H, W), bool)
    cells = []
    for idx, (ch, fn) in enumerate(LETTERS):
        m_ss = rasterise_letter(fn, W, H, SS)
        m = cv2.resize(m_ss.astype(np.uint8) * 255, (W, H), interpolation=cv2.INTER_AREA) > 127
        full_mask |= m
        ys, xs = np.nonzero(m)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        pad = int(SDF_SPREAD) + 4
        bx0, by0 = x0 - pad, y0 - pad
        bx1, by1 = x1 + pad, y1 + pad
        # crop the supersampled mask around the letter (pad outside canvas)
        cw, ch_ = (bx1 - bx0) * SS, (by1 - by0) * SS
        crop = np.zeros((ch_, cw), bool)
        sx0, sy0 = max(bx0, 0) * SS, max(by0, 0) * SS
        sx1, sy1 = min(bx1, W) * SS, min(by1, H) * SS
        crop[sy0 - by0 * SS: sy1 - by0 * SS, sx0 - bx0 * SS: sx1 - bx0 * SS] = m_ss[sy0:sy1, sx0:sx1]
        d = signed_distance(crop, SS)
        # resample the distance field to atlas resolution
        tw, th = int(round((bx1 - bx0) * SDF_SCALE)), int(round((by1 - by0) * SDF_SCALE))
        d_small = cv2.resize(d.astype(np.float32), (tw, th), interpolation=cv2.INTER_AREA)
        enc = np.clip(0.5 - d_small / (2 * SDF_SPREAD), 0, 1)
        # inflation height, solved at reference resolution, then resampled the same way
        m_ref = cv2.resize(crop.astype(np.uint8) * 255, (bx1 - bx0, by1 - by0), interpolation=cv2.INTER_AREA) > 127
        hgt = cv2.resize(inflation_height(m_ref).astype(np.float32), (tw, th), interpolation=cv2.INTER_AREA)
        cells.append(dict(idx=idx, ch=ch, enc=enc, hgt=hgt, box=[int(bx0), int(by0), int(bx1), int(by1)],
                          ink=[int(x0), int(y0), int(x1), int(y1)],
                          area=int(m.sum())))
        log(f'letter {idx} {ch}: ink {x0},{y0}-{x1},{y1}  cell {tw}x{th}')

    # pack the cells into one atlas row (2 rows if needed)
    gap = 4
    total_w = sum(c['enc'].shape[1] for c in cells) + gap * (len(cells) + 1)
    max_h = max(c['enc'].shape[0] for c in cells)
    if total_w <= 4096:
        aw, ah = total_w, max_h + 2 * gap
    else:
        raise SystemExit('atlas too wide')
    aw = int(math.ceil(aw / 4) * 4)
    atlas = np.zeros((ah, aw), np.float32)  # encoded 0 = far outside
    hatlas = np.zeros((ah, aw), np.float32)
    x = gap
    for c in cells:
        h, w = c['enc'].shape
        atlas[gap:gap + h, x:x + w] = c['enc']
        hatlas[gap:gap + h, x:x + w] = c['hgt']
        c['atlas_px'] = [x, gap, x + w, gap + h]
        x += w + gap
    # 16-bit precision in two 8-bit channels (R high byte, G low byte): bilinear
    # filtering is linear, so R + G/256 interpolates exactly in a plain RGBA8 texture
    # while a reader that only takes R still gets the 8-bit field
    enc16 = np.clip(np.round(atlas * 65535.0), 0, 65535).astype(np.uint32)
    rgb = np.zeros((ah, aw, 3), np.uint8)
    rgb[..., 0] = (enc16 >> 8).astype(np.uint8)
    rgb[..., 1] = (enc16 & 255).astype(np.uint8)
    Image.fromarray(rgb, 'RGB').save(os.path.join(out_dir, 'letters-sdf.png'), optimize=True)
    # the height atlas, normalised to its maximum, in the same 16-bit encoding
    hmax = float(math.ceil(hatlas.max() + 1.0))
    h16 = np.clip(np.round(hatlas / hmax * 65535.0), 0, 65535).astype(np.uint32)
    hrgb = np.zeros((ah, aw, 3), np.uint8)
    hrgb[..., 0] = (h16 >> 8).astype(np.uint8)
    hrgb[..., 1] = (h16 & 255).astype(np.uint8)
    Image.fromarray(hrgb, 'RGB').save(os.path.join(out_dir, 'letters-height.png'), optimize=True)
    log('atlas', aw, 'x', ah, ' height max', hmax)
    for c in cells:
        bx0, by0, bx1, by1 = c['box']
        ax0, ay0, ax1, ay1 = c['atlas_px']
        x0, y0, x1, y1 = c['ink']
        letters.append(dict(
            index=c['idx'], char=c['ch'],
            ink=c['ink'], box=c['box'],
            center=[(x0 + x1) / 2.0, (y0 + y1) / 2.0],
            atlas=[ax0 / aw, ay0 / ah, ax1 / aw, ay1 / ah],
            area=c['area'],
        ))
    # vector outlines (after corner rounding) and evenly spaced rim samples
    rng = np.random.default_rng(7)
    for L, (ch, fn) in zip(letters, LETTERS):
        m_ss = rasterise_letter(fn, W, H, SS).astype(np.uint8)
        cs, hier = cv2.findContours(m_ss, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        paths = []
        for c, hrow in zip(cs, hier[0]):
            ap_ = cv2.approxPolyDP(c, 0.6 * SS, True)[:, 0, :].astype(np.float64) / SS
            paths.append(dict(hole=bool(hrow[3] >= 0), pts=[[round(float(x), 1), round(float(y), 1)] for x, y in ap_]))
        L['paths'] = paths
        outer = max(cs, key=cv2.contourArea)[:, 0, :].astype(np.float64) / SS
        seg = np.sqrt(((np.roll(outer, -1, 0) - outer) ** 2).sum(1))
        cum = np.concatenate([[0], np.cumsum(seg)])
        tot = cum[-1]
        samples = []
        for k in range(160):
            u = (k + rng.random() * 0.8) / 160.0 * tot
            i = np.searchsorted(cum, u) - 1
            i = min(max(i, 0), len(outer) - 1)
            f = (u - cum[i]) / max(seg[i], 1e-6)
            a, b = outer[i], outer[(i + 1) % len(outer)]
            x, y = a + (b - a) * f
            tx, ty = (b - a) / max(seg[i], 1e-6)
            # outward normal (contours from findContours run counter-clockwise in image space
            # for outer boundaries); world y points up, so flip the y component
            nx, ny = -ty, tx
            samples.append([round(float(x), 1), round(float(y), 1), round(float(nx), 3), round(float(-ny), 3)])
        L['rim'] = samples
    if dbg:
        Image.fromarray((atlas * 255).astype(np.uint8)).resize((aw // 2, ah // 2)).save(os.path.join(dbg, 'atlas_half.png'))
    return letters, full_mask, dict(width=aw, height=ah, spread=SDF_SPREAD, scale=SDF_SCALE,
                                    heightFile='letters-height.png', heightMax=hmax)


# --------------------------------------------------------------------------- regions
def polygon_mask(W, H, pts):
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.array(pts, np.int32)], 1)
    return m > 0


def build_regions(ref, P, letter_mask, dbg):
    """stage label per pixel (-1 = not a particle target)"""
    H, W, _ = ref.shape
    r, g, b = ref[..., 0], ref[..., 1], ref[..., 2]
    L = 0.2126 * r + 0.7152 * g + 0.0722 * b
    mx, mn = ref.max(-1), ref.min(-1)
    sat = (mx - mn) / (mx + 1e-5)
    hsv = cv2.cvtColor((ref * 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
    hue = hsv[..., 0] * 2.0
    yy, xx = np.mgrid[0:H, 0:W]
    person = P > 0.5

    # ---- cap: the large bright low-saturation blob on top of the head
    cap = person & (L > 0.45) & (sat < 0.30) & (yy < 520) & (xx > 1050) & (xx < 1650)
    cap = cv2.morphologyEx(cap.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8)) > 0
    n, lab, st, _ = cv2.connectedComponentsWithStats(cap.astype(np.uint8), 8)
    cap = lab == (np.argmax(st[1:, cv2.CC_STAT_AREA]) + 1)
    cap = cv2.morphologyEx(cap.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8)) > 0
    cap = ndimage.binary_fill_holes(cap) & person
    cap_rows = np.nonzero(cap.any(1))[0]

    # ---- head (face + beard + ears) and hand areas
    head_poly = [(1100, 300), (1645, 300), (1660, 700), (1620, 900), (1590, 1010), (1500, 1085),
                 (1380, 1110), (1260, 1085), (1170, 1010), (1130, 860), (1100, 640)]
    hand_poly = [(690, 470), (1000, 470), (1135, 520), (1150, 620), (1125, 760), (1050, 880),
                 (960, 950), (880, 975), (760, 975), (700, 900), (690, 700)]
    head = polygon_mask(W, H, head_poly) & person & ~cap
    hand = polygon_mask(W, H, hand_poly) & person & ~head & ~cap
    skin = ((hue < 45) | (hue > 335)) & (sat > 0.16) & (L > 0.06) & (L < 0.9)
    glasses = (hue > 185) & (hue < 265) & (sat > 0.12) & (yy > 470) & (yy < 730)
    face = head & (skin | glasses | (yy < 720)) & (yy < 905)
    face = cv2.morphologyEx(face.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0
    beard = head & ~face

    # ---- atmosphere specks
    # inside the person: much brighter than the local background (top-hat), small
    Lk = (L * 255).astype(np.uint8)
    tophat = cv2.morphologyEx(Lk, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    speck_in = person & ~head & ~cap & ~hand & (tophat > 38) & (L > 0.18)
    # shirt / collar / cuffs are bright but large: exclude large bright regions
    big_bright = cv2.morphologyEx(((L > 0.40) & person).astype(np.uint8), cv2.MORPH_OPEN,
                                  cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))) > 0
    big_bright = cv2.dilate(big_bright.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    speck_in &= ~big_bright
    # outside the person: anything visible that is not typography or the corner mark
    letter_guard = cv2.dilate(letter_mask.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    corner_mark = (xx > 2520) & (yy > 1330)
    speck_out = ~person & ~letter_guard & ~corner_mark & (L > 0.10) & (yy > 240)

    # ---- silhouette band (outer contour of the person, inside the matte)
    dist_in = ndimage.distance_transform_edt(person)
    edge = person & (dist_in <= 9)

    stage = np.full((H, W), -1, np.int8)
    stage[person] = 5                      # suit / shirt (default for the body)
    stage[hand] = 4
    stage[beard] = 3
    stage[face] = 2
    stage[cap] = 1
    stage[speck_in] = 6
    stage[speck_out] = 6
    stage[edge] = 0

    if dbg:
        pal = np.array([[255, 255, 0], [255, 255, 255], [255, 150, 60], [140, 70, 255],
                        [80, 255, 120], [60, 120, 255], [255, 60, 200]], np.uint8)
        vis = (ref * 0.25 * 255).astype(np.uint8)
        for s in range(7):
            vis[stage == s] = (0.35 * vis[stage == s] + 0.65 * pal[s]).astype(np.uint8)
        Image.fromarray(vis).resize((W // 2, H // 2), Image.LANCZOS).save(os.path.join(dbg, 'stages_half.png'))
    return stage, dict(cap_top=int(cap_rows.min()), cap_bottom=int(cap_rows.max()))


# --------------------------------------------------------------------------- ranking
def contour_rank(person, edge_pts):
    """order along the outer contour, starting at the top of the cap, both directions"""
    cs, _ = cv2.findContours(person.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)[:, 0, :].astype(np.float32)
    seg = np.sqrt(((np.roll(c, -1, 0) - c) ** 2).sum(1))
    s = np.concatenate([[0], np.cumsum(seg)[:-1]])
    total = s[-1] + seg[-1]
    top = np.argmin(c[:, 1] + 0.001 * np.abs(c[:, 0] - c[:, 0].mean()))
    s_rel = (s - s[top]) % total
    s_sym = np.minimum(s_rel, total - s_rel) / (total / 2.0)    # 0 at the top, 1 at the far end
    tree = cv2.flann_Index(c, dict(algorithm=1, trees=4))
    idx, _ = tree.knnSearch(edge_pts.astype(np.float32), 1, params={})
    return s_sym[idx[:, 0]]


def ranks_for(stage_id, pts, person, rng):
    x, y = pts[:, 0], pts[:, 1]
    if stage_id == 0:
        r = contour_rank(person, pts)
    elif stage_id == 1:                     # cap: crown first, then down to the rim
        r = (y - y.min()) / max(1.0, np.ptp(y))
    elif stage_id == 2:                     # face: from the bridge of the nose outwards
        d = np.hypot(x - 1385, (y - 610) * 1.15)
        r = d / max(1.0, d.max())
    elif stage_id == 3:                     # beard: grows downward
        r = (y - y.min()) / max(1.0, np.ptp(y))
    elif stage_id == 4:                     # hand: fingertips at the glasses -> wrist
        d = np.hypot(x - 1120, y - 560)
        r = d / max(1.0, d.max())
    elif stage_id == 5:                     # suit & shirt: from the collar outwards
        d = np.hypot((x - 1385) * 0.9, y - 1060)
        r = d / max(1.0, d.max())
    else:                                   # atmosphere: inner specks first, plus scatter
        d = np.hypot(x - 1385, (y - 1150) * 1.3)
        r = 0.75 * d / max(1.0, d.max()) + 0.25 * rng.random(len(x))
    r = np.clip(r + 0.035 * (rng.random(len(x)) - 0.5), 0, 1)
    return r


# --------------------------------------------------------------------------- spawn points
class SpawnSampler:
    """points on / near the typography, biased toward each letter's rims"""

    def __init__(self, letter_mask, letters, rng):
        self.rng = rng
        H, W = letter_mask.shape
        inside = ndimage.distance_transform_edt(letter_mask)
        outside = ndimage.distance_transform_edt(~letter_mask)
        self.per_letter = []
        lab = np.full((H, W), -1, np.int16)
        for L in letters:
            x0, y0, x1, y1 = L['box']
            x0, y0 = max(x0, 0), max(y0, 0)
            sub = np.zeros((H, W), bool)
            sub[y0:y1, x0:x1] = True
            near = sub & (((inside > 0) & (inside < 60)) | ((outside > 0) & (outside < 26)))
            ys, xs = np.nonzero(near)
            w = np.where(inside[ys, xs] > 0, 1.0 + 1.6 * np.exp(-inside[ys, xs] / 14.0), 0.55)
            w /= w.sum()
            self.per_letter.append((xs.astype(np.float32), ys.astype(np.float32), w))
        self.centers = np.array([L['center'] for L in letters], np.float32)
        self.areas = np.array([L['area'] for L in letters], np.float32)
        # outward normal of the typography: gradient of the signed distance
        sd = np.where(letter_mask, -inside, outside).astype(np.float32)
        sd = cv2.GaussianBlur(sd, (0, 0), 3.0)
        gy, gx = np.gradient(sd)
        self.normal_angle = np.arctan2(-gy, gx)   # world y points up

    def sample(self, targets):
        n = len(targets)
        # pick a source letter: proximity weighted, area weighted
        d = np.hypot(targets[:, None, 0] - self.centers[None, :, 0],
                     (targets[:, None, 1] - self.centers[None, :, 1]) * 0.6)
        logits = -d / 520.0 + 0.6 * np.log(self.areas / self.areas.mean())[None, :]
        p = np.exp(logits - logits.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        u = self.rng.random(n)[:, None]
        which = (u > np.cumsum(p, 1)).sum(1)
        which = np.minimum(which, len(self.per_letter) - 1)
        out = np.zeros((n, 2), np.float32)
        for li in range(len(self.per_letter)):
            sel = np.nonzero(which == li)[0]
            if not len(sel):
                continue
            xs, ys, w = self.per_letter[li]
            k = self.rng.choice(len(xs), size=len(sel), p=w)
            out[sel, 0] = xs[k] + self.rng.random(len(sel))
            out[sel, 1] = ys[k] + self.rng.random(len(sel))
        H, W = self.normal_angle.shape
        ix = np.clip(out[:, 0].astype(int), 0, W - 1)
        iy = np.clip(out[:, 1].astype(int), 0, H - 1)
        ang = self.normal_angle[iy, ix]
        return out, which, ang


# --------------------------------------------------------------------------- particles
def sample_particles(ref, P, stage, step, spawner, person, rng):
    H, W, _ = ref.shape
    gh, gw = H // step, W // step
    crop = ref[:gh * step, :gw * step]
    col = crop.reshape(gh, step, gw, step, 3).mean((1, 3))
    cov = P[:gh * step, :gw * step].reshape(gh, step, gw, step).mean((1, 3))
    st = stage[:gh * step, :gw * step].reshape(gh, step, gw, step)
    # majority stage per cell (ignoring -1)
    votes = np.zeros((gh, gw, 7), np.int32)
    for s in range(7):
        votes[..., s] = (st == s).sum((1, 3))
    has = votes.sum(-1) > 0
    best = votes.argmax(-1)
    # silhouette wins whenever present so the contour stays continuous
    best = np.where(votes[..., 0] > 0, 0, best)
    # specks keep their stage only when they dominate the cell
    Lc = 0.2126 * col[..., 0] + 0.7152 * col[..., 1] + 0.0722 * col[..., 2]
    keep = has & ((cov > 0.5) | ((best == 6) & (Lc > 0.055)))
    gy, gx = np.nonzero(keep)
    tx = (gx + 0.5) * step
    ty = (gy + 0.5) * step
    stg = best[gy, gx]
    rgb = col[gy, gx]
    lum = Lc[gy, gx]
    pts = np.stack([tx, ty], 1).astype(np.float32)
    rank = np.zeros(len(pts), np.float32)
    for s in range(7):
        sel = np.nonzero(stg == s)[0]
        if len(sel):
            rank[sel] = ranks_for(s, pts[sel], person, rng)
    spawn, letter, ang = spawner.sample(pts)
    # shuffle so that any prefix is a uniform subset (lets the runtime drop a tail)
    order = rng.permutation(len(pts))
    return dict(t=pts[order], s=spawn[order], rgb=rgb[order], stage=stg[order], rank=rank[order],
                letter=letter[order], lum=lum[order], ang=ang[order])


def write_bin(path, p):
    n = len(p['t'])
    rec = np.zeros(n, dtype=[('tx', '<u2'), ('ty', '<u2'), ('sx', '<u2'), ('sy', '<u2'),
                             ('r', 'u1'), ('g', 'u1'), ('b', 'u1'), ('stage', 'u1'),
                             ('rank', 'u1'), ('letter', 'u1'), ('edge', 'u1'), ('lum', 'u1')])  # edge = normal angle
    rec['tx'] = np.clip(np.round(p['t'][:, 0] * 8), 0, 65535)
    rec['ty'] = np.clip(np.round(p['t'][:, 1] * 8), 0, 65535)
    rec['sx'] = np.clip(np.round(p['s'][:, 0] * 8), 0, 65535)
    rec['sy'] = np.clip(np.round(p['s'][:, 1] * 8), 0, 65535)
    rgb8 = np.clip(np.round(p['rgb'] * 255), 0, 255).astype(np.uint8)
    rec['r'], rec['g'], rec['b'] = rgb8[:, 0], rgb8[:, 1], rgb8[:, 2]
    rec['stage'] = p['stage']
    rec['rank'] = np.clip(np.round(p['rank'] * 255), 0, 255)
    rec['letter'] = p['letter']
    rec['edge'] = np.round(((p['ang'] / (2 * np.pi)) % 1.0) * 255).astype(np.uint8)
    rec['lum'] = np.clip(np.round(p['lum'] * 255), 0, 255)
    with open(path, 'wb') as f:
        f.write(rec.tobytes())
    return n


def calibrate_letters(ref, P, letters, letter_mask_full):
    """mean colours of each letter's visible glass (interior / rim) for shader tuning"""
    H, W, _ = ref.shape
    inside = ndimage.distance_transform_edt(letter_mask_full)
    out = []
    for L in letters:
        x0, y0, x1, y1 = L['ink']
        sub = np.zeros((H, W), bool)
        sub[y0:y1, x0:x1] = True
        vis = sub & letter_mask_full & (P < 0.2)
        rim = vis & (inside < 8)
        core = vis & (inside > 30)
        def mean(m):
            if m.sum() < 50:
                return None
            return [round(float(v), 4) for v in ref[m].mean(0)]
        out.append(dict(char=L['char'], rim=mean(rim), core=mean(core),
                        visible=round(float(vis.sum()) / max(1, (sub & letter_mask_full).sum()), 3)))
    return out


def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def letter_palette():
    """PALETTE.letterBody from js/config.js: per letter [top, middle, bottom] sRGB glass colours"""
    import re
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'js', 'config.js')).read()
    block = src[src.index('letterBody:'):]
    block = block[block.index('['):block.index('],\n', block.index('['))]
    rows = re.findall(r'\[\[([^\]]+)\],\s*\[([^\]]+)\],\s*\[([^\]]+)\]\]', block)
    pal = [[[float(v) for v in grp.split(',')] for grp in row] for row in rows]
    assert len(pal) == 6, pal
    return pal


def build_tint(ref_half, letters_half, person_half, letters, out_dir, bevel=27.0):
    """Colour of each letter's glass face as the reference shows it, low-passed.

    Samples only the visible face (deeper than the bevel, away from the figure), with the
    sparkles and fine glints removed; holes are filled per letter by normalised convolution
    and, far from any visible glass, by the letter's own row profile. Written at half
    resolution in sRGB; the shader adds the bevel, reflections and inclusions on top."""
    H, W, _ = ref_half.shape
    lin = srgb_to_linear(ref_half.astype(np.float64))
    L = letters_half
    P = person_half
    depth = ndimage.distance_transform_edt(L) * 2.0          # reference px
    # a 3-texel median drops isolated sparkles (the shader adds its own glitter) but keeps
    # the crisp highlight bands that give each stroke its volume
    med = np.stack([ndimage.median_filter(lin[..., c], size=3) for c in range(3)], -1)
    ys, xs = np.mgrid[0:H, 0:W]
    best = np.full((H, W), 1e9)
    owner = np.full((H, W), -1)
    for i, Lt in enumerate(letters):
        x0, y0, x1, y1 = [v / 2 for v in Lt['ink']]
        score = np.maximum(np.maximum(x0 - xs, xs - x1), 0) + np.abs(xs - Lt['center'][0] / 2) * 1e-3
        upd = L & (score < best)
        best[upd] = score[upd]
        owner[upd] = i
    palette = letter_palette()
    out = np.zeros((H, W, 3))
    for i, Lt in enumerate(letters):
        reg = owner == i
        valid = reg & (depth > bevel + 6) & (P < 0.03)
        v = valid.astype(np.float64)
        # normalised convolution, finest scale with enough support wins
        est = np.zeros((H, W, 3))
        got = np.zeros((H, W), bool)
        for sg in (3, 6, 12, 24, 48, 96, 192):
            den = ndimage.gaussian_filter(v, sg)
            num = np.stack([ndimage.gaussian_filter(med[..., c] * v, sg) for c in range(3)], -1)
            ok = (den > 0.12) & ~got & reg
            est[ok] = num[ok] / den[ok, None]
            got |= ok
        est[reg & ~got] = med[valid].mean(0)
        rv = reg.astype(np.float64)
        den = np.maximum(ndimage.gaussian_filter(rv, 0.8), 1e-6)
        est = np.stack([ndimage.gaussian_filter(est[..., c] * rv, 0.8) for c in range(3)], -1) / den[..., None]
        # far from visible glass: the letter's calibrated vertical palette (top / middle /
        # bottom, the same ramp the canvas tier uses)
        bx0, by0, bx1, by1 = Lt['box']
        vy = np.clip((by1 - 100.0 - (np.arange(H) + 0.5) * 2.0) / (by1 - by0 - 200.0), 0.0, 1.0)
        top, mid, bot = (srgb_to_linear(np.array(c, np.float64)) for c in palette[i])
        k0 = np.clip(vy / 0.5, 0, 1)
        k0 = k0 * k0 * (3 - 2 * k0)
        k1 = np.clip((vy - 0.5) / 0.5, 0, 1)
        k1 = k1 * k1 * (3 - 2 * k1)
        prof = np.where((vy < 0.5)[:, None], bot + (mid - bot) * k0[:, None], mid + (top - mid) * k1[:, None])
        sup = ndimage.gaussian_filter(v, 16) / np.maximum(ndimage.gaussian_filter(rv, 16), 1e-6)
        wv = np.clip(sup / 0.35, 0, 1)[..., None]
        mixed = prof[:, None, :] * (1 - wv) + est * wv
        out[reg] = mixed[reg]
    srgb = np.where(out <= 0.0031308, out * 12.92, 1.055 * np.power(np.maximum(out, 0), 1 / 2.4) - 0.055)
    img = (np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    # grow the colour a few texels past the outline so bilinear taps there never read black
    for _ in range(6):
        has = img.max(-1) > 0
        img = np.where(has[..., None], img, ndimage.grey_dilation(img, size=(3, 3, 1)))
    Image.fromarray(img, 'RGB').save(os.path.join(out_dir, 'letters-tint.png'), optimize=True)
    log('tint map written')
    return dict(file='letters-tint.png', width=W, height=H, bevel=bevel)


def tint_only(reference, out_dir):
    """Regenerate letters-tint.png (and its meta entry) from an existing asset folder."""
    with open(os.path.join(out_dir, 'meta.json')) as f:
        meta = json.load(f)
    im = Image.open(reference).convert('RGB')
    W, H = im.size
    ref_half = np.asarray(im.resize((W // 2, H // 2), Image.BOX)).astype(np.float64) / 255.0
    L = np.asarray(Image.open(os.path.join(out_dir, meta['lettersMask']['file'])).convert('L')) > 127
    P = np.asarray(Image.open(os.path.join(out_dir, meta['personMask']['file'])).convert('L')).astype(np.float64) / 255.0
    meta['tint'] = build_tint(ref_half, L, P, meta['letters'], out_dir)
    with open(os.path.join(out_dir, 'meta.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    log('meta updated')


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument('--reference', required=True)
    ap.add_argument('--person', required=True)
    ap.add_argument('--out', default=os.path.join(here, '..', 'assets'))
    ap.add_argument('--debug', default=None)
    ap.add_argument('--seed', type=int, default=20261215)
    ap.add_argument('--tint-only', action='store_true', help='only rebuild letters-tint.png in --out')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    if a.tint_only:
        tint_only(a.reference, a.out)
        return
    if a.debug:
        os.makedirs(a.debug, exist_ok=True)
    rng = np.random.default_rng(a.seed)

    im = Image.open(a.reference).convert('RGB')
    W, H = im.size
    ref = np.asarray(im).astype(np.float32) / 255.0
    P = np.asarray(Image.open(a.person).convert('L').resize((W, H), Image.LANCZOS)).astype(np.float32) / 255.0
    person = P > 0.5
    log('reference', W, 'x', H, 'person coverage', round(float(person.mean()), 3))

    # final frame (lossy but visually exact) + matte
    im.save(os.path.join(a.out, 'reference.webp'), quality=94, method=6)
    im.save(os.path.join(a.out, 'reference.jpg'), quality=94, optimize=True, progressive=True)
    pm = Image.fromarray((P * 255).astype(np.uint8)).resize((W // 2, H // 2), Image.LANCZOS)
    pm.save(os.path.join(a.out, 'person-mask.png'), optimize=True)

    letters, letter_mask, atlas_info = build_letters(W, H, a.out, a.debug)
    lm = Image.fromarray((letter_mask * 255).astype(np.uint8)).resize((W // 2, H // 2), Image.LANCZOS)
    lm.save(os.path.join(a.out, 'letters-mask.png'), optimize=True)
    stage, head_info = build_regions(ref, P, letter_mask, a.debug)
    tint_info = build_tint(np.asarray(im.resize((W // 2, H // 2), Image.BOX)).astype(np.float64) / 255.0,
                           np.asarray(lm) > 127, np.asarray(pm).astype(np.float64) / 255.0, letters, a.out)
    spawner = SpawnSampler(letter_mask, letters, rng)

    tiers = {}
    for name, step in (('hi', 3), ('lo', 5), ('cv', 8)):
        p = sample_particles(ref, P, stage, step, spawner, person, rng)
        n = write_bin(os.path.join(a.out, f'particles-{name}.bin'), p)
        counts = [int((p['stage'] == s).sum()) for s in range(7)]
        tiers[name] = dict(file=f'particles-{name}.bin', count=n, step=step, stride=16, stageCounts=counts)
        log(f'tier {name}: step {step}  particles {n}  per stage {counts}')

    ys, xs = np.nonzero(person)
    meta = dict(
        version=1,
        reference=dict(width=W, height=H, file='reference.webp', fallback='reference.jpg'),
        lettersMask=dict(file='letters-mask.png', width=W // 2, height=H // 2),
        personMask=dict(file='person-mask.png', width=W // 2, height=H // 2,
                        bbox=[int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
                        center=[float(xs.mean()), float(ys.mean())]),
        capHeight=[286, 1122],
        atlas=dict(file='letters-sdf.png', **atlas_info),
        letters=letters,
        calibration=calibrate_letters(ref, P, letters, letter_mask),
        tint=tint_info,
        stages=STAGES,
        particles=tiers,
        head=head_info,
        positionScale=8,
    )
    with open(os.path.join(a.out, 'meta.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    log('meta written')

    if a.debug:
        # spawn / target preview for the hi tier
        p = sample_particles(ref, P, stage, 6, spawner, person, rng)
        vis = np.zeros((H, W, 3), np.uint8)
        t = p['t'].astype(int)
        vis[np.clip(t[:, 1], 0, H - 1), np.clip(t[:, 0], 0, W - 1)] = (p['rgb'] * 255).astype(np.uint8)
        s = p['s'].astype(int)
        vis[np.clip(s[:, 1], 0, H - 1), np.clip(s[:, 0], 0, W - 1)] = (255, 255, 0)
        Image.fromarray(vis).resize((W // 2, H // 2), Image.NEAREST).save(os.path.join(a.debug, 'targets_spawns_half.png'))


if __name__ == '__main__':
    main()
