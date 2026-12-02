"""Original score + automotive sound design for the Kadapa Cars brand film (58 s).
Sections: 0-6 mysterious opening | 6-14 reveal build | 14-32 driving (rhythmic) | 32-46 expansive journey/destinations
| 46-52 brand resolution | 52-58 CTA hold.  Output: score.wav (music), sfx.wav, mix.wav (stereo float, -1 dBTP ceiling).
"""
import numpy as np, soundfile as sf
from scipy import signal
SR = 44100; DUR = 58.0; N = int(DUR * SR); T = np.arange(N) / SR
rng = np.random.default_rng(7)
music = np.zeros((N, 2)); sfx = np.zeros((N, 2))

def db(x): return 10 ** (x / 20)
def sos(kind, f, o=2): return signal.butter(o, f, btype=kind, fs=SR, output='sos')
def filt(x, kind, f, o=2): return signal.sosfilt(sos(kind, f, o), x)
def env_pts(n, pts):
    return np.interp(np.arange(n), [p[0] * SR for p in pts], [p[1] for p in pts])
def put(bus, sig, at, g=1.0, pan=0.0):
    s = int(at * SR)
    if sig.ndim == 1:
        a = (pan + 1) * np.pi / 4; sig = np.stack([sig * np.cos(a), sig * np.sin(a)], 1) * 1.2
    if s < 0: sig = sig[-s:]; s = 0
    e = min(N, s + len(sig)); bus[s:e] += sig[:e - s] * g
def adsr(n, a, d, s_, r):
    t = np.arange(n) / SR; tot = n / SR
    e = np.minimum(t / max(a, 1e-4), 1.0) * np.where(t < a, 1, np.maximum(s_, 1 - (1 - s_) * (t - a) / max(d, 1e-4)))
    e = np.where(t > tot - r, e * np.clip((tot - t) / r, 0, 1), e); return e
def smooth_noise(n, rate, seed):
    k = max(4, int(n / SR * rate) + 4); pts = np.random.default_rng(seed).random(k)
    x = np.linspace(0, k - 3, n); i = np.floor(x).astype(int); f = x - i; f = f * f * (3 - 2 * f)
    return pts[i] * (1 - f) + pts[i + 1] * f

# ---------- instruments
def pad(freqs, dur, seed=1, bright=1200, detune=0.3):
    n = int(dur * SR); t = np.arange(n) / SR; out = np.zeros((n, 2))
    for i, f in enumerate(freqs):
        for ch, d in enumerate((-detune, detune)):
            saw = signal.sawtooth(2 * np.pi * (f + d * (1 + i * .3)) * t + i)
            sq = np.sin(2 * np.pi * f * 2 * t) * .15
            out[:, ch] += (saw * .6 + sq) / (1 + i * .4)
    cut = bright * (0.6 + 0.4 * smooth_noise(n, .2, seed))
    y = np.zeros_like(out)
    for s in range(0, n, 2048):
        e = min(n, s + 2048); so = sos('low', float(np.clip(cut[s], 200, 12000)), 2)
        y[s:e] = signal.sosfilt(so, out[s:e], axis=0)
    return y / (np.abs(y).max() + 1e-9)
def pluck(f, dur=1.5, bright=4.0):
    n = int(dur * SR); t = np.arange(n) / SR
    y = sum(np.sin(2 * np.pi * f * k * t) * np.exp(-t * (2.0 + k * bright)) / k for k in (1, 2, 3, 5))
    return y * (1 - np.exp(-t * 600))
def bell(f, dur=4.0):
    n = int(dur * SR); t = np.arange(n) / SR
    y = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / d) for r, a, d in [(1, 1, 2.5), (2.76, .4, 1.2), (5.4, .2, .6)])
    return y * (1 - np.exp(-t * 800)) / 1.6
def strings(freqs, dur, seed=3):
    n = int(dur * SR); t = np.arange(n) / SR; out = np.zeros((n, 2))
    for i, f in enumerate(freqs):
        for ch in range(2):
            vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t + ch + i)
            x = signal.sawtooth(2 * np.pi * f * vib * t) + 0.5 * signal.sawtooth(2 * np.pi * f * 1.002 * t + 1)
            out[:, ch] += filt(x, 'low', 2500 + 400 * i) / (1 + i * .3)
    return out / (np.abs(out).max() + 1e-9)
def sub(f, dur): t = np.arange(int(dur * SR)) / SR; return np.sin(2 * np.pi * f * t) * (1 - np.exp(-t * 200))
def kick(dur=.45, f0=120, f1=45):
    t = np.arange(int(dur * SR)) / SR; f = f1 + (f0 - f1) * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9) * (1 - np.exp(-t * 2000))
def boom(dur=3.0, f0=90, f1=32):
    t = np.arange(int(dur * SR)) / SR; f = f1 + (f0 - f1) * np.exp(-t / .3)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 1.1)
    click = filt(rng.standard_normal(len(t)), 'low', 1200) * np.exp(-t / .015) * .5
    return body + click
def hat(dur=.08, open_=False):
    n = int((0.35 if open_ else dur) * SR); t = np.arange(n) / SR
    return filt(rng.standard_normal(n), 'high', 7000) * np.exp(-t / (0.09 if open_ else 0.02)) * .6
def snare(dur=.3):
    n = int(dur * SR); t = np.arange(n) / SR
    return (filt(rng.standard_normal(n), 'band', [1500, 6000]) * np.exp(-t / .07) + np.sin(2 * np.pi * 190 * t) * np.exp(-t / .05)) * .8
def riser(dur, f0=200, f1=6000, seed=9):
    n = int(dur * SR); x = rng.standard_normal(n); y = np.zeros(n); tt = np.arange(n) / SR / dur
    for s in range(0, n, 1024):
        e = min(n, s + 1024); fc = f0 * (f1 / f0) ** tt[s]
        y[s:e] = signal.sosfilt(sos('band', [fc / 1.5, min(fc * 1.5, 18000)]), x[s:e])
    return y / (np.abs(y).max() + 1e-9) * tt ** 2
def whoosh(dur=1.0, lo=300, hi=3000, peak=.5):
    n = int(dur * SR); x = rng.standard_normal(n); y = np.zeros(n); tt = np.arange(n) / SR / dur
    for s in range(0, n, 1024):
        e = min(n, s + 1024); fc = lo * (hi / lo) ** (np.sin(np.pi * min(1, tt[s])) ** 1.5)
        y[s:e] = signal.sosfilt(sos('band', [fc / 1.6, min(fc * 1.6, 18000)]), x[s:e])
    a = np.where(tt < peak, (tt / peak) ** 2, np.exp(-(tt - peak) / (1 - peak) * 3.5))
    return y / (np.abs(y).max() + 1e-9) * a

# ---------- harmony (D minor → D major lift at the brand)   Dm  Bb  F  C   |  D  G  A  D
Dm = [73.42, 110.0, 146.83, 174.61, 220.0]; Bb = [58.27, 116.54, 174.61, 233.08, 293.66]
F = [87.31, 130.81, 174.61, 261.63, 349.23]; C = [65.41, 130.81, 196.0, 261.63, 329.63]
D = [73.42, 146.83, 220.0, 293.66, 369.99]; G = [98.0, 146.83, 196.0, 293.66, 392.0]; A = [110.0, 164.81, 220.0, 277.18, 329.63]

# 0-6 mysterious: low drone + air + sparse bell
d = pad([36.71, 73.42, 110.0], 15, 1, 500); put(music, d * env_pts(len(d), [(0, 0), (2, .9), (12, 1), (15, 0)])[:, None], 0, .35)
air = np.stack([filt(rng.standard_normal(int(14 * SR)), 'band', [1500, 6000]) for _ in range(2)], 1); air /= np.abs(air).max()
put(music, air * env_pts(len(air), [(0, 0), (3, 1), (12, 1), (14, 0)])[:, None] * (0.5 + 0.5 * smooth_noise(len(air), .3, 4))[:, None], 0, .05)
for at, f in [(1.2, 587.33), (3.4, 440.0), (5.2, 698.46)]: put(music, bell(f, 4), at, .18, pan=(at - 3) / 3)
put(music, riser(6, 100, 4000), 8.0, .22)
put(music, sub(36.71, 6) * env_pts(int(6 * SR), [(0, 0), (.3, 1), (5, 1), (6, 0)]), 6, .5)

# 6-14 reveal: pad chords + pulse
for i, (ch, at) in enumerate([(Dm, 6), (Bb, 8), (F, 10), (C, 12)]):
    p_ = pad(ch[1:], 2.4, 10 + i, 900 + i * 300); put(music, p_ * adsr(len(p_), .4, .5, .8, .5)[:, None], at, .45)
    put(music, sub(ch[0], 2.0) * adsr(int(2 * SR), .02, .3, .7, .4), at, .5)
for k in range(32):
    at = 6 + k * .25; put(music, pluck([Dm, Bb, F, C][(k // 8) % 4][2 + (k % 3)], .6, 6), at, .09 * (1 + (k % 2) * .3), pan=((k % 4) - 1.5) * .4)
put(music, boom(3, 100, 34), 14.0, .9); put(music, riser(2.0, 300, 8000), 12.0, .25)

# 14-32 driving: 118 bpm groove, arps, chords
bpm = 118; beat = 60 / bpm
prog = [Dm, Bb, F, C]
tm = 14.0; bar = 0
while tm < 32.0 - 0.01:
    ch = prog[bar % 4]
    p_ = pad(ch[1:], beat * 4 + .3, 20 + bar, 1400 + 200 * (bar % 4)); put(music, p_ * adsr(len(p_), .05, .4, .85, .3)[:, None], tm, .4)
    put(music, sub(ch[0], beat * 4) * adsr(int(beat * 4 * SR), .01, .5, .6, .2), tm, .55)
    for b in range(4):
        t_ = tm + b * beat
        put(music, kick(), t_, .9)
        if b in (1, 3): put(music, snare(), t_, .45)
        for h in range(2):
            put(music, hat(open_=(b == 3 and h == 1)), t_ + h * beat / 2, .25 if h else .35, pan=.3)
        put(music, kick(.3, 100, 50), t_ + beat * .75, .35)
    for s in range(8):
        t_ = tm + s * beat / 2; put(music, pluck(ch[1 + (s * 2) % 4] * 2, .5, 7), t_, .12, pan=((s % 4) - 1.5) * .45)
    tm += beat * 4; bar += 1
st = strings([ch[2] for ch in [Dm, Bb, F, C]][0:1] + [F[3]], 18, 5); put(music, st * env_pts(len(st), [(0, 0), (6, .6), (14, 1), (18, 0)])[:, None], 14, .22)
for at in (20.5, 24.0, 27.5, 30.0): put(music, whoosh(1.1, 200, 4000), at - .45, .3)
put(music, boom(2.5, 90, 36), 24.0, .7)

# 32-46 expansive: slow strings swell, bells, airy pad, gentle pulse
for i, (ch, at) in enumerate([(F, 32), (C, 36), (Bb, 40), (Dm, 43)]):
    s_ = strings(ch[1:], 4.5, 30 + i); put(music, s_ * adsr(len(s_), 1.0, 1.0, .9, 1.2)[:, None], at, .5)
    p_ = pad(ch[2:], 4.5, 40 + i, 2500); put(music, p_ * adsr(len(p_), .8, 1, .8, 1)[:, None], at, .3)
    put(music, sub(ch[0], 4.0) * adsr(int(4 * SR), .1, .5, .8, .8), at, .45)
for k, (at, f) in enumerate([(33, 698.46), (35.5, 880), (37.5, 1046.5), (40.5, 932.33), (42, 1174.66), (44, 880)]):
    put(music, bell(f, 5), at, .14, pan=((k % 3) - 1) * .6)
tm = 32.0
while tm < 46.0: put(music, kick(.5, 90, 42), tm, .35); tm += beat * 2
put(music, riser(3.0, 150, 7000), 43.0, .35)

# 46-52 resolution: D major lift, big chord + boom, choir-like pad
put(music, boom(4, 110, 36), 46.0, 1.0)
big = strings(D[1:] + [587.33, 739.99], 7, 50); put(music, big * adsr(len(big), .3, 2, .85, 2.5)[:, None], 46, .7)
cp = pad(D[2:] + [587.33], 7, 51, 3500); put(music, cp * adsr(len(cp), .5, 2, .8, 2.5)[:, None], 46, .4)
put(music, sub(D[0], 6.5) * adsr(int(6.5 * SR), .02, 1, .8, 2), 46, .6)
for k, (at, f) in enumerate([(46.0, 1174.66), (46.3, 1479.98), (46.6, 1760)]): put(music, bell(f, 5), at, .2, pan=(k - 1) * .5)
# 52-58 CTA: soft sustained D pad, tail
cta = pad([146.83, 220.0, 293.66, 369.99], 7, 60, 1800); put(music, cta * env_pts(len(cta), [(0, 0), (1, .8), (5, .8), (7, 0)])[:, None], 51.5, .35)
put(music, bell(587.33, 5), 52.4, .15)

# ---------- automotive sound design
def engine(dur, rpm_curve, seed=11):
    n = int(dur * SR); t = np.arange(n) / SR; rpm = rpm_curve(t)
    f = rpm / 60 * 2  # 4-cyl firing freq
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) * .5 + np.sin(2 * ph) * .25 + np.sin(.5 * ph) * .3 + np.sin(3 * ph) * .12
    y += filt(np.random.default_rng(seed).standard_normal(n), 'band', [80, 900]) * .25 * (rpm / 3000)
    return filt(y, 'low', 2200) / 1.3
def tyres(dur, speed_curve, seed=12):
    n = int(dur * SR); t = np.arange(n) / SR; sp = speed_curve(t)
    x = filt(np.random.default_rng(seed).standard_normal(n), 'band', [300, 3500]); return x * np.clip(sp, 0, 1) ** 1.5 * .5
def door():
    n = int(.4 * SR); t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * 70 * t) * np.exp(-t / .05) + filt(rng.standard_normal(n), 'band', [500, 3000]) * np.exp(-t / .02) * .8
    latch = filt(rng.standard_normal(n), 'high', 3000) * np.exp(-np.maximum(t - .06, 0) / .012) * (t > .06) * .7
    return thud + latch
def ignition():
    n = int(1.2 * SR); t = np.arange(n) / SR
    crank = np.sin(2 * np.pi * 14 * t) * (t < .45) * filt(rng.standard_normal(n), 'band', [150, 1200]) * .8
    catch = engine(0.8, lambda tt: 900 + 600 * np.exp(-tt * 4)); y = crank; y[int(.4 * SR):int(.4 * SR) + len(catch)] += catch
    return y * np.minimum(1, t / .02)

# studio: room tone + light hum + subtle sweep whoosh
room = np.stack([filt(rng.standard_normal(int(14 * SR)), 'low', 300) for _ in range(2)], 1); room /= np.abs(room).max()
put(sfx, room * env_pts(len(room), [(0, 0), (1, 1), (13, 1), (14, 0)])[:, None], 0, .06)
for at in (0.0, 2.0, 4.0): put(sfx, whoosh(2.0, 150, 1500, .5), at, .12)
put(sfx, door(), 13.2, .55)                                   # door closes before the drive
put(sfx, ignition(), 13.5, .5)
# drive 14-32: engine + tyres + wind, with pass-bys at cuts
spd = lambda t: np.clip(0.3 + 0.7 * np.minimum(t / 3, 1), 0, 1)
eng = engine(18.2, lambda t: 1500 + 1300 * np.minimum(t / 3, 1) + 200 * np.sin(t * .7)); put(sfx, eng * env_pts(len(eng), [(0, 0), (.4, 1), (17.6, 1), (18.2, 0)]), 14.0, .22)
ty = tyres(18.2, spd); put(sfx, ty * env_pts(len(ty), [(0, 0), (.5, 1), (17.6, 1), (18.2, 0)]), 14.0, .3)
wind = np.stack([filt(rng.standard_normal(int(18.2 * SR)), 'band', [200, 1200]) for _ in range(2)], 1); wind /= np.abs(wind).max()
put(sfx, wind * (0.5 + 0.5 * smooth_noise(len(wind), .4, 13))[:, None] * env_pts(len(wind), [(0, 0), (1, 1), (17.5, 1), (18.2, 0)])[:, None], 14.0, .12)
for at, pan in [(15.2, -1), (18.6, 1), (28.4, -1)]:  # pass-bys with doppler-ish sweep
    n = int(1.6 * SR); t = np.arange(n) / SR; f = 420 - 160 * np.clip((t - .6) / .4, 0, 1)
    pb = (np.sin(2 * np.pi * np.cumsum(f) / SR) * .3 + filt(rng.standard_normal(n), 'band', [300, 2500])) * np.exp(-((t - .8) / .35) ** 2)
    put(sfx, pb / np.abs(pb).max(), at, .22, pan=pan * .8)
    put(sfx, pb / np.abs(pb).max(), at + .05, .14, pan=-pan * .8)
# ghat: engine lower gear, gravel, birds-ish air
eng2 = engine(8.2, lambda t: 2400 + 500 * np.sin(t * 1.3) - 300 * np.clip((t - 6) / 2, 0, 1)); put(sfx, eng2 * env_pts(len(eng2), [(0, 0), (.3, 1), (7.8, 1), (8.2, 0)]), 24.0, .2)
# arrive & stop 32-35: engine decel, tyres on gravel, handbrake, doors, bags
eng3 = engine(3.2, lambda t: 2000 - 1200 * np.clip(t / 2.5, 0, 1)); put(sfx, eng3 * env_pts(len(eng3), [(0, 0), (.2, 1), (2.6, 1), (3.2, 0)]), 32.0, .18)
gr = filt(rng.standard_normal(int(3 * SR)), 'band', [800, 5000]); put(sfx, gr * env_pts(len(gr), [(0, .9), (2.4, .4), (3, 0)]), 32.0, .12)
put(sfx, door(), 35.3, .5, pan=.4); put(sfx, door(), 36.1, .45, pan=-.4)
bag = filt(rng.standard_normal(int(.3 * SR)), 'low', 500) * np.exp(-np.arange(int(.3 * SR)) / SR / .06); put(sfx, bag, 36.8, .35, pan=.5)
# blue hour / destinations ambience: wind + crickets-ish shimmer
amb = np.stack([filt(rng.standard_normal(int(15 * SR)), 'band', [150, 900]) for _ in range(2)], 1); amb /= np.abs(amb).max()
put(sfx, amb * (0.4 + 0.6 * smooth_noise(len(amb), .3, 14))[:, None] * env_pts(len(amb), [(0, 0), (1.5, 1), (13, 1), (15, 0)])[:, None], 32.0, .1)
for at in (40.0, 43.0): put(sfx, whoosh(1.4, 200, 3000, .4), at - .5, .18)
# brand hero: deep impact + light shimmer
put(sfx, boom(3.5, 80, 30), 46.0, .5)
sh = np.stack([filt(rng.standard_normal(int(3 * SR)), 'band', [3000, 9000]) for _ in range(2)], 1); sh /= np.abs(sh).max()
put(sfx, sh * env_pts(len(sh), [(0, .6), (3, 0)])[:, None], 46.0, .06)
put(sfx, whoosh(1.0, 400, 5000, .3), 51.6, .15)

# ---------- master
def hall_ir(sec=2.4):
    n = int(sec * SR); t = np.arange(n) / SR; ir = np.zeros((n, 2))
    for ch in range(2):
        x = np.random.default_rng(90 + ch).standard_normal(n) * np.exp(-t / .5); x = filt(x, 'low', 3500); x[: int(.015 * SR)] = 0; ir[:, ch] = x
    return ir / np.sqrt((ir ** 2).sum(0)).max()
ir = hall_ir()
wet = np.stack([signal.fftconvolve(music[:, c], ir[:, c])[:N] for c in range(2)], 1)
music = music + wet * .28
music = np.stack([filt(music[:, c], 'high', 28, 2) for c in range(2)], 1)
# glue compression (simple RMS-based)
def comp(x, thr=-14, ratio=3.0, att=.01, rel=.25):
    env = np.zeros(len(x)); lvl = np.abs(x).max(1); a = np.exp(-1 / (att * SR)); r = np.exp(-1 / (rel * SR)); e = 0.0
    for i in range(len(x)):  # vectorised alternative is complex; keep simple at 44.1k*58 ≈ 2.5M iters
        v = lvl[i]; e = a * e + (1 - a) * v if v > e else r * e + (1 - r) * v; env[i] = e
    g = np.ones_like(env); over = 20 * np.log10(env + 1e-9) - thr; m = over > 0
    g[m] = db(-over[m] * (1 - 1 / ratio)); return x * g[:, None]
music = comp(music / (np.abs(music).max() + 1e-9) * .8)
sfx = sfx / max(1e-9, np.abs(sfx).max()) * .55
mix = music * .9 + sfx
fade = np.ones(N); fade[-int(1.5 * SR):] = np.linspace(1, 0, int(1.5 * SR)); fade[: int(.3 * SR)] = np.linspace(0, 1, int(.3 * SR))
mix *= fade[:, None]
mix = mix / max(1e-9, np.abs(mix).max()) * db(-1.0)
sf.write('score.wav', (music * fade[:, None]).astype(np.float32), SR, subtype='FLOAT')
sf.write('sfx.wav', (sfx * fade[:, None]).astype(np.float32), SR, subtype='FLOAT')
sf.write('mix.wav', mix.astype(np.float32), SR, subtype='FLOAT')
print('peak dBFS', 20 * np.log10(np.abs(mix).max()))
