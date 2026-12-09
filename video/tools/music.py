#!/usr/bin/env python3
"""
music.py - deterministic music bed + scene-change accents + fixed UI cues for the
30 s portfolio promo (numpy only; ffmpeg is used for loudness measurement and for
spectrogram PNGs).

    python3 -I tools/music.py            # builds out/audio/music.wav (+ cues/report/analysis/PNGs)
    python3 -I tools/music.py --analyze  # re-run only the analysis on an existing music.wav

Design (see SPEC.md section 3 / 6):
  * 48 kHz stereo 16-bit, exactly 1,440,000 samples (30.000 s), 120 BPM, bar = 2 s, 15 bars
  * chords, one per bar: Cmaj9 - Am9 - Fmaj7 - G6 (repeat)
  * layers: detuned saw/PWM pad -> slow resonant low-pass -> light kick side-chain,
    sine+2nd-harmonic bass on roots, sparse plucked arpeggio on eighths + dotted-eighth
    ping-pong delay, very light kick (beats 1 & 3) and quiet shaker (offbeats) from t=4 s,
    convolution reverb from a synthesised exponentially decaying stereo noise IR.
  * scene accents at sample-exact T = 4, 11, 18, 25 s: sub impact + chime + reverse swell
  * fixed UI cues from src/timing.json: slide-up, settle, typing (60 ticks), enter, tap
  * final: integrated loudness ~ -16 LUFS, true peak <= -1.0 dBTP (iterated with ffmpeg)

This module is also imported by mix_sfx.py for the shared DSP helpers.
"""
import argparse
import json
import math
import os
import re
import subprocess
import sys
import wave

import numpy as np

# --------------------------------------------------------------------------- constants
SR = 48000
DUR = 30.0
N = 1_440_000
BPM = 120
BEAT = 0.5
EIGHTH = 0.25
BAR = 2.0
NBARS = 15
HITS = [4.0, 11.0, 18.0, 25.0]
SEED = 20260101
TARGET_LUFS = -16.0
TP_LIMIT = -1.0          # dBTP hard ceiling
OUTRO_FADE = 1.2         # seconds
INTRO_FADE = 1.0         # seconds (bed only)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_OUT = os.path.join(ROOT, "out", "audio")
TIMING_JSON = os.path.join(ROOT, "src", "timing.json")

# one chord per bar: root (bass MIDI), pad voicing (MIDI), pitch classes (for arp / pops)
CHORDS = [
    dict(name="Cmaj9", root=36, pad=[52, 55, 59, 62, 67], pcs=[0, 4, 7, 11, 2]),
    dict(name="Am9",   root=33, pad=[52, 55, 60, 64, 71], pcs=[9, 0, 4, 7, 11]),
    dict(name="Fmaj7", root=41, pad=[53, 57, 60, 64, 69], pcs=[5, 9, 0, 4]),
    dict(name="G6",    root=43, pad=[55, 59, 62, 64, 67], pcs=[7, 11, 2, 4]),
]


def chord_at(t):
    return CHORDS[int(t // BAR) % 4]


def chord_tones(chord, lo, hi):
    return [m for m in range(lo, hi + 1) if m % 12 in chord["pcs"]]


def hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def db(x):
    return 10.0 ** (x / 20.0)


def to_db(x):
    return 20.0 * math.log10(max(x, 1e-12))


# --------------------------------------------------------------------------- wav / loudness io
def write_wav16(path, x):
    """x: float array (n,2) in [-1,1]."""
    q = np.clip(np.round(x * 32767.0), -32767, 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(q.tobytes())


def read_wav(path):
    with wave.open(path, "rb") as w:
        ch, sw, sr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    if sw != 2:
        raise ValueError("only 16-bit PCM supported, got %d-bit" % (8 * sw))
    a = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    a = a.reshape(-1, ch)
    if ch == 1:
        a = np.repeat(a, 2, axis=1)
    return a, sr


def measure(x, sr=SR):
    """EBU R128 via ffmpeg ebur128=peak=true on float32 samples (n,2)."""
    p = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-",
         "-af", "ebur128=peak=true", "-f", "null", "-"],
        input=np.ascontiguousarray(x, dtype="<f4").tobytes(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    txt = p.stderr.decode("utf8", "replace")
    s = txt[txt.rfind("Summary:"):]
    I = float(re.search(r"I:\s+(-?[\d.]+) LUFS", s).group(1))
    LRA = float(re.search(r"LRA:\s+(-?[\d.]+) LU", s).group(1))
    TP = float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", s[s.find("True peak"):]).group(1))
    return dict(I=I, LRA=LRA, TP=TP, sample_peak=to_db(float(np.max(np.abs(x)))))


# --------------------------------------------------------------------------- generic DSP
def pow2(n):
    return 1 << (int(n) - 1).bit_length()


def static_filter(x, mag_fn):
    """Zero-phase FFT filter of a whole 1-D signal. mag_fn(freqs_hz) -> magnitude."""
    n = len(x)
    m = pow2(n + 4096)
    X = np.fft.rfft(x, m)
    f = np.fft.rfftfreq(m, 1.0 / SR)
    y = np.fft.irfft(X * mag_fn(f), m)[:n]
    return y


def lp(f, fc, order=2):
    return 1.0 / np.sqrt(1.0 + (f / fc) ** (2 * order))


def hp(f, fc, order=2):
    return 1.0 / np.sqrt(1.0 + (fc / np.maximum(f, 1e-9)) ** (2 * order))


def bandpass_mag(f, lo, hi, order=2):
    return hp(f, lo, order) * lp(f, hi, order)


def stft_filter(x, mag_fn, nfft=4096, hop=1024):
    """Time-varying zero-phase filtering (Hann analysis+synthesis, 75 % overlap).
    mag_fn(t_centres[s], freqs[Hz]) -> (frames, bins) magnitudes."""
    n = len(x)
    win = np.hanning(nfft + 1)[:-1]
    pad = nfft
    xp = np.concatenate([np.zeros(pad), x, np.zeros(pad + nfft)])
    nfr = (len(xp) - nfft) // hop + 1
    starts = hop * np.arange(nfr)
    idx = starts[:, None] + np.arange(nfft)[None, :]
    S = np.fft.rfft(xp[idx] * win[None, :], axis=1)
    tc = (starts + nfft / 2.0 - pad) / SR
    H = mag_fn(tc, np.fft.rfftfreq(nfft, 1.0 / SR))
    fr = np.fft.irfft(S * H, nfft, axis=1) * win[None, :]
    y = np.zeros(len(xp))
    for i in range(nfr):
        y[starts[i]:starts[i] + nfft] += fr[i]
    y /= (3.0 / 8.0) * (nfft / hop)
    return y[pad:pad + n]


def smooth_ramp(u):
    """raised-cosine 0->1 for u in [0,1] (clamped)."""
    u = np.clip(u, 0.0, 1.0)
    return 0.5 - 0.5 * np.cos(np.pi * u)


def pan_gains(p):
    """equal-power pan p in [-1, 1] -> (gL, gR)."""
    th = (p + 1.0) * math.pi / 4.0
    return math.cos(th), math.sin(th)


def peak_norm(x):
    p = np.max(np.abs(x))
    return x / p if p > 0 else x


def place(out, sig, t, peak_dbfs=None, sample=None):
    """Add sig (n,) or (n,2) into out (N,2) at time t (s) [or exact sample]. If peak_dbfs is
    given, sig is first scaled to that peak. Returns start sample."""
    s0 = int(round(t * SR)) if sample is None else int(sample)
    if sig.ndim == 1:
        sig = np.stack([sig, sig], axis=1)
    if peak_dbfs is not None:
        sig = peak_norm(sig) * db(peak_dbfs)
    a = max(0, -s0)
    b = min(len(sig), len(out) - s0)
    if b > a:
        out[s0 + a: s0 + b] += sig[a:b]
    return s0


def lookahead_limit(x, ceil, win_ms=10.0):
    """Smooth look-ahead peak limiter (gain curve = min over +-win then Hann smoothing)."""
    blk = 48
    n = len(x)
    pk = np.max(np.abs(x), axis=1)
    need = np.minimum(1.0, ceil / np.maximum(pk, 1e-12))
    if need.min() >= 1.0:
        return x, 0.0
    m = (-n) % blk
    need_p = np.concatenate([need, np.ones(m)])
    bmin = need_p.reshape(-1, blk).min(axis=1)
    w = max(2, int(win_ms * 1e-3 * SR / blk))
    padded = np.concatenate([np.ones(w), bmin, np.ones(w)])
    sw = np.lib.stride_tricks.sliding_window_view(padded, 2 * w + 1).min(axis=1)
    k = np.hanning(w * 2 + 3)[1:-1]
    k /= k.sum()
    sp = np.concatenate([np.full(w, sw[0]), sw, np.full(w, sw[-1])])
    g_blk = np.convolve(sp, k, mode="same")[w:-w]
    centres = (np.arange(len(g_blk)) + 0.5) * blk
    g = np.interp(np.arange(n), centres, g_blk)
    g = np.minimum(g, need)  # safety
    return x * g[:, None], to_db(float(g.min()))


def finalize(x, target=TARGET_LUFS, tp_limit=TP_LIMIT, ceil_db=-1.5, iters=14, verbose=True):
    """Scale + gently limit so integrated loudness ~= target and true peak <= tp_limit.
    Returns (y, report)."""
    g = db(-18.0 - to_db(float(np.sqrt(np.mean(x ** 2)))))  # rough start
    ceil = ceil_db
    best = None
    for it in range(iters):
        y, gr = lookahead_limit(x * g, db(ceil))
        m = measure(y)
        err = target - m["I"]
        if verbose:
            print("   finalize it%d: gain %+.2f dB  I=%.2f LUFS  TP=%.2f dBTP  peak=%.2f dBFS  GR=%.2f dB"
                  % (it, to_db(g), m["I"], m["TP"], m["sample_peak"], gr))
        ok = abs(err) <= 0.08 and m["TP"] <= tp_limit
        if ok:
            best = (y, m, gr, g)
            break
        if m["TP"] > tp_limit - 0.15:
            ceil -= (m["TP"] - (tp_limit - 0.25))
        if abs(err) > 0.05:
            g *= db(err * 0.9 if abs(err) > 0.4 else err)
    if best is None:
        best = (y, m, gr, g)
    y, m, gr, g = best
    return y, dict(integrated_lufs=m["I"], loudness_range_lu=m["LRA"], true_peak_dbtp=m["TP"],
                   sample_peak_dbfs=m["sample_peak"], gain_db=to_db(g), max_gain_reduction_db=gr,
                   limiter_ceiling_dbfs=ceil)


def outro_gain(n=N, fade=OUTRO_FADE):
    """raised-cosine fade over the last `fade` seconds, exactly 0 at the final sample."""
    f = int(round(fade * SR))
    g = np.ones(n)
    u = np.arange(f) / float(f - 1)
    g[n - f:] = 0.5 * (1.0 + np.cos(np.pi * u))
    g[-1] = 0.0
    return g


def intro_gain(n=N, fade=INTRO_FADE):
    f = int(round(fade * SR))
    g = np.ones(n)
    g[:f] = 0.5 - 0.5 * np.cos(np.pi * np.arange(f) / float(f))
    return g


# --------------------------------------------------------------------------- reverb
def make_ir(rng, length=1.9):
    n = int(length * SR)
    t = np.arange(n) / SR
    irs = []
    bands = [(20.0, 450.0, 2.4), (450.0, 2600.0, 1.8), (2600.0, 6500.0, 1.0)]  # lo, hi, RT60
    for _ch in range(2):
        w = rng.randn(n)
        ir = np.zeros(n)
        for lo, hi, rt in bands:
            b = static_filter(w, lambda f, lo=lo, hi=hi: bandpass_mag(f, lo, hi, 2))
            b *= np.sqrt(hi - lo)  # roughly equalise per-band energy density
            ir += b * np.exp(-6.9078 * t / rt)
        pre = int(0.012 * SR)
        ir = np.concatenate([np.zeros(pre), ir[: n - pre]])
        ir *= (1.0 - np.exp(-t / 0.006))                       # soft onset
        ir *= smooth_ramp((length - t) / 0.25)                  # smooth tail end
        ir = static_filter(ir, lambda f: lp(f, 6500.0, 2))      # high-cut
        irs.append(ir)
    ir = np.stack(irs, axis=1)
    ir /= np.sqrt(np.sum(ir ** 2) / 2.0)
    return ir


def convolve_stereo(x, ir):
    n = len(x)
    m = pow2(n + len(ir))
    out = np.zeros((n, 2))
    for c in range(2):
        out[:, c] = np.fft.irfft(np.fft.rfft(x[:, c], m) * np.fft.rfft(ir[:, c], m), m)[:n]
    return out


# --------------------------------------------------------------------------- synth voices
_TABLES = {}


def saw_table(K, size=2048):
    if K not in _TABLES:
        ph = np.arange(size) / size
        k = np.arange(1, K + 1)[:, None]
        tab = (np.sin(2 * np.pi * k * ph[None, :]) / k).sum(axis=0) * (2.0 / np.pi)
        _TABLES[K] = np.concatenate([tab, tab[:1], tab[:1]])
    return _TABLES[K]


def table_read(tab, phase):
    size = len(tab) - 2
    p = (phase % 1.0) * size
    i = p.astype(np.int64)
    fr = p - i
    return tab[i] * (1.0 - fr) + tab[i + 1] * fr


def pad_bus(rng):
    """Lush detuned pad: 5 voices x 3 oscillators (2 saws +-detune, 1 PWM), per bar."""
    L = np.zeros(N)
    R = np.zeros(N)
    att, rel = 0.6, 0.9
    for bar in range(NBARS):
        ch = CHORDS[bar % 4]
        s0 = int(round(bar * BAR * SR))
        n = min(int(round((BAR + rel) * SR)), N - s0)
        t = np.arange(n) / SR
        a = smooth_ramp(t / att)
        r = 1.0 - smooth_ramp((t - BAR) / rel)
        env = a * r
        for vi, m in enumerate(ch["pad"]):
            f0 = hz(m)
            K = int(min(60, 7500.0 / f0))
            tab = saw_table(K)
            vg = 1.0 / (1.0 + (m - 52) / 36.0)
            for j in range(3):
                det = (-8.0, 8.0, 0.0)[j] + rng.uniform(-1.5, 1.5)           # cents
                drift = 0.0006 * np.sin(2 * np.pi * (0.13 + 0.04 * rng.rand()) * t + rng.uniform(0, 6.28))
                f = f0 * 2.0 ** (det / 1200.0) * (1.0 + drift)
                ph0 = rng.rand()
                phase = np.cumsum(f) / SR + ph0
                if j < 2:
                    sig = table_read(tab, phase)
                else:
                    pw = 0.5 + 0.13 * np.sin(2 * np.pi * (0.19 + 0.05 * vi) * t + rng.uniform(0, 6.28))
                    sig = 0.7 * (table_read(tab, phase) - table_read(tab, phase - pw))
                pn = (-0.65, 0.65, 0.0)[j] * (1.0 if (vi + bar) % 2 == 0 else -1.0)
                pn = float(np.clip(pn + 0.12 * (vi - 2), -0.9, 0.9))
                gl, gr = pan_gains(pn)
                amp = vg * env * 0.33
                L[s0:s0 + n] += sig * amp * gl
                R[s0:s0 + n] += sig * amp * gr
    return L, R


def pad_cutoff(tc):
    """slow-moving low-pass cutoff (Hz) for the pad, as a function of time."""
    base = 720.0 + 520.0 * (0.5 - 0.5 * np.cos(2 * np.pi * tc / 8.0))           # 8 s LFO
    bloom = 380.0 * np.sin(np.pi * (np.mod(tc, BAR) / BAR))                      # per-bar swell
    lift = 650.0 * smooth_ramp((tc - 16.5) / 3.0)                                # opens up in scenes 4-5
    lift_end = -450.0 * smooth_ramp((tc - 28.0) / 2.0)                           # closes for the ring-out
    return np.maximum(base + bloom + lift + lift_end, 300.0)


def pad_filter(x):
    def mag(tc, f):
        fc = pad_cutoff(tc)[:, None]
        r = np.maximum(f[None, :], 1e-3) / fc
        m = 1.0 / np.sqrt(1.0 + r ** 4)
        m *= 1.0 + 0.28 * np.exp(-0.5 * (np.log2(r) / 0.2) ** 2)                 # gentle resonance
        return m
    return stft_filter(x, mag)


def bass_bus():
    out = np.zeros(N)
    for bar in range(NBARS):
        f = hz(CHORDS[bar % 4]["root"])
        t_bar = bar * BAR
        if 18.0 <= t_bar < 28.0:
            notes = [(0.0, 1.45), (1.5, 0.55)]      # scenes 4-5: a little forward motion
        else:
            notes = [(0.0, BAR)]
        for off, ln in notes:
            s0 = int(round((t_bar + off) * SR))
            n = min(int(round((ln + 0.14) * SR)), N - s0)
            t = np.arange(n) / SR
            env = (1.0 - np.exp(-t / (0.02 if off == 0.0 else 0.035))) * (0.78 + 0.22 * np.exp(-t / 0.45))
            env *= 1.0 - smooth_ramp((t - (ln - 0.02)) / 0.16)
            sig = np.sin(2 * np.pi * f * t) + 0.28 * np.sin(4 * np.pi * f * t + 0.3) + 0.05 * np.sin(6 * np.pi * f * t)
            amp = 1.0 if off == 0.0 else 0.62
            out[s0:s0 + n] += sig * env * amp
    return out


def kick_wave():
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    f = 46.0 + 66.0 * np.exp(-t / 0.028)
    ph = 2 * np.pi * np.cumsum(f) / SR
    env = (1.0 - np.exp(-t / 0.0015)) * np.exp(-t / 0.10)
    return np.sin(ph) * env


def kick_times():
    return [float(k) for k in range(4, 28)]          # beats 1 and 3 (every 1.0 s), 4.0 .. 27.0


def kick_gain(t):
    return 1.0 if t < 18.0 else 1.35                 # a touch stronger in scenes 4-5


def drums(rng):
    kick = np.zeros(N)
    duck = np.zeros(N)
    kw = kick_wave()
    n = len(kw)
    t = np.arange(n) / SR
    kenv = (1.0 - np.exp(-t / 0.002)) * np.exp(-t / 0.14)
    for tk in kick_times():
        s0 = int(round(tk * SR))
        kick[s0:s0 + n] += kw * kick_gain(tk)
        d = 0.20 if tk < 18.0 else 0.26
        duck[s0:s0 + n] = np.maximum(duck[s0:s0 + n], d * kenv)
    # shaker: filtered noise on every offbeat eighth (x.25, x.75), from 4.25 to 27.75
    noise = rng.randn(N)
    noise = static_filter(noise, lambda f: bandpass_mag(f, 3800.0, 7500.0, 2))
    senv = np.zeros(N)
    sn = int(0.12 * SR)
    st = np.arange(sn) / SR
    shape = (1.0 - np.exp(-st / 0.004)) * np.exp(-st / 0.035)
    k = 0
    tt = 4.25
    while tt <= 27.75 + 1e-9:
        v = 1.0 if (k % 2 == 0) else 0.75
        s0 = int(round(tt * SR))
        senv[s0:s0 + sn] += shape * v * (0.85 + 0.3 * rng.rand())
        tt += 0.5
        k += 1
    shaker = noise * senv
    return kick, duck, shaker


# pluck patterns (indices into the chord-tone list in MIDI 67..88)
SPARSE = [[2, -1, 4, -1, 5, -1, 4, -1],
          [-1, 4, -1, 2, 4, -1, 5, -1],
          [2, -1, 3, 4, -1, 5, -1, 3],
          [4, -1, -1, 5, 4, -1, 2, -1]]
DENSE = [[2, 4, 5, 4, 3, 4, 2, 3],
         [4, 5, 6, 5, 4, 2, 3, 4],
         [2, 3, 4, 6, 5, 4, 3, 2],
         [5, 4, 2, 4, 5, 6, 4, 3]]


def arp_density(bar):
    t = bar * BAR
    if t < 2.0:
        return 0.0
    if t < 4.0:
        return 0.50
    if t < 11.0:
        return 0.55
    if t < 18.0:
        return 0.62
    if t < 28.0:
        return 0.88
    return 0.40


def pluck_note(f, vel=1.0):
    n = int(1.1 * SR)
    t = np.arange(n) / SR
    att = 1.0 - np.exp(-t / 0.0015)
    body = (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.26)
            + 0.14 * np.sin(2 * np.pi * 2.0 * f * t) * np.exp(-t / 0.10)
            + 0.10 * np.sin(2 * np.pi * 4.0 * f * t + 0.5) * np.exp(-t / 0.035))
    idx = 1.8 * np.exp(-t / 0.045)
    fm = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * 3.5 * f * t)) * np.exp(-t / 0.14)
    sig = att * (0.72 * body + 0.28 * fm)
    return sig * vel


def pluck_bus(rng):
    """gentle plucked arpeggio on eighths (sparse), returns dry stereo, event list."""
    dry = np.zeros((N, 2))
    events = []
    for bar in range(1, NBARS):
        t0 = bar * BAR
        p = arp_density(bar)
        if p <= 0:
            continue
        ch = CHORDS[bar % 4]
        tones = chord_tones(ch, 67, 88)
        tmpl = (DENSE if t0 >= 18.0 and t0 < 28.0 else SPARSE)[(bar // 1) % 4]
        for slot in range(8):
            draw = rng.rand()
            vdraw = rng.uniform(0.85, 1.0)
            idx = tmpl[slot]
            tt = t0 + slot * EIGHTH
            if idx < 0 or draw > p:
                continue
            if any(T - 0.75 - 1e-6 <= tt <= T + 1e-6 for T in HITS):
                continue                       # let the reverse swell breathe; keep the accent clean
            midi = tones[idx % len(tones)]
            vel = vdraw * (1.0 if slot % 2 == 0 else 0.78) * (0.85 if 18.0 <= t0 < 28.0 else 1.0)
            sig = pluck_note(hz(midi), vel)
            pn = 0.25 if (slot % 2 == 0) else -0.25
            gl, gr = pan_gains(pn)
            s0 = int(round(tt * SR))
            n = min(len(sig), N - s0)
            dry[s0:s0 + n, 0] += sig[:n] * gl
            dry[s0:s0 + n, 1] += sig[:n] * gr
            events.append(dict(t=round(tt, 4), midi=int(midi), vel=round(float(vel), 3)))
    return dry, events


def pingpong_delay(dry, delay_s=0.375, taps=6, fb=0.52, fc=4200.0):
    """dotted-eighth ping-pong: tap k is low-passed k times and alternates R, L, R ..."""
    d = int(round(delay_s * SR))
    mono = dry.mean(axis=1)
    m = pow2(len(mono) + taps * d + 8)
    X = np.fft.rfft(mono, m)
    f = np.fft.rfftfreq(m, 1.0 / SR)
    H = lp(f, fc, 2)
    wet = np.zeros((N, 2))
    for k in range(1, taps + 1):
        y = np.fft.irfft(X * H ** k, m)[:N]
        ch = 1 if k % 2 == 1 else 0
        wet[k * d:, ch] += (fb ** k) * y[: N - k * d] * 1.5
    return wet


# --------------------------------------------------------------------------- accents / UI cue sounds
def sub_impact(size=1.0, dur=1.2):
    """60 -> 40 Hz sine drop with ~0.5 s decay + faint 2nd harmonic and a short low thud; transient at sample 0."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = 40.0 + 20.0 * np.exp(-t / 0.09)
    ph = 2 * np.pi * np.cumsum(f) / SR
    tau = 0.16 + 0.04 * size
    env = (1.0 - np.exp(-t / 0.0016)) * np.exp(-t / tau)
    sig = np.cos(ph) * env + 0.30 * np.cos(2 * ph + 0.4) * np.exp(-t / 0.07) * (1.0 - np.exp(-t / 0.0016))
    thud_n = int(0.05 * SR)
    rng = np.random.RandomState(SEED + 77)
    th = static_filter(rng.randn(thud_n), lambda f: lp(f, 420.0, 2))
    th *= np.exp(-np.arange(thud_n) / SR / 0.012) * (1.0 - np.exp(-np.arange(thud_n) / SR / 0.001))
    sig[:thud_n] += 0.55 * peak_norm(th) * (0.6 + 0.4 * size)
    air_n = int(0.06 * SR)
    ta = np.arange(air_n) / SR
    ai = static_filter(rng.randn(air_n), lambda f: bandpass_mag(f, 180.0, 1800.0, 2))
    ai = peak_norm(ai) * np.exp(-ta / 0.018) * (1.0 - np.exp(-ta / 0.0008))
    sig[:air_n] += 0.22 * (0.6 + 0.4 * size) * ai
    return peak_norm(sig)


BELL_PARTIALS = [(1.0, 1.0, 1.15), (2.0, 0.42, 0.70), (3.0, 0.20, 0.40), (4.17, 0.11, 0.24), (5.43, 0.05, 0.14)]


def bell(midi, dur=4.5, pan=0.0, tau_scale=1.0):
    """glassy chime with a long tail (inharmonic upper partials, 1 ms attack)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f0 = hz(midi)
    sig = np.zeros(n)
    for ratio, amp, tau in BELL_PARTIALS:
        if f0 * ratio > 9000:
            continue
        sig += amp * np.sin(2 * np.pi * f0 * ratio * t + 0.7 * ratio) * np.exp(-t / (tau * tau_scale))
    sig *= (1.0 - np.exp(-t / 0.0012))
    gl, gr = pan_gains(pan)
    return np.stack([sig * gl, sig * gr], axis=1)


def reverse_swell(dur=0.75, size=1.0, seed=0):
    """filtered-noise swell that builds for `dur` seconds, is at its maximum exactly at t=dur (index int(dur*SR)),
    then drops to zero within 6 ms (so the cut is click-free and is masked by the impact at T)."""
    rng = np.random.RandomState(SEED + 500 + seed)
    tail = int(0.006 * SR)
    end = int(round(dur * SR))
    n = end + tail
    out = np.zeros((n, 2))
    tt = np.arange(n) / SR
    u = np.clip(tt / dur, 0.0, 1.0)
    a = u ** 2.4
    a[end:] = np.cos(0.5 * np.pi * np.arange(tail) / tail) ** 2
    for c in range(2):
        w = rng.randn(n)

        def mag(tc, f):
            uu = np.clip(tc / dur, 0.0, 1.0)
            fc = 260.0 + 3000.0 * uu ** 1.6
            r = np.log2(np.maximum(f[None, :], 20.0) / fc[:, None])
            return np.exp(-0.5 * (r / 0.85) ** 2) * lp(f[None, :], 5200.0, 2)

        out[:, c] = stft_filter(w, mag, 2048, 512) * a
    return out


def noise_sweep(dur, f0, f1, shape="bell", seed=0, width=0.8, level_peak_at=0.55):
    """stereo filtered-noise sweep. f0 -> f1 eased. Amplitude: soft rise/fall (peak at level_peak_at)."""
    rng = np.random.RandomState(SEED + 900 + seed)
    n = int(dur * SR)
    out = np.zeros((n, 2))
    tt = np.arange(n) / SR
    u = tt / dur
    pk = level_peak_at
    a = np.where(u < pk, np.sin(0.5 * np.pi * u / pk) ** 2, np.cos(0.5 * np.pi * (u - pk) / (1 - pk)) ** 2)
    for c in range(2):
        w = rng.randn(n)

        def mag(tc, f):
            uu = np.clip(tc / dur, 0.0, 1.0)
            e = 0.5 - 0.5 * np.cos(np.pi * uu)
            fc = f0 * (f1 / f0) ** e
            r = np.log2(np.maximum(f[None, :], 20.0) / fc[:, None])
            return np.exp(-0.5 * (r / width) ** 2) * lp(f[None, :], 6500.0, 2)

        out[:, c] = stft_filter(w, mag, 2048, 512) * a
    return out


def thump(f_hi=95.0, f_lo=52.0, dur=0.28, tau=0.07, click=True, seed=0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f_lo + (f_hi - f_lo) * np.exp(-t / 0.03)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / tau) * (1.0 - np.exp(-t / 0.002))
    if click:
        rng = np.random.RandomState(SEED + 31 + seed)
        k = int(0.012 * SR)
        c = static_filter(rng.randn(k), lambda f: bandpass_mag(f, 200.0, 1800.0, 2))
        c *= np.exp(-np.arange(k) / SR / 0.003) * (1.0 - np.exp(-np.arange(k) / SR / 0.0006))
        sig[:k] += 0.25 * peak_norm(c)
    return peak_norm(sig)


def glass_ping(midi, dur=0.9, tau=0.28):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    sig = (np.sin(2 * np.pi * f * t) * np.exp(-t / tau)
           + 0.35 * np.sin(2 * np.pi * 2.76 * f * t + 0.3) * np.exp(-t / (tau * 0.45))
           + 0.18 * np.sin(2 * np.pi * 5.4 * f * t + 1.1) * np.exp(-t / (tau * 0.22)))
    sig *= (1.0 - np.exp(-t / 0.0010))
    return peak_norm(sig)


def type_tick(rng, dur=0.015):
    """tiny dry filtered-noise click, ~15 ms, slightly random pitch."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    fc = rng.uniform(2200.0, 4300.0)
    w = static_filter(rng.randn(n), lambda f: bandpass_mag(f, fc * 0.55, fc * 1.5, 2))
    env = (1.0 - np.exp(-t / 0.0004)) * np.exp(-t / 0.0035)
    sig = w * env + 0.6 * np.sin(2 * np.pi * rng.uniform(1500.0, 2600.0) * t) * np.exp(-t / 0.0022) * (1 - np.exp(-t / 0.0003))
    # fade the last 2 ms (no truncation click)
    k = int(0.002 * SR)
    sig[-k:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(k) / k)
    return peak_norm(sig)


def soft_click(seed=0):
    rng = np.random.RandomState(SEED + 61 + seed)
    n = int(0.03 * SR)
    t = np.arange(n) / SR
    w = static_filter(rng.randn(n), lambda f: bandpass_mag(f, 900.0, 4200.0, 2))
    sig = w * np.exp(-t / 0.004) * (1.0 - np.exp(-t / 0.0004))
    sig += 0.6 * np.sin(2 * np.pi * 1450.0 * t) * np.exp(-t / 0.006) * (1.0 - np.exp(-t / 0.0005))
    k = int(0.004 * SR)
    sig[-k:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(k) / k)
    return peak_norm(sig)


def blip(midi, dur=0.09):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    sig = (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t)) * np.exp(-t / 0.028) * (1.0 - np.exp(-t / 0.002))
    k = int(0.004 * SR)
    sig[-k:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(k) / k)
    return peak_norm(sig)


def pop_sound(midi, dur=0.26):
    """soft tuned marimba / glass pluck on a chord tone, ~120 ms audible body."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    body = (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.045)
            + 0.22 * np.sin(2 * np.pi * 4.0 * f * t + 0.4) * np.exp(-t / 0.014))
    idx = 1.3 * np.exp(-t / 0.02)
    gl = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * 2.0 * f * t)) * np.exp(-t / 0.05)
    sig = (0.7 * body + 0.3 * gl) * (1.0 - np.exp(-t / 0.0012))
    k = int(0.02 * SR)
    sig[-k:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(k) / k)
    return peak_norm(sig)


def count_sound(midi):
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    sig = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.012) * (1.0 - np.exp(-t / 0.0010))
    k = int(0.006 * SR)
    sig[-k:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(k) / k)
    return peak_norm(sig)


def typing_times(count=60, t0=1.00, t1=1.60):
    """tick instants with eased density: tick i lands where smoothstep progress = (i+0.5)/count."""
    p = (np.arange(count) + 0.5) / count
    u = 0.5 - np.sin(np.arcsin(1.0 - 2.0 * p) / 3.0)      # inverse of smoothstep 3u^2-2u^3
    return t0 + (t1 - t0) * u


# --------------------------------------------------------------------------- build
# peak levels (dBFS, AFTER the bed has been normalised) for accents and fixed cues
ACCENT_LEVELS = {
    4.0:  dict(size=0.45, impact=-10.0, bell=-20.0, swell=-25.0, notes=[84]),
    11.0: dict(size=0.70, impact=-9.0,  bell=-19.0, swell=-23.0, notes=[76, 81]),
    18.0: dict(size=0.85, impact=-7.5,  bell=-17.5, swell=-21.0, notes=[81, 88]),
    25.0: dict(size=1.00, impact=-5.5,  bell=-16.0, swell=-18.5, notes=[72, 79, 84, 88]),
}
KICK_PEAK_DB = -23.5      # dBFS-ish (bed units) peak of the kick in scenes 2-3 (x1.35 later)
SHAKER_PEAK_DB = -26.5
PLUCK_DB = -14.5          # arp RMS (2-28 s) re pad RMS
TICK_PEAK_DB = -26.0       # per tick (audible but soft); overlapping ticks in the dense middle reach ~ -22..-24 dBFS


def build_bed(rng_seed=SEED):
    rng = np.random.RandomState(rng_seed)
    parts = {}
    print(" pad ...")
    pl, pr = pad_bus(rng)
    pl, pr = pad_filter(pl), pad_filter(pr)
    pad = np.stack([pl, pr], axis=1)
    print(" bass / drums / plucks ...")
    bass = bass_bus()
    kick, duck, shaker = drums(rng)
    pdry, arp_events = pluck_bus(rng)
    pwet = pingpong_delay(pdry)

    # ---- relative levels in "bed units": pad RMS(2..28 s) = 0.10
    a, b = int(2 * SR), int(28 * SR)
    pad_rms = np.sqrt(np.mean(pad[a:b] ** 2))
    pad *= 0.10 / pad_rms
    bass *= 0.036 / max(np.sqrt(np.mean(bass[a:b] ** 2)), 1e-9)         # RMS 0.036 (-9 dB vs pad)
    kick *= db(KICK_PEAK_DB) / np.max(np.abs(kick[int(4 * SR):int(18 * SR)]))   # peak of the soft kick (pre-x1.35 scenes)
    shaker *= db(SHAKER_PEAK_DB) / np.max(np.abs(shaker))
    pl_rms = np.sqrt(np.mean((pdry[a:b]) ** 2))
    pluck_scale = 0.10 * db(PLUCK_DB) / pl_rms
    pdry *= pluck_scale
    pwet *= pluck_scale

    # sidechain duck (kick) on pad + bass
    g = (1.0 - duck)[:, None]
    pad_d = pad * g
    bass_d = bass * (1.0 - 0.6 * duck)

    print(" reverb ...")
    ir = make_ir(np.random.RandomState(SEED + 3))
    send = pad_d * 0.55 + (pdry + pwet) * 0.9
    wet = convolve_stereo(send, ir)
    wet *= 0.55

    bed = pad_d + np.stack([bass_d, bass_d], axis=1) + np.stack([kick, kick], axis=1) \
        + np.stack([shaker * 0.9, shaker * 1.1], axis=1) + pdry + pwet + wet

    # DC / sub-rumble clean-up (zero phase), then bed-only intro fade
    for c in range(2):
        bed[:, c] = static_filter(bed[:, c], lambda f: hp(f, 22.0, 2))
    bed *= intro_gain()[:, None]
    parts.update(pad=pad_d, bass=bass_d, kick=kick, shaker=shaker, pluck=pdry + pwet, wet=wet)
    return bed, parts, arp_events, ir


def render_accents(out, reverb_ir):
    """add the four scene-change accents (sample-exact) into `out` (N,2); returns cue list + bell send."""
    cues = []
    bell_send = np.zeros((N, 2))
    for T in HITS:
        lv = ACCENT_LEVELS[T]
        sT = int(round(T * SR))
        # sub impact: transient exactly at sample sT
        imp = sub_impact(lv["size"])
        place(out, imp, None, lv["impact"], sample=sT)
        # chimes (long tail) on chord tones; slight stagger only for the multi-note chime (>=0 samples after T)
        bells = np.zeros((int(4.5 * SR), 2))
        nb = len(lv["notes"])
        for i, m in enumerate(lv["notes"]):
            pan = (-0.45 + 0.9 * i / max(nb - 1, 1)) if nb > 1 else 0.0
            b = bell(m, 4.5, pan, tau_scale=0.8 + 0.4 * lv["size"])
            off = int(round(i * 0.030 * SR))                 # 30 ms strum, always AFTER T
            bells[off:] += b[: len(b) - off] * (1.0 if i == 0 else 0.8)
        bells = peak_norm(bells)
        place(out, bells, None, lv["bell"], sample=sT)
        place(bell_send, bells, None, lv["bell"] - 4.0, sample=sT)
        # reverse swell: starts T-0.75 and peaks at T
        sw = reverse_swell(0.75, lv["size"], seed=int(T))
        s_start = sT - int(round(0.75 * SR))
        place(out, sw, None, lv["swell"], sample=s_start)
        cues.append(dict(t=T, sample=sT, type="accent",
                         components=dict(
                             sub_impact=dict(t=T, peak_dbfs=lv["impact"], freq_hz="60->40"),
                             chime=dict(t=T, peak_dbfs=lv["bell"], midi=lv["notes"]),
                             reverse_swell=dict(t_start=s_start / SR, t_peak=T, peak_dbfs=lv["swell"]))))
    # a little reverb on the chimes (tail only)
    out += convolve_stereo(bell_send, reverb_ir) * 0.30
    return cues


def render_fixed_cues(out, timing):
    cues = []
    fixed = {c["type"]: c for c in timing["fixedCues"] if c["type"] in ("slide-up", "settle", "typing", "enter", "tap")}
    # slide-up whoosh 0.10 - 0.90
    c = fixed["slide-up"]
    wh = noise_sweep(c["end"] - c["t"], 380.0, 2300.0, seed=1, width=0.9, level_peak_at=0.55)
    place(out, wh, c["t"], -26.0)
    cues.append(dict(t=c["t"], end=c["end"], type="slide-up", peak_dbfs=-26.0))
    # settle thump at 1.00
    c = fixed["settle"]
    place(out, thump(96.0, 54.0, 0.30, 0.075, True, 1), c["t"], -14.0)
    cues.append(dict(t=c["t"], type="settle", peak_dbfs=-14.0))
    # typing: 60 ticks 1.00-1.60 (eased density)
    c = fixed["typing"]
    rng = np.random.RandomState(SEED + 11)
    tt = typing_times(60, c["t"], c["end"])
    for t in tt:
        s = int(round(t * SR))
        tk = type_tick(rng)
        jitter = rng.uniform(-2.5, 1.0)
        place(out, tk, None, TICK_PEAK_DB + jitter, sample=s)
    cues.append(dict(t=c["t"], end=c["end"], type="typing", count=60, peak_dbfs=TICK_PEAK_DB,
                     times=[round(float(x), 4) for x in tt]))
    # enter: soft click + rising two-note blip at 1.60
    c = fixed["enter"]
    place(out, soft_click(), c["t"], -19.0)
    place(out, blip(79), c["t"] + 0.045, -23.0)       # G5
    place(out, blip(86), c["t"] + 0.105, -22.0)       # D6 (rising)
    cues.append(dict(t=c["t"], type="enter", click_t=c["t"], blip_t=[c["t"] + 0.045, c["t"] + 0.105], midi=[79, 86]))
    # tap: soft thump + glassy ping at 28.50
    c = fixed["tap"]
    place(out, thump(120.0, 66.0, 0.2, 0.05, True, 2), c["t"], -16.0)
    place(out, glass_ping(84), c["t"] + 0.004, -21.0)   # C6 (chord tone of Fmaj7)
    cues.append(dict(t=c["t"], type="tap", peak_dbfs=[-16.0, -21.0]))
    return cues


def build(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    timing = json.load(open(TIMING_JSON))
    print("[music] building bed ...")
    bed, parts, arp_events, ir = build_bed()

    # normalise the bed alone to ~ -16.3 LUFS, then add accents + cues in absolute dBFS terms
    mb = measure(bed)
    g0 = db(TARGET_LUFS - 0.3 - mb["I"])
    bed *= g0
    print("[music] bed gain %+.2f dB (was %.2f LUFS)" % (to_db(g0), mb["I"]))
    mix = bed.copy()
    print("[music] accents + cues ...")
    acc = render_accents(mix, ir)
    fix = render_fixed_cues(mix, timing)

    # outro: smooth fade to true silence over the last 1.2 s
    mix *= outro_gain()[:, None]

    print("[music] loudness / limiter ...")
    y, rep = finalize(mix)
    y[-1] = 0.0
    assert len(y) == N
    wav_path = os.path.join(out_dir, "music.wav")
    write_wav16(wav_path, y)

    # measure the file as written (16-bit)
    z, _ = read_wav(wav_path)
    fm = measure(z)
    rep.update(dict(file=wav_path, samples=int(len(z)), sample_rate=SR, channels=2, bit_depth=16,
                    duration_s=len(z) / SR,
                    final_integrated_lufs=fm["I"], final_true_peak_dbtp=fm["TP"], final_sample_peak_dbfs=fm["sample_peak"],
                    final_lra_lu=fm["LRA"],
                    target_lufs=TARGET_LUFS, tp_limit_dbtp=TP_LIMIT,
                    dc_offset=[float(z[:, 0].mean()), float(z[:, 1].mean())],
                    max_abs_sample=float(np.max(np.abs(z))),
                    first_sample=[float(z[0, 0]), float(z[0, 1])], last_sample=[float(z[-1, 0]), float(z[-1, 1])]))
    report_path = os.path.join(out_dir, "report.json")
    prev = json.load(open(report_path)) if os.path.exists(report_path) else {}
    prev["music"] = rep
    json.dump(prev, open(report_path, "w"), indent=2)

    cues = dict(sample_rate=SR, bpm=BPM, bar_s=BAR, hits=HITS,
                accents=acc, fixed_cues=fix,
                arp_notes=arp_events,
                kicks=dict(times=kick_times(), note="beats 1 and 3, 4.0-27.0 s; x1.35 from 18 s"),
                shaker=dict(first=4.25, last=27.75, note="offbeat eighths"),
                chords=[dict(bar=i, t=i * BAR, chord=CHORDS[i % 4]["name"]) for i in range(NBARS)])
    json.dump(cues, open(os.path.join(out_dir, "cues.json"), "w"), indent=2)
    print("[music] wrote", wav_path)
    print(json.dumps(rep, indent=2))
    return wav_path


# --------------------------------------------------------------------------- analysis
def hann_energy_flux(mono, lo=None, hi=None, nfft=1152, hop=120, lag=2):
    """Short-time energy onset function: Hann-windowed (24 ms) frame energy every 2.5 ms, band-limited to lo..hi Hz
    (None = broadband); flux = positive rise of the frame energy over `lag` hops. Time stamp = frame centre minus half
    the lag, which puts the maximum of the flux at the true onset for a sharp transient.
    Returns (flux, t[s])."""
    sig = mono
    if lo is not None:
        sig = static_filter(mono, lambda f: bandpass_mag(f, lo, hi, 4))
    n = (len(sig) - nfft) // hop + 1
    idx = np.arange(nfft)[None, :] + hop * np.arange(n)[:, None]
    e = ((sig[idx] * np.hanning(nfft)[None, :]) ** 2).sum(axis=1)
    d = np.maximum(e[lag:] - e[:-lag], 0.0)
    t = (hop * np.arange(n) + nfft / 2.0)[lag:] / SR - lag * hop / 2.0 / SR
    return d, t


def hilbert_env(x):
    m = pow2(len(x) + 16)
    X = np.fft.fft(x, m)
    h = np.zeros(m)
    h[0] = 1.0
    h[1:m // 2] = 2.0
    h[m // 2] = 1.0
    return np.abs(np.fft.ifft(X * h))[:len(x)]


def sub_envelope_flux(mono, lo=40.0, hi=120.0, smooth_ms=4.0, hop=120):
    """Hilbert-envelope onset function of the 40-120 Hz band (immune to waveform ripple); time stamp = centre."""
    sm = int(smooth_ms * 1e-3 * SR)
    ker = np.hanning(sm + 2)[1:-1]
    ker /= ker.sum()
    xb = static_filter(mono, lambda f: bandpass_mag(f, lo, hi, 4))
    env = np.convolve(hilbert_env(xb), ker, mode="same")
    d = np.maximum(env[hop:] - env[:-hop], 0.0)
    return d, (np.arange(len(d)) + hop / 2.0) / SR


def _pick(flux, t, count=40, sep=0.08):
    order = np.argsort(flux)[::-1]
    picked = []
    for i in order:
        if flux[i] <= 0:
            break
        if all(abs(t[i] - t[j]) > sep for j in picked):
            picked.append(i)
        if len(picked) >= count:
            break
    return picked


def onset_report(x, hits=HITS, search=0.5):
    mono = x.mean(axis=1) if x.ndim == 2 else x
    jobs = {
        "energy_flux_40_120Hz": hann_energy_flux(mono, 40.0, 120.0),
        "energy_flux_broadband": hann_energy_flux(mono),
        "sub_envelope_flux_40_120Hz": sub_envelope_flux(mono),
    }
    res = {}
    for name, (flux, tc) in jobs.items():
        picked = _pick(flux, tc)
        rows = []
        for T in hits:
            sel = np.where((tc > T - search) & (tc < T + search))[0]
            k = sel[np.argmax(flux[sel])]
            t_on = float(tc[k])
            rank = [p for p, i in enumerate(picked) if abs(tc[i] - tc[k]) < 0.04]
            others = [float(flux[i]) for i in picked if all(abs(tc[i] - H) > 0.25 for H in hits)]
            rows.append(dict(T=T, measured_onset_s=round(t_on, 4), error_ms=round((t_on - T) * 1000.0, 1),
                             within_one_frame_33ms=bool(abs(t_on - T) <= 1.0 / 30.0),
                             global_rank=(rank[0] + 1 if rank else None),
                             rel_level_vs_strongest=round(float(flux[k]) / float(flux[picked[0]]), 3),
                             margin_over_strongest_non_T_event_db=round(10 * math.log10(float(flux[k]) / max(others)), 1)))
        res[name] = dict(per_hit=rows, top_events_s=[[round(float(tc[i]), 3), round(float(flux[i] / flux[picked[0]]), 3)]
                                                     for i in picked[:12]])
    return res


def spectral_stats(x):
    mono = x.mean(axis=1)
    nfft, hop = 4096, 24000
    win = np.hanning(nfft)
    n = (len(mono) - nfft) // hop + 1
    idx = np.arange(nfft)[None, :] + hop * np.arange(n)[:, None]
    S = np.abs(np.fft.rfft(mono[idx] * win[None, :], axis=1)) ** 2
    f = np.fft.rfftfreq(nfft, 1.0 / SR)
    tot = S.sum(axis=1) + 1e-30
    cent = (S * f[None, :]).sum(axis=1) / tot
    e8 = S[:, f > 8000].sum(axis=1) / tot
    t = (hop * np.arange(n) + nfft / 2) / SR
    quiet = tot < tot.max() * 1e-6
    ok = ~quiet
    return dict(
        centroid_hz_median=float(np.median(cent[ok])), centroid_hz_p90=float(np.percentile(cent[ok], 90)),
        centroid_hz_max=float(cent[ok].max()), centroid_t_of_max=float(t[ok][np.argmax(cent[ok])]),
        frac_frames_centroid_below_3k=float(np.mean(cent[ok] < 3000.0)),
        energy_above_8k_db_re_total_max=float(10 * np.log10(e8[ok].max() + 1e-30)),
        energy_above_8k_db_re_total_median=float(10 * np.log10(np.median(e8[ok]) + 1e-30)),
        centroid_series=[[round(float(a), 2), round(float(b), 1)] for a, b in zip(t, cent)])


def kick_vs_pad(x):
    """band levels per second: 40-120 Hz vs 120-1200 Hz; kick must not dominate."""
    mono = x.mean(axis=1)
    lo = static_filter(mono, lambda f: bandpass_mag(f, 40.0, 120.0, 4))
    mid = static_filter(mono, lambda f: bandpass_mag(f, 120.0, 1200.0, 4))
    rows = []
    for s in range(0, 30):
        a, b = s * SR, (s + 1) * SR
        rows.append([s, round(to_db(float(np.sqrt(np.mean(lo[a:b] ** 2)))), 1),
                     round(to_db(float(np.sqrt(np.mean(mid[a:b] ** 2)))), 1),
                     round(to_db(float(np.max(np.abs(lo[a:b])))), 1)])
    return rows


def click_scan(x):
    """discontinuity scan: ratio of the largest 1st-difference to the local (+-20 ms) RMS of the 1st difference,
    excluding the +-5 ms around designed transients."""
    mono = x.mean(axis=1)
    d = np.abs(np.diff(mono, prepend=mono[0]))
    k = int(0.02 * SR)
    ker = np.ones(2 * k + 1) / (2 * k + 1)
    local = np.sqrt(np.convolve(d ** 2, ker, mode="same")) + 1e-9
    ratio = d / local
    # mask designed transients (accents, UI cues, kicks)
    mask = np.ones(len(d), bool)
    mask[:int(0.05 * SR)] = False
    mask[-int(0.05 * SR):] = False
    designed = HITS + [1.0, 1.6, 28.5] + kick_times() + [4.25 + 0.5 * k for k in range(48) if 4.25 + 0.5 * k <= 27.75]
    for T in designed:
        a = int((T - 0.005) * SR)
        b = int((T + 0.08) * SR)
        mask[max(a, 0):b] = False
    for tt in typing_times():                     # tiny designed typing ticks
        mask[int((tt - 0.002) * SR):int((tt + 0.02) * SR)] = False
    ratio_m = np.where(mask, ratio, 0.0)
    top = np.argsort(ratio_m)[::-1][:5]
    return dict(max_ratio_outside_designed_transients=float(ratio_m.max()),
                top5=[[round(float(i / SR), 4), round(float(ratio_m[i]), 2)] for i in top],
                boundary_samples={str(T): [float(mono[int(T * SR) - 1]), float(mono[int(T * SR)])] for T in HITS})


def make_spectrograms(wav, out_dir, tag="music"):
    png1 = os.path.join(out_dir, tag + "_spectrogram.png")
    png2 = os.path.join(out_dir, tag + "_spectrogram_low.png")
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", wav, "-lavfi",
                    "showspectrumpic=s=1800x640:legend=1:stop=12000:scale=log:fscale=log:color=intensity:drange=90:limit=0",
                    png1], check=False)
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", wav, "-lavfi",
                    "showspectrumpic=s=1800x640:legend=1:start=20:stop=400:scale=log:fscale=lin:color=intensity:drange=90:limit=0",
                    png2], check=False)
    return [png1, png2]


def analyze(wav, out_dir, tag="music"):
    x, sr = read_wav(wav)
    rep = dict(file=wav, samples=int(len(x)), sample_rate=int(sr), exact_1440000=bool(len(x) == N),
               max_abs=float(np.max(np.abs(x))), any_full_scale=bool(np.any(np.abs(x) >= 0.99997)),
               dc=[float(x[:, 0].mean()), float(x[:, 1].mean())],
               first_samples=x[:3].tolist(), last_samples=x[-3:].tolist())
    print("[analyze] onsets ...")
    rep["onsets"] = onset_report(x)
    print("[analyze] spectral / band / click scans ...")
    rep["spectral"] = spectral_stats(x)
    rep["band_levels_per_second_db [sec, 40-120Hz rms, 120-1200Hz rms, 40-120Hz peak]"] = kick_vs_pad(x)
    rep["click_scan"] = click_scan(x)
    # silence-gap scan: 100 ms RMS windows, report minimum between 0.5 and 28 s
    mono = x.mean(axis=1)
    w = int(0.1 * SR)
    rms = np.sqrt((mono[: len(mono) // w * w].reshape(-1, w) ** 2).mean(axis=1))
    rdb = 20 * np.log10(rms + 1e-12)
    rep["silence_scan"] = dict(min_rms_dbfs_0p5_to_28s=float(rdb[5:280].min()),
                               rms_dbfs_last_100ms_windows=[round(float(v), 1) for v in rdb[-6:]],
                               final_1ms_peak=float(np.max(np.abs(x[-48:]))))
    rep["pngs"] = make_spectrograms(wav, out_dir, tag)
    path = os.path.join(out_dir, tag + "_analysis.json")
    json.dump(rep, open(path, "w"), indent=1)
    print("[analyze] wrote", path)
    return rep


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out-dir", default=DEFAULT_OUT)
    ap.add_argument("--analyze", action="store_true", help="only analyse an existing music.wav")
    ap.add_argument("--no-analyze", action="store_true")
    a = ap.parse_args()
    wav = os.path.join(a.out_dir, "music.wav")
    if not a.analyze:
        build(a.out_dir)
    if not a.no_analyze:
        analyze(wav, a.out_dir, "music")


if __name__ == "__main__":
    main()
