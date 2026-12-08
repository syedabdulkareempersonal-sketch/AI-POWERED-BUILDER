#!/usr/bin/env python3
"""
mix_sfx.py - lay small tuned UI sounds on top of the music bed (sample-accurate) and re-normalise.

    python3 -I tools/mix_sfx.py [--sfx out/sfx.json] [--music out/audio/music.wav] [--out out/audio/mix.wav]

sfx.json is a list of events:
    { "t": seconds, "type": "pop"|"tick"|"click"|"whoosh"|"swell"|"count"|"slide"|"tap"|"settle",
      "gain": optional dB offset, "note": optional MIDI note,
      "dur": optional seconds (whoosh / slide / swell), "dir": optional "up"|"down" (whoosh / slide),
      "size": optional 0..1 (swell) }
(a JSON object {"events": [...]} or {"sfx": [...]} is accepted too).

Timing convention
  * every type: `t` is the instant the sound STARTS (sample index = round(t * 48000)), except
  * "swell": `t` is the instant it PEAKS (it builds over the preceding `dur` s, default 0.75 s, like the
    scene-change accents in music.py).

Levels (peak, dBFS, absolute - the bed is normalised to -16 LUFS / peak ~ -3 dBFS, "re bed" = re. its
-1 dBFS ceiling; `gain` is added):
    pop -23 (the brief's "-22 dB re bed")  tick -32  click -24  whoosh -26  slide -27  swell -24
    count -31  settle -16  tap thump -19 + ping -25

Behaviour
  * pop   : soft marimba/glass pluck (~120 ms) on a chord tone of the CURRENT bar's chord; without `note`
            the chord tone is picked from a rising/falling motif by pop index, so successive pops form a
            pleasant line (alternating pan).
  * count : very soft rising tick; consecutive counts <= 0.35 s apart climb a pentatonic scale, a longer gap
            restarts it (or give `note`).
  * if the sfx file does not exist (or is empty) music.wav is just re-normalised and copied to mix.wav.
  * final: integrated ~ -16 LUFS (+-0.15 iterated with ffmpeg ebur128), true peak <= -1.0 dBTP,
    smooth look-ahead limiter, last 1.2 s fade to true silence (applied to the sfx layer too).
"""
import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True      # keep tools/ free of __pycache__
sys.path.insert(0, HERE)            # python3 -I does not add the script dir itself
import music as M                   # noqa: E402  (shared DSP: synth voices, loudness, limiter)

ROOT = M.ROOT
PEAKS = dict(pop=-23.0, tick=-32.0, click=-24.0, whoosh=-26.0, slide=-27.0, swell=-24.0, count=-31.0,
             settle=-16.0, tap=-19.0)
TYPES = tuple(PEAKS)
POP_MOTIF = [0, 2, 1, 3, 2, 4, 3, 1]          # indices into the chord-tone list (rises, dips, rises ...)
PENTA = [0, 2, 4, 7, 9]


def stereo(sig, pan=0.0):
    gl, gr = M.pan_gains(pan)
    return np.stack([sig * gl, sig * gr], axis=1)


def load_events(path):
    if not path or not os.path.exists(path):
        return None
    with open(path) as f:
        data = json.load(f)
    if isinstance(data, dict):
        data = data.get("events", data.get("sfx", []))
    return data


def render_events(events, n):
    """returns (layer (n,2), placed-list)."""
    layer = np.zeros((n, 2))
    placed = []
    rng = np.random.RandomState(M.SEED + 4242)
    pop_i = 0
    count_step = 0
    last_count_t = -10.0
    for ev in sorted(events, key=lambda e: float(e["t"])):
        typ = ev.get("type")
        if typ not in TYPES:
            print("mix_sfx: skipping unknown type %r" % (typ,), file=sys.stderr)
            continue
        t = float(ev["t"])
        g = float(ev.get("gain", 0.0))
        s0 = int(round(t * M.SR))
        info = dict(t=t, sample=s0, type=typ, gain_db=g)
        if typ == "pop":
            ch = M.chord_at(t)
            if "note" in ev:
                midi = int(ev["note"])
            else:
                tones = M.chord_tones(ch, 72, 88)
                midi = tones[POP_MOTIF[pop_i % len(POP_MOTIF)] % len(tones)]
            vel = (0.0, -1.5, -0.5, -2.0)[pop_i % 4]
            sig = stereo(M.pop_sound(midi), 0.3 if pop_i % 2 == 0 else -0.3)
            M.place(layer, sig, None, PEAKS[typ] + g + vel, sample=s0)
            info.update(midi=int(midi), chord=ch["name"])
            pop_i += 1
        elif typ == "tick":
            M.place(layer, stereo(M.type_tick(rng)), None, PEAKS[typ] + g + rng.uniform(-2.0, 1.0), sample=s0)
        elif typ == "click":
            M.place(layer, stereo(M.soft_click(1)), None, PEAKS[typ] + g, sample=s0)
        elif typ in ("whoosh", "slide"):
            up = ev.get("dir", "up" if typ == "whoosh" else "down") == "up"
            dur = float(ev.get("dur", 0.35 if typ == "whoosh" else 0.30))
            f0, f1 = (450.0, 2400.0) if up else (2000.0, 600.0)
            seed = int(rng.randint(0, 1000))
            sig = M.noise_sweep(dur, f0, f1, seed=seed, width=0.9, level_peak_at=0.5 if typ == "whoosh" else 0.4)
            M.place(layer, sig, None, PEAKS[typ] + g, sample=s0)
            info.update(dur=dur, dir="up" if up else "down")
        elif typ == "swell":
            dur = float(ev.get("dur", 0.75))
            size = float(ev.get("size", 0.5))
            sig = M.reverse_swell(dur, size, seed=int(rng.randint(0, 1000)))
            start = s0 - int(round(dur * M.SR))                 # peak lands exactly on t
            M.place(layer, sig, None, PEAKS[typ] + g, sample=start)
            info.update(dur=dur, t_start=start / M.SR, peak_sample=s0)
        elif typ == "count":
            if "note" in ev:
                midi = int(ev["note"])
            else:
                count_step = 0 if (t - last_count_t) > 0.35 else count_step + 1
                midi = 79 + PENTA[count_step % 5] + 12 * (count_step // 5)
                while midi > 96:
                    midi -= 12
            last_count_t = t
            M.place(layer, stereo(M.count_sound(midi)), None, PEAKS[typ] + g, sample=s0)
            info.update(midi=int(midi))
        elif typ == "settle":
            M.place(layer, stereo(M.thump(96.0, 54.0, 0.30, 0.075, True, 1)), None, PEAKS[typ] + g, sample=s0)
        elif typ == "tap":
            M.place(layer, stereo(M.thump(120.0, 66.0, 0.2, 0.05, True, 2)), None, PEAKS[typ] + g, sample=s0)
            M.place(layer, stereo(M.glass_ping(int(ev.get("note", 84)))), None, -25.0 + g, sample=s0 + int(0.004 * M.SR))
        placed.append(info)
    return layer, placed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sfx", default=os.path.join(ROOT, "out", "sfx.json"))
    ap.add_argument("--music", default=os.path.join(M.DEFAULT_OUT, "music.wav"))
    ap.add_argument("--out", default=os.path.join(M.DEFAULT_OUT, "mix.wav"))
    a = ap.parse_args()

    music, sr = M.read_wav(a.music)
    if sr != M.SR:
        sys.exit("music.wav must be 48 kHz (got %d)" % sr)
    n = len(music)
    events = load_events(a.sfx)
    placed = []
    mix = music.copy()
    if events:
        layer, placed = render_events(events, n)
        layer *= M.outro_gain(n)[:, None]          # sfx also fade to silence with the music
        mix += layer
    else:
        print("mix_sfx: no sfx events (%s) -> normalising music only" % a.sfx)
    y, rep = M.finalize(mix, verbose=False)
    y[-1] = 0.0
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    M.write_wav16(a.out, y)
    z, _ = M.read_wav(a.out)
    fm = M.measure(z)
    rep.update(dict(file=os.path.abspath(a.out), samples=int(len(z)), n_events=len(placed),
                    final_integrated_lufs=fm["I"], final_true_peak_dbtp=fm["TP"],
                    final_sample_peak_dbfs=fm["sample_peak"], final_lra_lu=fm["LRA"],
                    max_abs_sample=float(np.max(np.abs(z))), any_clipped=bool(np.any(np.abs(z) >= 0.99997))))
    outdir = os.path.dirname(os.path.abspath(a.out))
    rp = os.path.join(outdir, "report.json")
    prev = json.load(open(rp)) if os.path.exists(rp) else {}
    prev["mix"] = rep
    json.dump(prev, open(rp, "w"), indent=2)
    base = os.path.splitext(os.path.abspath(a.out))[0]
    json.dump(dict(sfx_source=a.sfx, events=placed), open(base + "_cues.json", "w"), indent=1)
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
