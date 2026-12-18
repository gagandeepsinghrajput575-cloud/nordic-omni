#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p out/qa
final=out/Scalix_Elite_Heide_Opening.mp4
ffmpeg -loglevel error -y -i out/slice.mp4 -i out/master.m4a -map 0:v:0 -map 1:a:0 -c copy -t 38.1 -movflags +faststart "$final"
ffmpeg -hide_banner -nostats -i "$final" -vf 'blackdetect=d=0.025:pic_th=0.98:pix_th=0.04,freezedetect=n=-50dB:d=0.6' -af 'ebur128=peak=true:framelog=verbose' -f null - >out/qa/inspection.log 2>&1
ffmpeg -v error -y -i "$final" -vf 'fps=2,scale=320:180,tile=6x5:padding=3:color=gray' -q:v 2 out/qa/sheet-%d.jpg
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,nb_frames,sample_rate -of json "$final" >out/qa/streams.json
cat out/qa/streams.json
tail -12 out/qa/inspection.log
if grep -E 'black_start:|freeze_start:' out/qa/inspection.log; then exit 1; fi
