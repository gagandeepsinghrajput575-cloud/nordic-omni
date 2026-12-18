#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p public/opening out/phase1
# Work from originals. Frame inside the outer 6% right margin to exclude the sparkle.
for f in ../blender/refs/shot*.jpg; do
 ffmpeg -loglevel error -y -i "$f" -vf 'crop=trunc(iw*0.925/4)*4:trunc(ih*0.925/4)*4:trunc(iw*0.01):trunc(ih*0.028)' -q:v 1 "out/phase1/$(basename "$f")"
done
# Isolate the print, rotary telephone and loose press cuttings in their own camera planes.
ffmpeg -loglevel error -y -i ../blender/refs/shot_00* -vf 'crop=378:516:86:114' -q:v 1 public/opening/neighbours.jpg
ffmpeg -loglevel error -y -i ../blender/refs/shot_02_proof* -vf 'crop=568:628:1826:504' -q:v 1 public/opening/rotary.jpg
ffmpeg -loglevel error -y -i ../blender/refs/shot_02b* -vf 'crop=2150:1230:284:166' -q:v 1 public/opening/news.jpg
ffmpeg -loglevel error -y -i ../blender/refs/shot_02b* -vf 'crop=508:380:1890:1016' -q:v 1 public/opening/stamp.jpg
# Generic craft imagery only when a prospect has no approved photos. No reviews or metrics.
ffmpeg -loglevel error -y -i ../blender/refs/shot_02_proof* -vf 'crop=570:580:316:526' -q:v 1 public/opening/default-0.jpg
ffmpeg -loglevel error -y -i ../blender/refs/shot_02_proof* -vf 'crop=568:570:1068:506' -q:v 1 public/opening/default-1.jpg
ffmpeg -loglevel error -y -i ../blender/refs/shot_03* -vf 'crop=206:240:162:188' -q:v 1 public/opening/default-2.jpg
