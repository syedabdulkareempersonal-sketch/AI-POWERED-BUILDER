"""Procedural sound design for DEEN VS DUNIYA.

Builds an ambience/effects bed synced to the film timeline (film t = VO t + 4.0), ducks it under the
voice-over, guarantees headroom sample-by-sample, and mixes it with the untouched VO.
Outputs: sfx_bed.wav (bed only), mix.wav (VO + bed), vo_placed.wav (VO only, placed at +4.0 s).
"""
import json
import sys
import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100
DUR = 172.0
N = int(round(DUR * SR))
OFF = 4.0
rng = np.random.default_rng(20261129)
HERE = sys.argv[1] if len(sys.argv) > 1 else '.'
VO_PATH = sys.argv[2] if len(sys.argv) > 2 else '../vo44.wav'

amb = np.zeros((N, 2))   # ambience bed (ducked strongly under VO)
fx = np.zeros((N, 2))    # hits / events (ducked moderately)
send = np.zeros((N, 2))  # reverb send


def tt(n):
    return np.arange(n) / SR


def db(x):
    return 10 ** (x / 20)


def sos(kind, f, order=2):
    return signal.butter(order, f, btype=kind, fs=SR, output='sos')


def filt(x, kind, f, order=2):
    return signal.sosfilt(sos(kind, f, order), x)


def white(n, seed=None):
    g = np.random.default_rng(seed) if seed is not None else rng
    return g.standard_normal(n)


def pink(n, seed=None):
    w = white(n, seed)
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1, -2.494956002, 2.017265875, -0.522189400]
    return signal.lfilter(b, a, w) * 3.0


def brown(n, seed=None):
    w = white(n, seed)
    y = signal.lfilter([1], [1, -0.995], w)
    return y / (np.abs(y).max() + 1e-9)


def smooth_noise(n, rate_hz, seed):
    """slow random modulation 0..1"""
    k = max(4, int(n / SR * rate_hz) + 4)
    pts = np.random.default_rng(seed).random(k)
    x = np.linspace(0, k - 3, n)
    i = np.floor(x).astype(int)
    f = x - i
    f = f * f * (3 - 2 * f)
    return pts[i] * (1 - f) + pts[i + 1] * f


def env_pts(n, pts):
    """piecewise-linear envelope from [(time_s, value), ...] relative to signal start"""
    ts = np.array([p[0] for p in pts]) * SR
    vs = np.array([p[1] for p in pts])
    return np.interp(np.arange(n), ts, vs)


def sweep_filter(x, kind, f_of_t, block=512, order=2):
    """time-varying butterworth (block-wise coefficient update)"""
    y = np.zeros_like(x)
    zi = None
    for s in range(0, len(x), block):
        e = min(len(x), s + block)
        fc = float(np.clip(f_of_t((s + e) / 2 / SR), 20, SR / 2.2))
        if kind == 'band':
            lo, hi = fc / 1.6, fc * 1.6
            so = signal.butter(order, [max(lo, 20), min(hi, SR / 2.2)], btype='band', fs=SR, output='sos')
        else:
            so = signal.butter(order, fc, btype=kind, fs=SR, output='sos')
        if zi is None or zi.shape[0] != so.shape[0]:
            zi = np.zeros((so.shape[0], 2))
        y[s:e], zi = signal.sosfilt(so, x[s:e], zi=zi)
    return y


def place(bus, sig, t0, gain=1.0, pan=0.0, width=0.0):
    """mono or stereo signal into bus at film time t0 (s); pan -1..1 constant power"""
    s = int(round(t0 * SR))
    if sig.ndim == 1:
        a = (pan + 1) * np.pi / 4
        st = np.stack([sig * np.cos(a), sig * np.sin(a)], 1) * np.sqrt(2)
    else:
        st = sig
    if s < 0:
        st = st[-s:]
        s = 0
    e = min(N, s + len(st))
    if e > s:
        bus[s:e] += st[: e - s] * gain


def stereo_noise(n, kind='pink', seed=1):
    f = pink if kind == 'pink' else (brown if kind == 'brown' else white)
    return np.stack([f(n, seed), f(n, seed + 101)], 1)


# ------------------------------------------------------------------ generators
def sub_boom(dur=2.5, f0=80, f1=34, tau=0.35, decay=1.1):
    t = tt(int(dur * SR))
    f = f1 + (f0 - f1) * np.exp(-t / tau)
    ph = 2 * np.pi * np.cumsum(f) / SR
    a = np.exp(-t / decay) * (1 - np.exp(-t / 0.004))
    click = filt(white(len(t), 5), 'low', 900) * np.exp(-t / 0.012) * 0.6
    return np.sin(ph) * a + click


def crack(dur=0.6, seed=3, bright=2500):
    n = int(dur * SR)
    t = tt(n)
    g = np.random.default_rng(seed)
    x = np.zeros(n)
    k = int(dur * 380)
    pos = np.sort(g.random(k) ** 1.6 * n * 0.9).astype(int)
    for p in pos:
        L = int(g.integers(30, 300))
        e = min(n, p + L)
        x[p:e] += g.standard_normal(e - p) * np.exp(-np.arange(e - p) / (L * 0.25)) * g.random()
    x = filt(x, 'high', bright * 0.4) * np.exp(-t / (dur * 0.4))
    return x / (np.abs(x).max() + 1e-9)


def debris(dur=2.5, seed=11, density=60):
    n = int(dur * SR)
    t = tt(n)
    g = np.random.default_rng(seed)
    x = np.zeros(n)
    k = int(dur * density)
    pos = (np.sort(g.random(k)) ** 1.8 * n).astype(int)
    for p in pos:
        L = int(g.integers(200, 2500))
        e = min(n, p + L)
        f = g.uniform(600, 4500)
        seg = g.standard_normal(e - p) * np.exp(-np.arange(e - p) / (L * 0.2))
        seg = filt(seg, 'band', [f / 1.5, min(f * 1.5, 18000)])
        x[p:e] += seg * (0.3 + g.random()) * np.exp(-p / n * 2.5)
    return x / (np.abs(x).max() + 1e-9)


def whoosh(dur=1.4, f_lo=250, f_hi=3200, seed=21, peak=0.55):
    n = int(dur * SR)
    x = pink(n, seed)
    def fc(t):
        u = t / dur
        return f_lo * (f_hi / f_lo) ** (np.sin(np.pi * min(1, u)) ** 1.5)
    y = sweep_filter(x, 'band', fc)
    t = tt(n) / dur
    a = np.where(t < peak, (t / peak) ** 2, np.exp(-(t - peak) / (1 - peak) * 3.5))
    y = y * a
    return y / (np.abs(y).max() + 1e-9)


def riser(dur=2.5, f0=300, f1=5000, seed=31):
    n = int(dur * SR)
    x = pink(n, seed)
    y = sweep_filter(x, 'band', lambda t: f0 * (f1 / f0) ** (t / dur))
    t = tt(n) / dur
    y = y * t ** 2.2
    sh = sum(np.sin(2 * np.pi * f * tt(n) * (1 + 0.02 * t)) * 0.15 for f in (1760, 2637, 3520))
    y = y / (np.abs(y).max() + 1e-9) + sh * t ** 3
    return y / (np.abs(y).max() + 1e-9)


def bowl(f, dur=6.0, bright=1.0, seed=41):
    """struck resonant metal bowl: inharmonic partials with long decays and slight beating"""
    n = int(dur * SR)
    t = tt(n)
    parts = [(1.0, 1.0, 3.2), (2.71, 0.5 * bright, 2.0), (5.18, 0.28 * bright, 1.1), (8.43, 0.14 * bright, 0.6)]
    y = np.zeros(n)
    for r, a, d in parts:
        y += a * np.sin(2 * np.pi * f * r * t) * (1 + 0.25 * np.sin(2 * np.pi * (0.6 + r * 0.3) * t)) * np.exp(-t / d)
    strike = filt(white(n, seed), 'band', [f * 2, min(f * 12, 16000)]) * np.exp(-t / 0.01) * 0.25
    att = 1 - np.exp(-t / 0.003)
    return (y * att + strike) / 2.0


def chime(f, dur=2.5):
    n = int(dur * SR)
    t = tt(n)
    y = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / d) for r, a, d in [(1, 1, 1.2), (2.0, 0.35, 0.6), (3.01, 0.2, 0.3), (4.2, 0.1, 0.2)])
    return y * (1 - np.exp(-t / 0.002)) / 1.6


def drone(dur, base, ratios=(1, 1.5, 2), seed=51, air=0.25):
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros((n, 2))
    for i, r in enumerate(ratios):
        for ch, det in enumerate((-0.15, 0.15)):
            m = 0.75 + 0.25 * smooth_noise(n, 0.15, seed + i * 7 + ch)
            y[:, ch] += np.sin(2 * np.pi * (base * r + det * (i + 1)) * t + i) * m / (1 + i * 0.8)
    nz = stereo_noise(n, 'pink', seed + 300)
    nz = np.stack([filt(nz[:, 0], 'band', [base * 2, base * 10]), filt(nz[:, 1], 'band', [base * 2, base * 10])], 1)
    y += nz / (np.abs(nz).max() + 1e-9) * air
    return y / (np.abs(y).max() + 1e-9)


def wind(dur, lo=180, hi=1200, seed=61, gust=0.6):
    n = int(dur * SR)
    out = np.zeros((n, 2))
    for ch in range(2):
        x = pink(n, seed + ch * 13)
        mod = smooth_noise(n, 0.35, seed + 50 + ch)
        y = sweep_filter(x, 'band', lambda t, m=mod: lo * (hi / lo) ** float(m[min(n - 1, int(t * SR))]), block=1024)
        out[:, ch] = y * (1 - gust + gust * mod)
    return out / (np.abs(out).max() + 1e-9)


def room(dur, seed=71, lp=380):
    n = int(dur * SR)
    x = stereo_noise(n, 'brown', seed)
    x = np.stack([filt(x[:, 0], 'low', lp), filt(x[:, 1], 'low', lp)], 1)
    return x / (np.abs(x).max() + 1e-9)


def glass_shimmer(dur, freqs=(1568, 2349, 3136, 3951), seed=81):
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros((n, 2))
    for i, f in enumerate(freqs):
        for ch in range(2):
            am = smooth_noise(n, 0.5, seed + i * 3 + ch) ** 2
            y[:, ch] += np.sin(2 * np.pi * (f + (ch - 0.5) * 1.3) * t) * am / (1 + i * 0.5)
    return y / (np.abs(y).max() + 1e-9)


def fizzle(dur, f=220, seed=91):
    n = int(dur * SR)
    t = tt(n)
    g = np.random.default_rng(seed)
    hum = np.sin(2 * np.pi * f * t * (1 - 0.08 * t / dur)) * 0.4 + np.sin(2 * np.pi * f * 1.5 * t) * 0.2
    gate = (smooth_noise(n, 9, seed) > 0.35).astype(float)
    gate = filt(gate, 'low', 60)
    cr = filt(white(n, seed + 1), 'high', 2500) * (g.random(n) > 0.997) * 6
    y = (hum * gate + filt(cr, 'low', 9000)) * np.minimum(1, t / 0.3) * np.exp(-np.maximum(0, t - dur * 0.6) / (dur * 0.15))
    return y / (np.abs(y).max() + 1e-9)


def glitch_hit(dur=0.7, f=520, seed=101):
    n = int(dur * SR)
    t = tt(n)
    mod = np.sin(2 * np.pi * f * 2.37 * t) * 4 * np.exp(-t / 0.2)
    y = np.sin(2 * np.pi * f * t + mod) * np.exp(-t / 0.18)
    y += filt(white(n, seed), 'band', [1200, 6000]) * np.exp(-t / 0.05) * 0.5
    stutter = (np.floor(t * 38) % 3 != 1).astype(float)
    return y * stutter


def ice(dur, seed=111):
    n = int(dur * SR)
    g = np.random.default_rng(seed)
    x = np.zeros(n)
    t = tt(n) / dur
    dens = 0.0004 + 0.004 * t
    hits = g.random(n) < dens
    idx = np.nonzero(hits)[0]
    for p in idx:
        L = int(g.integers(40, 400))
        e = min(n, p + L)
        x[p:e] += g.standard_normal(e - p) * np.exp(-np.arange(e - p) / (L * 0.2)) * g.random()
    x = filt(x, 'high', 3000)
    return x / (np.abs(x).max() + 1e-9)


def swell(dur, base=146.8, ratios=(1, 1.5, 2, 3), seed=121, curve=2.0):
    d = drone(dur, base, ratios, seed, air=0.4)
    a = (tt(len(d)) / dur) ** curve
    return d * a[:, None]


def thud(f=62, dur=0.6):
    t = tt(int(dur * SR))
    y = np.sin(2 * np.pi * f * t * (1 + 0.6 * np.exp(-t / 0.03))) * np.exp(-t / 0.16)
    y += filt(white(len(t), 7), 'low', 1800) * np.exp(-t / 0.008) * 0.35
    return y


def flame(dur, seed=131):
    n = int(dur * SR)
    x = filt(white(n, seed), 'band', [150, 900]) * (0.5 + 0.5 * smooth_noise(n, 6, seed))
    return x / (np.abs(x).max() + 1e-9)


def seg_env(dur, fade_in, fade_out):
    n = int(dur * SR)
    return env_pts(n, [(0, 0), (fade_in, 1), (max(fade_in, dur - fade_out), 1), (dur, 0)])


def bed(sig2, t0, dur, gain_db, fade_in=1.0, fade_out=1.0, extra_env=None):
    e = seg_env(dur, fade_in, fade_out)
    if extra_env is not None:
        x = np.ones(len(e)) * extra_env[-1]
        m = min(len(e), len(extra_env)); x[:m] = extra_env[:m]
        e = e * x
    n = min(len(e), len(sig2))
    place(amb, sig2[:n] * e[:n, None], t0, db(gain_db))


# ------------------------------------------------------------------ the score of sounds (film seconds)
D2, A1 = 73.42, 55.0

# ACT I ------------------------------------------------------------
bed(drone(34, A1, (1, 2, 3), 1, 0.3), 0.0, 34.0, -27, 2.5, 2.0, env_pts(int(34 * SR), [(0, .7), (3.6, 1), (7, .9), (20, 1.1), (21, .7), (30.8, 1.2), (34, .8)]))
place(fx, riser(2.8, 250, 5200, 2), 0.9, db(-27))
place(fx, bowl(146.8, 7, 0.7, 3), 3.62, db(-25)); place(send, bowl(146.8, 7, 0.7, 3), 3.62, db(-28))
place(fx, sub_boom(1.8, 70, 38, 0.2, 0.6), 3.62, db(-20))
place(fx, crack(0.7, 4, 3000), 7.08, db(-21), pan=0.0); place(send, crack(0.7, 4, 3000), 7.08, db(-24))
place(fx, sub_boom(1.6, 60, 32, 0.25, 0.7), 7.08, db(-17))
rum = room(2.2, 5, 140); place(fx, rum * seg_env(2.2, 0.1, 1.2)[:, None], 7.1, db(-24))
place(fx, whoosh(1.4, 200, 2400, 7), 8.45, db(-29), pan=-0.3)

bed(room(14.2, 8, 300), 8.6, 14.0, -33, 1.0, 1.5)
for i, ts in enumerate([10.16, 12.62, 15.26, 17.68]):
    place(fx, thud(58 + 4 * (i % 2), 0.6), ts, db(-19))
    place(send, chime(880 if i % 3 == 0 else 659.3, 1.5), ts, db(-38))
for ts, pan in [(10.75, 0.5), (12.95, 0.4), (15.45, 0.45)]:
    place(fx, whoosh(1.3, 180, 1800, int(ts * 10)), ts - 0.5, db(-31), pan=pan)
tension = room(2.4, 9, 160) * env_pts(int(2.4 * SR), [(0, 0), (2.25, 1), (2.4, 0)])[:, None]
place(fx, tension, 17.75, db(-21))
place(fx, riser(2.2, 120, 2200, 10), 17.95, db(-30))
place(fx, sub_boom(3.0, 90, 30, 0.3, 1.2), 20.12, db(-15))
place(fx, crack(1.0, 12, 1800), 20.12, db(-17)); place(send, crack(1.0, 12, 1800), 20.12, db(-18))
place(fx, debris(2.6, 13, 70), 20.2, db(-21), pan=0.1); place(send, debris(2.6, 13, 70), 20.2, db(-25))
place(fx, whoosh(1.2, 150, 1500, 14), 21.6, db(-30))

# E7 fracture
bed(wind(13, 160, 900, 15), 21.6, 12.6, -31, 1.5, 1.0, env_pts(int(13 * SR), [(0, .6), (6, .8), (9.2, 1.0), (12, .55)]))
place(fx, swell(1.6, 110, (1, 2), 16, 1.0) * seg_env(1.6, 0.4, 1.0)[:, None], 22.35, db(-27))
place(fx, crack(1.4, 17, 2200), 23.16, db(-20), pan=-0.2); place(fx, crack(1.2, 18, 2600), 23.4, db(-23), pan=0.3)
place(send, crack(1.4, 17, 2200), 23.16, db(-23))
tect = room(5.0, 19, 110) * env_pts(int(5 * SR), [(0, 0), (1, .8), (3.5, 1), (5, 0)])[:, None]
place(fx, tect, 23.9, db(-19))
place(fx, debris(4.0, 20, 18), 24.3, db(-31), pan=0.2)
for k in range(9):
    ts = 28.9 + k * 0.33 + (k % 3) * 0.07
    place(send, thud(900 + 300 * (k % 4), 0.05) * 0.3, ts, db(-40), pan=(k % 5 - 2) / 3)
place(fx, sub_boom(4.0, 55, 26, 0.5, 1.8), 30.80, db(-12))
place(send, sub_boom(4.0, 55, 26, 0.5, 1.8), 30.80, db(-26))

# ACT II -----------------------------------------------------------
city = room(5.5, 22, 220) + 0.25 * stereo_noise(int(5.5 * SR), 'pink', 23) * 0.15
city[:, 1] *= 0.45
bed(city, 33.2, 5.4, -33, 1.2, 1.5)
bed(wind(18.5, 200, 1100, 24), 33.2, 18.2, -32, 1.5, 1.5)
place(fx, whoosh(1.8, 160, 1600, 25), 37.4, db(-30), pan=0.4)
place(fx, whoosh(1.6, 160, 1400, 26), 40.7, db(-31), pan=-0.2)
tone = np.sin(2 * np.pi * 1318.5 * tt(int(0.8 * SR))) * env_pts(int(0.8 * SR), [(0, 0), (0.7, 1), (0.8, 0)])
place(fx, tone, 41.7, db(-38)); place(fx, chime(2637, 0.8), 42.42, db(-33)); place(send, chime(2637, 0.8), 42.42, db(-34))
bed(swell(7.2, 110, (1, 1.5, 2), 27, 1.3), 44.1, 7.2, -30, 1.0, 1.0)

bed(glass_shimmer(12.6, seed=28), 50.8, 12.4, -36, 1.2, 1.0)
bed(room(12.6, 29, 240), 50.8, 12.4, -36, 1.0, 1.0)
for ts in [56.92, 59.04, 60.24, 62.58]:
    w = whoosh(0.9, 2000, 7000, int(ts * 7), 0.35)
    place(fx, w, ts - 0.1, db(-30), pan=0.6 if ts % 2 > 1 else -0.6)
    place(send, chime(3136, 1.2), ts, db(-40))

bed(room(16.6, 30, 420), 62.4, 16.6, -30, 1.4, 1.2)
bed(drone(16.6, D2, (1, 1.5, 2), 31, 0.2), 62.4, 16.6, -32, 2.0, 1.5)
for k in range(12):
    ts = 70.0 + k * 0.25
    lamp = filt(white(int(0.5 * SR), 200 + k), 'low', 500) * np.exp(-tt(int(0.5 * SR)) / 0.09)
    place(fx, lamp, ts, db(-33 - k * 0.6), pan=(0.4 if k % 2 else -0.4) * (1 - k / 14))
place(fx, swell(5.5, 146.8, (1, 1.5, 2), 32, 1.6) * seg_env(5.5, 0.3, 1.5)[:, None], 73.4, db(-30))

bed(wind(12.0, 150, 800, 33), 78.3, 11.9, -32, 1.2, 1.0)
bed(drone(12.0, A1, (1, 2), 34, 0.15), 78.3, 11.9, -33, 1.5, 1.0)
place(fx, fizzle(3.8, 220, 35), 85.95, db(-33), pan=0.5)
place(fx, fizzle(3.8, 164.8, 36), 86.05, db(-33), pan=-0.5)
place(fx, whoosh(1.5, 300, 2600, 37), 89.6, db(-31))

bed(glass_shimmer(13.3, (523.3, 531.0, 1046.5, 1569), 38), 89.7, 13.2, -37, 1.0, 1.0)
place(fx, glitch_hit(0.8, 520, 39), 92.40, db(-27), pan=-0.5)
place(fx, glitch_hit(0.8, 392, 40), 94.94, db(-27), pan=0.5)
place(fx, ice(6.3, 41), 96.4, db(-31))
place(send, ice(6.3, 41), 96.4, db(-35))

bed(wind(13.2, 120, 700, 42), 102.4, 13.0, -31, 1.2, 1.5, env_pts(int(13.2 * SR), [(0, 1), (7, 1), (10, .5), (13.2, .3)]))
bed(drone(7.6, A1 * 0.75, (1, 2), 43, 0.3), 102.4, 7.4, -32, 1.0, 1.5)

# ACT III ----------------------------------------------------------
bed(swell(6.5, 146.8, (1, 1.5, 2, 3), 44, 1.8), 109.0, 6.4, -30, 0.5, 0.6)
place(fx, riser(1.3, 300, 4500, 45), 110.85, db(-30))
place(fx, sub_boom(2.5, 60, 36, 0.3, 1.0), 112.1, db(-18))
place(fx, bowl(220.0, 6, 0.8, 46), 112.1, db(-27)); place(send, bowl(220.0, 6, 0.8, 46), 112.1, db(-28))
place(fx, flame(4.0, 47) * 0.6, 115.1, db(-36))
place(fx, riser(2.6, 200, 6000, 48), 116.3, db(-28))
place(fx, sub_boom(2.0, 70, 40, 0.2, 0.9), 118.9, db(-19))
place(fx, whoosh(1.4, 400, 7000, 49, 0.25), 118.75, db(-28))

bed(drone(47.5, D2, (1, 1.5, 2, 3), 50, 0.25), 118.6, 47.4, -31, 1.5, 0.8,
    env_pts(int(47.5 * SR), [(0, .8), (27, 1.0), (32.0, .55), (40.0, .65), (43.2, 1.2), (47.5, 1.3)]))
place(fx, debris(1.6, 51, 25), 118.7, db(-33))
place(fx, glass_shimmer(1.8, (2349, 3136, 3951, 4699), 52) * seg_env(1.8, .2, 1.2)[:, None], 119.0, db(-31))
petals = [(126.47, 293.66), (131.18, 329.63), (134.50, 369.99), (136.98, 440.0), (140.58, 493.88), (143.04, 587.33)]
for ts, f in petals:
    b = bowl(f, 6.0, 0.8, int(f))
    place(fx, b, ts, db(-25)); place(send, b, ts, db(-27))
for ts in [127.90, 132.50, 135.70, 139.14, 141.70, 144.26]:
    place(send, chime(1174.7, 1.6), ts, db(-41))
place(fx, riser(3.0, 200, 3800, 53), 145.6, db(-31))
place(fx, sub_boom(2.4, 66, 36, 0.3, 1.0), 148.55, db(-20))
place(fx, bowl(146.83, 7.0, 0.7, 54), 148.55, db(-25)); place(fx, bowl(220.0, 7.0, 0.6, 55), 148.6, db(-27))
place(send, bowl(146.83, 7.0, 0.7, 54), 148.55, db(-26))
down = sweep_filter(stereo_noise(int(2.0 * SR), 'pink', 56)[:, 0], 'low', lambda t: 3000 * (200 / 3000) ** (t / 2.0))
place(fx, down / (np.abs(down).max() + 1e-9) * seg_env(2.0, 0.2, 0.8), 150.9, db(-33))
for ts, f in [(154.48, 880.0), (154.80, 987.77), (156.42, 1174.66)]:
    place(fx, chime(f, 2.4), ts, db(-31)); place(send, chime(f, 2.4), ts, db(-33))
place(fx, swell(2.6, 146.8, (1, 2, 3), 57, 1.5) * seg_env(2.6, .2, .8)[:, None], 158.55, db(-29))
place(fx, riser(1.9, 200, 4000, 58), 159.95, db(-30))
place(fx, sub_boom(4.0, 80, 30, 0.35, 1.6), 161.83, db(-16))
place(fx, bowl(146.83, 8.0, 1.0, 59), 161.83, db(-21)); place(fx, bowl(220.0, 8.0, 0.8, 60), 161.86, db(-24))
place(send, bowl(146.83, 8.0, 1.0, 59), 161.83, db(-21))
place(fx, glass_shimmer(3.5, (2349, 2960, 3520, 4699), 61) * seg_env(3.5, .05, 2.5)[:, None], 161.83, db(-28))
place(fx, whoosh(1.5, 400, 8000, 62, 0.3), 165.2, db(-27))

# closing
bed(drone(6.8, D2, (1, 1.5, 2), 63, 0.2), 165.2, 6.8, -30, 0.6, 3.2)
place(fx, riser(2.2, 150, 2600, 64), 166.0, db(-33))
place(fx, sub_boom(2.6, 60, 34, 0.25, 1.1), 168.2, db(-19))
place(fx, bowl(146.83, 6.0, 0.7, 65), 168.2, db(-24)); place(send, bowl(146.83, 6.0, 0.7, 65), 168.2, db(-25))

# transition accents
place(fx, swell(1.8, 110, (1, 2), 70, 1.2) * seg_env(1.8, 0.6, 1.0)[:, None], 33.0, db(-30))          # out of black into dusk
wipe = whoosh(1.3, 1200, 9000, 71, 0.45)
place(fx, np.stack([wipe * np.linspace(1, 0.3, len(wipe)), wipe * np.linspace(0.3, 1, len(wipe))], 1), 50.6, db(-30))  # light wipe R->L
place(send, chime(2349.3, 1.5), 50.95, db(-40))
place(fx, whoosh(1.6, 150, 2200, 72, 0.6), 77.9, db(-29))                                              # push through the doorway
place(fx, whoosh(1.4, 200, 2000, 73, 0.5), 102.2, db(-30))                                             # into the nadir aerial
place(fx, whoosh(1.2, 300, 2500, 74, 0.5), 114.8, db(-32))                                             # into the rituals

# ------------------------------------------------------------------ reverb (synthetic hall IR)
def hall_ir(sec=3.6, seed=99):
    n = int(sec * SR)
    t = tt(n)
    ir = np.zeros((n, 2))
    for ch in range(2):
        x = white(n, seed + ch) * np.exp(-t / 0.62)
        lo = filt(x, 'low', 2500) * (1 - np.exp(-t / 0.4))
        x = x * np.exp(-t / 0.25) + lo
        x[: int(0.018 * SR)] = 0
        ir[:, ch] = x
    return ir / np.sqrt((ir ** 2).sum(0)).max()

ir = hall_ir()
wet = np.stack([signal.fftconvolve(send[:, c] + 0.25 * fx[:, c], ir[:, c])[:N] for c in range(2)], 1)

# ------------------------------------------------------------------ VO + ducking + headroom
vo, sr = sf.read(VO_PATH, always_2d=True)
assert sr == SR, sr
vo_placed = np.zeros((N, 2))
s0 = int(round(OFF * SR))
vo_placed[s0:s0 + len(vo)] = vo[: N - s0]

mono = np.abs(vo_placed).max(1)
att, rel = np.exp(-1 / (0.015 * SR)), np.exp(-1 / (0.35 * SR))
envv = signal.lfilter([1 - rel], [1, -rel], mono)          # release-smoothed
envv = np.maximum(envv, signal.lfilter([1 - att], [1, -att], mono))
vo_on = np.clip(envv / 0.08, 0, 1)                          # 0 = silence, 1 = speech
duck_amb = db(-9 * vo_on)
duck_fx = db(-4 * vo_on)
bedmix = amb * duck_amb[:, None] + fx * duck_fx[:, None] + wet * 0.55 * db(-5 * vo_on)[:, None]

# a gentle high-shelf dip on the bed while speech is present, to keep consonants clear
hp = np.stack([filt(bedmix[:, c], 'high', 2200) for c in range(2)], 1)
bedmix = bedmix - hp * (0.45 * vo_on)[:, None]

# global fade in/out of the bed
g = np.ones(N)
g[: int(0.4 * SR)] = np.linspace(0, 1, int(0.4 * SR))
fo0 = int(170.5 * SR)
g[fo0:] = np.linspace(1, 0, N - fo0)
bedmix *= g[:, None]

# headroom guard: the VO is sacred — scale the bed so |VO + bed| never exceeds -0.5 dBFS
ceiling = db(-0.5)
need = np.abs(bedmix).max(1)
room_ = np.maximum(ceiling - np.abs(vo_placed).max(1), 0)
from scipy.ndimage import minimum_filter1d, uniform_filter1d
graw = np.where(need > room_, room_ / (need + 1e-12), 1.0)   # per-sample gain that would just fit
win = int(0.01 * SR)
gmin = minimum_filter1d(graw, size=2 * win + 1)               # look-ahead/behind 10 ms
gsm = np.minimum(uniform_filter1d(gmin, size=win), graw)      # smooth, but never above what fits
bedmix *= gsm[:, None]

mix = vo_placed + bedmix
peak = np.abs(mix).max()
print('bed peak dBFS', 20 * np.log10(np.abs(bedmix).max() + 1e-12))
print('mix peak dBFS', 20 * np.log10(peak))
print('guard engaged samples', int((gsm < 0.999).sum()))
assert peak <= 1.0

sf.write(f'{HERE}/sfx_bed.wav', bedmix.astype(np.float32), SR, subtype='FLOAT')
sf.write(f'{HERE}/vo_placed.wav', vo_placed.astype(np.float32), SR, subtype='FLOAT')
sf.write(f'{HERE}/mix.wav', mix.astype(np.float32), SR, subtype='FLOAT')
json.dump({'sr': SR, 'dur': DUR, 'offset': OFF}, open(f'{HERE}/mix_meta.json', 'w'))
print('ok')
