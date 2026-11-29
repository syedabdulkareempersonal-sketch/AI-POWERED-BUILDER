#!/usr/bin/env bash
# Render the whole film in segments, concat losslessly, mux audio.
# usage: render_film.sh <W> <H> <outdir> <parallel> <crf> <preset> [segment_frames] [from] [to]
set -euo pipefail
DVD="$(cd "$(dirname "$0")" && pwd)"
W=$1; H=$2; OUT=$(mkdir -p "$3" && cd "$3" && pwd); PAR=${4:-1}; CRF=${5:-18}; PRESET=${6:-medium}; SEG=${7:-300}; FROM=${8:-0}; TO=${9:-5160}
mkdir -p "$OUT/seg" "$OUT/log"
export NODE_PATH=$(npm root -g)
jobs_file="$OUT/jobs.txt"; : > "$jobs_file"
for ((s=FROM; s<TO; s+=SEG)); do
  e=$(( s+SEG < TO ? s+SEG : TO ))
  name=$(printf "seg_%05d_%05d" $s $e)
  if [ -s "$OUT/seg/$name.mp4" ] && [ -f "$OUT/seg/$name.done" ]; then continue; fi
  echo "$s $e $name" >> "$jobs_file"
done
echo "segments to render: $(wc -l < "$jobs_file")"
render_one() {
  s=$1; e=$2; name=$3
  if node "$DVD/engine/render.js" video --from $s --to $e --w $W --h $H --crf $CRF --preset $PRESET --ffthreads 2 \
       --out "$OUT/seg/$name.mp4" > "$OUT/log/$name.log" 2>&1; then
    n=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$OUT/seg/$name.mp4")
    if [ "$n" = "$((e-s))" ]; then touch "$OUT/seg/$name.done"; echo "OK $name ($n frames)"; else echo "BADCOUNT $name got $n want $((e-s))"; fi
  else
    echo "FAIL $name (see $OUT/log/$name.log)"; tail -5 "$OUT/log/$name.log"
  fi
}
export -f render_one; export DVD W H CRF PRESET OUT
xargs -r -P "$PAR" -L 1 bash -c 'render_one "$@"' _ < "$jobs_file"
# concat everything present in order
ls "$OUT"/seg/seg_*.mp4 | sort | sed "s|^|file '|; s|$|'|" > "$OUT/concat.txt"
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$OUT/concat.txt" -c copy "$OUT/video_only.mp4"
