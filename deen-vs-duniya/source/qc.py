"""Quality control for the final DEEN VS DUNIYA MP4.
usage: python3 qc.py <final.mp4> <vo44.wav> <outdir>
"""
import json
import os
import re
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy import signal

MP4, VO, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
OFF = 4.0
problems = []


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


# 1. container / streams
pr = json.loads(run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', MP4]).stdout)
v = [s for s in pr['streams'] if s['codec_type'] == 'video'][0]
a = [s for s in pr['streams'] if s['codec_type'] == 'audio']
print(f"video: {v['codec_name']} {v['width']}x{v['height']} {v['pix_fmt']} fps={v['r_frame_rate']} profile={v.get('profile')} color={v.get('color_space')}/{v.get('color_range')}")
print(f"audio: {[(s['codec_name'], s['sample_rate'], s['channels'], s.get('bit_rate')) for s in a]}")
print(f"duration: {float(pr['format']['duration']):.3f}s  size: {int(pr['format']['size'])/1e6:.1f} MB  bitrate: {int(pr['format']['bit_rate'])/1e6:.1f} Mb/s")
if (v['width'], v['height']) != (3840, 2160): problems.append(f"resolution {v['width']}x{v['height']}")
if v['r_frame_rate'] != '30/1': problems.append('fps ' + v['r_frame_rate'])
if not a: problems.append('no audio stream')
nf = int(run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', MP4]).stdout.strip())
print('frames decoded:', nf)
if nf != 5160: problems.append(f'frame count {nf} != 5160')

# 2. black / frozen frames (analysed at reduced size for speed)
bd = run(['ffmpeg', '-hide_banner', '-i', MP4, '-vf', 'scale=480:-2,blackdetect=d=0.25:pix_th=0.04,freezedetect=n=0.0008:d=2.5', '-an', '-f', 'null', '-'])
blacks = re.findall(r'black_start:([\d.]+) black_end:([\d.]+)', bd.stderr)
freezes = re.findall(r'freeze_start: ([\d.]+)', bd.stderr)
freeze_d = re.findall(r'freeze_duration: ([\d.]+)', bd.stderr)
print('black segments:', blacks)
print('frozen segments (>2.5s):', list(zip(freezes, freeze_d)))
for s, e in blacks:
    if float(s) < 170.6:   # only the closing fade may go black
        problems.append(f'black frames {s}-{e}')
for s, d in zip(freezes, freeze_d):
    problems.append(f'frozen picture from {s} for {d}s')

# 3. audio: full VO present + in sync
dec = os.path.join(OUT, 'final_audio.wav')
run(['ffmpeg', '-y', '-v', 'error', '-i', MP4, '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_f32le', dec])
fa, sr = sf.read(dec)
vo, sr2 = sf.read(VO)
assert sr == sr2 == 44100
fm, vm = fa.mean(1), vo.mean(1)
# global lag via cross-correlation on a decimated envelope
k = 0
seg = vm[: sr * 30]
ref = fm[: sr * 40]
c = signal.fftconvolve(ref, seg[::-1], mode='valid')
lag = int(np.argmax(c)) / sr
print(f'VO offset in final: {lag:.4f}s (expected {OFF:.4f})')
if abs(lag - OFF) > 0.003: problems.append(f'VO offset {lag:.4f}s')
# window-by-window correlation over the WHOLE VO
s0 = int(round(lag * sr))
W = sr * 2
bad = []
cors = []
for i in range(0, len(vm) - W, W):
    x = vm[i:i + W]
    y = fm[s0 + i: s0 + i + W]
    if len(y) < W: bad.append((i / sr, 'missing')); continue
    if np.sqrt(np.mean(x ** 2)) < 3e-3: continue        # skip near-silent windows
    g = float(np.dot(x, y) / np.dot(x, x))               # how much of the VO is in the final mix (1.0 = all of it)
    cors.append(g)
    if abs(g - 1) > 0.05: bad.append((round(i / sr, 1), round(g, 3)))
print(f'VO windows checked: {len(cors)}  VO gain in mix: min {min(cors):.4f}  max {max(cors):.4f}  median {np.median(cors):.4f}')
if bad: problems.append(f'VO windows where the VO is not intact (VO s, gain): {bad[:10]}')
tail = len(fm) / sr
print(f'final audio length {tail:.3f}s; VO ends at {OFF + len(vm)/sr:.3f}s')
if tail < OFF + len(vm) / sr - 0.01: problems.append('audio ends before VO ends')
lo = run(['ffmpeg', '-hide_banner', '-i', dec, '-af', 'ebur128=peak=true', '-f', 'null', '-'])
summ = lo.stderr[lo.stderr.rfind('Summary:'):]
m = re.search(r'I:\s+(-?[\d.]+) LUFS.*?Peak:\s+(-?[\d.]+) dBFS', summ, re.S)
print('loudness:', m.group(1) if m else '?', 'LUFS, true peak', m.group(2) if m else '?', 'dBFS')
if m and float(m.group(2)) > -0.1: problems.append('true peak above -0.1 dBFS')

# 4. contact sheets (one frame every 2 s)
sheet_dir = os.path.join(OUT, 'sheets')
os.makedirs(sheet_dir, exist_ok=True)
run(['ffmpeg', '-y', '-v', 'error', '-i', MP4, '-vf', 'fps=1/2,scale=480:-2,tile=6x5:padding=4:color=0x222222', os.path.join(sheet_dir, 'sheet_%02d.png')])
print('contact sheets in', sheet_dir)

print('\nQC RESULT:', 'PASS' if not problems else 'ISSUES')
for p in problems:
    print(' -', p)
