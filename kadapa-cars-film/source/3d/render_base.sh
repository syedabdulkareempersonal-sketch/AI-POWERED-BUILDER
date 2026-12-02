#!/usr/bin/env bash
# Segmented, retried render of the 3D base layer -> base.mp4
set -uo pipefail
K="$(cd "$(dirname "$0")" && pwd)"; OUT="$K/out"; mkdir -p "$OUT/seg" "$OUT/log"
SEG=${1:-145}; PAR=${2:-2}; TOTAL=1740
export NODE_PATH=$(npm root -g) K OUT
render_one(){ s=$1; e=$2; name=$(printf "seg_%04d_%04d" $s $e)
  for try in 1 2 3; do
    node "$K/render3d.js" video --from $s --to $e --out "$OUT/seg/$name.mp4" > "$OUT/log/$name.$try.log" 2>&1
    n=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$OUT/seg/$name.mp4" 2>/dev/null)
    if [ "$n" = "$((e-s))" ]; then touch "$OUT/seg/$name.done"; echo "OK $name try$try"; return; fi
    echo "RETRY $name try$try got '$n'"
  done; echo "FAIL $name"; }
export -f render_one
: > "$OUT/jobs.txt"
for ((s=0; s<TOTAL; s+=SEG)); do e=$(( s+SEG<TOTAL ? s+SEG : TOTAL )); n=$(printf "seg_%04d_%04d" $s $e); [ -f "$OUT/seg/$n.done" ] || echo "$s $e" >> "$OUT/jobs.txt"; done
echo "jobs: $(wc -l < "$OUT/jobs.txt")"
xargs -r -P "$PAR" -L 1 bash -c 'render_one "$@"' _ < "$OUT/jobs.txt"
ls "$OUT"/seg/seg_*.done | sed 's/\.done$/.mp4/' | sort | sed "s|^|file '|; s|$|'|" > "$OUT/concat.txt"
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$OUT/concat.txt" -c copy "$K/base.mp4" && echo CONCAT_OK
