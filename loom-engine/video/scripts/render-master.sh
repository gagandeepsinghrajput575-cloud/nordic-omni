#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/master out/master
source_video=public/video/Scalix_Elite_Master_Edited.mp4
# Keep the approved 1,143 frames as a lossless splice. Refresh via render-opening.sh for a different prospect.
test -s out/slice.mp4
python3 scripts/english-captions.py
node_modules/.bin/tsc --noEmit
for i in 03 04; do ffmpeg -v error -y -i ../blender/refs/shot_$i* -vf crop=620:566:32:92 -q:v 1 public/master/call$i.jpg; done
ffmpeg -v error -y -i ../blender/refs/shot_05b* -vf crop=918:1040:1544:276 -q:v 1 public/master/contractor.jpg
ffmpeg -v error -y -i ../blender/refs/shot_07* -vf crop=900:576:238:702 -q:v 1 public/master/boots.jpg
ffmpeg -v error -y -i ../blender/refs/shot_07* -vf crop=882:574:1594:706 -q:v 1 public/master/desk.jpg
ffmpeg -nostdin -v error -y -i "$source_video" -t 266.5 -an -vf 'crop=1080:1080:240:0,scale=370:370' -preset veryfast -threads 3 -crf 16 -g 15 public/master/speaker.mp4
ffmpeg -nostdin -v error -y -ss 266.5 -i "$source_video" -an -vf 'scale=1920:1280,crop=1920:1080:0:24,format=yuvj420p' -frames:v 710 -c:v libx264 -preset veryfast -crf 16 -threads 4 out/master/outro.mp4
bash scripts/render-part.sh calls 1143 3278
bash scripts/render-part.sh work 3279 5714
bash scripts/render-part.sh assistant 5715 7994
python3 scripts/mix-master.py
bash scripts/verify-master.sh
